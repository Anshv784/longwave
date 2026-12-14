const SUB = "₀₁₂₃₄₅₆₇₈₉";
/** $0.0000018 as $0.0₅18: long-tail prices are mostly zeros. */
export function usd(n: number | null | undefined, digits = 4): string {
  if (n == null || !Number.isFinite(n)) return "–";
  if (n === 0) return "$0";
  if (n >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n >= 1000 ? 2 : 4 });
  const e = Math.floor(Math.log10(n));
  const zeros = -e - 1;
  if (zeros < 4) return "$" + n.toFixed(zeros + digits);
  const sig = Math.round(n * 10 ** (-e + digits - 1)).toString().slice(0, digits);
  return `$0.0${[...String(zeros)].map((d) => SUB[+d]).join("")}${sig}`;
}
export const compact = (n: number) => "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: n >= 1e6 ? 1 : 0 }).format(n);
export const pct = (bps: number) => `${(bps / 100).toFixed(bps < 100 ? 2 : 1)}%`;
export function ago(ms: number) {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 90) return `${Math.round(s)}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 129_600) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86_400)}d`;
}
export const short = (k: string, n = 4) => `${k.slice(0, n)}…${k.slice(-n)}`;
