import { useEffect, useRef, useState } from "react";
import { api, type Coverage, type Station, type Status } from "../api";
import { ago } from "../format";
import { to } from "../kit/router";
import { receiver, useFeed, useNow } from "../live";
import { Attribution, Logo, Usd } from "../Logo";
import { ACTS, mountField, span, type FieldHandle, type Ridge } from "./field";
import "./landing.css";

/** Counted on MagicBlock's three mainnet regions on 14 December 2026. */
const ORACLE_FEEDS = 124;
const STOPS = [
  { u: 0.22, name: "CoinGecko", text: "hears the trade" },
  { u: 0.405, name: "Longwave", text: "signs the price" },
  { u: 0.595, name: "The rollup", text: "keeps the latest" },
  { u: 0.78, name: "Your program", text: "reads it" },
];

/** Stand-in shapes so the page still draws if the API is away. They carry no names. */
const blank = (): Ridge[] =>
  Array.from({ length: 80 }, (_, r) => {
    let v = 500;
    return { symbol: "", live: r % 5 === 0, p: Array.from({ length: 96 }, (_, i) => (v = Math.max(0, Math.min(1000, v + Math.sin(i * (r + 3) * 1.37) * 90)))) };
  });

export default function Landing() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const caps = useRef<(HTMLElement | null)[]>([]);
  const stops = useRef<(HTMLLIElement | null)[]>([]);
  const gate = useRef<HTMLDivElement>(null);
  const field = useRef<FieldHandle | null>(null);
  const [focus, setFocus] = useState("");
  const [stations, setStations] = useState<Station[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [cover, setCover] = useState<{ live: number; total: number } | null>(null);

  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const order = Object.values(ACTS);
    const frame = (p: number) => {
      order.forEach(([a, b], i) => {
        const el = caps.current[i];
        if (!el) return;
        const inn = i === 0 ? 1 : span(p, a - 0.025, a + 0.01);
        const out = i === order.length - 1 ? 0 : span(p, b - 0.005, b + 0.025);
        const o = inn * (1 - out);
        el.style.opacity = o.toFixed(3);
        el.style.transform = `translateY(${((1 - inn) * 26 - out * 26).toFixed(1)}px)`;
        el.style.visibility = o < 0.01 ? "hidden" : "visible";
        el.inert = o < 0.5;
      });
      const flow = span(p, 0.545, 0.575) * (1 - span(p, 0.7, 0.725));
      STOPS.forEach((s, i) => {
        const el = stops.current[i];
        if (!el) return;
        const on = span(p, 0.55 + i * 0.022, 0.575 + i * 0.022) * flow;
        el.style.opacity = on.toFixed(3);
        if (on > 0.01) {
          const at = field.current!.spot(s.u);
          el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        }
      });
      if (gate.current) {
        const g = span(p, 0.8, 0.83) * (1 - span(p, 0.885, 0.9));
        gate.current.style.opacity = g.toFixed(3);
        if (g > 0.01) {
          const at = field.current!.spot(0.665);
          gate.current.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        }
      }
      document.documentElement.classList.toggle("dawn", p > 0.945);
    };
    const f = (field.current = mountField(canvas.current!, calm, frame));
    const scroll = () => {
      const r = track.current!.getBoundingClientRect();
      f.set(Math.min(1, Math.max(0, -r.top / (r.height - innerHeight))));
    };
    scroll();
    addEventListener("scroll", scroll, { passive: true });
    return () => {
      removeEventListener("scroll", scroll);
      document.documentElement.classList.remove("dawn");
      f.dispose();
    };
  }, []);

  useEffect(() => {
    const draw = (rows: Ridge[]) => setFocus(field.current?.load(rows) ?? "");
    api<Ridge[]>("/ridges").then(draw, () => draw(blank()));
    api<Station[]>("/feeds").then(setStations, () => {});
    api<Coverage>("/coverage").then((c) => setCover({ live: c.rows.filter((r) => r.cover === "live").length, total: c.rows.length }), () => {});
    const t = setTimeout(() => api<Status>("/status").then(setStatus, () => {}), 6_000);
    return () => clearTimeout(t);
  }, []);

  const coin = focus;
  const cap = (i: number) => (el: HTMLElement | null) => void (caps.current[i] = el);
  return (
    <div className="land">
      <div ref={track} className="track">
        <div className="stage">
      <header className="land-bar">
        <a {...to("/")} aria-label="Longwave home"><Logo /></a>
        <nav>
          <a {...to("/app/coverage")}>Coverage</a>
          <a {...to("/docs")}>Docs</a>
          <a {...to("/app")} className="btn plain">Open the receiver</a>
        </nav>
      </header>
          <canvas ref={canvas} aria-label="A field of lines, one for each busy Solana coin, drawn from its last seven days" role="img" />
          <section ref={cap(0)} className="cap hero">
            <h1>Live prices for the coins rollups can’t see.</h1>
            <p>Paste any Solana coin. Its CoinGecko price goes live inside MagicBlock, where programs can read it.</p>
            <div className="acts">
              <a {...to("/app")} className="btn main">Open the receiver</a>
              <OnAir station={stations.find((s) => s.symbol.toUpperCase() === focus) ?? stations.find((s) => s.publishing) ?? stations[0]} />
            </div>
          </section>
          <section ref={cap(1)} className="cap right">
            <h2>Amber lines have a price. The rest are static.</h2>
            <p>MagicBlock runs Solana programs at high speed, and its oracle carries {ORACLE_FEEDS} crypto prices. {cover ? `We checked the ${cover.total} busiest coins on Solana. Only ${cover.live} are covered.` : "Most coins on Solana aren’t among them."}</p>
          </section>
          <section ref={cap(2)} className="cap">
            <h2>MagicBlock has no {coin} price. Paste its address and the static clears.</h2>
            <p>CoinGecko already prices it, second by second. Longwave opens a feed for it and starts sending.</p>
          </section>
          <section ref={cap(3)} className="cap">
            <h2>A trade on Solana becomes a price your program can read.</h2>
            <p>{status?.medianSendMs ? `Right now the rollup accepts an update from us in about ${status.medianSendMs} milliseconds. ` : ""}Sending one inside the rollup carries no transaction fee.</p>
          </section>
          <section ref={cap(4)} className="cap">
            <h2>One wild price shouldn’t move your program.</h2>
            <p>Every feed keeps its own one-minute average, drawn here as the thin line. When the price jumps away from it, the guard fails the whole transaction.</p>
          </section>
          <section ref={cap(5)} className="cap dawn-cap">
            <h2>Now tune in.</h2>
            <p>It runs on devnet. You can open a feed for free, no wallet needed.</p>
            <div className="acts">
              <a {...to("/app")} className="btn main">Open the receiver</a>
              <a {...to("/docs")} className="btn plain">Read the docs</a>
            </div>
          </section>
          <ol className="stops" aria-hidden="true">
            {STOPS.map((s, i) => (
              <li key={s.name} ref={(el) => void (stops.current[i] = el)}>
                <i />
                <b>{s.name}</b>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
          <div ref={gate} className="gate" aria-hidden="true"><i /><b>Refused</b><span>Too far from the average</span></div>
        </div>
      </div>
      <Below />
    </div>
  );
}

/** Proof in the hero: one real feed, read from the rollup by this page. */
function OnAir({ station }: { station?: Station }) {
  const live = useFeed(station?.address ?? null, station?.mint ?? null);
  const now = useNow(200);
  if (!station || !live?.feed.updates) return <a {...to("/docs")} className="btn plain">Read the docs</a>;
  return (
    <a {...to(`/app/${station.mint}`)} className="onair">
      <i aria-hidden="true" />
      <span>{station.symbol.toUpperCase()}</span>
      <b className="num"><Usd n={live.feed.price} /></b>
      <span>read from the rollup {ago(now + receiver.skew - live.feed.postedMs)} ago</span>
    </a>
  );
}

function Below() {
  return (
    <main className="below">
      <section className="use">
        <div>
          <h2>Two lines in your transaction.</h2>
          <p>Put the guard in front of your own instruction. If the price is stale, jumpy, thin or far from its average, your instruction never runs.</p>
          <p>You set the limits. Nothing to deploy, and no account with us.</p>
          <a {...to("/docs/use-a-feed")} className="btn plain">Use a feed</a>
        </div>
        <pre tabIndex={0}><code>{`import { feedAddress, guardIx } from "./longwave";

const feed = feedAddress(mint);

tx.add(
  guardIx(feed, {
    maxAgeS: 30,         // no older than 30 seconds
    maxGapBps: 300,      // within 3% of its average
    minReserveUsd: 50_000,
  }),
  yourInstruction,
);`}</code></pre>
      </section>
      <section className="facts">
        <h2>What it is today, and what it isn’t</h2>
        <dl>
          <div><dt>Runs on devnet</dt><dd>Prices are real mainnet prices. The program and the feeds live on devnet and on MagicBlock’s devnet rollup.</dd></div>
          <div><dt>One source, one signer</dt><dd>You are trusting CoinGecko’s number and our key. It is not a network of independent reporters. Anyone can run their own publisher.</dd></div>
          <div><dt>Nothing is kept</dt><dd>Each price overwrites the last inside the rollup. None is written to Solana: a feed is wiped before it goes back.</dd></div>
          <div><dt>Sleeps when alone</dt><dd>Free feeds update while someone is watching. Open one with your wallet and it stays on for a day.</dd></div>
        </dl>
      </section>
      <footer className="foot">
        <Logo />
        <nav>
          <a {...to("/app")}>Receiver</a>
          <a {...to("/app/coverage")}>Coverage</a>
          <a {...to("/docs")}>Docs</a>
        </nav>
        <Attribution />
      </footer>
    </main>
  );
}
