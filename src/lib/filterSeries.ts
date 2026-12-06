import type { BumpSeries } from '../chart/BumpChart';

const NONE: ReadonlySet<string> = new Set();

/**
 * Keeps the teams that were ranked at or above `topN` at least once in the
 * columns [start, end] (topN null = any rank). Teams never ranked in that range
 * are dropped. Teams in `keep` (highlighted ones) skip the Top N cut, so a
 * highlighted team never disappears. Series keep every column; the chart
 * zooms to the range itself.
 */
export function filterSeries(
  series: BumpSeries[],
  start: number,
  end: number,
  topN: number | null,
  keep: ReadonlySet<string> = NONE,
): BumpSeries[] {
  const out: BumpSeries[] = [];
  for (const s of series) {
    const best = bestRank(s.ranks.slice(start, end + 1));
    if (best === null) continue;
    if (topN != null && best > topN && !keep.has(s.id)) continue;
    out.push(s);
  }
  return out;
}

/** The team's highest (lowest-numbered) rank, or null if never ranked. */
export function bestRank(ranks: (number | null | undefined)[]): number | null {
  let best: number | null = null;
  for (const r of ranks) if (r != null && (best === null || r < best)) best = r;
  return best;
}
