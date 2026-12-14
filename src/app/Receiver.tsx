import { Usd } from "../Logo";
import { PublicKey } from "@solana/web3.js";
import { useEffect, useMemo, useState } from "react";
import { api, type Station } from "../api";
import { BASE_RPC, closeFeedIx, PUBLISHER, retireFeedIx, ROLLUP } from "../chain/longwave";
import { build, getAccount, land } from "../chain/send";
import { ago, compact, pct, short } from "../format";
import { navigate } from "../kit/router";
import { useAccount, walletError } from "../kit/wallet";
import { receiver, useFeed, useNow } from "../live";
import { Dial } from "./Dial";
import { Coin, Finder } from "./Finder";
import { explorer, Guard } from "./Guard";
import { Scope } from "./Scope";

export function Receiver({ mint }: { mint: string | null }) {
  const [list, setList] = useState<Station[] | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Station[]>("/feeds").then((s) => (setList(s), setError("")), (e: Error) => setError(e.message));
  useEffect(() => {
    void load();
    const t = setInterval(load, 45_000);
    return () => clearInterval(t);
  }, []);
  const stations = useMemo(() => [...(list ?? [])].sort((a, b) => a.symbol.localeCompare(b.symbol, "en", { sensitivity: "base" })), [list]);
  const station = stations.find((s) => s.mint === mint) ?? (mint ? null : (stations.find((s) => s.symbol.toUpperCase() === "PUMP") ?? stations[0])) ?? null;
  const live = useFeed(station?.address ?? null, station?.mint ?? null);
  const tune = (m: string) => navigate(`/app/${m}`, { keepScroll: true });
  const opened = (s: Station) => {
    setList((l) => [s, ...(l ?? []).filter((x) => x.mint !== s.mint)]);
    tune(s.mint);
  };
  return (
    <main className="receiver">
      <h1 className="sr">Receiver</h1>
      <div className="top">
        <Finder stations={stations} onOpen={opened} onTune={tune} />
        <p>{list ? `${list.length} feed${list.length === 1 ? "" : "s"} on the dial` : "Loading feeds"}</p>
      </div>
      {error && <p className="notice" role="alert">{error} <button onClick={load}>Try again</button></p>}
      <Dial stations={stations} at={station?.mint ?? null} onTune={tune} />
      {station ? <Panel key={station.mint} station={station} live={live} onGone={() => (setList((l) => l!.filter((x) => x.mint !== station.mint)), navigate("/app", { keepScroll: true }))} /> : mint && list ? <Missing mint={mint} onOpen={opened} /> : <div className="panel" aria-busy="true" />}
      {stations.length > 0 && <Table stations={stations} at={station?.mint ?? null} onTune={(m) => (tune(m), scrollTo({ top: 0, behavior: "smooth" }))} />}
    </main>
  );
}

function Panel({ station: s, live, onGone }: { station: Station; live: ReturnType<typeof useFeed>; onGone: () => void }) {
  const now = useNow(200);
  const f = live?.feed.updates ? live.feed : null;
  const clock = now + receiver.skew;
  const gap = f ? (f.price / f.avg1m - 1) * 10_000 : 0;
  return (
    <div className="panel">
      <section className="set" aria-label={`${s.symbol} feed`}>
        <header>
          <Coin src={s.image} symbol={s.symbol} size={40} />
          <div><h2>{s.name}</h2><span className="num">{s.symbol} {short(s.mint)}</span></div>
          <p className="price num" aria-live="off">{f ? <Usd n={f.price} /> : "–"}</p>
        </header>
        <Scope live={live} label={`${s.name} price`} />
        <dl className="read">
          <div><dt>Last change</dt><dd className="num">{f ? ago(clock - f.sourceMs) : "–"}<span>ago</span></dd></div>
          <div><dt>From its average</dt><dd className="num">{f ? `${gap >= 0 ? "+" : "−"}${pct(Math.abs(gap))}` : "–"}</dd></div>
          <div><dt>Typical move a minute</dt><dd className="num">{f ? pct(f.jitterBps) : "–"}</dd></div>
          <div><dt>In its pools</dt><dd className="num">{f ? compact(f.reserveUsd) : "–"}</dd></div>
          <div><dt>Updates</dt><dd className="num">{f ? f.updates.toLocaleString("en-US") : "–"}</dd></div>
        </dl>
      </section>
      <Guard station={s} feed={f} />
      <Wiring station={s} onGone={onGone} />
    </div>
  );
}

function Wiring({ station: s, onGone }: { station: Station; onGone: () => void }) {
  const account = useAccount();
  const [copied, setCopied] = useState("");
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = account?.publicKey.toBase58() === s.opener;
  const copy = (what: string, text: string) => void navigator.clipboard.writeText(text).then(() => (setCopied(what), setTimeout(() => setCopied(""), 1400)));
  const code = `import { feedAddress, guardIx } from "./longwave";

const feed = feedAddress(new PublicKey("${s.mint}"));
// ${s.address}

tx.add(guardIx(feed, { maxAgeS: 60, maxGapBps: 300 }), yourInstruction);`;

  async function close() {
    if (!account) return;
    setBusy(true);
    try {
      const mint = new PublicKey(s.mint);
      const me = account.publicKey;
      setState("Wiping the price and leaving the rollup. Approve it in your wallet.");
      const out = await account.sign(await build(ROLLUP.http, [retireFeedIx(mint, PUBLISHER, me)], me));
      const r = await land(ROLLUP.http, out.serialize());
      if (r.err) throw new Error("The rollup refused to release the feed.");
      setState("Waiting for the feed to arrive on Solana.");
      for (let i = 0; i < 60; i++) {
        const a = await getAccount(BASE_RPC, new PublicKey(s.address));
        if (a && a.owner !== "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh") break;
        await new Promise((ok) => setTimeout(ok, 1_500));
      }
      setState("Closing it and returning your deposit. Approve it in your wallet.");
      const end = await account.sign(await build(BASE_RPC, [closeFeedIx(mint, PUBLISHER, me)], me));
      const c = await land(BASE_RPC, end.serialize());
      if (c.err) throw new Error("Solana refused to close the feed. Try again in a minute.");
      await api("/feeds/closed", { mint: s.mint }).catch(() => {});
      onGone();
    } catch (e) {
      setState(walletError(e));
    }
    setBusy(false);
  }
  return (
    <section className="wiring" aria-labelledby="wire-title">
      <h2 id="wire-title">Read it from your program</h2>
      <div className="wire-grid">
        <figure className="code"><button type="button" onClick={() => copy("code", code)}>{copied === "code" ? "Copied" : "Copy"}</button><pre tabIndex={0}><code>{code}</code></pre></figure>
        <dl>
          <div><dt>Feed</dt><dd><button className="num" title="Copy" onClick={() => copy("feed", s.address)}>{copied === "feed" ? "Copied" : short(s.address, 8)}</button></dd></div>
          <div><dt>Rollup</dt><dd className="num">{new URL(ROLLUP.http).host}</dd></div>
          <div><dt>Opened</dt><dd>{ago(Date.now() - s.openedAt)} ago by {s.opener === PUBLISHER.toBase58() ? "Longwave" : mine ? "you" : <span className="num">{short(s.opener)}</span>}{s.openTx && <> (<a href={explorer(s.openTx)} target="_blank" rel="noreferrer">transaction</a>)</>}</dd></div>
          <div><dt>Stays on</dt><dd>{s.pinnedUntil > Date.now() ? `for ${ago(s.pinnedUntil - Date.now())} more, and while watched` : "while someone is watching"}</dd></div>
        </dl>
      </div>
      {mine && (
        <p className="closing">
          <button className="btn plain" onClick={close} disabled={busy}>Close my feed</button>
          <span role="status">{state || "Two approvals: one in the rollup, one on Solana. Most of your deposit comes back."}</span>
        </p>
      )}
    </section>
  );
}

function Missing({ mint, onOpen }: { mint: string; onOpen: (s: Station) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  let valid = true;
  try {
    new PublicKey(mint);
  } catch {
    valid = false;
  }
  return (
    <div className="missing">
      <h2>{valid ? "Nobody has opened a feed for this coin yet." : "That isn’t a coin address."}</h2>
      {valid && (
        <button className="btn main" disabled={busy} onClick={async () => {
          setBusy(true);
          setError("");
          try {
            onOpen({ ...(await api<Station>("/feeds", { mint })), publishing: true });
          } catch (e) {
            setError((e as Error).message);
          }
          setBusy(false);
        }}>{busy ? "Opening" : "Open it for free"}</button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Table({ stations, at, onTune }: { stations: Station[]; at: string | null; onTune: (m: string) => void }) {
  return (
    <section className="stations" aria-labelledby="st">
      <h2 id="st">All feeds</h2>
      <div className="rows" role="table" aria-label="All feeds">
        <div role="row" className="head"><span role="columnheader">Coin</span><span role="columnheader">Price</span><span role="columnheader">Last change</span><span role="columnheader">Move a minute</span><span role="columnheader">In pools</span></div>
        {stations.map((s) => <Line key={s.mint} s={s} on={s.mint === at} onTune={onTune} />)}
      </div>
    </section>
  );
}
function Line({ s, on, onTune }: { s: Station; on: boolean; onTune: (m: string) => void }) {
  const live = useFeed(s.address, s.mint);
  const now = useNow(1000);
  const f = live?.feed.updates ? live.feed : null;
  return (
    <div role="row" data-on={on || undefined} onClick={() => onTune(s.mint)}>
      <span role="cell"><Coin src={s.image} symbol={s.symbol} size={26} /><button onClick={(e) => (e.stopPropagation(), onTune(s.mint))}><b>{s.symbol}</b></button><em>{s.name}</em></span>
      <span role="cell" className="num">{f ? <Usd n={f.price} /> : "–"}</span>
      <span role="cell" className="num">{f ? `${ago(now + receiver.skew - f.sourceMs)}` : "–"}</span>
      <span role="cell" className="num">{f ? pct(f.jitterBps) : "–"}</span>
      <span role="cell" className="num">{f ? compact(f.reserveUsd) : "–"}</span>
    </div>
  );
}
