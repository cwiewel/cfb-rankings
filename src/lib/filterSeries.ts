import type { BumpSeries } from '../chart/BumpChart';

const NONE: ReadonlySet<string> = new Set();

/**
 * Narrows series to the columns [start, end] and to the teams that were
 * ranked at or above `topN` at least once in that range (topN null = any rank).
 * Teams never ranked in the range are dropped. Teams in `keep` (highlighted
 * ones) skip the Top N cut, so a highlighted team never disappears.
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
    const ranks = s.ranks.slice(start, end + 1);
    const best = bestRank(ranks);
    if (best === null) continue;
    if (topN != null && best > topN && !keep.has(s.id)) continue;
    out.push({ ...s, ranks, tied: s.tied?.slice(start, end + 1) });
  }
  return out;
}

/** The team's highest (lowest-numbered) rank, or null if never ranked. */
export function bestRank(ranks: (number | null)[]): number | null {
  let best: number | null = null;
  for (const r of ranks) if (r != null && (best === null || r < best)) best = r;
  return best;
}
