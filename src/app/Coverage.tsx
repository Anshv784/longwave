import { useEffect, useMemo, useState } from "react";
import { api, type Cover, type Coverage, type Row, type Station } from "../api";
import { ago, compact } from "../format";
import { navigate, to } from "../kit/router";
import { Coin, OpenFeed } from "./Finder";

type Show = "missing" | "covered" | "all";
const WORDS: Record<Cover, string> = { live: "MagicBlock", stale: "MagicBlock, but out of date", "other-coin": "Same ticker, different coin", none: "No feed" };

export function CoveragePage() {
  const [data, setData] = useState<Coverage | null>(null);
  const [feeds, setFeeds] = useState<Map<string, Station>>(new Map());
  const [error, setError] = useState("");
  const [show, setShow] = useState<Show>("missing");
  const [q, setQ] = useState("");
  const [count, setCount] = useState(40);
  const [open, setOpen] = useState<Row | null>(null);
  const [peek, setPeek] = useState<Row | null>(null);
  useEffect(() => {
    api<Coverage>("/coverage").then(setData, (e: Error) => setError(e.message));
    api<Station[]>("/feeds").then((s) => setFeeds(new Map(s.map((x) => [x.mint, x]))), () => {});
  }, []);
  const rows = data?.rows ?? [];
  const isOurs = (r: Row) => !!r.mint && feeds.has(r.mint);
  const live = rows.filter((r) => r.cover === "live");
  const ours = rows.filter((r) => r.cover !== "live" && isOurs(r));
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (show === "all" || (show === "covered") === (r.cover === "live")) && (!s || r.symbol.toLowerCase().includes(s) || r.name.toLowerCase().includes(s) || r.mint === q.trim()));
  }, [rows, show, q]);
  const focus = peek ?? rows[0];
  return (
    <main className="coverage">
      <header>
        <h1>{data ? <>{live.length} of the {rows.length} busiest Solana coins have a price in MagicBlock.</> : error ? "The coverage check didn’t load." : "Checking every coin against MagicBlock’s oracle."}</h1>
        <p>{error || "Each square is a coin, busiest first. We read MagicBlock’s mainnet oracle and compare every price with CoinGecko’s, so a matching ticker isn’t enough."}</p>
      </header>
      {data && (
        <>
          <div className="mosaic" role="img" aria-label={`${live.length} covered, ${rows.length - live.length} not covered`} onPointerLeave={() => setPeek(null)}>
            {rows.map((r) => (
              <i key={r.id} data-c={r.cover === "live" ? "live" : isOurs(r) ? "ours" : undefined} data-on={focus === r || undefined} onPointerEnter={() => setPeek(r)} onClick={() => r.mint && (isOurs(r) ? navigate(`/app/${r.mint}`) : r.cover !== "live" && setOpen(r))} />
            ))}
          </div>
          <div className="legend">
            <p className="peek"><Coin src={focus.image} symbol={focus.symbol} size={24} /><b>{focus.symbol}</b><span>{focus.name}</span><span>{compact(focus.volume24h)} traded today</span><span>{isOurs(focus) && focus.cover !== "live" ? "On Longwave" : WORDS[focus.cover]}</span></p>
            <p className="keys"><span><i data-c="live" />In MagicBlock’s oracle ({live.length})</span><span><i data-c="ours" />On Longwave ({ours.length})</span><span><i />No feed ({rows.length - live.length - ours.length})</span></p>
          </div>
          <div className="filter">
            <div role="radiogroup" aria-label="Show">
              {(["missing", "covered", "all"] as const).map((s) => (
                <button key={s} role="radio" aria-checked={show === s} onClick={() => (setShow(s), setCount(40))}>{{ missing: "Missing", covered: "Covered", all: "All" }[s]}</button>
              ))}
            </div>
            <input type="search" aria-label="Filter coins" placeholder="Filter by name or address" value={q} onChange={(e) => setQ(e.target.value)} />
            <span>Checked {ago(Date.now() - data.at)} ago</span>
          </div>
          <div className="rows cov" role="table" aria-label="Coins">
            <div role="row" className="head"><span role="columnheader">Coin</span><span role="columnheader">Traded in 24h</span><span role="columnheader">Market cap</span><span role="columnheader">In a rollup</span><span role="columnheader" /></div>
            {list.slice(0, count).map((r) => (
              <div role="row" key={r.id}>
                <span role="cell"><Coin src={r.image} symbol={r.symbol} size={26} /><b>{r.symbol}</b><em>{r.name}</em></span>
                <span role="cell" className="num">{compact(r.volume24h)}</span>
                <span role="cell" className="num">{r.marketCap ? compact(r.marketCap) : "–"}</span>
                <span role="cell">{r.cover !== "live" && isOurs(r) ? "On Longwave" : WORDS[r.cover]}</span>
                <span role="cell">{!r.mint || r.cover === "live" ? "" : isOurs(r) ? <a {...to(`/app/${r.mint}`)}>Tune in</a> : <button onClick={() => setOpen(r)}>Open a feed</button>}</span>
              </div>
            ))}
          </div>
          {!list.length && <p className="empty">No coin matches that.</p>}
          {list.length > count && <button className="btn plain more" onClick={() => setCount(count + 60)}>Show more</button>}
        </>
      )}
      {open?.mint && <OpenFromRow row={open} onClose={() => setOpen(null)} />}
    </main>
  );
}

/** The table has daily figures. The dialog wants the live ones. */
export function OpenFromRow({ row, onClose }: { row: { mint: string | null; symbol: string }; onClose: () => void }) {
  const [coin, setCoin] = useState<import("../api").CoinInfo | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<import("../api").CoinInfo[]>(`/search?q=${row.mint}`).then((r) => (r[0] ? setCoin(r[0]) : setError(`CoinGecko has no pool for ${row.symbol} on Solana, so it can’t be priced here.`)), (e: Error) => setError(e.message));
  }, [row]);
  if (error) return <p className="toast" role="alert">{error}<button onClick={onClose}>OK</button></p>;
  return coin && <OpenFeed coin={coin} onClose={onClose} onOpen={(s) => navigate(`/app/${s.mint}`)} />;
}
