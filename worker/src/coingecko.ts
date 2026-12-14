import { Refusal } from "./env";
import type { CoinInfo } from "../../src/types";

const API = "https://pro-api.coingecko.com/api/v3";
const STREAM = "https://stream.coingecko.com/v1";
const CHANNEL = JSON.stringify({ channel: "OnchainSimpleTokenPrice" });

export interface Market {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number | null;
  market_cap: number | null;
  total_volume: number | null;
  price_change_percentage_24h: number | null;
}
interface TokenAttributes {
  address: string;
  name: string;
  symbol: string;
  image_url: string | null;
  coingecko_coin_id: string | null;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
  volume_usd: { h24: string | null };
}

const image = (u: string | null) => (u && u.startsWith("https://") ? u.replace("/large/", "/small/") : null);
const toCoin = (a: TokenAttributes): CoinInfo => ({
  mint: a.address,
  id: a.coingecko_coin_id,
  symbol: a.symbol.slice(0, 16),
  name: a.name.slice(0, 48),
  image: image(a.image_url),
  priceUsd: a.price_usd ? Number(a.price_usd) : null,
  reserveUsd: Math.trunc(Number(a.total_reserve_in_usd ?? 0)),
  volume24h: Number(a.volume_usd?.h24 ?? 0),
});

export class CoinGecko {
  calls = 0;
  constructor(private key: string) {}

  private async get<T>(path: string, missingOk = false): Promise<T | null> {
    for (let attempt = 0; ; attempt++) {
      this.calls++;
      const res = await fetch(API + path, { headers: { "x-cg-pro-api-key": this.key, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (res.ok) return (await res.json()) as T;
      await res.body?.cancel();
      if (missingOk && res.status === 404) return null;
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
        continue;
      }
      throw new Refusal(`CoinGecko answered ${res.status} for ${path.split("?")[0]}`, 502);
    }
  }

  /** `/onchain/networks/solana/tokens/multi`: identity, price and pool liquidity, by address. */
  async tokens(mints: string[]): Promise<CoinInfo[]> {
    const out: CoinInfo[] = [];
    for (let i = 0; i < mints.length; i += 30) {
      const r = await this.get<{ data: { attributes: TokenAttributes }[] }>(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(",")}`, true);
      out.push(...(r?.data ?? []).map((d) => toCoin(d.attributes)));
    }
    return out;
  }

  /** `/onchain/search/pools`: find coins by name, symbol or address. */
  async search(query: string): Promise<CoinInfo[]> {
    const r = await this.get<{ data: { relationships: { base_token: { data: { id: string } } } }[] }>(
      `/onchain/search/pools?network=solana&query=${encodeURIComponent(query)}`,
      true,
    );
    const mints = [...new Set((r?.data ?? []).map((p) => p.relationships.base_token.data.id.replace(/^solana_/, "")))].slice(0, 12);
    return mints.length ? (await this.tokens(mints)).sort((a, b) => b.reserveUsd - a.reserveUsd) : [];
  }

  /** `/coins/markets`: Solana coins by 24-hour volume. */
  markets(page: number) {
    return this.get<Market[]>(`/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=250&page=${page}`).then((r) => r ?? []);
  }

  /** The same list with a week of prices, for the landing page's drawing. */
  sparklines(count: number) {
    return this.get<(Market & { sparkline_in_7d: { price: number[] } })[]>(
      `/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=${count}&page=1&sparkline=true`,
    ).then((r) => r ?? []);
  }

  /** `/coins/list`: which Solana address belongs to which coin. */
  async addresses(): Promise<Map<string, string>> {
    const r = await this.get<{ id: string; platforms: Record<string, string> }[]>("/coins/list?include_platform=true");
    return new Map((r ?? []).filter((c) => c.platforms.solana).map((c) => [c.id, c.platforms.solana]));
  }

  /** `/onchain/networks/solana/trending_pools`: what people are trading right now. */
  async trending(): Promise<CoinInfo[]> {
    const r = await this.get<{ data: { relationships: { base_token: { data: { id: string } } } }[] }>("/onchain/networks/solana/trending_pools?duration=1h&page=1");
    const mints = [...new Set((r?.data ?? []).map((p) => p.relationships.base_token.data.id.replace(/^solana_/, "")))].filter((m) => !m.startsWith("So1111"));
    return this.tokens(mints.slice(0, 20));
  }

  /** `/onchain/wallets/{address}/balances`: what a wallet holds. */
  async wallet(address: string) {
    const r = await this.get<{ data: { attributes: Record<string, unknown> }; included?: unknown[] }>(
      `/onchain/wallets/${address}/balances?networks=solana`,
      true,
    );
    return r;
  }

  /** The live price stream. One socket carries every coin we publish. */
  async stream(on: { price: (mint: string, price: number, atMs: number) => void; ready: () => void; closed: (why: string) => void }) {
    const res = await fetch(`${STREAM}?x_cg_pro_api_key=${this.key}`, { headers: { Upgrade: "websocket" } });
    const ws = res.webSocket;
    if (!ws) throw new Error(`stream refused: HTTP ${res.status}`);
    ws.accept();
    ws.addEventListener("message", (e) => {
      if (typeof e.data !== "string") return;
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === "confirm_subscription") return on.ready();
      const d = (m.message ?? m) as { ta?: string; p?: number; t?: number };
      if (d.ta && typeof d.p === "number" && d.p > 0 && d.t) on.price(d.ta, d.p, d.t < 1e12 ? Math.round(d.t * 1000) : d.t);
    });
    ws.addEventListener("close", (e) => on.closed(`closed ${e.code}`));
    ws.addEventListener("error", () => on.closed("error"));
    ws.send(JSON.stringify({ command: "subscribe", identifier: CHANNEL }));
    const say = (action: "set_tokens" | "unset_tokens") => (mints: string[]) =>
      ws.send(JSON.stringify({ command: "message", identifier: CHANNEL, data: JSON.stringify({ "network_id:token_addresses": mints.map((m) => `solana:${m}`), action }) }));
    return { add: say("set_tokens"), remove: say("unset_tokens"), close: () => ws.close(1000) };
  }
}
export type Stream = Awaited<ReturnType<CoinGecko["stream"]>>;
