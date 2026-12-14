import { useEffect, useRef } from "react";
import { usd } from "../format";
import { receiver, type LiveFeed } from "../live";

const WINDOW = 4 * 60_000;

/** The price as a step line, because a price holds until the next trade. */
export function Scope({ live, label }: { live: LiveFeed | null; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const data = useRef(live);
  const mouse = useRef<number | null>(null);
  data.current = live;

  useEffect(() => {
    const c = ref.current!;
    const g = c.getContext("2d")!;
    let raf = 0;
    let lo = 0;
    let hi = 0;
    let lastDraw = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - lastDraw < 33) return;
      lastDraw = t;
      const dpr = Math.min(2, devicePixelRatio);
      const W = c.clientWidth;
      const H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) (c.width = Math.round(W * dpr)), (c.height = Math.round(H * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const right = W - 96;
      const l = data.current;
      g.font = '12px "IBM Plex Mono", monospace';
      g.textBaseline = "middle";
      if (!l?.feed.updates) return;
      const end = Date.now() + receiver.skew;
      const start = end - WINDOW;
      const x = (ms: number) => ((ms - start) / WINDOW) * right;
      const first = Math.max(0, l.history.findLastIndex((p) => p.atMs <= start));
      const pts = l.history.slice(first);
      const avgs = l.averages.slice(Math.max(0, l.averages.findLastIndex((p) => p.atMs <= start)));
      const all = [...pts, ...avgs].map((p) => p.price);
      let a = Math.min(...all);
      let b = Math.max(...all);
      const mid = (a + b) / 2;
      const half = Math.max((b - a) / 2, mid * 0.002) * 1.25;
      a = mid - half;
      b = mid + half;
      if (!hi || Math.abs(mid / ((lo + hi) / 2) - 1) > 0.5) (lo = a), (hi = b);
      lo += (a - lo) * 0.14;
      hi += (b - hi) * 0.14;
      const y = (v: number) => H - 30 - ((v - lo) / (hi - lo)) * (H - 56);

      for (let i = 0; i <= 4; i++) {
        const v = lo + ((hi - lo) * i) / 4;
        g.strokeStyle = "rgba(236,226,205,.09)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, Math.round(y(v)) + 0.5);
        g.lineTo(right, Math.round(y(v)) + 0.5);
        g.stroke();
        if (Math.abs(y(v) - y(l.feed.price)) > 20) {
          g.fillStyle = "#8f846f";
          g.fillText(usd(v), right + 10, y(v));
        }
      }
      g.fillStyle = "#8f846f";
      for (let m = 1; m <= 3; m++) g.fillText(`${m}m ago`, x(end - m * 60_000) - 22, H - 10);

      const step = (list: typeof pts, color: string, width: number) => {
        if (!list.length) return;
        g.save();
        g.beginPath();
        g.rect(0, 0, right, H);
        g.clip();
        g.beginPath();
        g.moveTo(x(list[0].atMs), y(list[0].price));
        for (let i = 1; i < list.length; i++) {
          g.lineTo(x(list[i].atMs), y(list[i - 1].price));
          g.lineTo(x(list[i].atMs), y(list[i].price));
        }
        g.lineTo(x(end), y(list.at(-1)!.price));
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineJoin = "round";
        g.stroke();
        g.restore();
      };
      const line = (list: typeof pts, color: string) => {
        if (list.length < 2) return;
        g.beginPath();
        list.forEach((p, i) => (i ? g.lineTo(Math.max(0, x(p.atMs)), y(p.price)) : g.moveTo(Math.max(0, x(p.atMs)), y(p.price))));
        g.lineTo(right, y(list.at(-1)!.price));
        g.strokeStyle = color;
        g.lineWidth = 1.25;
        g.stroke();
      };
      line(avgs, "#a89c85");
      step(pts, "#ff9d2e", 2);

      const py = y(l.feed.price);
      const fresh = Math.max(0, 1 - (end - l.feed.postedMs) / 900);
      g.fillStyle = `rgba(255,157,46,${0.25 * fresh})`;
      g.beginPath();
      g.arc(right, py, 5 + 14 * (1 - fresh), 0, 7);
      g.fill();
      g.fillStyle = "#ff9d2e";
      g.beginPath();
      g.arc(right, py, 4, 0, 7);
      g.fill();
      g.fillStyle = "#fff6e4";
      g.fillText(usd(l.feed.price), right + 10, py);

      const m = mouse.current;
      if (m != null && m < right) {
        const at = start + (m / right) * WINDOW;
        const p = pts.findLast((q) => q.atMs <= at);
        if (p) {
          g.strokeStyle = "rgba(236,226,205,.4)";
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(m, 0);
          g.lineTo(m, H - 24);
          g.stroke();
          const text = `${usd(p.price)}  ${Math.round((end - at) / 1000)}s ago`;
          const w = g.measureText(text).width + 16;
          const bx = Math.min(m + 8, right - w);
          g.fillStyle = "#ece2cd";
          g.beginPath();
          g.roundRect(bx, 8, w, 24, 5);
          g.fill();
          g.fillStyle = "#15120d";
          g.fillText(text, bx + 8, 20.5);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="scope">
      <canvas
        ref={ref}
        role="img"
        aria-label={`${label}, last four minutes`}
        onPointerMove={(e) => (mouse.current = e.nativeEvent.offsetX)}
        onPointerLeave={() => (mouse.current = null)}
      />
      <p className="key"><span><i className="k1" />Price</span><span><i className="k2" />One-minute average</span></p>
      {!live?.feed.updates && <p className="scope-wait">{live ? "Waiting for the first price" : "Tuning in"}</p>}
    </div>
  );
}
