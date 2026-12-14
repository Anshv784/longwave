/** Plain-HTTP JSON-RPC. No websockets, so it works the same in Workers, Node and the browser. */
import { Transaction, type PublicKey, type Signer, type TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function rpc<T>(url: string, method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let body: { result?: T; error?: { message: string } };
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${method}: HTTP ${res.status}`);
  }
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result as T;
}

export const latestBlockhash = (url: string) =>
  rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>(url, "getLatestBlockhash", [{ commitment: "confirmed" }]).then((r) => r.value);

export async function build(url: string, ixs: TransactionInstruction[], feePayer: PublicKey) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = feePayer;
  tx.recentBlockhash = (await latestBlockhash(url)).blockhash;
  return tx;
}

export const submit = (url: string, raw: Uint8Array, skipPreflight = true) =>
  rpc<string>(url, "sendTransaction", [Buffer.from(raw).toString("base64"), { encoding: "base64", skipPreflight, maxRetries: 0 }]);

export interface Landed {
  sig: string;
  err: unknown;
  ms: number;
}
/** Send, then keep sending until the cluster has an answer. The same signed bytes cannot land twice. */
export async function land(url: string, raw: Uint8Array, { timeoutMs = 60_000, every = 400 } = {}): Promise<Landed> {
  const t0 = Date.now();
  const sig = await submit(url, raw);
  for (let sent = Date.now(); Date.now() - t0 < timeoutMs; await sleep(every)) {
    const s = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>(url, "getSignatureStatuses", [[sig]]).catch(() => null);
    const v = s?.value[0];
    if (v && (v.err || v.confirmationStatus !== "processed")) return { sig, err: v.err, ms: Date.now() - t0 };
    if (Date.now() - sent > 2_000) {
      sent = Date.now();
      await submit(url, raw).catch(() => {});
    }
  }
  throw new Error(`Transaction ${sig} was not confirmed in ${timeoutMs / 1000}s`);
}
export async function send(url: string, ixs: TransactionInstruction[], signers: Signer[], opts?: { timeoutMs?: number; every?: number }) {
  const tx = await build(url, ixs, signers[0].publicKey);
  tx.sign(...signers);
  return land(url, tx.serialize(), opts);
}

export async function getAccount(url: string, key: PublicKey) {
  const r = await rpc<{ value: { data: [string, string]; owner: string; lamports: number } | null }>(url, "getAccountInfo", [
    key.toBase58(),
    { encoding: "base64", commitment: "confirmed" },
  ]);
  return r.value && { data: new Uint8Array(Buffer.from(r.value.data[0], "base64")), owner: r.value.owner, lamports: r.value.lamports };
}
