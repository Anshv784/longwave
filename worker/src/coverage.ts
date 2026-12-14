/**
 * Which Solana coins can a MagicBlock program price today?
 *
 * MagicBlock's oracle keeps one account per Pyth Lazer feed. For every coin we look for a feed with
 * the same ticker, read that account from MagicBlock's mainnet rollup, and compare its price with
 * CoinGecko's. A matching ticker with a different price is a different coin.
 */
import { PublicKey } from "@solana/web3.js";
import { Buffer } from "buffer";
import { rpc } from "../../src/chain/send";
import type { CoinGecko } from "./coingecko";

const ORACLE = new PublicKey("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");
const FEED_LIST = "https://raw.githubusercontent.com/magicblock-labs/oracle-template/main/pyth_lazer_list.json";
const MAINNET_ROLLUP = "https://as.magicblock.app";
const STALE_S = 120;
/** Wrapped coins trade at the price of what they wrap, so a feed for one is a feed for both. The
 * price check below still has to agree. */
const SAME_PRICE: Record<string, string> = { WSOL: "SOL", WBTC: "BTC", CBBTC: "BTC", TBTC: "BTC", ZBTC: "BTC", FBTC: "BTC", WETH: "ETH", SPX: "SPX6900" };

export type Cover = "live" | "stale" | "other-coin" | "none";
export interface Row {
  id: string;
  mint: string | null;
  symbol: string;
  name: string;
  image: string;
  marketCap: number;
  volume24h: number;
  change24h: number;
  cover: Cover;
  feed: string | null;
}
export interface Coverage {
  at: number;
  rows: Row[];
  checkedFeeds: number;
}

interface LazerFeed {
  pyth_lazer_id: number;
  symbol: string;
  exponent: number;
  asset_type: string;
  quote_currency: string;
  instrument_type: string;
}

export function feedAccount(lazerId: number) {
  return PublicKey.findProgramAddressSync([Buffer.from("price_feed"), Buffer.from("pyth-lazer"), Buffer.from(String(lazerId))], ORACLE)[0];
}

/** Price and publish time from an oracle account, whose layout follows Pyth's PriceUpdateV2. */
export function readOracle(data: Uint8Array, exponent: number) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // 8 discriminator, 32 authority, 1 verification level, 32 feed id
  return { price: Number(v.getBigInt64(73, true)) * 10 ** exponent, at: Number(v.getBigInt64(93, true)) };
}

export function judge(price: number | null, seen: { price: number; at: number } | null, now: number): Cover {
  if (!seen || seen.price <= 0) return "none";
  if (!price || Math.abs(seen.price / price - 1) > 0.1) return "other-coin";
  return now / 1000 - seen.at > STALE_S ? "stale" : "live";
}

export async function measure(cg: CoinGecko, addresses: Map<string, string>, pages = 2): Promise<Coverage> {
  const [feeds, ...markets] = await Promise.all([
    fetch(FEED_LIST).then((r) => r.json() as Promise<LazerFeed[]>),
    ...Array.from({ length: pages }, (_, i) => cg.markets(i + 1)),
  ]);
  const byTicker = new Map<string, LazerFeed>();
  for (const f of feeds) {
    if (f.asset_type !== "crypto" || f.quote_currency !== "USD") continue;
    const ticker = f.symbol.split(".").pop()!.split("/")[0].toUpperCase();
    if (!byTicker.has(ticker)) byTicker.set(ticker, f);
  }
  const coins = markets.flat();
  const candidates = coins.map((c) => {
    const t = c.symbol.toUpperCase();
    return byTicker.get(t) ?? byTicker.get(SAME_PRICE[t]) ?? null;
  });
  const wanted = [...new Set(candidates.filter((f) => f !== null))];
  const seen = new Map<number, { price: number; at: number }>();
  for (let i = 0; i < wanted.length; i += 100) {
    const part = wanted.slice(i, i + 100);
    const r = await rpc<{ value: ({ data: [string, string] } | null)[] }>(MAINNET_ROLLUP, "getMultipleAccounts", [
      part.map((f) => feedAccount(f.pyth_lazer_id).toBase58()),
      { encoding: "base64" },
    ]);
    r.value.forEach((a, j) => {
      if (a) seen.set(part[j].pyth_lazer_id, readOracle(new Uint8Array(Buffer.from(a.data[0], "base64")), part[j].exponent));
    });
  }
  const now = Date.now();
  const rows = coins.map((c, i): Row => {
    const f = candidates[i];
    const cover = judge(c.current_price, f ? (seen.get(f.pyth_lazer_id) ?? null) : null, now);
    return {
      id: c.id, mint: addresses.get(c.id) ?? null, symbol: c.symbol.toUpperCase(), name: c.name, image: c.image.replace("/large/", "/small/"),
      marketCap: c.market_cap ?? 0, volume24h: c.total_volume ?? 0, change24h: c.price_change_percentage_24h ?? 0, cover,
      feed: f && (cover === "live" || cover === "stale") ? feedAccount(f.pyth_lazer_id).toBase58() : null,
    };
  });
  return { at: now, rows, checkedFeeds: wanted.length };
}
