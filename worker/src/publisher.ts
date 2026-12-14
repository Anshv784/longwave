/**
 * One object holds the CoinGecko stream and the publisher key, and writes prices into the rollup.
 *
 * Prices live in memory and in the rollup account, where each update overwrites the last. What is
 * stored on disk is only which feeds exist.
 *
 * A feed is published while someone is watching it, or for a day after a wallet paid to open it.
 * With nobody watching, the object lets go of everything and sleeps.
 */
import { DurableObject } from "cloudflare:workers";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import * as L from "../../src/chain/longwave";
import { getAccount, land, latestBlockhash, rpc, submit } from "../../src/chain/send";
import { CoinGecko, type Stream } from "./coingecko";
import { measure } from "./coverage";
import { Refusal, type Env } from "./env";
import type { CoinInfo, Coverage, FeedMeta } from "../../src/types";

const WATCH_MS = 60_000;
const PIN_MS = 24 * 3_600_000;
const TICK_MS = 10_000;
const FLUSH_MS = 150;
const PER_TX = 6;
const MAX_FEEDS = 60;
const SPONSORED_PER_DAY = 40;
const SPONSORED_PER_VISITOR = 4;
const MIN_RESERVE = 1_000;
/** The stream can go quiet for minutes while a coin still trades, so quiet feeds are looked up too.
 * Not sooner: the two sources differ by a fraction of a percent, and switching between them looks like volatility. */
const QUIET_MS = 45_000;
/** The REST API may answer with a price this old. */
const REST_LAG_MS = 15_000;
const HOUSEKEEPING_MS = 15 * 60_000;
const COVERAGE_MS = 60 * 60_000;

interface Live {
  meta: FeedMeta;
  watchedUntil: number;
  reserveUsd: number;
  next: { price: number; atMs: number } | null;
  lastAt: number;
  sent: number;
  /** When the stream last mentioned this coin. */
  streamedAt: number;
  /** What the REST API said last time we asked, and when that was. */
  looked: { price: number; at: number } | null;
}

export class Publisher extends DurableObject<Env> {
  private cg = new CoinGecko(this.env.COINGECKO_API_KEY);
  private key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(this.env.PUBLISHER_KEY)));
  private base = this.env.BASE_RPC ?? L.BASE_RPC;
  private feeds = new Map<string, Live>();
  private stream: Stream | null = null;
  private subscribed = new Set<string>();
  private connecting = false;
  private flushing = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private blockhash = { value: "", at: 0 };
  private reserveAt = 0;
  private housekeptAt = 0;
  private coverage: Coverage | null = null;
  private ridgeCache: { rows: { symbol: string; mint: string | null; live: boolean; p: number[] }[]; at: number } | null = null;
  private coverageJob: Promise<Coverage> | null = null;
  private addresses: { map: Map<string, string>; at: number } | null = null;
  private trending: { coins: CoinInfo[]; at: number } | null = null;
  private opening = new Map<string, Promise<FeedMeta>>();
  private stats = { updates: 0, transactions: 0, failed: 0, streamed: 0, lastError: "", since: Date.now(), recent: [] as number[] };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      for (const [, meta] of await ctx.storage.list<FeedMeta>({ prefix: "feed:" })) this.remember(meta);
    });
  }

  private remember(meta: FeedMeta) {
    const live: Live = { meta, watchedUntil: 0, reserveUsd: 0, next: null, lastAt: 0, sent: 0, streamedAt: 0, looked: null };
    this.feeds.set(meta.mint, live);
    return live;
  }
  private wanted(f: Live, now = Date.now()) {
    return f.watchedUntil > now || f.meta.pinnedUntil > now;
  }

  // ---------------------------------------------------------------- requests

  list() {
    return [...this.feeds.values()].map((f) => ({ ...f.meta, publishing: this.wanted(f) })).sort((a, b) => b.openedAt - a.openedAt);
  }

  /** Viewers call this every 20 s. It keeps their feeds awake. */
  async watch(mints: string[]) {
    const until = Date.now() + WATCH_MS;
    const known: string[] = [];
    for (const m of mints.slice(0, 24)) {
      const f = this.feeds.get(m);
      if (f) {
        f.watchedUntil = until;
        known.push(m);
      }
    }
    if (known.length) await this.wake();
    return known;
  }

  status() {
    const now = Date.now();
    const times = [...this.stats.recent].sort((a, b) => a - b);
    return {
      publisher: this.key.publicKey.toBase58(),
      feeds: this.feeds.size,
      publishing: [...this.feeds.values()].filter((f) => this.wanted(f, now)).length,
      streamOpen: !!this.stream,
      updates: this.stats.updates,
      transactions: this.stats.transactions,
      failed: this.stats.failed,
      streamed: this.stats.streamed,
      medianSendMs: times[times.length >> 1] ?? null,
      lastError: this.stats.lastError,
      since: this.stats.since,
    };
  }

  async coinInfo(mint: string) {
    return (await this.cg.tokens([mint]))[0] ?? null;
  }
  async search(q: string) {
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) {
      const c = await this.coinInfo(q);
      return c ? [c] : [];
    }
    return this.cg.search(q);
  }
  async trendingCoins() {
    if (!this.trending || Date.now() - this.trending.at > 60_000) this.trending = { coins: await this.cg.trending(), at: Date.now() };
    return this.trending.coins;
  }

  async coverageTable(): Promise<Coverage> {
    if (this.coverage && Date.now() - this.coverage.at < COVERAGE_MS) return this.coverage;
    this.coverageJob ??= (async () => {
      if (!this.addresses || Date.now() - this.addresses.at > 12 * 3_600_000) this.addresses = { map: await this.cg.addresses(), at: Date.now() };
      this.coverage = await measure(this.cg, this.addresses.map);
      return this.coverage;
    })().finally(() => (this.coverageJob = null));
    return this.coverage ?? this.coverageJob;
  }

  /** The week's shape of the busiest coins, 96 points each, scaled 0 to 1000. */
  async ridges() {
    if (this.ridgeCache && Date.now() - this.ridgeCache.at < COVERAGE_MS) return this.ridgeCache.rows;
    const [table, coins] = await Promise.all([this.coverageTable(), this.cg.sparklines(140)]);
    const cover = new Map(table.rows.map((r) => [r.id, r]));
    const rows = coins.flatMap((c) => {
      const p = c.sparkline_in_7d?.price ?? [];
      if (p.length < 96) return [];
      const pts = Array.from({ length: 96 }, (_, i) => p[Math.floor((i / 95) * (p.length - 1))]);
      const lo = Math.min(...pts);
      const hi = Math.max(...pts);
      const span = Math.max(hi - lo, hi * 0.04); // a stablecoin should look flat
      return [{ symbol: c.symbol.toUpperCase(), mint: cover.get(c.id)?.mint ?? null, live: cover.get(c.id)?.cover === "live", p: pts.map((v) => Math.round(((v - lo) / span) * 1000)) }];
    });
    this.ridgeCache = { rows, at: Date.now() };
    return rows;
  }

  walletHoldings(address: string) {
    return this.cg.wallet(address);
  }

  /** Check a coin can have a feed, and say why not if it can't. */
  private async vet(mint: string) {
    if (this.feeds.has(mint)) throw new Refusal("This coin already has a feed.", 409);
    if (this.feeds.size >= MAX_FEEDS) throw new Refusal("All devnet feed slots are in use. Close one to make room.", 429);
    const coin = await this.coinInfo(mint);
    if (!coin || !coin.priceUsd) throw new Refusal("CoinGecko has no price for that address on Solana.", 404);
    if (coin.reserveUsd < MIN_RESERVE) throw new Refusal(`${coin.symbol} has under $${MIN_RESERVE.toLocaleString("en")} in its pools. A price that thin is easy to fake, so we don't publish it.`);
    return coin;
  }

  /** Open a feed and pay for it ourselves. */
  async sponsor(mint: string, visitor: string): Promise<FeedMeta> {
    const running = this.opening.get(mint);
    if (running) return running;
    const job = (async () => {
      const coin = await this.vet(mint);
      const day = new Date().toISOString().slice(0, 10);
      const used = (await this.ctx.storage.get<Record<string, number>>(`sponsored:${day}`)) ?? {};
      if (Object.values(used).reduce((a, b) => a + b, 0) >= SPONSORED_PER_DAY) throw new Refusal("Today's free feeds are used up. Connect a wallet to open one yourself.", 429);
      if ((used[visitor] ?? 0) >= SPONSORED_PER_VISITOR) throw new Refusal("You've opened your free feeds for today. Connect a wallet to open more.", 429);
      const key = new PublicKey(mint);
      const pub = this.key.publicKey;
      const tx = new Transaction().add(L.openFeedIx(key, pub), L.delegateFeedIx(key, pub));
      tx.feePayer = pub;
      tx.recentBlockhash = (await latestBlockhash(this.base)).blockhash;
      tx.sign(this.key);
      const done = await land(this.base, tx.serialize(), { timeoutMs: 45_000 });
      if (done.err) throw new Refusal(`Solana refused the transaction: ${JSON.stringify(done.err)}`, 502);
      used[visitor] = (used[visitor] ?? 0) + 1;
      await this.ctx.storage.put(`sponsored:${day}`, used);
      return this.adopt(coin, pub.toBase58(), done.sig, 0);
    })().finally(() => this.opening.delete(mint));
    this.opening.set(mint, job);
    return job;
  }

  /** The same transaction with the visitor as payer, signed by us and waiting for their signature. */
  async prepare(mint: string, opener: string) {
    await this.vet(mint);
    const key = new PublicKey(mint);
    const who = new PublicKey(opener);
    const tx = new Transaction().add(L.openFeedIx(key, this.key.publicKey, who), L.delegateFeedIx(key, this.key.publicKey, who));
    tx.feePayer = who;
    tx.recentBlockhash = (await latestBlockhash(this.base)).blockhash;
    tx.partialSign(this.key);
    return Buffer.from(tx.serialize({ requireAllSignatures: false })).toString("base64");
  }

  /** After the visitor's transaction lands. The chain decides who the opener is, not the caller. */
  async confirm(mint: string, sig: string | null) {
    const known = this.feeds.get(mint);
    if (known) return known.meta;
    const address = L.feedAddress(new PublicKey(mint), this.key.publicKey);
    for (let i = 0; i < 12; i++) {
      const onBase = await getAccount(this.base, address);
      const inRollup = onBase?.owner === L.DELEGATION_PROGRAM.toBase58() ? await getAccount(L.ROLLUP.http, address) : null;
      if (inRollup && inRollup.owner === L.PROGRAM_ID.toBase58()) {
        const coin = await this.coinInfo(mint);
        if (!coin) throw new Refusal("CoinGecko has no price for that address.", 404);
        const opener = L.decodeFeed(inRollup.data).opener.toBase58();
        return this.adopt(coin, opener, sig, opener === this.key.publicKey.toBase58() ? 0 : Date.now() + PIN_MS);
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
    throw new Refusal("The feed isn't in the rollup yet. Try again in a moment.", 425);
  }

  private async adopt(coin: CoinInfo, opener: string, openTx: string | null, pinnedUntil: number) {
    const meta: FeedMeta = {
      mint: coin.mint, address: L.feedAddress(new PublicKey(coin.mint), this.key.publicKey).toBase58(), symbol: coin.symbol, name: coin.name,
      image: coin.image, opener, openedAt: Date.now(), openTx, pinnedUntil,
    };
    const live = this.remember(meta);
    live.reserveUsd = coin.reserveUsd;
    live.watchedUntil = Date.now() + WATCH_MS;
    // The stream only speaks when the price changes, so start from the price we just looked up.
    live.next = { price: coin.priceUsd!, atMs: Date.now() - 1_000 };
    await this.ctx.storage.put(`feed:${coin.mint}`, meta);
    await this.wake();
    this.soon();
    return meta;
  }

  /** The opener took their feed back on chain. Believe the chain. */
  async forget(mint: string) {
    const f = this.feeds.get(mint);
    if (!f) return true;
    const a = await getAccount(this.base, new PublicKey(f.meta.address));
    if (a?.owner === L.DELEGATION_PROGRAM.toBase58()) return false;
    this.feeds.delete(mint);
    this.unsubscribe([mint]);
    await this.ctx.storage.delete(`feed:${mint}`);
    return true;
  }

  // ---------------------------------------------------------------- the loop

  private async wake() {
    // An alarm is always set, but when asleep it can be minutes away.
    const at = await this.ctx.storage.getAlarm();
    if (!at || at > Date.now() + TICK_MS) await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
    this.ctx.waitUntil(this.tick().catch((e) => this.note(e)));
  }

  async alarm() {
    await this.tick().catch((e) => this.note(e));
    if (Date.now() - this.housekeptAt > HOUSEKEEPING_MS) {
      this.housekeptAt = Date.now();
      await this.housekeeping().catch((e) => this.note(e));
    }
    const awake = [...this.feeds.values()].some((f) => this.wanted(f));
    await this.ctx.storage.setAlarm(Date.now() + (awake ? TICK_MS : HOUSEKEEPING_MS));
  }

  private note(e: unknown) {
    this.stats.lastError = String(e instanceof Error ? e.message : e).replace(/CG-\w+/g, "").slice(0, 200);
  }

  private async tick() {
    const active = [...this.feeds.values()].filter((f) => this.wanted(f));
    if (!active.length) {
      this.stream?.close();
      this.stream = null;
      this.subscribed.clear();
      return;
    }
    if (!this.stream) await this.openStream();
    this.resubscribe();
    const now = Date.now();
    const quiet = active.some((f) => f.watchedUntil > now && now - f.streamedAt > QUIET_MS);
    if (quiet || now - this.reserveAt > 60_000 || active.some((f) => !f.reserveUsd)) {
      this.reserveAt = now;
      for (const c of await this.cg.tokens(active.map((f) => f.meta.mint))) {
        const f = this.feeds.get(c.mint);
        if (!f) continue;
        f.reserveUsd = c.reserveUsd;
        if (!c.priceUsd || now - f.streamedAt < QUIET_MS) {
          f.looked = null;
          continue;
        }
        const before = f.looked;
        f.looked = { price: c.priceUsd, at: now };
        // Asleep until now: start from this price. Otherwise a different answer means it moved since
        // we last asked, so that is the time it gets. A price may look older than it is, never newer.
        const fresh = !before || now - before.at > 90_000;
        const atMs = fresh ? now - REST_LAG_MS : before.price !== c.priceUsd ? before.at : 0;
        if (atMs > f.lastAt && !f.next) f.next = { price: c.priceUsd, atMs };
      }
      this.soon();
    }
  }

  private async openStream() {
    if (this.connecting) return;
    this.connecting = true;
    try {
      this.stream = await this.cg.stream({
        ready: () => {
          this.subscribed.clear();
          this.resubscribe(true);
        },
        price: (mint, price, atMs) => {
          this.stats.streamed++;
          const f = this.feeds.get(mint);
          if (f) f.streamedAt = Date.now();
          if (f && atMs >= f.lastAt) {
            f.next = { price, atMs: Math.min(atMs, Date.now()) };
            this.soon();
          }
        },
        closed: (why) => {
          this.stats.lastError = `stream ${why}`;
          this.stream = null;
          this.subscribed.clear();
        },
      });
    } finally {
      this.connecting = false;
    }
  }
  private streamReady = false;
  private resubscribe(ready = this.streamReady) {
    this.streamReady = ready;
    if (!this.stream || !ready) return;
    const want = new Set([...this.feeds.values()].filter((f) => this.wanted(f)).map((f) => f.meta.mint));
    const add = [...want].filter((m) => !this.subscribed.has(m));
    const drop = [...this.subscribed].filter((m) => !want.has(m));
    if (add.length) this.stream.add(add);
    add.forEach((m) => this.subscribed.add(m));
    this.unsubscribe(drop);
  }
  private unsubscribe(mints: string[]) {
    const known = mints.filter((m) => this.subscribed.delete(m));
    if (known.length) this.stream?.remove(known);
  }

  private soon() {
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = null;
      this.ctx.waitUntil(this.flush().catch((e) => this.note(e)));
    }, FLUSH_MS);
  }

  /** Send whatever arrived since last time. Only the newest price of each coin matters. */
  private async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const due = [...this.feeds.values()].filter((f) => f.next);
      if (!due.length) return;
      if (Date.now() - this.blockhash.at > 8_000) this.blockhash = { value: (await latestBlockhash(L.ROLLUP.http)).blockhash, at: Date.now() };
      const jobs: Promise<void>[] = [];
      for (let i = 0; i < due.length; i += PER_TX) {
        const part = due.slice(i, i + PER_TX).map((f) => {
          const n = f.next!;
          f.next = null;
          return { f, atMs: Math.max(n.atMs, f.lastAt), price: n.price };
        });
        const tx = new Transaction().add(
          ...part.map((p) => L.publishIx(new PublicKey(p.f.meta.mint), this.key.publicKey, L.toRaw(p.price), p.atMs, p.f.reserveUsd)),
        );
        tx.feePayer = this.key.publicKey;
        tx.recentBlockhash = this.blockhash.value;
        tx.sign(this.key);
        const t0 = Date.now();
        jobs.push(
          submit(L.ROLLUP.http, tx.serialize(), false).then(
            () => {
              this.stats.transactions++;
              this.stats.updates += part.length;
              this.stats.recent = [...this.stats.recent.slice(-49), Date.now() - t0];
              for (const p of part) {
                p.f.lastAt = p.atMs;
                p.f.sent++;
              }
            },
            async (e) => {
              this.stats.failed++;
              this.note(e);
              this.blockhash.at = 0;
              // Someone may have retired one of these feeds; one gone feed must not stop the rest.
              if (part.length > 1) await this.dropMissing(part.map((p) => p.f));
            },
          ),
        );
      }
      await Promise.all(jobs);
    } finally {
      this.flushing = false;
      if ([...this.feeds.values()].some((f) => f.next)) this.soon();
    }
  }

  private async dropMissing(feeds: Live[]) {
    const r = await rpc<{ value: ({ owner: string } | null)[] }>(L.ROLLUP.http, "getMultipleAccounts", [feeds.map((f) => f.meta.address), { encoding: "base64" }]);
    for (const [i, a] of r.value.entries()) if (!a || a.owner !== L.PROGRAM_ID.toBase58()) await this.forget(feeds[i].meta.mint);
  }

  /** Every 15 minutes: refresh the coverage table and drop feeds whose owners took them back. */
  private async housekeeping() {
    await this.coverageTable().catch((e) => this.note(e));
    const all = [...this.feeds.values()];
    if (!all.length) return;
    const r = await rpc<{ value: ({ owner: string } | null)[] }>(this.base, "getMultipleAccounts", [all.map((f) => f.meta.address), { encoding: "base64" }]);
    for (const [i, a] of r.value.entries()) if (a?.owner !== L.DELEGATION_PROGRAM.toBase58()) await this.forget(all[i].meta.mint);
  }
}
