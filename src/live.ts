/** Reads feeds straight from the rollup. No server of ours is in between. */
import { PublicKey } from "@solana/web3.js";
import { Buffer } from "buffer";
import { useEffect, useState } from "react";
import { api } from "./api";
import { decodeFeed, ROLLUP, type Feed, type Point } from "./chain/longwave";
import { rpc } from "./chain/send";

export interface LiveFeed {
  feed: Feed;
  history: Point[];
  averages: Point[];
}
const KEEP_MS = 10 * 60_000;

class Receiver {
  private ws: WebSocket | null = null;
  private wanted = new Map<string, { mint: string; users: number; subs: Set<() => void>; live: LiveFeed | null }>();
  private ids = new Map<number, string>();
  private asked = new Map<number, string>();
  private n = 1;
  private timers: ReturnType<typeof setInterval>[] = [];
  /** Rollup clock minus ours. Ages are measured against the rollup. */
  skew = 0;
  connected = false;

  get(address: string) {
    return this.wanted.get(address)?.live ?? null;
  }
  listen(address: string, mint: string, f: () => void) {
    let w = this.wanted.get(address);
    if (!w) this.wanted.set(address, (w = { mint, users: 0, subs: new Set(), live: null }));
    w.users++;
    w.subs.add(f);
    this.start();
    this.ask(address);
    void this.poll([address]);
    void this.keepAwake();
    return () => {
      w.users--;
      w.subs.delete(f);
    };
  }
  private active() {
    return [...this.wanted].filter(([, w]) => w.users > 0);
  }
  private start() {
    if (this.timers.length) return;
    this.open();
    this.timers.push(
      setInterval(() => this.keepAwake(), 20_000),
      // The socket is the fast path. This catches anything it missed.
      setInterval(() => document.visibilityState === "visible" && this.poll(this.active().map(([a]) => a)), 6_000),
    );
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && (this.keepAwake(), this.ws || this.open()));
  }
  private keepAwake() {
    const mints = this.active().map(([, w]) => w.mint);
    if (mints.length && document.visibilityState === "visible") return api("/watch", { mints }).catch(() => {});
  }
  private open() {
    const ws = new WebSocket(ROLLUP.ws);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.ids.clear();
      for (const [a] of this.active()) this.ask(a);
    };
    ws.onclose = () => {
      this.connected = false;
      this.ws = null;
      setTimeout(() => this.ws || this.open(), 2_000);
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.asked.has(m.id)) {
        this.ids.set(m.result, this.asked.get(m.id)!);
        this.asked.delete(m.id);
      }
      const p = m.params;
      const a = p && this.ids.get(p.subscription);
      if (a && p.result?.value?.data) this.take(a, p.result.value.data[0]);
    };
  }
  private ask(address: string) {
    if (this.ws?.readyState !== 1 || [...this.ids.values(), ...this.asked.values()].includes(address)) return;
    const id = this.n++;
    this.asked.set(id, address);
    this.ws.send(JSON.stringify({ jsonrpc: "2.0", id, method: "accountSubscribe", params: [address, { encoding: "base64", commitment: "confirmed" }] }));
  }
  private async poll(addresses: string[]) {
    for (let i = 0; i < addresses.length; i += 50) {
      const part = addresses.slice(i, i + 50);
      const r = await rpc<{ value: ({ data: [string, string] } | null)[] }>(ROLLUP.http, "getMultipleAccounts", [part, { encoding: "base64", commitment: "confirmed" }]).catch(() => null);
      r?.value.forEach((v, j) => v && this.take(part[j], v.data[0]));
    }
  }
  private take(address: string, data: string) {
    const w = this.wanted.get(address);
    if (!w) return;
    let feed: Feed;
    try {
      feed = decodeFeed(new Uint8Array(Buffer.from(data, "base64")));
    } catch {
      return;
    }
    const old = w.live;
    if (old && feed.updates <= old.feed.updates) return;
    if (old && Date.now() - feed.postedMs < 30_000) this.skew = Math.max(this.skew, feed.postedMs - Date.now());
    const point = { price: feed.price, atMs: feed.sourceMs };
    const since = feed.sourceMs - KEEP_MS;
    const before = old ? old.history : feed.trail.filter((p) => p.atMs < feed.sourceMs);
    const averages = old ? old.averages : [];
    w.live = {
      feed,
      history: [...before.filter((p) => p.atMs > since && p.atMs < point.atMs), point],
      averages: [...averages.filter((p) => p.atMs > since && p.atMs < point.atMs), { price: feed.avg1m, atMs: feed.sourceMs }],
    };
    w.subs.forEach((f) => f());
  }
}
export const receiver = new Receiver();

export function useFeed(address: string | null, mint: string | null): LiveFeed | null {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!address || !mint) return;
    new PublicKey(address);
    return receiver.listen(address, mint, () => bump((n) => n + 1));
  }, [address, mint]);
  return address ? receiver.get(address) : null;
}
/** Re-render on a clock, for ages. */
export function useNow(ms = 250) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
