import { PublicKey } from "@solana/web3.js";
import { useState } from "react";
import type { Station } from "../api";
import { errorCode, GUARD_ERRORS, guardIx, ROLLUP, type Feed } from "../chain/longwave";
import { build, land } from "../chain/send";
import { pct } from "../format";
import { useAccount, usePractice, walletError } from "../kit/wallet";
import { receiver, useNow } from "../live";
import { predict } from "./rules";

export const explorer = (sig: string, rollup = false) =>
  `https://explorer.solana.com/tx/${sig}?cluster=${rollup ? `custom&customUrl=${encodeURIComponent(ROLLUP.http)}` : "devnet"}`;

const AGES = [5, 15, 30, 60, 300];
const GAPS = [0, 50, 100, 300, 1000];
const JITTERS = [0, 25, 50, 100, 300];
const RESERVES = [0, 10_000, 50_000, 250_000, 1_000_000, 10_000_000];
const money = (n: number) => (n >= 1e6 ? `$${n / 1e6}M` : `$${n / 1000}k`);

function Choice({ label, hint, options, value, show, onChange }: { label: string; hint: string; options: number[]; value: number; show: (n: number) => string; onChange: (n: number) => void }) {
  const i = options.indexOf(value);
  return (
    <label className="knob">
      <span>{label}</span>
      <output className="num">{show(value)}</output>
      <input type="range" min={0} max={options.length - 1} step={1} value={i} aria-valuetext={show(value)} onChange={(e) => onChange(options[+e.target.value])} style={{ "--at": `${(i / (options.length - 1)) * 100}%` } as React.CSSProperties} />
      <small>{hint}</small>
    </label>
  );
}

type Result = { pass: boolean; title: string; text: string; sig?: string; ms?: number };

export function Guard({ station, feed }: { station: Station; feed: Feed | null }) {
  const account = useAccount();
  const now = useNow(500);
  const [rules, set] = useState({ maxAgeS: 60, maxGapBps: 300, maxJitterBps: 0, minReserveUsd: 50_000 });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const change = (part: Partial<typeof rules>) => (set({ ...rules, ...part }), setResult(null));
  const will = feed ? predict(feed, rules, now + receiver.skew) : null;

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      const who = account ?? usePractice();
      const tx = await build(ROLLUP.http, [guardIx(new PublicKey(station.address), rules)], who.publicKey);
      const signed = await who.sign(tx);
      const r = await land(ROLLUP.http, signed.serialize(), { timeoutMs: 20_000, every: 120 });
      const code = r.err ? errorCode(r.err) : null;
      const known = code ? GUARD_ERRORS[code] : null;
      setResult(
        r.err
          ? { pass: false, title: "Refused", text: known?.text ?? JSON.stringify(r.err), sig: r.sig, ms: r.ms }
          : { pass: true, title: "Passed", text: "Your own instruction would run next, on this price.", sig: r.sig, ms: r.ms },
      );
    } catch (e) {
      setResult({ pass: false, title: "Not sent", text: walletError(e) });
    }
    setBusy(false);
  }

  return (
    <section className="guard" aria-labelledby="guard-title">
      <h2 id="guard-title">Test the guard</h2>
      <p className="lede">Choose what your program would accept, then send a real transaction to the rollup.</p>
      <div className="knobs">
        <Choice label="Oldest price" hint="since it last changed" options={AGES} value={rules.maxAgeS} show={(n) => (n < 60 ? `${n}s` : `${n / 60}m`)} onChange={(n) => change({ maxAgeS: n })} />
        <Choice label="Furthest from average" hint="one-minute average" options={GAPS} value={rules.maxGapBps} show={(n) => (n ? pct(n) : "Off")} onChange={(n) => change({ maxGapBps: n })} />
        <Choice label="Jumpiest" hint="typical move per minute" options={JITTERS} value={rules.maxJitterBps} show={(n) => (n ? pct(n) : "Off")} onChange={(n) => change({ maxJitterBps: n })} />
        <Choice label="Thinnest" hint="dollars in its pools" options={RESERVES} value={rules.minReserveUsd} show={(n) => (n ? money(n) : "Off")} onChange={(n) => change({ minReserveUsd: n })} />
      </div>
      <div className="send">
        <button className="btn main" onClick={send} disabled={busy || !feed?.updates}>{busy ? (account && !account.practice ? "Approve it in your wallet" : "Sending") : "Send it"}</button>
        {!result && feed && <p className="expect" data-bad={will ? true : undefined}>{will ? `It would be refused. ${GUARD_ERRORS[will].text}` : "It would pass right now."}</p>}
        {result && (
          <div className="verdict" data-pass={result.pass || undefined} role="status">
            <b>{result.title}</b>
            <span>{result.text}</span>
            {result.sig && <a href={explorer(result.sig, true)} target="_blank" rel="noreferrer">See the transaction{result.ms ? ` (${result.ms} ms)` : ""}</a>}
          </div>
        )}
      </div>
      {!account && <p className="fine">No wallet connected, so this uses a practice key made in your browser. It costs nothing.</p>}
    </section>
  );
}
