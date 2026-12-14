import { useEffect, useRef, useState } from "react";
import { askToConnect, connect, useAsking, usePractice, useWallets, walletError } from "./wallet";

export function WalletDialog({ note }: { note: string }) {
  const open = useAsking();
  const wallets = useWallets();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    setError(null);
    setBusy(null);
  }, [open]);
  return (
    <dialog ref={ref} className="wallet" aria-labelledby="wallet-title" onClose={() => askToConnect(false)} onClick={(e) => e.target === ref.current && askToConnect(false)}>
      <div className="wallet-in">
        <header>
          <h2 id="wallet-title">Connect a wallet</h2>
          <button className="x" aria-label="Close" onClick={() => askToConnect(false)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </header>
        <ul>
          {wallets.map((w) => (
            <li key={w.name}>
              <button
                disabled={!!busy}
                onClick={async () => {
                  setBusy(w.name);
                  setError(null);
                  try {
                    await connect(w);
                    askToConnect(false);
                  } catch (e) {
                    setError(walletError(e));
                  }
                  setBusy(null);
                }}
              >
                <img src={w.icon} alt="" width="28" height="28" />
                <span>{w.name}</span>
                <em>{busy === w.name ? "Waiting for your wallet" : "Installed"}</em>
              </button>
            </li>
          ))}
          <li>
            <button
              disabled={!!busy}
              onClick={() => {
                usePractice();
                askToConnect(false);
              }}
            >
              <span className="practice-icon" aria-hidden="true" />
              <span>Practice wallet</span>
              <em>No install needed</em>
            </button>
          </li>
        </ul>
        {error && <p className="wallet-error" role="alert">{error}</p>}
        <p className="wallet-note">{note}</p>
      </div>
    </dialog>
  );
}
