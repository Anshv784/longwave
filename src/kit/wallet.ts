/** Any Wallet Standard wallet on devnet, or a practice key that lives in this browser. */
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import bs58 from "bs58";
import { useSyncExternalStore } from "react";

const CHAIN = "solana:devnet";
const LAST = "wallet:last";
const PRACTICE = "wallet:practice-key";

export interface Account {
  name: string;
  icon: string | null;
  practice: boolean;
  publicKey: PublicKey;
  /** Adds this account's signature. Signatures already there are kept. */
  sign: (tx: Transaction) => Promise<Transaction>;
}
interface SignFeature {
  signTransaction: (i: { account: WalletAccount; transaction: Uint8Array; chain: string }) => Promise<{ signedTransaction: Uint8Array }[]>;
}
type Features = Record<string, never> & {
  "standard:connect"?: { connect: (i?: { silent?: boolean }) => Promise<{ accounts: readonly WalletAccount[] }> };
  "standard:disconnect"?: { disconnect: () => Promise<void> };
  "standard:events"?: { on: (e: "change", f: () => void) => () => void };
  "solana:signTransaction"?: SignFeature;
};
const features = (w: Wallet) => w.features as unknown as Features;

// ---------------------------------------------------------------- store
let account: Account | null = null;
let connected: Wallet | null = null;
let off: (() => void) | null = null;
let asking = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

export const useAccount = () => useSyncExternalStore(subscribe, () => account);
export const useAsking = () => useSyncExternalStore(subscribe, () => asking);
export function askToConnect(open = true) {
  asking = open;
  changed();
}

// ---------------------------------------------------------------- wallets
let list: Wallet[] = [];
const refresh = () => {
  list = getWallets()
    .get()
    .filter((w) => w.chains.some((c) => c.startsWith("solana:")) && "solana:signTransaction" in w.features);
  changed();
};
if (typeof window !== "undefined") {
  refresh();
  getWallets().on("register", refresh);
  getWallets().on("unregister", refresh);
}
export const useWallets = () => useSyncExternalStore(subscribe, () => list);

function accept(w: Wallet, a: WalletAccount) {
  connected = w;
  account = {
    name: w.name,
    icon: w.icon,
    practice: false,
    publicKey: new PublicKey(a.address),
    async sign(tx) {
      const f = features(w)["solana:signTransaction"]!;
      const [out] = await f.signTransaction({ account: a, transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }), chain: CHAIN });
      return Transaction.from(out.signedTransaction);
    },
  };
  localStorage.setItem(LAST, w.name);
  changed();
}

export async function connect(w: Wallet, silent = false) {
  const res = await features(w)["standard:connect"]?.connect(silent ? { silent: true } : undefined);
  const a = res?.accounts[0] ?? w.accounts[0];
  if (!a) throw new Error("The wallet didn't share an account.");
  off?.();
  accept(w, a);
  off =
    features(w)["standard:events"]?.on("change", () => {
      const next = w.accounts[0];
      if (next) accept(w, next);
      else void disconnect();
    }) ?? null;
}

export function usePractice() {
  let key: Keypair;
  const saved = localStorage.getItem(PRACTICE);
  if (saved) key = Keypair.fromSecretKey(bs58.decode(saved));
  else {
    key = Keypair.generate();
    localStorage.setItem(PRACTICE, bs58.encode(key.secretKey));
  }
  off?.();
  connected = null;
  account = {
    name: "Practice wallet",
    icon: null,
    practice: true,
    publicKey: key.publicKey,
    async sign(tx) {
      tx.partialSign(key);
      return tx;
    },
  };
  localStorage.setItem(LAST, "practice");
  changed();
  return account;
}

export async function disconnect() {
  off?.();
  off = null;
  const w = connected;
  connected = null;
  account = null;
  localStorage.removeItem(LAST);
  changed();
  if (w) await features(w)["standard:disconnect"]?.disconnect().catch(() => {});
}

/** Come back to whatever was connected last time, without a popup. */
export function restore() {
  const last = localStorage.getItem(LAST);
  if (!last || account) return;
  if (last === "practice") return void usePractice();
  let tries = 0;
  const attempt = () => {
    const w = list.find((x) => x.name === last);
    if (w) connect(w, true).catch(() => {});
    else if (++tries < 10) setTimeout(attempt, 200); // extensions register a little after the page loads
  };
  attempt();
}

/** Wallets say no in many ways. */
export function walletError(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declin|cancel/i.test(m) ? "You declined it in your wallet." : m;
}
