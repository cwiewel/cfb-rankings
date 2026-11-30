import { useSyncExternalStore } from 'react';

/** Mirrors the CSS tokens in index.css; the chart needs these values in JS. */
export const THEMES = {
  light: { surface: '#fcfcfb', textMuted: '#7a7974' },
  dark: { surface: '#1a1a19', textMuted: '#8f8e86' },
} as const;

export type ThemeName = keyof typeof THEMES;
export type Theme = (typeof THEMES)[ThemeName];

const query = '(prefers-color-scheme: dark)';

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(query);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** The active color scheme, following the OS setting. */
export function useThemeName(): ThemeName {
  return useSyncExternalStore(
    subscribe,
    () => (window.matchMedia(query).matches ? 'dark' : 'light'),
    () => 'light',
  );
}
