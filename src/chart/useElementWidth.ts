import { useLayoutEffect, useRef, useState } from 'react';

/** Tracks an element's content width with a ResizeObserver. */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A hidden element (an inactive tab) measures 0. Keep the last real width
    // instead, so the chart doesn't lay out for zero width and show squeezed
    // for a frame when the tab comes back.
    if (el.clientWidth > 0) setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}
