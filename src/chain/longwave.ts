/** Everything needed to talk to the Longwave program. Runs in the browser, Node and Workers. */
import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { Buffer } from "buffer";

export const PROGRAM_ID = new PublicKey("3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy");
/** The publisher behind the feeds on this site. A feed's address depends on who publishes it. */
export const PUBLISHER = new PublicKey("9P17L1bkTrV33yvCePwcFhYLrTC8bsKBpEXCfWde78LP");
export const DELEGATION_PROGRAM = new PublicKey("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh");
const MAGIC_PROGRAM = new PublicKey("Magic11111111111111111111111111111111111111");
const MAGIC_CONTEXT = new PublicKey("MagicContext1111111111111111111111111111111");

export interface Rollup {
  id: "asia" | "europe" | "usa";
  http: string;
  ws: string;
  validator: PublicKey;
}
export const ROLLUP: Rollup = {
  id: "asia",
  http: "https://devnet-as.magicblock.app",
  ws: "wss://devnet-as.magicblock.app",
  validator: new PublicKey("MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57"),
};
export const BASE_RPC = "https://rpc.magicblock.app/devnet";

/** Prices are stored in units of 1e-15 USD. */
export const PRICE_DECIMALS = 15;

const IX = {
  open: [5, 107, 3, 153, 15, 209, 163, 235],
  delegate: [60, 208, 248, 25, 136, 243, 106, 82],
  publish: [129, 177, 182, 160, 184, 224, 219, 5],
  guard: [73, 21, 84, 69, 18, 53, 224, 187],
  retire: [35, 77, 161, 246, 217, 155, 191, 117],
  close: [153, 14, 92, 89, 19, 78, 211, 46],
} as const;

const w = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: true });
const r = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: false });
const pda = (seeds: (string | PublicKey)[], program: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === "string" ? Buffer.from(s) : s.toBuffer())), program)[0];

export const feedAddress = (mint: PublicKey, publisher: PublicKey = PUBLISHER) => pda(["feed", publisher, mint], PROGRAM_ID);

class Writer {
  private parts: number[] = [];
  constructor(disc: readonly number[]) {
    this.parts.push(...disc);
  }
  uint(v: bigint | number, bytes: number) {
    let n = BigInt(v);
    if (n < 0n || n >> BigInt(bytes * 8) !== 0n) throw new RangeError(`${v} does not fit in ${bytes} bytes`);
    for (let i = 0; i < bytes; i++, n >>= 8n) this.parts.push(Number(n & 255n));
    return this;
  }
  key(k: PublicKey) {
    this.parts.push(...k.toBytes());
    return this;
  }
  done() {
    return Buffer.from(this.parts);
  }
}
const ix = (keys: AccountMeta[], data: Buffer) => new TransactionInstruction({ programId: PROGRAM_ID, keys, data });

export function openFeedIx(mint: PublicKey, publisher: PublicKey, opener = publisher) {
  return ix([w(feedAddress(mint, publisher)), r(mint), r(publisher, true), w(opener, true), r(SystemProgram.programId)], new Writer(IX.open).done());
}

export function delegateFeedIx(mint: PublicKey, publisher: PublicKey, opener = publisher, validator = ROLLUP.validator) {
  const feed = feedAddress(mint, publisher);
  return ix(
    [
      w(pda(["buffer", feed], PROGRAM_ID)),
      w(pda(["delegation", feed], DELEGATION_PROGRAM)),
      w(pda(["delegation-metadata", feed], DELEGATION_PROGRAM)),
      w(feed),
      r(publisher, true),
      w(opener, true),
      r(validator),
      r(PROGRAM_ID),
      r(DELEGATION_PROGRAM),
      r(SystemProgram.programId),
    ],
    new Writer(IX.delegate).key(mint).done(),
  );
}

export function publishIx(mint: PublicKey, publisher: PublicKey, price: bigint, sourceMs: number, reserveUsd: number) {
  return ix(
    [w(feedAddress(mint, publisher)), r(publisher, true)],
    new Writer(IX.publish).uint(price, 16).uint(Math.trunc(sourceMs), 8).uint(Math.trunc(reserveUsd), 8).done(),
  );
}

export interface Rules {
  maxAgeS: number;
  /** Furthest the price may be from its one-minute average. 0 = don't check. */
  maxGapBps?: number;
  /** Largest typical move per minute. 0 = don't check. */
  maxJitterBps?: number;
  minReserveUsd?: number;
  low?: bigint;
  high?: bigint;
}

/** Put this in front of any rollup instruction that relies on the price. */
export function guardIx(feed: PublicKey, rules: Rules) {
  return ix(
    [r(feed)],
    new Writer(IX.guard)
      .uint(rules.maxAgeS, 4)
      .uint(rules.maxGapBps ?? 0, 4)
      .uint(rules.maxJitterBps ?? 0, 4)
      .uint(rules.minReserveUsd ?? 0, 8)
      .uint(rules.low ?? 0n, 16)
      .uint(rules.high ?? 0n, 16)
      .done(),
  );
}

/** In the rollup. Signed by the publisher or whoever opened the feed. */
export function retireFeedIx(mint: PublicKey, publisher: PublicKey, authority = publisher) {
  return ix([w(feedAddress(mint, publisher)), w(authority, true), r(MAGIC_PROGRAM), w(MAGIC_CONTEXT)], new Writer(IX.retire).done());
}
/** On Solana, once the feed is back. The deposit goes to the opener. */
export function closeFeedIx(mint: PublicKey, publisher: PublicKey, opener = publisher, authority = opener) {
  return ix([w(feedAddress(mint, publisher)), w(opener), r(authority, true)], new Writer(IX.close).done());
}

export const GUARD_ERRORS: Record<number, { name: string; text: string }> = {
  6000: { name: "NotPublisher", text: "Only this feed's publisher or opener can do that." },
  6001: { name: "WrongFeed", text: "That account is not the feed for this coin and publisher." },
  6002: { name: "BadPrice", text: "The price was zero or impossibly large." },
  6003: { name: "OutOfOrder", text: "That price is older than the one already in the feed." },
  6004: { name: "FromTheFuture", text: "The source time is in the future." },
  6005: { name: "Empty", text: "The feed has no price yet." },
  6006: { name: "TooOld", text: "The price is older than you allow." },
  6007: { name: "TooFarFromAverage", text: "The price is too far from its one-minute average." },
  6008: { name: "TooJumpy", text: "The coin is moving more than you allow." },
  6009: { name: "TooThin", text: "There is less liquidity behind the price than you require." },
  6010: { name: "OutOfRange", text: "The price is outside your range." },
};

export interface Point {
  price: number;
  atMs: number;
}
export interface Feed {
  publisher: PublicKey;
  mint: PublicKey;
  opener: PublicKey;
  /** Exact price in 1e-15 USD. Use it for maths that has to match the program. */
  raw: bigint;
  price: number;
  avg1m: number;
  avg5m: number;
  /** Typical move per minute in basis points. */
  jitterBps: number;
  sourceMs: number;
  postedMs: number;
  reserveUsd: number;
  updates: number;
  trail: Point[];
}

const DISC = [69, 191, 16, 227, 132, 187, 84, 227];
const TRAIL = 48;
export const FEED_SIZE = 8 + 1 + 1 + 32 * 3 + 16 * 4 + 8 * 4 + 2 + TRAIL * 24;

const isqrt = (n: bigint) => {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2) + 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
};
export const toUsd = (raw: bigint) => Number(raw) / 10 ** PRICE_DECIMALS;

/** A decimal string or number to 1e-15 USD, without going through floating point for strings. */
export function toRaw(price: string | number): bigint {
  const s = typeof price === "number" ? price.toFixed(20) : price.trim();
  const m = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
  if (!m) throw new RangeError(`not a price: ${s}`);
  const exp = Number(m[3] ?? 0) + PRICE_DECIMALS;
  const digits = m[1] + (m[2] ?? "");
  const shift = exp - (m[2]?.length ?? 0);
  return shift >= 0 ? BigInt(digits) * 10n ** BigInt(shift) : BigInt(digits) / 10n ** BigInt(-shift);
}

export function decodeFeed(bytes: Uint8Array): Feed {
  if (bytes.length < FEED_SIZE || DISC.some((b, i) => bytes[i] !== b)) throw new Error("not a Longwave feed");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 10;
  const key = () => new PublicKey(bytes.slice(o, (o += 32)));
  const u64 = () => {
    const x = v.getBigUint64(o, true);
    o += 8;
    return x;
  };
  const u128 = () => {
    const lo = u64();
    return lo | (u64() << 64n);
  };
  const publisher = key();
  const mint = key();
  const opener = key();
  const raw = u128();
  const avg1m = u128();
  const avg5m = u128();
  const variance = u128();
  const sourceMs = Number(u64());
  const postedMs = Number(u64());
  const reserveUsd = Number(u64());
  const updates = Number(u64());
  const head = bytes[o++];
  const len = bytes[o++];
  const all = Array.from({ length: TRAIL }, () => ({ price: toUsd(u128()), atMs: Number(u64()) }));
  const trail = Array.from({ length: len }, (_, i) => all[(head + TRAIL - len + i) % TRAIL]);
  return {
    publisher, mint, opener, raw, price: toUsd(raw), avg1m: toUsd(avg1m), avg5m: toUsd(avg5m),
    jitterBps: Number(isqrt(variance) / 100n), sourceMs, postedMs, reserveUsd, updates, trail,
  };
}

export interface Quote {
  price: number;
  avg1m: number;
  ageMs: number;
  jitterBps: number;
}
/** The value `guard` returns, from a simulation or a CPI. */
export function decodeQuote(data: Uint8Array): Quote {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u128 = (o: number) => v.getBigUint64(o, true) | (v.getBigUint64(o + 8, true) << 64n);
  return { price: toUsd(u128(0)), avg1m: toUsd(u128(16)), ageMs: Number(v.getBigUint64(32, true)), jitterBps: v.getUint32(40, true) };
}
/** The program's error code from a failed transaction, if it has one. */
export function errorCode(err: unknown): number | null {
  const m = /"?Custom"?\s*:?\s*(\d+)|custom program error: 0x([0-9a-f]+)/i.exec(typeof err === "string" ? err : JSON.stringify(err) ?? "");
  return m ? (m[1] ? Number(m[1]) : parseInt(m[2], 16)) : null;
}
