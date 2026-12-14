/**
 * The ridge field: one line per coin, each drawn from that coin's last seven days.
 * Everything moves from a single number, the scroll progress, so it plays the same in both directions.
 */
import * as THREE from "three";

export interface Ridge {
  symbol: string;
  live: boolean;
  p: number[];
}
const COLS = 96;
const SEG = 380;
const WIDTH = 17;
const GAP = 0.46;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);
/** 0 before a, 1 after b, smooth between. */
export const span = (p: number, a: number, b: number) => ease(clamp((p - a) / (b - a)));

/** Where each act starts and ends. The captions use the same numbers. */
export const ACTS = {
  hero: [0, 0.1],
  gap: [0.13, 0.3],
  tune: [0.34, 0.5],
  flow: [0.54, 0.7],
  guard: [0.74, 0.89],
  dawn: [0.93, 1.01],
} as const;

const HEAD = /* glsl */ `
  precision highp float;
  uniform sampler2D uData;
  uniform float uRows, uTime, uLit, uFocus, uFocusRow, uTune, uSpike, uAspect, uPx, uCalm, uRise, uAmp;
  attribute vec2 aPos;       // u along the line, edge
  attribute float aRow;
  attribute float aLive;
  varying float vU, vEdge, vLive, vIsFocus, vDist, vNoise;

  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash(i), hash(i+1.), f); }

  float sampleRow(float u, float row) {
    float x = clamp(u, 0., 1.) * ${(COLS - 1).toFixed(1)};
    float i = floor(x);
    float y = (row + .5) / uRows;
    float a = texture2D(uData, vec2((i + .5) / ${COLS.toFixed(1)}, y)).r;
    float b = texture2D(uData, vec2((min(i + 1., ${(COLS - 1).toFixed(1)}) + .5) / ${COLS.toFixed(1)}, y)).r;
    float f = fract(x);
    return mix(a, b, f*f*(3.-2.*f));
  }
  float height(float u, float row, float live, float isFocus, out float stat) {
    // The middle of each line carries the signal; the ends settle to flat, wider when focused.
    float c = abs(u - .5) * 2.;
    float env = mix(exp(-pow(c * 1.95, 3.)), 1. - smoothstep(.93, 1., c), isFocus * uFocus);
    float peak = mix(.35 + .95 * hash(row * 3.17), 1., isFocus * uFocus);
    float sig = sampleRow(mix((u - .5) * 1.9 + .5, u, isFocus * uFocus), row) * peak;
    float breathe = 1. + .08 * sin(uTime * .5 + row * 1.7) * uCalm;
    float h = sig * env * breathe * mix(2.15, 1.7, isFocus * uFocus);
    // Coins nobody can read turn to static.
    float lost = max((1. - live) * uLit, 1. - uRise);
    float n = noise(u * 210. + floor(uTime * 14.) * 13.1 * uCalm + row * 31.) - .5;
    n += .6 * (noise(u * 70. - floor(uTime * 9.) * 7.7 * uCalm + row * 17.) - .5);
    float amount = mix(lost, uTune, isFocus);
    stat = amount;
    h = mix(h, h * .3 + env * .22, amount * .85) * mix(1., uRise, .9) + n * env * amount * mix(.62, 1.1, isFocus * uFocus);
    h += isFocus * uSpike * 2.1 * exp(-pow((u - .63) * 95., 2.));
    return h * uAmp;
  }
  vec3 place(float u, float row, float live, float isFocus, out float stat) {
    float h = height(u, row, live, isFocus, stat);
    float others = (1. - isFocus) * uFocus;
    return vec3((u - .5) * ${WIDTH.toFixed(1)}, h - others * 4.5, -row * ${GAP});
  }
`;
const FILL_V = `${HEAD}
  void main() {
    float f = step(abs(aRow - uFocusRow), .5);
    float s; vec3 p = place(aPos.x, aRow, aLive, f, s);
    p.y = mix(-5., p.y, aPos.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    vDist = -mv.z; vU = aPos.x; vEdge = aPos.y; vLive = aLive; vIsFocus = f; vNoise = s;
    gl_Position = projectionMatrix * mv;
  }`;
const LINE_V = `${HEAD}
  uniform float uThick;
  void main() {
    float f = step(abs(aRow - uFocusRow), .5);
    float s, s2;
    vec3 a = place(aPos.x, aRow, aLive, f, s);
    vec3 b = place(aPos.x + 1. / ${SEG.toFixed(1)}, aRow, aLive, f, s2);
    vec4 mv = modelViewMatrix * vec4(a, 1.);
    vec4 ca = projectionMatrix * mv;
    vec4 cb = projectionMatrix * modelViewMatrix * vec4(b, 1.);
    vec2 d = cb.xy / cb.w - ca.xy / ca.w;
    d.x *= uAspect;
    vec2 n = normalize(vec2(-d.y, d.x) + 1e-6);
    n.x /= uAspect;
    float w = uThick * mix(1., 1.7, f * uFocus);
    ca.xy += n * (aPos.y - .5) * 2. * w * uPx * ca.w;
    ca.z -= .0006 * ca.w;
    vDist = -mv.z; vU = aPos.x; vEdge = aPos.y; vLive = aLive; vIsFocus = f; vNoise = s;
    gl_Position = ca;
  }`;
const FILL_F = /* glsl */ `
  precision highp float;
  uniform vec3 uBg, uHot;
  uniform float uFocus, uTune;
  varying float vIsFocus, vEdge, vU, vDist;
  void main() {
    // A faint wash under each line gives the field some body, and the tuned line a glow.
    float ends = smoothstep(0., .25, vU) * smoothstep(1., .75, vU);
    float far = exp(-max(0., vDist - 4.) / 16.) * .055 * smoothstep(.55, 1., vEdge) * (1. - uFocus);
    float glow = vIsFocus * uFocus * (1. - uTune) * .2 * pow(smoothstep(.45, 1., vEdge), 2.2);
    gl_FragColor = vec4(mix(uBg, uHot, (far + glow) * ends), 1.);
  }`;
const LINE_F = /* glsl */ `
  precision highp float;
  uniform vec3 uBg, uLine, uHot, uDim;
  uniform float uLit, uFocus, uFlow, uTime, uTune, uFar, uFade, uCalm;
  varying float vU, vEdge, vLive, vIsFocus, vDist, vNoise;
  void main() {
    vec3 c = mix(uLine, mix(uDim, uHot, vLive), uLit);
    c = mix(c, mix(uDim, uHot, 1. - uTune), vIsFocus * uFocus);
    float ends = smoothstep(0., .1, vU) * smoothstep(1., .9, vU);
    float fog = exp(-max(0., vDist - 4.) / uFar);
    float a = fog * mix(.55 + .45 * ends, ends, uFocus) * mix(1., 1. - (1. - vIsFocus) * .97, uFocus);
    // Prices travelling down the line, one every few seconds.
    float t = fract(uTime * .14 * uCalm + .35 * (1. - uCalm));
    float head = 0.;
    for (int i = 0; i < 4; i++) {
      float x = fract(t + float(i) * .25) * 1.06;
      head = max(head, smoothstep(.06, 0., x - vU) * step(vU, x));
    }
    c = mix(c, vec3(1., .97, .88), head * uFlow * vIsFocus);
    float calm = mix(1., .34 + .66 * head, uFlow * vIsFocus);
    float soft = 1. - smoothstep(.55, 1., abs(vEdge - .5) * 2.);
    gl_FragColor = vec4(mix(uBg, c, clamp(a * calm, 0., 1.)), soft * uFade);
  }`;

export interface FieldHandle {
  set: (progress: number) => void;
  /** Real shapes have arrived: they grow out of the static. Returns the coin in focus. */
  load: (rows: Ridge[]) => string;
  /** Screen position of a point on the focused line, for the labels. */
  spot: (u: number) => { x: number; y: number };
  dispose: () => void;
}

const color = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const NIGHT = { bg: color("#15120d"), line: color("#ece2cd"), dim: color("#7d7261"), hot: color("#ff9d2e") };
const DAY = { bg: color("#ebe5d8"), line: color("#2a251c"), dim: color("#a89f8d"), hot: color("#d9650b") };

export function mountField(canvas: HTMLCanvasElement, calm: boolean, onFrame: (p: number) => void): FieldHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 120);

  const N = 96;
  const focusRow = 18;
  // One extra row holds the focused coin's average, for the guard act.
  const data = new Float32Array(COLS * (N + 1));
  const lives = new Float32Array(N);
  const tex = new THREE.DataTexture(data, COLS, N + 1, THREE.RedFormat, THREE.FloatType);
  tex.needsUpdate = true;
  let loadedAt = 0;

  const strip = (count: number, firstRow: number, live: Float32Array) => {
    const g = new THREE.InstancedBufferGeometry();
    const pos = new Float32Array((SEG + 1) * 4);
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      pos.set([i / SEG, 0, i / SEG, 1], i * 4);
      if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
    g.setAttribute("aPos", new THREE.BufferAttribute(pos, 2));
    g.setAttribute("aRow", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => firstRow + i), 1));
    g.setAttribute("aLive", new THREE.InstancedBufferAttribute(live, 1));
    g.setIndex(idx);
    g.instanceCount = count;
    return g;
  };
  const u = {
    uData: { value: tex }, uRows: { value: N + 1 }, uTime: { value: 0 }, uLit: { value: 0 }, uFocus: { value: 0 }, uFocusRow: { value: focusRow },
    uTune: { value: 0 }, uSpike: { value: 0 }, uAspect: { value: 1 }, uPx: { value: 0.001 }, uThick: { value: 2.1 }, uFlow: { value: 0 }, uRise: { value: 0 }, uAmp: { value: 1 }, uFar: { value: 26 },
    uFade: { value: 1 }, uCalm: { value: calm ? 0 : 1 },
    uBg: { value: NIGHT.bg.clone() }, uLine: { value: NIGHT.line.clone() }, uDim: { value: NIGHT.dim.clone() }, uHot: { value: NIGHT.hot.clone() },
  };
  const geo = strip(N, 0, lives);
  const fill = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: FILL_V, fragmentShader: FILL_F, side: THREE.DoubleSide }));
  const line = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: LINE_V, fragmentShader: LINE_F, side: THREE.DoubleSide, transparent: true }));
  // The average, drawn as its own line in the focused row's place.
  const avgU = { ...u, uFocusRow: { value: N }, uSpike: { value: 0 }, uTune: { value: 0 }, uFlow: { value: 0 }, uFade: { value: 0 }, uThick: { value: 1.5 }, uHot: { value: NIGHT.line.clone() } };
  const avgLine = new THREE.Mesh(strip(1, N, new Float32Array([1])), new THREE.ShaderMaterial({ uniforms: avgU, vertexShader: LINE_V, fragmentShader: LINE_F, side: THREE.DoubleSide, transparent: true }));
  avgLine.position.z = (N - focusRow) * GAP;
  for (const m of [fill, line, avgLine]) {
    m.frustumCulled = false;
    scene.add(m);
  }
  line.renderOrder = 1;
  avgLine.renderOrder = 2;

  const zf = -focusRow * GAP;
  // Camera stations: position and target for each act.
  type Shot = { at: number; pos: [number, number, number]; look: [number, number, number] };
  const shots = (aspect: number, fov: number): Shot[] => {
    // Far enough back to fit the four stops across the screen, whatever its shape.
    const d = Math.max(8, (aspect < 1 ? 13.4 : 11.6) / (2 * Math.tan((fov * Math.PI) / 360) * aspect));
    const tall = aspect < 1;
    return [
      { at: 0, pos: [0, 4.3, 6.4], look: [0, tall ? 5.3 : 3.9, -7] },
      { at: 0.1, pos: [0, 4.6, 5.6], look: [0, tall ? 5 : 3.6, -7] },
      { at: 0.22, pos: [tall ? 0 : -4.6, 8.2, 3.4], look: [tall ? 0 : -0.6, tall ? -2.2 : -0.6, -9] },
      { at: 0.31, pos: [tall ? 0 : -3.4, 7.4, 1.8], look: [tall ? 0 : -0.6, tall ? -2 : -0.5, -9] },
      { at: 0.41, pos: [0, 0.9, zf + d], look: [0, 0.15, zf] },
      { at: 0.5, pos: [0, 0.7, zf + d * 0.96], look: [0, 0.15, zf] },
      { at: 0.6, pos: [0, 1.3, zf + d], look: [0, 0.1, zf] },
      { at: 0.7, pos: [0, 1.2, zf + d], look: [0, 0.1, zf] },
      { at: 0.8, pos: [tall ? 1.6 : 0.6, 1.2, zf + d * 0.86], look: [tall ? 1.6 : 0.4, 0.75, zf] },
      { at: 0.89, pos: [tall ? 1.6 : 0.6, 1.2, zf + d * 0.84], look: [tall ? 1.6 : 0.4, 0.75, zf] },
      { at: 1, pos: [0, 4.6, 6.6], look: [0, tall ? 5 : 3.1, -7] },
    ];
  };
  let path = shots(1.6, 38);
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.fov = w < h ? 52 : 38;
    cam.updateProjectionMatrix();
    u.uAspect.value = w / h;
    u.uPx.value = 1 / h;
    path = shots(w / h, cam.fov);
    u.uAmp.value = w < h ? 1.5 : 1;
  };
  const watch = new ResizeObserver(resize);
  watch.observe(canvas);
  resize();

  const p3 = new THREE.Vector3();
  const look = new THREE.Vector3();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const move = (e: PointerEvent) => {
    pointer.x = e.clientX / innerWidth - 0.5;
    pointer.y = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", move, { passive: true });

  let target = 0;
  let at = -1;
  let raf = 0;
  let visible = true;
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  });
  seen.observe(canvas);

  function apply(p: number) {
    let i = path.findIndex((s) => s.at > p);
    if (i < 1) i = i === 0 ? 1 : path.length - 1;
    const [a, b] = [path[i - 1], path[i]];
    const t = ease(clamp((p - a.at) / (b.at - a.at)));
    p3.set(...a.pos).lerp(look.set(...b.pos), t);
    cam.position.set(p3.x + pointer.sx * 0.7, p3.y - pointer.sy * 0.35, p3.z);
    p3.set(...a.look).lerp(look.set(...b.look), t);
    cam.lookAt(p3);

    const back = span(p, 0.9, 0.96);
    u.uLit.value = span(p, 0.12, 0.2) * (1 - back);
    u.uFocus.value = span(p, 0.32, 0.4) * (1 - back);
    u.uTune.value = (1 - span(p, 0.4, 0.49)) * (1 - back);
    u.uFlow.value = span(p, 0.52, 0.56) * (1 - span(p, 0.71, 0.75));
    u.uSpike.value = span(p, 0.755, 0.8) * (1 - span(p, 0.885, 0.91));
    avgU.uFade.value = span(p, 0.74, 0.78) * (1 - span(p, 0.88, 0.905));
    const dawn = span(p, 0.915, 0.975);
    for (const k of ["bg", "line", "dim", "hot"] as const) {
      const name = { bg: "uBg", line: "uLine", dim: "uDim", hot: "uHot" } as const;
      u[name[k]].value.copy(NIGHT[k]).lerp(DAY[k], dawn);
    }
    renderer.setClearColor(u.uBg.value, 1);
  }
  function frame(now: number) {
    raf = visible ? requestAnimationFrame(frame) : 0;
    const next = at < 0 || calm ? target : at + (target - at) * 0.11;
    at = Math.abs(target - next) < 0.00005 ? target : next;
    pointer.sx += (pointer.x - pointer.sx) * 0.04;
    pointer.sy += (pointer.y - pointer.sy) * 0.04;
    u.uTime.value = now / 1000;
    u.uRise.value = loadedAt ? (calm ? 1 : 1 - (1 - clamp((now - loadedAt) / 2200)) ** 3) : 0;
    apply(at);
    renderer.render(scene, cam);
    onFrame(at);
  }
  raf = requestAnimationFrame(frame);

  return {
    set: (p) => (target = p),
    load(all) {
      // Lively coins take the front rows and flat stablecoins the back. The focus is a busy coin with no feed.
      const rough = (r: Ridge) => r.p.reduce((s, v, i) => s + (i ? Math.abs(v - r.p[i - 1]) : 0), 0);
      const sorted = [...all.filter((r) => rough(r) > 1600), ...all.filter((r) => rough(r) <= 1600)].slice(0, N);
      const star = sorted.find((r) => r.symbol === "PUMP" && !r.live) ?? sorted.find((r) => !r.live) ?? sorted[0];
      const rest = sorted.filter((r) => r !== star);
      const rows = [...rest.slice(0, focusRow), star, ...rest.slice(focusRow)];
      for (let y = 0; y < N; y++) {
        const r = rows[y % rows.length];
        // Stretch the middle of each week to full height, or a coin that jumped once draws a flat dome.
        const mid = r.p.slice(COLS * 0.25, COLS * 0.75);
        const lo = r === star ? 0 : Math.min(...mid);
        const size = r === star ? 1000 : Math.max(250, Math.max(...mid) - lo);
        for (let x = 0; x < COLS; x++) data[y * COLS + x] = clamp((r.p[x] - lo) / size);
        lives[y] = r.live ? 1 : 0;
      }
      let avg = star.p[0] / 1000;
      for (let x = 0; x < COLS; x++) data[N * COLS + x] = avg += (star.p[x] / 1000 - avg) * 0.2;
      tex.needsUpdate = true;
      geo.getAttribute("aLive").needsUpdate = true;
      loadedAt = performance.now();
      return star.symbol;
    },
    spot(x) {
      const i = x * (COLS - 1);
      const at = focusRow * COLS + Math.floor(i);
      const v = data[at] + (data[Math.min(focusRow * COLS + COLS - 1, at + 1)] - data[at]) * (i % 1);
      p3.set((x - 0.5) * WIDTH, v * 1.7 * u.uAmp.value, zf).project(cam);
      return { x: (p3.x * 0.5 + 0.5) * canvas.clientWidth, y: (-p3.y * 0.5 + 0.5) * canvas.clientHeight };
    },
    dispose() {
      cancelAnimationFrame(raf);
      watch.disconnect();
      seen.disconnect();
      removeEventListener("pointermove", move);
      geo.dispose();
      tex.dispose();
      renderer.dispose();
    },
  };
}
