import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Subscribes to a CSS media query. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const usePrefersReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

interface TweenOptions {
  duration: number;
  /** When this value changes (e.g. the container was resized), jump straight to the target. */
  snapKey?: unknown;
  disabled?: boolean;
}

/**
 * Animates a set of numbers toward `target` with requestAnimationFrame.
 * Interrupted tweens continue from wherever they had got to.
 */
export function useTweened<T extends Record<string, number>>(target: T, { duration, snapKey, disabled }: TweenOptions): T {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  const lastSnapKey = useRef(snapKey);
  const keys = Object.keys(target) as (keyof T)[];
  const targetKey = keys.map((k) => target[k]).join('|');

  useLayoutEffect(() => {
    const snap = disabled || lastSnapKey.current !== snapKey;
    lastSnapKey.current = snapKey;
    const from = current.current;
    if (keys.every((k) => from[k] === target[k])) return;
    if (snap) {
      current.current = target;
      setValue(target);
      return;
    }

    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const e = easeInOutCubic(Math.min(1, (now - t0) / duration));
      const next = { ...target };
      for (const k of keys) {
        const a = from[k] as number;
        const b = target[k] as number;
        next[k] = (a + (b - a) * e) as T[keyof T];
      }
      current.current = next;
      setValue(next);
      if (e < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // targetKey stands in for `target`'s values.
  }, [targetKey, snapKey, disabled, duration]);

  return value;
}
