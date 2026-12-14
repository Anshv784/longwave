/** The whole life of a feed on devnet and MagicBlock's hosted rollup. Run: pnpm e2e */
import { readFileSync } from "node:fs";
import { Connection, Keypair, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import * as L from "../src/chain/longwave";
import { send } from "../src/chain/send";

const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.PUBLISHER_KEYPAIR ?? "keys/publisher.json", "utf8"))));
const base = new Connection(process.env.BASE_RPC ?? L.BASE_RPC, "confirmed");
const er = new Connection(L.ROLLUP.http, { commitment: "confirmed", wsEndpoint: L.ROLLUP.ws });
const mint = Keypair.generate().publicKey; // a throwaway mint, so the run never touches a live feed
const feed = L.feedAddress(mint, payer.publicKey);
let n = 0;
const ok = (what: string, pass: boolean, extra = "") => {
  console.log(`${pass ? "ok  " : "FAIL"} ${++n}. ${what}${extra ? `  ${extra}` : ""}`);
  if (!pass) process.exit(1);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => Promise<boolean>, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(700)) if (await f().catch(() => false)) return true;
  return false;
};
async function solana(ixs: TransactionInstruction[], signers: Keypair[]) {
  const r = await send(base.rpcEndpoint, ixs, signers);
  if (r.err) throw new Error(`${r.sig} ${JSON.stringify(r.err)}`);
  return r.sig;
}
async function roll(ixs: TransactionInstruction[], signer = payer) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signer.publicKey;
  tx.recentBlockhash = (await er.getLatestBlockhash()).blockhash;
  tx.sign(signer);
  const t = performance.now();
  const sig = await er.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  for (let i = 0; i < 100; i++) {
    const s = (await er.getSignatureStatuses([sig])).value[0];
    if (s) return { sig, err: s.err, ms: Math.round(performance.now() - t) };
    await sleep(60);
  }
  throw new Error(`no status for ${sig}`);
}
const read = async () => L.decodeFeed((await er.getAccountInfo(feed))!.data);

// Someone other than the publisher opens the feed and pays for it.
const opener = Keypair.generate();
await solana([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: opener.publicKey, lamports: 30_000_000 })], [payer]);
const opened = await solana([L.openFeedIx(mint, payer.publicKey, opener.publicKey), L.delegateFeedIx(mint, payer.publicKey, opener.publicKey)], [opener, payer]);
console.log(`     deposit ${(0.03 - (await base.getBalance(opener.publicKey)) / 1e9).toFixed(5)} SOL`);
ok("open and delegate in one Solana transaction", true, opened);
ok("Solana shows the delegation program as owner", (await base.getAccountInfo(feed))!.owner.equals(L.DELEGATION_PROGRAM));

const t0 = Date.now() - 4_000;
let res!: Awaited<ReturnType<typeof roll>>;
ok("first price lands in the rollup", await until(async () => !(res = await roll([L.publishIx(mint, payer.publicKey, L.toRaw("0.000001847942363"), t0, 1_250_507)])).err), `${res.ms} ms ${res.sig}`);
let f = await read();
ok("price survives exactly", f.raw === 1_847_942_363n && f.reserveUsd === 1_250_507 && f.updates >= 1, String(f.price));
const start = f.updates;
ok("guard passes a fresh price", !(await roll([L.guardIx(feed, { maxAgeS: 60, maxGapBps: 100, minReserveUsd: 1_000_000 })])).err);

const bad = async (what: string, code: number, ixs: TransactionInstruction[], signer = payer) => {
  const got = L.errorCode((await roll(ixs, signer)).err);
  ok(what, got === code, `${L.GUARD_ERRORS[got ?? 0]?.name ?? got}`);
};
await bad("guard refuses thin liquidity", 6009, [L.guardIx(feed, { maxAgeS: 60, minReserveUsd: 2_000_000 })]);
await bad("guard refuses an old price", 6006, [L.guardIx(feed, { maxAgeS: 1 })]);
await bad("guard refuses a price out of range", 6010, [L.guardIx(feed, { maxAgeS: 60, low: f.raw + 1n })]);
await bad("a price from the past is refused", 6003, [L.publishIx(mint, payer.publicKey, 5n, t0 - 1, 0)]);
await bad("a price from the future is refused", 6004, [L.publishIx(mint, payer.publicKey, 5n, Date.now() + 60_000, 0)]);
await bad("a zero price is refused", 6002, [L.publishIx(mint, payer.publicKey, 0n, Date.now(), 0)]);

const stranger = Keypair.generate();
const forged = L.publishIx(mint, payer.publicKey, 9n, Date.now(), 0);
forged.keys[1] = { pubkey: stranger.publicKey, isSigner: true, isWritable: false };
const f1 = await roll([forged], stranger).catch((e) => ({ err: String(e) }));
ok("a stranger cannot publish", !!f1.err && (await read()).raw === f.raw, JSON.stringify(f1.err).slice(0, 90));

await roll([L.publishIx(mint, payer.publicKey, L.toRaw("0.0000040"), Date.now() - 1_000, 1_250_507)]);
f = await read();
ok("a sudden doubling barely moves the average", f.avg1m < 2e-6 && f.jitterBps > 500, `avg ${f.avg1m} jitter ${f.jitterBps} bps`);
await bad("guard refuses the spike", 6007, [L.guardIx(feed, { maxAgeS: 60, maxGapBps: 500 })]);
await bad("guard refuses a jumpy coin", 6008, [L.guardIx(feed, { maxAgeS: 60, maxJitterBps: 300 })]);

const times: number[] = [];
for (let i = 0; i < 10; i++) times.push((await roll([L.publishIx(mint, payer.publicKey, L.toRaw("0.0000040") + BigInt(i), Date.now(), 1)])).ms);
ok("ten updates in a row", (await read()).updates === start + 11, `median ${times.sort((a, b) => a - b)[5]} ms round trip from here`);

await bad("a stranger cannot retire it", 6000, [L.retireFeedIx(mint, payer.publicKey, stranger.publicKey)], stranger);
const gone = await roll([L.retireFeedIx(mint, payer.publicKey, opener.publicKey)], opener);
ok("the opener can retire it", !gone.err, gone.sig + " " + JSON.stringify(gone.err));
ok("the feed comes back to Solana", await until(async () => (await base.getAccountInfo(feed))!.owner.equals(L.PROGRAM_ID), 90_000));
const b = L.decodeFeed((await base.getAccountInfo(feed))!.data);
ok("no price was written to Solana", b.raw === 0n && b.avg1m === 0 && b.updates === 0 && b.trail.length === 0);
await solana([L.closeFeedIx(mint, payer.publicKey, opener.publicKey)], [opener]);
ok("close returns the deposit to the opener", (await base.getAccountInfo(feed)) === null, `${(await base.getBalance(opener.publicKey)) / 1e9} SOL back of 0.03`);
await solana([SystemProgram.transfer({ fromPubkey: opener.publicKey, toPubkey: payer.publicKey, lamports: (await base.getBalance(opener.publicKey)) - 5000 })], [opener]);
console.log(`\n${n} checks passed. Balance ${(await base.getBalance(payer.publicKey)) / 1e9} SOL`);
process.exit(0);
