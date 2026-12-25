// Interactive canvas "3D" artifacts for the overview page — no libraries.
//   .ov-globe      Recon Globe behind the hero (wireframe sphere, nodes, attack arcs)
//   .ov-skull      Glyph Skull avatar in the profile card (pulsing glyph matrix)
//   .ov-tess       Tesseract cube artifact in the Arsenal section
//   .ov-crt-canvas 3D CRT in the terminal CTA (clicks are handled by its button)
// Theme-aware (reads --accent/--ink CSS vars), pointer-reactive, pauses when
// offscreen/hidden, and renders a single static frame under reduced motion.

const TAU = Math.PI * 2;

function rgbOf(value) {
  const hex = String(value || "").trim().replace("#", "");
  if (hex.length === 3) return [0, 1, 2].map((i) => parseInt(hex[i] + hex[i], 16));
  const n = parseInt(hex.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 255, 157];
}
const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

// rotate around Y then X
function rot3([x, y, z], ry, rx) {
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  return [x1, y * cx - z1 * sx, y * sx + z1 * cx];
}
// perspective project (negative z = toward viewer)
function project([x, y, z], cam, scale, cx, cy) {
  const f = cam / (cam + z);
  return [cx + x * f * scale, cy - y * f * scale, f];
}

function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: canvas.clientWidth, h: canvas.clientHeight };
}

// ---------- Recon Globe ----------
function makeGlobe() {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647), (seed - 1) / 2147483646);
  const P = (lat, lon) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  const graticule = [];
  for (let m = 0; m < 14; m++) {
    const lon = (m / 14) * TAU;
    const pts = [];
    for (let i = 0; i <= 22; i++) pts.push(P(-Math.PI / 2 + (i / 22) * Math.PI, lon));
    graticule.push(pts);
  }
  for (const p of [-2, -1, 0, 1, 2]) {
    const lat = (p / 3) * (Math.PI / 2) * 0.92;
    const pts = [];
    for (let i = 0; i <= 40; i++) pts.push(P(lat, (i / 40) * TAU));
    graticule.push(pts);
  }
  const nodes = Array.from({ length: 12 }, () => {
    const u = rnd() * 2 - 1, th = rnd() * TAU, s = Math.sqrt(1 - u * u);
    return [s * Math.cos(th), u, s * Math.sin(th)];
  });
  const arcs = [];
  for (let i = 0; i < 6; i++) arcs.push([i, (i * 5 + 3) % nodes.length]);
  const CAM = 3.1;
  return function draw(ctx, w, h, t, colors, pointer) {
    const accent = rgbOf(colors.accent), ink = rgbOf(colors.ink);
    ctx.clearRect(0, 0, w, h);
    const wide = w > 760;
    const cx = wide ? w * 0.73 : w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(wide ? w * 0.27 : w * 0.42, h * 0.45);
    const yaw = t * 0.00016 + pointer.x * 0.4;
    const pitch = -0.34 + pointer.y * 0.22;
    const glow = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.65);
    glow.addColorStop(0, rgba(accent, 0.11));
    glow.addColorStop(0.55, rgba(accent, 0.035));
    glow.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    // graticule wireframe
    for (const line of graticule) {
      let prev = null, prevFront = false;
      for (const p of line) {
        const q = rot3(p, yaw, pitch);
        const pr = project(q, CAM, R, cx, cy);
        const front = q[2] < 0;
        if (prev) {
          ctx.strokeStyle = rgba(front || prevFront ? accent : ink, front || prevFront ? 0.24 : 0.065);
          ctx.lineWidth = front ? 1 : 0.7;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(pr[0], pr[1]);
          ctx.stroke();
        }
        prev = pr;
        prevFront = front;
      }
    }
    // rim
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = rgba(accent, 0.2);
    ctx.lineWidth = 1;
    ctx.stroke();
    // attack arcs with travelling head
    for (let k = 0; k < arcs.length; k++) {
      const [a, b] = arcs[k];
      const prog = (t * 0.00011 + k * 0.371) % 1;
      const steps = 28;
      const upto = Math.max(2, Math.floor(steps * prog));
      const A = nodes[a], B = nodes[b];
      let prev = null;
      for (let i = 0; i <= upto; i++) {
        const u = i / steps;
        const x = A[0] + (B[0] - A[0]) * u, y = A[1] + (B[1] - A[1]) * u, z = A[2] + (B[2] - A[2]) * u;
        const len = Math.hypot(x, y, z) || 1;
        const lift = (1 + 0.24 * Math.sin(Math.PI * u)) / len;
        const q = rot3([x * lift, y * lift, z * lift], yaw, pitch);
        const pr = project(q, CAM, R, cx, cy);
        if (prev) {
          ctx.strokeStyle = rgba(accent, 0.14 + 0.5 * u);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(pr[0], pr[1]);
          ctx.stroke();
        }
        if (i === upto) {
          ctx.beginPath();
          ctx.arc(pr[0], pr[1], 2.3, 0, TAU);
          ctx.fillStyle = rgba(accent, 0.95);
          ctx.shadowColor = rgba(accent, 0.9);
          ctx.shadowBlur = 11;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
        prev = pr;
      }
    }
    // nodes
    nodes.forEach((n, i) => {
      const q = rot3(n, yaw, pitch);
      const pr = project(q, CAM, R, cx, cy);
      const front = q[2] < 0.05;
      const pulse = 0.7 + 0.3 * Math.sin(t * 0.0022 + i * 1.7);
      ctx.beginPath();
      ctx.arc(pr[0], pr[1], front ? 2.2 : 1.4, 0, TAU);
      ctx.fillStyle = rgba(front ? accent : ink, front ? 0.55 + 0.4 * pulse : 0.2);
      if (front) {
        ctx.shadowColor = rgba(accent, 0.8);
        ctx.shadowBlur = 7;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    });
  };
}

// ---------- Glyph Skull (profile avatar) ----------
const SKULL_MAP = [
  "....#####....",
  "..#########..",
  ".###########.",
  "#############",
  "###..###..###",
  "###..###..###",
  "#############",
  ".#####.#####.",
  "..#########..",
  "...###.###...",
  "....#...#....",
  "....#...#....",
];

function drawSkull(ctx, w, h, t, colors) {
  const accent = rgbOf(colors.accent);
  ctx.clearRect(0, 0, w, h);
  const rows = SKULL_MAP.length, cols = SKULL_MAP[0].length;
  const cell = Math.min(w / (cols + 1.6), h / (rows + 1.6));
  const ox = (w - cols * cell) / 2, oy = (h - rows * cell) / 2;
  ctx.shadowColor = rgba(accent, 0.85);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (SKULL_MAP[r][c] !== "#") continue;
      const wave = 0.5 + 0.5 * Math.sin(t * 0.0019 + r * 0.7 + c * 0.35);
      const rad = cell * (0.2 + 0.16 * wave);
      ctx.beginPath();
      ctx.arc(ox + (c + 0.5) * cell, oy + (r + 0.5) * cell, rad, 0, TAU);
      ctx.fillStyle = rgba(accent, 0.35 + 0.6 * wave);
      ctx.shadowBlur = 4;
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
}

// ---------- 3D CRT (terminal CTA) ----------
function makeCrt() {
  const S = [[-0.9, -0.55, -0.46], [0.9, -0.55, -0.46], [0.9, 0.55, -0.46], [-0.9, 0.55, -0.46]];
  return function draw(ctx, w, h, t, colors, pointer) {
    const accent = rgbOf(colors.accent), ink = rgbOf(colors.ink);
    ctx.clearRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5 + 2;
    const R = Math.min(w, h) * 0.44;
    const yaw = -0.34 + pointer.x * 0.26 + Math.sin(t * 0.0006) * 0.07;
    const pitch = -0.1 + pointer.y * 0.16;
    const rot = (p) => rot3(p, yaw, pitch);
    const proj = (p) => project(p, 4.2, R, cx, cy);
    const front = [[-1.15, -0.78, -0.4], [1.15, -0.78, -0.4], [1.15, 0.78, -0.4], [-1.15, 0.78, -0.4]].map((p) => proj(rot(p)));
    const back = [[-0.82, -0.58, 0.62], [0.82, -0.58, 0.62], [0.82, 0.58, 0.62], [-0.82, 0.58, 0.62]].map((p) => proj(rot(p)));
    const poly = (pts) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
    };
    // back of the monitor body
    poly(back);
    ctx.fillStyle = rgba(ink, 0.035);
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.3);
    ctx.lineWidth = 1;
    ctx.stroke();
    // body connectors
    ctx.strokeStyle = rgba(accent, 0.26);
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(front[i][0], front[i][1]);
      ctx.lineTo(back[i][0], back[i][1]);
      ctx.stroke();
    }
    // front bezel
    poly(front);
    ctx.fillStyle = rgba(ink, 0.055);
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.75);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // screen
    const screen = S.map((p) => proj(rot(p)));
    poly(screen);
    ctx.fillStyle = "rgba(3,6,4,0.94)";
    ctx.fill();
    ctx.save();
    poly(screen);
    ctx.clip();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of screen) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    // sweep highlight
    const sweep = y0 + ((t * 0.05) % 1) * (y1 - y0);
    const grad = ctx.createLinearGradient(0, sweep - 10, 0, sweep + 10);
    grad.addColorStop(0, rgba(accent, 0));
    grad.addColorStop(0.5, rgba(accent, 0.14));
    grad.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(x0, sweep - 10, x1 - x0, 20);
    // scanlines
    ctx.fillStyle = rgba(accent, 0.1);
    for (let y = Math.floor(y0); y < y1; y += 3) ctx.fillRect(x0, y, x1 - x0, 1);
    // terminal-ish content
    const fs = Math.max(7, Math.min(11, (y1 - y0) / 7));
    ctx.font = `600 ${fs}px "Plex Mono", ui-monospace, monospace`;
    ctx.textBaseline = "top";
    const tx = x0 + (x1 - x0) * 0.1;
    let ty = y0 + (y1 - y0) * 0.14;
    const lines = ["> whoami", "root@amnx ~", "> ./hunt --target"];
    for (let i = 0; i < lines.length; i++) {
      const shown = Math.max(0, Math.min(lines[i].length, Math.floor(((t * 0.004 + 30) % 90) * 0.6) - i * 6));
      ctx.fillStyle = rgba(accent, i === 0 ? 0.95 : 0.6);
      const text = lines[i].slice(0, shown);
      ctx.fillText(text, tx, ty);
      if (i === 0 && Math.floor(t / 420) % 2 === 0) {
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = rgba(accent, 0.85);
        ctx.fillRect(tx + tw + 2, ty, fs * 0.55, fs);
      }
      ty += fs * 1.5;
    }
    ctx.restore();
    poly(screen);
    ctx.strokeStyle = rgba(accent, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
  };
}

// ---------- Tesseract (Arsenal) ----------
function makeTess() {
  const cube = (s) => [[-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s], [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s]];
  const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return function draw(ctx, w, h, t, colors, pointer) {
    const accent = rgbOf(colors.accent), ink = rgbOf(colors.ink);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.3;
    const glow = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.6);
    glow.addColorStop(0, rgba(accent, 0.13));
    glow.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const layers = [
      { s: 1, yaw: t * 0.00045 + pointer.x * 0.35, pitch: 0.5 + pointer.y * 0.2, a: 0.72, lw: 1.15, col: accent },
      { s: 0.5, yaw: -t * 0.00065, pitch: -0.38, a: 0.45, lw: 1, col: ink },
    ];
    for (const L of layers) {
      const verts = cube(L.s).map((p) => project(rot3(p, L.yaw, L.pitch), 3.4, R * 1.45, cx, cy));
      ctx.strokeStyle = rgba(L.col, L.a);
      ctx.lineWidth = L.lw;
      for (const [a, b] of edges) {
        ctx.beginPath();
        ctx.moveTo(verts[a][0], verts[a][1]);
        ctx.lineTo(verts[b][0], verts[b][1]);
        ctx.stroke();
      }
      ctx.shadowColor = rgba(accent, 0.9);
      ctx.shadowBlur = 6;
      for (const p of verts) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 1.8, 0, TAU);
        ctx.fillStyle = rgba(accent, 0.92);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    }
  };
}

export function createArtifacts(root) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const items = [];
  const attach = (selector, draw) => {
    const canvas = root.querySelector(selector);
    if (!canvas) return;
    items.push({ canvas, draw, pointer: { x: 0, y: 0 } });
  };
  attach(".ov-globe", makeGlobe());
  attach(".ov-skull", drawSkull);
  attach(".ov-tess", makeTess());
  attach(".ov-crt-canvas", makeCrt());
  if (!items.length) return { recolor() {}, destroy() {} };

  let colors = readColors();
  let destroyed = false;
  let visible = true;
  let raf = 0;

  function readColors() {
    const cs = getComputedStyle(document.body);
    return {
      accent: cs.getPropertyValue("--accent").trim() || "#00ff9d",
      ink: cs.getPropertyValue("--ink").trim() || "#c9f2d9",
      bg: cs.getPropertyValue("--bg").trim() || "#050806",
    };
  }
  function paint(now) {
    if (destroyed) return;
    for (const item of items) {
      const fitted = fitCanvas(item.canvas);
      if (!fitted || fitted.w < 2 || fitted.h < 2) continue;
      item.draw(fitted.ctx, fitted.w, fitted.h, now, colors, item.pointer);
    }
  }
  function loop(now) {
    if (destroyed) return;
    if (!still.matches && visible && !document.hidden) paint(now);
    raf = requestAnimationFrame(loop);
  }

  const onMove = (event) => {
    for (const item of items) {
      const r = item.canvas.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      item.pointer.x = Math.max(-1.3, Math.min(1.3, (event.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      item.pointer.y = Math.max(-1.3, Math.min(1.3, (event.clientY - (r.top + r.height / 2)) / (r.height / 2)));
    }
  };
  const onLeave = () => {
    for (const item of items) {
      item.pointer.x *= 0.4;
      item.pointer.y *= 0.4;
    }
  };
  const onResize = () => {
    if (still.matches) paint(0);
  };

  root.addEventListener("pointermove", onMove, { passive: true });
  root.addEventListener("pointerleave", onLeave);
  window.addEventListener("resize", onResize, { passive: true });

  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
    });
    io.observe(root);
  }

  if (still.matches) paint(0);
  raf = requestAnimationFrame(loop);

  return {
    recolor() {
      colors = readColors();
      if (still.matches) paint(0);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      io?.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
    },
  };
}
