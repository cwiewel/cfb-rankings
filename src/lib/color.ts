/** Minimum contrast against the surface for a team's line to stay visible (WCAG non-text contrast). */
const MIN_LINE_CONTRAST = 3;
/** Below this (max−min channel spread, 0–1) a color counts as black/white/gray. */
const MIN_CHROMA = 0.15;

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two colors (1–21). */
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function chroma([r, g, b]: Rgb): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

type Hsl = [number, number, number];

function toHsl([r, g, b]: Rgb): Hsl {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: Hsl): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const tt = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255];
}

/** White or near-black, whichever reads better as text on top of `fill`. */
export function inkOn(fill: string): string {
  const rgb = parseHex(fill);
  if (!rgb) return '#ffffff';
  const white: Rgb = [255, 255, 255];
  const dark: Rgb = [11, 11, 11];
  return contrast(rgb, white) >= contrast(rgb, dark) ? '#ffffff' : '#0b0b0b';
}

/**
 * Picks a team color that stays visible on the chart surface while keeping
 * the team's hue:
 * 1. the primary color, if it has enough contrast;
 * 2. the alternate color, if the primary is black/white/gray and the
 *    alternate is a readable real color (e.g. Cincinnati black -> red);
 * 3. otherwise the primary, lightened (dark theme) or darkened (light theme)
 *    in HSL just enough to pass (e.g. USC cardinal stays red, LSU purple
 *    stays purple, Michigan navy becomes a mid blue).
 */
export function readableTeamColor(
  color: string | null,
  altColor: string | null,
  surface: string,
  fallback: string,
): string {
  const bg = parseHex(surface)!;
  const primary = color ? parseHex(color) : null;
  const alt = altColor ? parseHex(altColor) : null;
  if (!primary) return alt && contrast(alt, bg) >= MIN_LINE_CONTRAST ? toHex(alt) : fallback;
  if (contrast(primary, bg) >= MIN_LINE_CONTRAST) return toHex(primary);

  if (chroma(primary) < MIN_CHROMA && alt && chroma(alt) >= MIN_CHROMA && contrast(alt, bg) >= MIN_LINE_CONTRAST) {
    return toHex(alt);
  }

  // Step lightness (not saturation) away from the surface, so navy becomes a
  // clear blue rather than a washed-out gray-blue.
  const [h, sat, l] = toHsl(primary);
  const step = relativeLuminance(bg) < 0.5 ? 0.02 : -0.02;
  for (let ll = l + step; ll > 0 && ll < 1; ll += step) {
    const adjusted = fromHsl([h, sat, ll]);
    if (contrast(adjusted, bg) >= MIN_LINE_CONTRAST) return toHex(adjusted);
  }
  return fallback;
}
