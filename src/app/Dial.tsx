import { useEffect, useRef } from "react";
import type { Station } from "../api";

/** Every feed is a station. Click one, drag the needle, or use the arrow keys. */
export function Dial({ stations, at, onTune }: { stations: Station[]; at: string | null; onTune: (mint: string) => void }) {
  const scale = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLDivElement>(null);
  const i = Math.max(0, stations.findIndex((s) => s.mint === at));
  const n = stations.length;
  const spot = (k: number) => (n < 2 ? 50 : 4 + (92 * k) / (n - 1));
  const drag = useRef(false);

  // The needle overshoots a touch and settles, like a real one.
  const pos = useRef({ x: 50, v: 0 });
  useEffect(() => {
    const goal = spot(i);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      pos.current = { x: goal, v: 0 };
      needle.current!.style.left = `${goal}%`;
      return;
    }
    let raf = 0;
    const step = () => {
      const p = pos.current;
      p.v = (p.v + (goal - p.x) * 0.06) * 0.78;
      p.x += p.v;
      if (needle.current) needle.current.style.left = `${p.x}%`;
      if (Math.abs(goal - p.x) > 0.02 || Math.abs(p.v) > 0.02) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [i, n]);

  const nearest = (clientX: number) => {
    const r = scale.current!.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * 100;
    let best = 0;
    for (let k = 1; k < n; k++) if (Math.abs(spot(k) - x) < Math.abs(spot(best) - x)) best = k;
    return stations[best]?.mint;
  };
  const tune = (clientX: number) => {
    const m = nearest(clientX);
    if (m && m !== at) onTune(m);
  };
  return (
    <div
      className="dial"
      role="slider"
      tabIndex={0}
      aria-label="Feeds"
      aria-valuemin={1}
      aria-valuemax={Math.max(1, n)}
      aria-valuenow={i + 1}
      aria-valuetext={stations[i]?.symbol ?? "None"}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
        if (!d || !n) return;
        e.preventDefault();
        onTune(stations[(i + d + n) % n].mint);
      }}
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        tune(e.clientX);
      }}
      onPointerMove={(e) => drag.current && tune(e.clientX)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      <div ref={scale} className="scale" aria-hidden="true">
        <div className="ticks" />
        {stations.map((s, k) => (
          <span key={s.mint} className="station" style={{ left: `${spot(k)}%` }} data-on={k === i || undefined} data-low={k % 2 || undefined}>
            <i />
            {s.symbol.toUpperCase()}
          </span>
        ))}
        <div ref={needle} className="needle" />
      </div>
    </div>
  );
}
