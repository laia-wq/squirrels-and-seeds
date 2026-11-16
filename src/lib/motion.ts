import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Small animation helpers for the public home page. No library: just the browser's own APIs.
// Everything switches itself off for visitors who ask their device to reduce motion.

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const hasMouse = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;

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

/** Writes the mouse position into CSS variables (--mx, --my as %, --px, --py from -1 to 1) on the element. */
export function usePointerVars(ref: RefObject<HTMLElement>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || !hasMouse()) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        el.style.setProperty('--px', ((x - 0.5) * 2).toFixed(3));
        el.style.setProperty('--py', ((y - 0.5) * 2).toFixed(3));
      });
    };
    el.addEventListener('pointermove', onMove);
    return () => {
      el.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [ref]);
}

/** Drops a little seed behind the mouse as it moves over the element. */
export function useSeedTrail(area: RefObject<HTMLElement>, layer: RefObject<HTMLElement>) {
  useEffect(() => {
    const el = area.current;
    const out = layer.current;
    if (!el || !out || reducedMotion() || !hasMouse()) return;
    let lx = -999;
    let ly = -999;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (Math.hypot(x - lx, y - ly) < 90 || out.childElementCount > 12) return;
      lx = x;
      ly = y;
      const s = document.createElement('span');
      s.className = 'seed-drop';
      s.style.left = `${x}px`;
      s.style.top = `${y}px`;
      s.style.setProperty('--r', `${Math.round(Math.random() * 140 - 70)}deg`);
      s.style.setProperty('--dx', `${Math.round(Math.random() * 50 - 25)}px`);
      s.addEventListener('animationend', () => s.remove());
      out.appendChild(s);
    };
    el.addEventListener('pointermove', onMove);
    return () => {
      el.removeEventListener('pointermove', onMove);
      out.replaceChildren();
    };
  }, [area, layer]);
}
