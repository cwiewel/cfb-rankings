/** Minimum contrast against the surface for a team's line to stay visible. */
const MIN_LINE_CONTRAST = 2;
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

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Rgb;
}

/**
 * Picks a team color that stays visible on the chart surface while keeping
 * the team's hue:
 * 1. the primary color, if it has enough contrast;
 * 2. the alternate color, if the primary is black/white/gray and the
 *    alternate is a readable real color (e.g. Cincinnati black -> red);
 * 3. otherwise the primary, lightened (dark theme) or darkened (light theme)
 *    just enough to pass (e.g. USC cardinal stays red, LSU purple stays purple).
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

  const target: Rgb = relativeLuminance(bg) < 0.5 ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0.05; t < 1; t += 0.05) {
    const adjusted = mix(primary, target, t);
    if (contrast(adjusted, bg) >= MIN_LINE_CONTRAST) return toHex(adjusted);
  }
  return fallback;
}
