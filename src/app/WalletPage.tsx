import { Usd } from "../Logo";
import { useEffect, useState } from "react";
import { api, type Coverage, type Station } from "../api";
import { compact } from "../format";
import { to } from "../kit/router";
import { askToConnect, useAccount } from "../kit/wallet";
import { Coin } from "./Finder";
import { OpenFromRow } from "./Coverage";

interface Holding {
  address: string;
  name: string;
  symbol: string;
  balance: string;
  price_usd: string | null;
  value_usd: string | null;
  total_reserve_in_usd: string | null;
}
interface Balances {
  data: { attributes: { total_value_usd: string; balances?: Holding[] } };
}
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function WalletPage() {
  const account = useAccount();
  const [typed, setTyped] = useState("");
  const mine = account && !account.practice ? account.publicKey.toBase58() : "";
  const address = BASE58.test(typed.trim()) ? typed.trim() : typed ? "" : mine;
  const [got, setGot] = useState<{ address: string; holdings: Holding[]; error?: string } | null>(null);
  const [covered, setCovered] = useState<Map<string, string>>(new Map());
  const [ours, setOurs] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Holding | null>(null);
  useEffect(() => {
    api<Coverage>("/coverage").then((c) => setCovered(new Map(c.rows.filter((r) => r.mint && r.cover === "live").map((r) => [r.mint!, r.symbol]))), () => {});
    api<Station[]>("/feeds").then((s) => setOurs(new Set(s.map((x) => x.mint))), () => {});
  }, []);
  useEffect(() => {
    if (!address) return setGot(null);
    let off = false;
    api<Balances | null>(`/wallet/${address}`).then(
      (r) => off || setGot({ address, holdings: (r?.data?.attributes.balances ?? []).filter((b) => Number(b.value_usd) >= 0.5).sort((a, b) => Number(b.value_usd) - Number(a.value_usd)).slice(0, 40) }),
      (e: { message: string; status: number }) => off || setGot({ address, holdings: [], error: e.status === 500 ? undefined : e.message }),
    );
    return () => void (off = true);
  }, [address]);
  const holdings = got?.address === address ? got.holdings : null;
  const state = (h: Holding) => (covered.has(h.address) ? "live" : ours.has(h.address) ? "ours" : "none");
  const blind = (holdings ?? []).filter((h) => state(h) === "none");
  const loading = !!address && got?.address !== address;
  return (
    <main className="coverage yours">
      <header>
        <h1>{holdings?.length ? (blind.length ? `${blind.length} of these ${holdings.length} coins can’t be priced in a rollup yet.` : "Every coin here has a price in a rollup.") : "See which of your coins a rollup can price."}</h1>
        <p>CoinGecko reads the wallet’s mainnet balances. Nothing is signed and nothing moves.</p>
      </header>
      <div className="ask">
        <input type="search" spellCheck={false} aria-label="Wallet address" placeholder={mine || "Paste any Solana wallet address"} value={typed} onChange={(e) => setTyped(e.target.value)} />
        {!mine && <><span>or</span><button className="btn plain" onClick={() => askToConnect()}>Connect wallet</button></>}
      </div>
      {typed && !address && <p className="empty">That isn’t a full wallet address yet.</p>}
      {loading && <p className="empty">Reading the wallet</p>}
      {got?.error && <p className="notice" role="alert">{got.error}</p>}
      {holdings && !holdings.length && !got?.error && <p className="empty">CoinGecko sees no coins worth more than $0.50 in this wallet.</p>}
      {!!holdings?.length && (
        <div className="rows cov" role="table" aria-label="Holdings">
          <div role="row" className="head"><span role="columnheader">Coin</span><span role="columnheader">Value</span><span role="columnheader">Price</span><span role="columnheader">In a rollup</span><span role="columnheader" /></div>
          {holdings.map((h) => {
            const s = state(h);
            return (
              <div role="row" key={h.address}>
                <span role="cell"><Coin src={null} symbol={h.symbol} size={26} /><b>{h.symbol}</b><em>{h.name}</em></span>
                <span role="cell" className="num">{compact(Number(h.value_usd))}</span>
                <span role="cell" className="num"><Usd n={Number(h.price_usd)} /></span>
                <span role="cell">{{ live: "MagicBlock", ours: "On Longwave", none: "No feed" }[s]}</span>
                <span role="cell">{s === "ours" ? <a {...to(`/app/${h.address}`)}>Tune in</a> : s === "none" ? <button onClick={() => setOpen(h)}>Open a feed</button> : ""}</span>
              </div>
            );
          })}
        </div>
      )}
      {open && <OpenFromRow row={{ mint: open.address, symbol: open.symbol }} onClose={() => setOpen(null)} />}
    </main>
  );
}
