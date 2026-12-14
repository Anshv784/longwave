import { useEffect } from "react";
import { short } from "../format";
import { to } from "../kit/router";
import { askToConnect, disconnect, useAccount } from "../kit/wallet";
import { WalletDialog } from "../kit/WalletDialog";
import { Attribution, Logo } from "../Logo";
import { CoveragePage } from "./Coverage";
import { Receiver } from "./Receiver";
import { WalletPage } from "./WalletPage";
import "./app.css";

export function Bar({ path }: { path: string }) {
  const account = useAccount();
  const on = (p: string, exact = false) => ((exact ? path === p : path.startsWith(p)) ? "page" : undefined);
  const receiver = path.startsWith("/app") && !/^\/app\/(coverage|wallet)/.test(path);
  return (
    <header className="bar">
      <a {...to("/")} aria-label="Longwave home"><Logo /></a>
      <nav aria-label="Main">
        <a {...to("/app")} aria-current={receiver ? "page" : undefined}>Receiver</a>
        <a {...to("/app/coverage")} aria-current={on("/app/coverage")}>Coverage</a>
        <a {...to("/app/wallet")} aria-current={on("/app/wallet")}>Your coins</a>
        <a {...to("/docs")} aria-current={on("/docs")}>Docs</a>
      </nav>
      {account ? (
        <details className="who">
          <summary>
            {account.icon ? <img src={account.icon} alt="" width="20" height="20" /> : <span className="practice-icon" aria-hidden="true" />}
            <span className="num">{short(account.publicKey.toBase58())}</span>
          </summary>
          <div>
            <p>{account.name}{account.practice && ". The key lives in this browser, so use it for testing only."}</p>
            <button onClick={() => void navigator.clipboard.writeText(account.publicKey.toBase58())}>Copy address</button>
            <button onClick={() => askToConnect()}>Switch wallet</button>
            <button onClick={() => void disconnect()}>Disconnect</button>
          </div>
        </details>
      ) : (
        <button className="btn plain connect" onClick={() => askToConnect()}>Connect wallet</button>
      )}
    </header>
  );
}
export const Foot = () => (
  <footer className="app-foot">
    <span>Solana devnet. Prices are from mainnet.</span>
    <Attribution />
  </footer>
);

export default function App({ path }: { path: string }) {
  useEffect(() => {
    const close = (e: PointerEvent) => document.querySelectorAll<HTMLDetailsElement>("details.who[open]").forEach((d) => d.contains(e.target as Node) || (d.open = false));
    addEventListener("pointerdown", close);
    return () => removeEventListener("pointerdown", close);
  }, []);
  const rest = path.replace(/^\/app\/?/, "");
  return (
    <div className="app">
      <Bar path={path} />
      {rest.startsWith("coverage") ? <CoveragePage /> : rest.startsWith("wallet") ? <WalletPage /> : <Receiver mint={rest || null} />}
      <Foot />
      <WalletDialog note="Longwave runs on devnet. Testing the guard is free. Opening a feed from your wallet takes a small devnet SOL deposit." />
    </div>
  );
}
