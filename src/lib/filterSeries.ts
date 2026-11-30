import type { BumpSeries } from '../chart/BumpChart';

/**
 * Narrows series to the columns [start, end] and to the teams that were
 * ranked at or above `topN` at least once in that range (topN null = any rank).
 * Teams never ranked in the range are dropped.
 */
export function filterSeries(series: BumpSeries[], start: number, end: number, topN: number | null): BumpSeries[] {
  const out: BumpSeries[] = [];
  for (const s of series) {
    const ranks = s.ranks.slice(start, end + 1);
    const best = Math.min(...ranks.map((r) => r ?? Infinity));
    if (best === Infinity) continue;
    if (topN != null && best > topN) continue;
    out.push({ ...s, ranks });
  }
  return out;
}
