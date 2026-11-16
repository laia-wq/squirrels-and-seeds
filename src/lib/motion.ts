import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Small animation helpers for the public home page. No library: just the browser's own APIs.
// Everything switches itself off for visitors who ask their device to reduce motion.

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Follows a CSS media query (for example the screen size) and re-renders when it changes. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** True while a pop-up (a modal dialog) is open. The page behind it must not scroll or glide, so the scroll helpers stand down. */
export const dialogOpen = () => typeof document !== 'undefined' && document.querySelector('dialog[open]') !== null;

let stopGlide: (() => void) | null = null;

/** True while a glide started by smoothScrollTo is still running. */
export const isGliding = () => stopGlide !== null;

/**
 * Scrolls the page to a height with an eased glide. A newer glide replaces it. Unless `firm` is set,
 * a wheel, touch or key press (or anything else moving the page) stops it; a firm glide always finishes.
 */
export function smoothScrollTo(top: number, opts: { ms?: number; firm?: boolean; native?: boolean } = {}) {
  stopGlide?.();
  const target = Math.max(0, Math.round(top));
  const from = window.scrollY;
  const dist = target - from;
  const jump = () => window.scrollTo({ top: target, left: 0, behavior: 'instant' as ScrollBehavior });
  if (reducedMotion() || Math.abs(dist) < 4) {
    jump();
    return;
  }
  if (opts.native) {
    // The browser's own smooth scroll runs off the main thread, so it stays smooth even when the page is busy.
    // All that is done here is to notice when it has arrived (or stopped), so isGliding() stays honest.
    window.scrollTo({ top: target, left: 0, behavior: 'smooth' });
    const t0 = performance.now();
    let y = window.scrollY;
    let still = 0;
    let raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      if (stopGlide === stop) stopGlide = null;
    };
    stopGlide = stop;
    const check = () => {
      const now = window.scrollY;
      still = Math.abs(now - y) < 0.5 ? still + 1 : 0;
      y = now;
      if (Math.abs(now - target) <= 1 || still > 10 || performance.now() - t0 > 2500) {
        stop();
        return;
      }
      raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    return;
  }
  const duration = opts.ms ?? Math.min(1300, Math.max(550, Math.abs(dist) * 0.4));
  const t0 = performance.now();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('wheel', stop);
    window.removeEventListener('touchstart', stop);
    window.removeEventListener('keydown', stop);
    if (stopGlide === stop) stopGlide = null;
  };
  stopGlide = stop;
  let expected = from;
  const tick = (t: number) => {
    // Something else moved the page (a dragged scroll bar, for example): let go.
    if (!opts.firm && Math.abs(window.scrollY - expected) > 3) {
      stop();
      return;
    }
    const p = Math.min(1, (t - t0) / duration);
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    expected = Math.round(from + dist * e);
    window.scrollTo({ top: expected, left: 0, behavior: 'instant' as ScrollBehavior });
    if (p < 1) raf = requestAnimationFrame(tick);
    else stop();
  };
  if (!opts.firm) {
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);
  }
  raf = requestAnimationFrame(tick);
}

/**
 * Listens to the wheel with a listener that is allowed to cancel scrolling, but only while `isNear()` says it might be
 * needed. A listener like that makes the browser wait for the page's own code on every wheel movement, so having it
 * everywhere (instead of only near the places that use it) makes scrolling heavier for nothing. `isNear` is checked as
 * the page scrolls, so it has to be cheap (no measuring the page). Call `sync()` when what it depends on changes.
 */
export function gatedWheel(isNear: () => boolean, handler: (e: WheelEvent) => void) {
  let on = false;
  const sync = () => {
    const want = isNear();
    if (want === on) return;
    on = want;
    if (want) window.addEventListener('wheel', handler, { passive: false });
    else window.removeEventListener('wheel', handler);
  };
  window.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync);
  sync();
  return {
    sync,
    destroy: () => {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      if (on) window.removeEventListener('wheel', handler);
      on = false;
    },
  };
}

/**
 * A soft stop: when a scroll down would carry the page past an element (the top of the screen, plus `offset`), the page
 * glides to it instead, and the scrolling that is still coming in for a moment after is absorbed, so it resists a little
 * and then lets go. Nothing here moves the page on every scroll event (that is what made it stutter): it only acts on the
 * wheel, once, and a short hold ends by itself. Menu glides, keys and the scroll bar are not held.
 */
export function useStopAt(target: RefObject<HTMLElement>, offset = 0) {
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let resistUntil = 0; // downward wheel movement is absorbed until then...
    let resistEnd = 0; // ...which can be pushed back while it keeps coming, but never past this
    // Where the element is in the page, measured now and when the page changes size, so the wheel never has to measure.
    let docTop = 0;
    const measure = () => {
      docTop = el.getBoundingClientRect().top + window.scrollY - offset;
    };
    measure();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaY <= 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY) || dialogOpen()) return;
      const now = performance.now();
      if (now < resistUntil) {
        if (e.cancelable) e.preventDefault();
        resistUntil = Math.min(resistEnd, Math.max(resistUntil, now + 110));
        return;
      }
      if (isGliding()) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      const top = docTop - window.scrollY;
      if (top > 1 && top - dy <= 0) {
        // This scroll would go past it: land on it instead.
        if (e.cancelable) e.preventDefault();
        smoothScrollTo(docTop, { ms: 340, firm: true });
        resistUntil = now + 450;
        resistEnd = now + 750;
      }
    };
    const gate = gatedWheel(() => {
      const rel = docTop - window.scrollY;
      return performance.now() < resistUntil || (rel > -window.innerHeight * 0.3 && rel < window.innerHeight * 2.5);
    }, onWheel);
    const ro = new ResizeObserver(() => {
      measure();
      gate.sync();
    });
    ro.observe(document.body);
    return () => {
      ro.disconnect();
      gate.destroy();
    };
  }, [target, offset]);
}

/** Fades and slides in every [data-reveal] element the first time it scrolls into view. */
export function useReveal(root: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion() || !('IntersectionObserver' in window)) return;
    el.classList.add('motion-ok');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -6% 0px' },
    );
    el.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n));
    return () => {
      io.disconnect();
      el.classList.remove('motion-ok');
    };
  }, [root]);
}

/** A number that counts up from 0 the first time it is on screen. Returns the ref to attach and the current value. */
export function useCountUp(to: number, duration = 1800) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(() => (reducedMotion() ? to : 0));
  useEffect(() => {
    if (reducedMotion() || !('IntersectionObserver' in window)) {
      setValue(to);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (t: number) => {
          const p = Math.min(1, (t - t0) / duration);
          setValue(to * (1 - Math.pow(1 - p, 4)));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, duration]);
  return [ref, value] as const;
}

/** Glides a displayed number to a new target instead of jumping. */
export function useTween(target: number, duration = 550) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reducedMotion()) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      const now = start + (target - start) * (1 - Math.pow(1 - p, 3));
      from.current = now;
      setValue(now);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

/** True a little while after `active` turns on, and false again shortly after it turns off. Used to play a small scene when a panel is shown. */
export function useAfter(active: boolean, ms: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setOn(active), active ? (reducedMotion() ? 0 : ms) : 450);
    return () => window.clearTimeout(t);
  }, [active, ms]);
  return on;
}

/* ---------- falling leaves and seeds that the mouse blows around ---------- */

export type Bit = { slot: number; x: number; y: number; vx: number; vy: number; size: number; rot: number; spin: number; seed: boolean; color: string; phase: number; freq: number };

export const LEAF = new Path2D('M0 -1 C 0.95 -0.45 0.95 0.55 0 1 C -0.95 0.55 -0.95 -0.45 0 -1 Z');
export const VEIN = new Path2D('M0 0.78 L0 -0.55');
export const SEED = new Path2D();
SEED.ellipse(0, 0, 0.42, 0.78, 0, 0, Math.PI * 2);
export const COLORS = ['#a5b89b', '#8fae85', '#c98a2b', '#d9b36a', '#b9c9a8'];

/**
 * Leaves and seeds drift down the area all the time. The mouse (or a finger) acts like wind: it pushes
 * them away and carries them along in the direction it moves. Paused when off screen or when the tab is hidden.
 * For visitors who ask for less motion they are drawn once and stay still.
 */
export function useWindLeaves(area: RefObject<HTMLElement>, canvas: RefObject<HTMLCanvasElement>, opts: { max?: number; alpha?: number; enabled?: boolean } = {}) {
  useEffect(() => {
    if (opts.enabled === false) return;
    const host = area.current;
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!host || !cv || !ctx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let bits: Bit[] = [];
    const still = reducedMotion();

    const spawn = (anywhere: boolean, slot: number, total: number): Bit => {
      const seed = Math.random() < 0.4;
      return {
        slot,
        // Each leaf has its own strip of the width, so they fall evenly across the whole area instead of bunching on one side.
        x: ((slot + Math.random()) / Math.max(1, total)) * w,
        y: anywhere ? Math.random() * h : -40 - Math.random() * 120,
        vx: 0,
        vy: 20 + Math.random() * 30,
        size: seed ? 7 + Math.random() * 6 : 11 + Math.random() * 20,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 1.2,
        seed,
        color: COLORS[Math.floor(Math.random() * COLORS.length)] as string,
        phase: Math.random() * 6.28,
        freq: 0.5 + Math.random() * 0.9,
      };
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const b of bits) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot);
        ctx.scale(b.size, b.size);
        ctx.globalAlpha = opts.alpha ?? 0.85;
        ctx.fillStyle = b.color;
        ctx.fill(b.seed ? SEED : LEAF);
        if (!b.seed) {
          ctx.globalAlpha = 0.4;
          ctx.strokeStyle = '#1f3b2d';
          ctx.lineWidth = 0.07;
          ctx.lineCap = 'round';
          ctx.stroke(VEIN);
        }
        ctx.restore();
      }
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
      const cap = opts.max ?? 30;
      const want = Math.round(Math.min(cap, Math.max(Math.min(12, cap), w / 50)));
      while (bits.length < want) bits.push(spawn(true, bits.length, want));
      bits.length = want;
      bits.forEach((b, i) => {
        b.slot = i;
        if (b.x > w + 60) b.x = ((i + Math.random()) / want) * w;
      });
      if (still) draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    if (still) {
      return () => ro.disconnect();
    }

    // The wind: where the pointer is, and how fast it is moving.
    const wind = { x: -999, y: -999, vx: 0, vy: 0, on: false, t: 0 };
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const now = performance.now();
      if (wind.on) {
        const dt = Math.max(8, now - wind.t) / 1000;
        wind.vx = wind.vx * 0.5 + ((x - wind.x) / dt) * 0.5;
        wind.vy = wind.vy * 0.5 + ((y - wind.y) / dt) * 0.5;
      }
      wind.x = x;
      wind.y = y;
      wind.t = now;
      wind.on = true;
    };
    const onLeave = () => {
      wind.on = false;
    };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);

    let visible = true;
    const io = new IntersectionObserver(([en]) => {
      visible = Boolean(en?.isIntersecting);
    });
    io.observe(host);

    let raf = 0;
    let last = performance.now();
    const RADIUS = 190;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || document.hidden) return;
      wind.vx *= 0.9;
      wind.vy *= 0.9;
      const t = now / 1000;
      for (const b of bits) {
        if (wind.on) {
          const dx = b.x - wind.x;
          const dy = b.y - wind.y;
          const d = Math.hypot(dx, dy);
          if (d < RADIUS) {
            const f = 1 - d / RADIUS;
            const k = f * f * dt * 60;
            const nx = dx / (d || 1);
            const ny = dy / (d || 1);
            b.vx += (wind.vx * 0.022 + nx * 26) * k;
            b.vy += (wind.vy * 0.022 + ny * 16) * k;
            b.spin += nx * 0.35 * k;
          }
        }
        // Settle back to a gentle fall with a little sway.
        const settle = 1 - Math.exp(-dt * 1.5);
        b.vx += (Math.sin(t * b.freq + b.phase) * 22 - b.vx) * settle;
        b.vy += ((18 + b.size * 1.1) - b.vy) * settle;
        b.vx = Math.max(-460, Math.min(460, b.vx));
        b.vy = Math.max(-260, Math.min(420, b.vy));
        b.spin *= 1 - Math.min(1, dt * 0.8);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += (b.spin + b.vx * 0.004 + Math.sin(t * b.freq + b.phase) * 0.4) * dt;
        if (b.y > h + 50) Object.assign(b, spawn(false, b.slot, bits.length));
        if (b.x < -80) b.x = w + 60;
        else if (b.x > w + 80) b.x = -60;
      }
      draw();
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [area, canvas, opts.max, opts.alpha, opts.enabled]);
}

/** The squirrel's head and eyes turn toward the mouse (sets --ex and --ey, from -1 to 1, on the element). */
export function usePetLook(pet: RefObject<SVGSVGElement>) {
  useEffect(() => {
    const el = pet.current;
    if (!el || reducedMotion() || !hasFinePointer()) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width * 0.8)) / 420;
        const dy = (e.clientY - (r.top + r.height * 0.45)) / 420;
        el.style.setProperty('--ex', Math.max(-1, Math.min(1, dx)).toFixed(2));
        el.style.setProperty('--ey', Math.max(-1, Math.min(1, dy)).toFixed(2));
      });
    };
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [pet]);
}

const hasFinePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
