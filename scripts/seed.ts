/** Puts some coins on the dial, paid by the publisher. Usage: pnpm seed <mint> [<mint>…] */
import { readFileSync } from "node:fs";
import { Keypair, Transaction } from "@solana/web3.js";
import { BASE_RPC } from "../src/chain/longwave";
import { land } from "../src/chain/send";

const api = process.env.LONGWAVE_API ?? "https://longwave.anshv784.workers.dev/api";
const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.PUBLISHER_KEYPAIR ?? "keys/publisher.json", "utf8"))));
const post = async (path: string, body: object) => {
  const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
};
for (const mint of process.argv.slice(2)) {
  try {
    const { tx } = await post("/feeds/prepare", { mint, opener: key.publicKey.toBase58() });
    const signed = Transaction.from(Buffer.from(tx, "base64"));
    const r = await land(BASE_RPC, signed.serialize());
    if (r.err) throw new Error(JSON.stringify(r.err));
    const s = await post("/feeds/confirm", { mint, sig: r.sig });
    console.log(s.symbol, s.address);
  } catch (e) {
    console.log(mint, "failed:", (e as Error).message);
  }
}
