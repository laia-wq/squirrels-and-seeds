import { useEffect, type RefObject } from 'react';
import { COLORS, LEAF, SEED, VEIN, isGliding, reducedMotion, type Bit } from './motion';

// A vine that weaves around the edge of a box like ivy on a frame. Each strand grows out from behind the box, comes over the
// border and runs along it (sometimes just on the box, sometimes just off it), with leaves on both sides leaning the way the
// vine is growing, and then slips back in behind the box again, so there are no loose ends.
// It is drawn over the box, but only ever within the box's padding, so it never covers the text. The parts that are meant to
// be "behind" are cut off at the box's outline. It sways a little, the mouse nudges it, and now and then a leaf or seed lets
// go and drifts down (a little more often near the mouse). A new one grows back where each one fell.

type Item = { u: number; seed: boolean; tendril: boolean; side: 1 | -1; size: number; stalk: number; tilt: number; color: string; phase: number; life: number; regrowAt: number };
type Strand = {
  n: number;
  bx: Float32Array; // where each point rests
  by: Float32Array;
  nx: Float32Array; // which way is away from the box at each point
  ny: Float32Array;
  dx: Float32Array; // how far each point is pushed, and how fast
  dy: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  stiff: Float32Array;
  seg: Uint8Array; // for each piece between two points: 1 if it lies over the box, 0 if it goes behind it
  delay: number;
  nearSides: boolean; // leaves may only let go close to the box's left or right edge (so they glide off it, not across the text)
  items: Item[];
};
type Edge = { x: number; y: number; nx: number; ny: number };

const STEM = '#6b8f5d'; // the stem, and the stalks and tendrils that grow from it, all one colour
const SPACING = 16; // distance between points along a strand
const GREENS = [COLORS[0], COLORS[1], COLORS[4], COLORS[0], COLORS[1]] as string[];
const GOLDS = [COLORS[2], COLORS[3]] as string[];

const SHADOW = 'rgba(31, 59, 45, 0.12)';

// A tendril: a short stalk that ends in a little curl, drawn pointing up from the origin and about one unit long.
const SPIRAL = (() => {
  const p = new Path2D();
  p.moveTo(0, 0);
  p.lineTo(0, -0.7);
  const cx = 0.17;
  const cy = -0.85;
  for (let i = 0; i <= 44; i++) {
    const t = i / 44;
    const a = Math.PI + t * Math.PI * 3.3;
    const r = 0.17 * (1 - t * 0.82);
    p.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return p;
})();

const smoothstep = (p: number) => {
  const q = Math.min(1, Math.max(0, p));
  return q * q * (3 - 2 * q);
};
const ease = (p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);

export function useCardVine(area: RefObject<HTMLElement>, card: RefObject<HTMLElement>, canvas: RefObject<HTMLCanvasElement>, opts: { alpha?: number; radius?: number } = {}) {
  useEffect(() => {
    const host = area.current;
    const box = card.current;
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!host || !box || !cv || !ctx) return;
    const alpha = opts.alpha ?? 1;
    const R = opts.radius ?? 28; // the box's corner radius
    const still = reducedMotion();

    let w = 0;
    let h = 0;
    let dpr = 1;
    let strands: Strand[] = [];
    let falling: Bit[] = [];
    let outside = new Path2D(); // everything except the box: drawing is cut to this for the parts that go behind it
    let inset = 40; // how much empty space the box keeps inside its edge
    let cr = { x: 0, y: 0, w: 0, h: 0 }; // the box, inside the area
    let startedAt = still ? -1e9 : 0; // when the vine began to grow (0 = not yet)

    // The box's place inside the area (layout positions, so the box's own fade-in does not move the vine).
    const boxRect = () => {
      let x = 0;
      let y = 0;
      let el: HTMLElement | null = box;
      while (el && el !== host) {
        x += el.offsetLeft;
        y += el.offsetTop;
        el = el.offsetParent as HTMLElement | null;
      }
      return { x, y, w: box.offsetWidth, h: box.offsetHeight };
    };

    // The box's outline as a ring of points (clockwise from the top-left), each with the direction that points away from the box.
    const outline = (r: { x: number; y: number; w: number; h: number }) => {
      const pts: Edge[] = [];
      const step = 5;
      const line = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        for (let d = 0; d < len; d += step) pts.push({ x: x0 + ((x1 - x0) * d) / len, y: y0 + ((y1 - y0) * d) / len, nx, ny });
      };
      const arc = (cx: number, cy: number, a0: number) => {
        const len = (Math.PI / 2) * R;
        for (let d = 0; d < len; d += step) {
          const a = a0 + d / R;
          pts.push({ x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R, nx: Math.cos(a), ny: Math.sin(a) });
        }
      };
      line(r.x + R, r.y, r.x + r.w - R, r.y, 0, -1);
      arc(r.x + r.w - R, r.y + R, -Math.PI / 2);
      line(r.x + r.w, r.y + R, r.x + r.w, r.y + r.h - R, 1, 0);
      arc(r.x + r.w - R, r.y + r.h - R, 0);
      line(r.x + r.w - R, r.y + r.h, r.x + R, r.y + r.h, 0, 1);
      arc(r.x + R, r.y + r.h - R, Math.PI / 2);
      line(r.x, r.y + r.h - R, r.x, r.y + R, -1, 0);
      arc(r.x + R, r.y + R, Math.PI);
      return pts;
    };

    const build = () => {
      const r = boxRect();
      cr = r;
      const ring = outline(r);
      const total = ring.length * 5; // length of the outline, in pixels
      const arcLen = (Math.PI / 2) * R;
      const topLen = r.w - 2 * R;
      const sideLen = r.h - 2 * R;
      const sBREnd = topLen + arcLen + sideLen + arcLen;
      const sBottomEnd = sBREnd + topLen;

      // The box's outline as a hole, so that what is meant to be behind the box can be cut off along it.
      outside = new Path2D();
      outside.rect(0, 0, w, h);
      outside.moveTo(r.x + R, r.y);
      outside.lineTo(r.x + r.w - R, r.y);
      outside.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + R, R);
      outside.lineTo(r.x + r.w, r.y + r.h - R);
      outside.arcTo(r.x + r.w, r.y + r.h, r.x + r.w - R, r.y + r.h, R);
      outside.lineTo(r.x + R, r.y + r.h);
      outside.arcTo(r.x, r.y + r.h, r.x, r.y + r.h - R, R);
      outside.lineTo(r.x, r.y + R);
      outside.arcTo(r.x, r.y, r.x + R, r.y, R);
      outside.closePath();
      const cs = getComputedStyle(box);
      inset = Math.min(parseFloat(cs.paddingLeft) || 24, parseFloat(cs.paddingRight) || 24, parseFloat(cs.paddingTop) || 24);

      // Where on the outline a place is (wrapping around), as a point and the direction away from the box.
      const onRing = (s: number) => {
        const q = ((s % total) + total) % total;
        const i = Math.min(ring.length - 1, Math.floor(q / 5));
        const a = ring[i] as Edge;
        const b = ring[(i + 1) % ring.length] as Edge;
        const f = (q - i * 5) / 5;
        const nx = a.nx + (b.nx - a.nx) * f;
        const ny = a.ny + (b.ny - a.ny) * f;
        const nl = Math.hypot(nx, ny) || 1;
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, nx: nx / nl, ny: ny / nl };
      };

      // The strands: where each starts on the outline, which way it runs, how far, and how it wavers.
      const along = Math.max(230, Math.min(400, r.w - 300));
      const defs = [
        // Up the left edge from the bottom-left corner.
        { s0: sBottomEnd + arcLen * 0.3, dir: 1, len: Math.min(0.8 * r.h, 700), amp: 7, wave: 230, phase: 0.4, delay: 0, seeds: true },
        // Along the top from the top-left corner (stops before the squirrel).
        { s0: total - arcLen * 0.5, dir: 1, len: along, amp: 6, wave: 190, phase: 2.0, delay: 0.3, seeds: false },
        // Up the right edge from the bottom-right corner.
        { s0: topLen + arcLen + sideLen + arcLen * 0.7, dir: -1, len: Math.min(0.66 * r.h, 580), amp: 7, wave: 210, phase: 1.1, delay: 0.6, seeds: true },
        // Along the bottom edge, starting about a third of the way across.
        { s0: sBREnd + (0.72 * r.w - R), dir: -1, len: Math.min(380, r.w * 0.4), amp: 6, wave: 180, phase: 3.1, delay: 0.9, seeds: true },
      ];
      strands = defs.map((d, si) => {
        const n = Math.max(12, Math.round(d.len / SPACING) + 1);
        const L = (n - 1) * SPACING;
        const s: Strand = {
          n,
          bx: new Float32Array(n),
          by: new Float32Array(n),
          nx: new Float32Array(n),
          ny: new Float32Array(n),
          dx: new Float32Array(n),
          dy: new Float32Array(n),
          vx: new Float32Array(n),
          vy: new Float32Array(n),
          stiff: new Float32Array(n),
          seg: new Uint8Array(n - 1),
          delay: d.delay,
          nearSides: !d.seeds,
          items: [],
        };
        const front = new Uint8Array(n);
        for (let k = 0; k < n; k++) {
          const dist = k * SPACING;
          const e = onRing(d.s0 + d.dir * dist);
          // How far the stem is from the box's edge: tucked in behind it at the start, coming out over the first stretch, then
          // weaving about the edge (partly over the box), then slipping back in behind it at the end.
          const rootRamp = smoothstep(dist / 80);
          const tipRamp = smoothstep((dist - (L - 90)) / 80);
          const bump = Math.min(smoothstep((dist - 80) / 80), 1 - smoothstep((dist - (L - 170)) / 80));
          const base = 8 - 8 * bump;
          const waveF = smoothstep((dist - 70) / 50) * (1 - smoothstep((dist - (L - 100)) / 40));
          let off = -26 + (base + 26) * rootRamp + d.amp * Math.sin((2 * Math.PI * dist) / d.wave + d.phase) * waveF * (0.35 + 0.65 * bump);
          off += (-30 - off) * tipRamp;
          s.bx[k] = e.x + e.nx * off;
          s.by[k] = e.y + e.ny * off;
          s.nx[k] = e.nx;
          s.ny[k] = e.ny;
          front[k] = dist > 64 && dist < L - 90 ? 1 : 0;
          s.stiff[k] = front[k] ? 52 : 200; // the parts going behind the box stay put
        }
        for (let j = 0; j < n - 1; j++) s.seg[j] = front[j] && front[j + 1] ? 1 : 0;

        // Leaves along the stem, one every few pixels, taking turns on the outer side and the side over the box.
        // A leaf on the box side is kept short enough to stay inside the box's padding.
        const cap = Math.max(0, inset - 20);
        let i = 0;
        for (let dist = 40; dist < L - 40; dist += 27 + Math.random() * 7, i++) {
          const u = dist / L;
          let side: 1 | -1 = i % 2 === 0 ? 1 : -1;
          const seed = false; // (no hanging seeds: they read as dots on the branch)
          let size = (14 + Math.random() * 4) * (0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, u))));
          const stalk = 3.5 + Math.random() * 1.5;
          if (side === -1) {
            if (cap < 14) side = 1;
            else size = Math.min(size, cap - stalk);
          }
          const pal = Math.random() < 0.18 ? GOLDS : GREENS;
          s.items.push({
            u,
            seed,
            tendril: false,
            side,
            size: seed ? 7.5 + Math.random() * 2 : size,
            stalk: seed ? 11 + Math.random() * 4 : stalk,
            tilt: 0.85 + (Math.random() - 0.5) * 0.3,
            color: pal[Math.floor(Math.random() * pal.length)] as string,
            phase: Math.random() * 6.28 + si,
            life: 1,
            regrowAt: 0,
          });
        }
        // Now and then a tendril, between the leaves, curling out on the outer side.
        for (let dist = 110 + Math.random() * 40; dist < L - 100; dist += 150 + Math.random() * 60) {
          s.items.push({
            u: dist / L,
            seed: false,
            tendril: true,
            side: 1,
            size: 17 + Math.random() * 6,
            stalk: 0,
            tilt: 0.5 + Math.random() * 0.4,
            color: STEM,
            phase: Math.random() * 6.28,
            life: 1,
            regrowAt: 0,
          });
        }
        return s;
      });
      falling = [];
    };

    // A point on a strand (and which way it runs) at a place from 0 (start) to 1 (end).
    const at = (s: Strand, u: number) => {
      const t = Math.min(s.n - 1.0001, Math.max(0, u * (s.n - 1)));
      const i = Math.floor(t);
      const f = t - i;
      const x0 = s.bx[i]! + s.dx[i]!;
      const y0 = s.by[i]! + s.dy[i]!;
      const x1 = s.bx[i + 1]! + s.dx[i + 1]!;
      const y1 = s.by[i + 1]! + s.dy[i + 1]!;
      const tl = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = s.nx[i]! + (s.nx[i + 1]! - s.nx[i]!) * f;
      const ny = s.ny[i]! + (s.ny[i + 1]! - s.ny[i]!) * f;
      const nl = Math.hypot(nx, ny) || 1;
      return {
        x: x0 + (x1 - x0) * f,
        y: y0 + (y1 - y0) * f,
        tx: (x1 - x0) / tl,
        ty: (y1 - y0) / tl,
        nx: nx / nl,
        ny: ny / nl,
        vx: s.vx[i]!,
        vy: s.vy[i]!,
        over: s.seg[i] === 1,
      };
    };

    // Where an item's leaf (or seed) is. A leaf stands out from the stem on its side, leaning toward where the vine is growing.
    const shape = (s: Strand, it: Item, time: number, grow: number) => {
      const p = at(s, it.u);
      let vx: number;
      let vy: number;
      if (it.tendril) {
        vx = p.nx * 0.8 + p.tx * 0.55;
        vy = p.ny * 0.8 + p.ty * 0.55 + 0.12;
      } else if (it.seed) {
        vx = p.nx * 0.7;
        vy = p.ny * 0.7 + 0.85; // hangs down
      } else {
        const c = Math.cos(it.tilt);
        const sn = Math.sin(it.tilt);
        vx = p.nx * it.side * c + p.tx * sn;
        vy = p.ny * it.side * c + p.ty * sn + 0.1; // a slight droop, like a real leaf
      }
      const dir = Math.atan2(vy, vx) + Math.sin(time * 1.1 + it.phase) * (it.seed ? 0.08 : 0.035);
      const g = smoothstep(grow);
      // Everything grows out of the side of the stem, not from its middle.
      const sx = p.x + Math.cos(dir) * 1.5;
      const sy = p.y + Math.sin(dir) * 1.5;
      const ex = sx + Math.cos(dir) * it.stalk * g;
      const ey = sy + Math.sin(dir) * it.stalk * g;
      const reach = it.size * (it.seed ? 0.78 : 1) * g;
      return { p, dir, g, sx, sy, ex, ey, cx: ex + Math.cos(dir) * reach, cy: ey + Math.sin(dir) * reach };
    };

    const drawBit = (x: number, y: number, rot: number, size: number, seed: boolean, color: string, shadow = false) => {
      if (shadow) {
        // A soft shadow just below and to the side, so the leaf sits on the box instead of being stuck to it.
        ctx.save();
        ctx.translate(x + 1.2, y + 2);
        ctx.rotate(rot);
        ctx.scale(size, size);
        ctx.globalAlpha = 1;
        ctx.fillStyle = SHADOW;
        ctx.fill(seed ? SEED : LEAF);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(size, size);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fill(seed ? SEED : LEAF);
      if (!seed) {
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = '#1f3b2d';
        ctx.lineWidth = 0.07;
        ctx.lineCap = 'round';
        ctx.stroke(VEIN);
      }
      ctx.restore();
    };

    // How far along a strand has grown (0 to 1).
    const grown = (s: Strand, nowMs: number) => (startedAt === 0 ? 0 : ease((nowMs - startedAt - s.delay * 1000) / 3200));

    // One smooth line through the points from a to b (as far as the strand has grown), drawn as a darker stem with a light core.
    const run = (s: Strand, a: number, b: number, last: number, shadow: boolean) => {
      const end = Math.min(b, last);
      if (end <= a) return;
      const px: number[] = [];
      const py: number[] = [];
      for (let i = a; i <= Math.floor(end); i++) {
        px.push(s.bx[i]! + s.dx[i]!);
        py.push(s.by[i]! + s.dy[i]!);
      }
      const fl = Math.floor(end);
      if (end > fl && fl < s.n - 1) {
        const f = end - fl;
        px.push(s.bx[fl]! + s.dx[fl]! + (s.bx[fl + 1]! + s.dx[fl + 1]! - s.bx[fl]! - s.dx[fl]!) * f);
        py.push(s.by[fl]! + s.dy[fl]! + (s.by[fl + 1]! + s.dy[fl + 1]! - s.by[fl]! - s.dy[fl]!) * f);
      }
      if (px.length < 2) return;
      const path = new Path2D();
      path.moveTo(px[0]!, py[0]!);
      for (let i = 1; i < px.length - 1; i++) path.quadraticCurveTo(px[i]!, py[i]!, (px[i]! + px[i + 1]!) / 2, (py[i]! + py[i + 1]!) / 2);
      path.lineTo(px[px.length - 1]!, py[py.length - 1]!);
      ctx.globalAlpha = 1;
      if (shadow) {
        ctx.save();
        ctx.translate(1.2, 2.2);
        ctx.strokeStyle = SHADOW;
        ctx.lineWidth = 2.8;
        ctx.stroke(path);
        ctx.restore();
      }
      ctx.strokeStyle = STEM;
      ctx.lineWidth = 2.8;
      ctx.stroke(path);
    };

    // One pass over every strand: the parts that go over the box, or the parts that go behind it.
    const pass = (over: boolean, nowMs: number, time: number) => {
      for (const s of strands) {
        const ru = grown(s, nowMs);
        if (ru <= 0) continue;
        const last = ru * (s.n - 1);
        // The stem, in stretches that all go the same way.
        let a = 0;
        for (let j = 1; j <= s.n - 1; j++) {
          if (j === s.n - 1 || s.seg[j] !== s.seg[a]) {
            if ((s.seg[a] === 1) === over) run(s, a, j, last, over);
            a = j;
          }
        }
        // The tendrils, then the leaves and seeds.
        for (const it of s.items) {
          const g = Math.min(it.life, (ru - it.u) / 0.1);
          if (g <= 0.02) continue;
          const sh = shape(s, it, time, g);
          if (sh.p.over !== over) continue;
          ctx.globalAlpha = 1;
          if (it.tendril) {
            ctx.save();
            ctx.translate(sh.sx, sh.sy);
            ctx.rotate(sh.dir + Math.PI / 2);
            ctx.scale(it.size * sh.g, it.size * sh.g);
            ctx.lineWidth = 1.5 / (it.size * sh.g);
            ctx.strokeStyle = STEM;
            ctx.stroke(SPIRAL);
            ctx.restore();
            continue;
          }
          ctx.strokeStyle = STEM;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sh.sx, sh.sy);
          ctx.lineTo(sh.ex, sh.ey);
          ctx.stroke();
          drawBit(sh.cx, sh.cy, sh.dir + Math.PI / 2, it.size * sh.g, it.seed, it.color, over);
        }
      }
    };

    const draw = (nowMs: number, time: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Behind the box first (cut off along the box's outline), then what goes over it, then what is falling.
      ctx.save();
      ctx.clip(outside, 'evenodd');
      pass(false, nowMs, time);
      ctx.restore();
      pass(true, nowMs, time);
      for (const b of falling) drawBit(b.x, b.y, b.rot, b.size, b.seed, b.color, true);
    };

    const resize = () => {
      const r = host.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      build();
      if (still) draw(0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    ro.observe(box);
    resize();
    if (still) return () => ro.disconnect();

    const mouse = { x: -999, y: -999, vx: 0, vy: 0, on: false, t: 0 };
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const now = performance.now();
      if (mouse.on) {
        const dt = Math.max(8, now - mouse.t) / 1000;
        mouse.vx = mouse.vx * 0.5 + ((x - mouse.x) / dt) * 0.5;
        mouse.vy = mouse.vy * 0.5 + ((y - mouse.y) / dt) * 0.5;
      }
      mouse.x = x;
      mouse.y = y;
      mouse.t = now;
      mouse.on = true;
    };
    const onLeave = () => {
      mouse.on = false;
    };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);

    // The vine starts growing the first time the area is well on screen, and rests while it is off screen.
    let visible = false;
    let wantsStart = false;
    const io = new IntersectionObserver(
      ([en]) => {
        visible = Boolean(en?.isIntersecting);
        if (visible && startedAt === 0 && (en?.intersectionRatio ?? 0) > 0.2) wantsStart = true;
      },
      { threshold: [0, 0.2, 0.5] },
    );
    io.observe(host);

    let raf = 0;
    let last = performance.now();
    let seen = 0;
    let lastY = window.scrollY;
    let movingUntil = 0;
    let skipFrame = false;
    const REACH = 140;
    const tick = (nowMs: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) {
        last = nowMs;
        return;
      }
      // While the page is scrolling the vine keeps moving, but at half the frame rate (every other frame), which halves
      // the work exactly when the page needs it most. It starts to grow only once the page has settled.
      const y = window.scrollY;
      if (Math.abs(y - lastY) > 0.5) {
        lastY = y;
        movingUntil = nowMs + 140;
      }
      const busy = nowMs < movingUntil || isGliding();
      if (busy) {
        skipFrame = !skipFrame;
        if (skipFrame) return; // (time keeps counting, so the next frame covers both)
      }
      const dt = Math.min(0.05, (nowMs - last) / 1000);
      last = nowMs;
      if (wantsStart && startedAt === 0 && !busy) startedAt = nowMs;
      const time = nowMs / 1000;
      mouse.vx *= 0.9;
      mouse.vy *= 0.9;
      if (startedAt !== 0) seen += dt;

      for (const s of strands) {
        // Each point is pulled back to rest, eased by its neighbours, pushed by a slow breeze and a little by the mouse.
        for (let i = 2; i < s.n; i++) {
          const u = i / (s.n - 1);
          const nextX = i < s.n - 1 ? s.dx[i + 1]! : s.dx[i]!;
          const nextY = i < s.n - 1 ? s.dy[i + 1]! : s.dy[i]!;
          let ax = -s.stiff[i]! * s.dx[i]! - 12 * s.vx[i]! + 40 * ((s.dx[i - 1]! + nextX) / 2 - s.dx[i]!) + Math.sin(time * 0.6 + i * 0.5 + s.delay * 3) * (0.35 + 0.6 * u);
          let ay = -s.stiff[i]! * s.dy[i]! - 12 * s.vy[i]! + 40 * ((s.dy[i - 1]! + nextY) / 2 - s.dy[i]!) + Math.sin(time * 0.5 + i * 0.8 + s.delay * 2) * (0.3 + 0.5 * u);
          if (mouse.on && s.stiff[i]! < 100) {
            const ex = s.bx[i]! + s.dx[i]! - mouse.x;
            const ey = s.by[i]! + s.dy[i]! - mouse.y;
            const d = Math.hypot(ex, ey);
            if (d < REACH) {
              const f = 1 - d / REACH;
              ax += (ex / (d || 1)) * 80 * f * f + mouse.vx * 0.1 * f;
              ay += (ey / (d || 1)) * 60 * f * f + mouse.vy * 0.08 * f;
            }
          }
          s.vx[i] = s.vx[i]! + ax * dt;
          s.vy[i] = s.vy[i]! + ay * dt;
        }
        for (let i = 2; i < s.n; i++) {
          s.dx[i] = s.dx[i]! + s.vx[i]! * dt;
          s.dy[i] = s.dy[i]! + s.vy[i]! * dt;
        }

        // Leaves and seeds grow back, and now and then let go (a little more often near the mouse).
        const ru = grown(s, nowMs);
        for (const it of s.items) {
          if (it.life < 1) {
            if (nowMs >= it.regrowAt) it.life = Math.min(1, it.life + dt / 1.6);
            continue;
          }
          if (it.tendril || ru - it.u < 0.2 || it.u < 0.25 || it.u > 0.8) continue; // a tendril, or still coming out, or mostly behind the box
          const sh = shape(s, it, time, 1);
          if (!sh.p.over) continue;
          // Along the top, only leaves near a corner let go, so they have a short way to glide off the box.
          if (s.nearSides && Math.min(sh.cx - cr.x, cr.x + cr.w - sh.cx) > 150) continue;
          let rate = (seen < 4 ? 0.06 : 0.012) * (0.6 + Math.random() * 0.8);
          if (mouse.on) {
            const d = Math.hypot(sh.cx - mouse.x, sh.cy - mouse.y);
            if (d < REACH) rate += 0.3 * (1 - d / REACH);
          }
          if (falling.length < 8 &&Math.random() < rate * dt) {
            falling.push({
              slot: 0,
              x: sh.cx,
              y: sh.cy,
              vx: sh.p.vx * 0.3,
              vy: 14 + Math.random() * 10,
              size: it.size,
              rot: sh.dir + Math.PI / 2,
              spin: (Math.random() - 0.5) * 0.9,
              seed: it.seed,
              color: it.color,
              phase: Math.random() * 6.28,
              freq: 0.5 + Math.random() * 0.9,
            });
            it.life = 0;
            it.regrowAt = nowMs + 4500 + Math.random() * 5000;
          }
        }
      }

      // What has let go: a gentle fall with a little sway, pushed around by the mouse like wind.
      for (let k = falling.length - 1; k >= 0; k--) {
        const b = falling[k] as Bit;
        if (mouse.on) {
          const ex = b.x - mouse.x;
          const ey = b.y - mouse.y;
          const d = Math.hypot(ex, ey);
          if (d < 190) {
            const f = 1 - d / 190;
            const kk = f * f * dt * 60;
            b.vx += (mouse.vx * 0.022 + (ex / (d || 1)) * 26) * kk;
            b.vy += (mouse.vy * 0.022 + (ey / (d || 1)) * 16) * kk;
            b.spin += (ex / (d || 1)) * 0.35 * kk;
          }
        }
        // Over the box, a leaf glides sideways off it by the nearest side (or just falls out of the bottom if that is nearer),
        // drifting more than it drops, so it does not linger over the text.
        let driftX = 0;
        let fall = 18 + b.size * 1.1;
        if (b.x > cr.x - 6 && b.x < cr.x + cr.w + 6 && b.y > cr.y - 6 && b.y < cr.y + cr.h + 6) {
          const toLeft = b.x - cr.x;
          const toRight = cr.x + cr.w - b.x;
          const toBottom = cr.y + cr.h - b.y;
          if (toBottom > Math.min(toLeft, toRight) + 10) {
            driftX = toLeft < toRight ? -1 : 1;
            driftX *= 150;
            fall = 6 + b.size * 0.4;
          }
        }
        const settle = 1 - Math.exp(-dt * (driftX ? 2.2 : 1.5));
        b.vx += (Math.sin(time * b.freq + b.phase) * 22 + driftX - b.vx) * settle;
        b.vy += (fall - b.vy) * settle;
        b.vx = Math.max(-460, Math.min(460, b.vx));
        b.vy = Math.max(-260, Math.min(420, b.vy));
        b.spin *= 1 - Math.min(1, dt * 0.8);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += (b.spin + b.vx * 0.004 + Math.sin(time * b.freq + b.phase) * 0.4) * dt;
        if (b.y > h + 50 || b.x < -80 || b.x > w + 80) falling.splice(k, 1);
      }
      draw(nowMs, time);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [area, card, canvas, opts.alpha, opts.radius]);
}
