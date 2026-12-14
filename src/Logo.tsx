import { usd } from "./format";

export function Logo({ word = true }: { word?: boolean }) {
  return (
    <span className="logo">
      <svg viewBox="0 0 34 24" width="34" height="24" aria-hidden="true">
        <path d="M1 17h7.500c3.200 0 3.400-11 8.500-11s5.300 11 8.500 11H33" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" />
        <path d="M17 1v22" stroke="var(--hot)" strokeWidth="2.200" strokeLinecap="round" />
      </svg>
      {word && <span>Longwave</span>}
    </span>
  );
}
/** A price, with the count of skipped zeros set as a real subscript. */
export function Usd({ n }: { n: number | null | undefined }) {
  const m = /^(\$0\.0)([₀-₉]+)(\d+)$/.exec(usd(n));
  if (!m) return <>{usd(n)}</>;
  const zeros = [...m[2]].map((c) => c.charCodeAt(0) - 0x2080).join("");
  return <span aria-label={`$0.${"0".repeat(+zeros)}${m[3]}`}>{m[1]}<sub className="z">{zeros}</sub>{m[3]}</span>;
}
/** CoinGecko's API terms ask for this wording, at a readable size. */
export const Attribution = () => (
  <a className="cg" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Powered by CoinGecko</a>
);
