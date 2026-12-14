import type { Feed, Rules } from "../chain/longwave";

/** The same checks as the program, so the page can say what will happen before you send. */
export function predict(f: Feed, r: Rules, now: number): number | null {
  if (!f.updates) return 6005;
  if (now - f.sourceMs > r.maxAgeS * 1000) return 6006;
  if (r.maxGapBps && Math.abs(f.price / f.avg1m - 1) * 10_000 > r.maxGapBps) return 6007;
  if (r.maxJitterBps && f.jitterBps > r.maxJitterBps) return 6008;
  if (r.minReserveUsd && f.reserveUsd < r.minReserveUsd) return 6009;
  return null;
}
