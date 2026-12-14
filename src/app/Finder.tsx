import { Usd } from "../Logo";
import { PublicKey, Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { useEffect, useId, useRef, useState } from "react";
import { api, type CoinInfo, type Station } from "../api";
import { BASE_RPC } from "../chain/longwave";
import { land, rpc } from "../chain/send";
import { compact, short } from "../format";
import { useAccount, walletError } from "../kit/wallet";

/** Find a coin, then open a feed for it. */
export function Finder({ stations, onOpen, onTune }: { stations: Station[]; onOpen: (s: Station) => void; onTune: (mint: string) => void }) {
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [hits, setHits] = useState<CoinInfo[] | null>(null);
  const [trending, setTrending] = useState<CoinInfo[]>([]);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<CoinInfo | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => void api<CoinInfo[]>("/trending").then(setTrending, () => {}), []);
  useEffect(() => {
    setError("");
    setHits(null);
    if (q.trim().length < 2) return;
    let off = false;
    const t = setTimeout(
      () =>
        api<CoinInfo[]>(`/search?q=${encodeURIComponent(q.trim())}`).then(
          (r) => off || setHits(r),
          (e: Error) => off || (setHits([]), setError(e.message)),
        ),
      260,
    );
    return () => ((off = true), clearTimeout(t));
  }, [q]);
  useEffect(() => {
    const f = (e: PointerEvent) => box.current?.contains(e.target as Node) || setFocus(false);
    addEventListener("pointerdown", f);
    return () => removeEventListener("pointerdown", f);
  }, []);
  const known = new Set(stations.map((s) => s.mint));
  const searching = q.trim().length >= 2 && !hits;
  const list = searching ? [] : (hits ?? trending.filter((c) => !known.has(c.mint)).slice(0, 6));
  const choose = (c: CoinInfo) => {
    setFocus(false);
    setQ("");
    if (known.has(c.mint)) onTune(c.mint);
    else setPicked(c);
  };
  return (
    <div className="finder" ref={box}>
      <label className="sr" htmlFor={id}>Find a coin</label>
      <input id={id} type="search" autoComplete="off" spellCheck={false} placeholder="Paste a coin’s address, or search by name" value={q} onFocus={() => setFocus(true)} onChange={(e) => (setQ(e.target.value), setFocus(true))} onKeyDown={(e) => {
        if (e.key === "Enter" && list[0] && hits) choose(list[0]);
        if (e.key === "Escape") (setFocus(false), e.currentTarget.blur());
      }} />
      {focus && (
        <div className="finder-list">
          <p>{searching ? "Searching CoinGecko" : hits ? (error || (hits.length ? "Deepest pools first" : "CoinGecko doesn’t know that one on Solana.")) : "Trending on Solana this hour"}</p>
          <ul>
            {list.map((c) => (
              <li key={c.mint}>
                <button onClick={() => choose(c)}>
                  <Coin src={c.image} symbol={c.symbol} />
                  <span><b>{c.symbol}</b> {c.name}</span>
                  <span className="num"><Usd n={c.priceUsd} /></span>
                  <em>{known.has(c.mint) ? "On air" : `${compact(c.reserveUsd)} in pools`}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picked && <OpenFeed coin={picked} onClose={() => setPicked(null)} onOpen={(s) => (setPicked(null), onOpen(s))} />}
    </div>
  );
}

export function Coin({ src, symbol, size = 28 }: { src: string | null; symbol: string; size?: number }) {
  const [bad, setBad] = useState(false);
  return src && !bad ? <img className="coin" src={src} alt="" width={size} height={size} loading="lazy" onError={() => setBad(true)} /> : <span className="coin" style={{ width: size, height: size }} aria-hidden="true">{symbol.slice(0, 1).toUpperCase()}</span>;
}

type Stage = "idle" | "opening" | "signing" | "landing" | "joining";
const SAY: Record<Stage, string> = {
  idle: "", opening: "Creating the feed on Solana and moving it into the rollup", signing: "Approve it in your wallet", landing: "Waiting for Solana", joining: "Moving into the rollup",
};
export function OpenFeed({ coin, onClose, onOpen }: { coin: CoinInfo; onClose: () => void; onOpen: (s: Station) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const account = useAccount();
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState("");
  const [funds, setFunds] = useState<number | null>(null);
  useEffect(() => void ref.current?.showModal(), []);
  useEffect(() => {
    setFunds(null);
    if (account) void rpc<{ value: number }>(BASE_RPC, "getBalance", [account.publicKey.toBase58()]).then((r) => setFunds(r.value / 1e9), () => {});
  }, [account]);
  const busy = stage !== "idle";
  const run = (f: () => Promise<Station>) => async () => {
    setError("");
    try {
      onOpen(await f());
    } catch (e) {
      setError(walletError(e));
      setStage("idle");
    }
  };
  const free = run(async () => {
    setStage("opening");
    return { ...(await api<Station>("/feeds", { mint: coin.mint })), publishing: true };
  });
  const paid = run(async () => {
    setStage("signing");
    const { tx } = await api<{ tx: string }>("/feeds/prepare", { mint: coin.mint, opener: account!.publicKey.toBase58() });
    const signed = await account!.sign(Transaction.from(Buffer.from(tx, "base64")));
    setStage("landing");
    const r = await land(BASE_RPC, signed.serialize());
    if (r.err) throw new Error("Solana refused the transaction. Check that your wallet has devnet SOL.");
    setStage("joining");
    return { ...(await api<Station>("/feeds/confirm", { mint: coin.mint, sig: r.sig })), publishing: true };
  });
  new PublicKey(coin.mint);
  const poor = funds !== null && funds < 0.0085;
  return (
    <dialog ref={ref} className="wallet openfeed" aria-labelledby="open-title" onCancel={(e) => busy && e.preventDefault()} onClose={onClose}>
      <div className="wallet-in">
        <header>
          <h2 id="open-title">Open a feed for {coin.symbol}</h2>
          <button className="x" aria-label="Close" disabled={busy} onClick={() => ref.current?.close()}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="openfeed-coin">
          <Coin src={coin.image} symbol={coin.symbol} size={44} />
          <div><b>{coin.name}</b><span className="num">{short(coin.mint, 6)}</span></div>
          <div className="num"><Usd n={coin.priceUsd} /><span>{compact(coin.reserveUsd)} in pools</span></div>
        </div>
        {busy ? <p className="working" role="status"><i aria-hidden="true" />{SAY[stage]}</p> : (
          <div className="ways">
            <button className="btn main" onClick={free}>Open it for free</button>
            <p>We pay the deposit. It updates while someone is watching.</p>
            <button className="btn plain" onClick={paid} disabled={!account || poor}>{account ? "Open it from my wallet" : "Connect a wallet to own it"}</button>
            <p>{poor ? `This wallet has ${funds!.toFixed(4)} devnet SOL. It needs about 0.008.` : "About 0.008 devnet SOL. It stays on for a day, and you get most of it back when you close it."}{poor && <> <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">Get some</a></>}</p>
          </div>
        )}
        {error && <p className="wallet-error" role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
