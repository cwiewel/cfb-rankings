import type { BumpSeries } from '../chart/BumpChart';
import type { Teams } from '../data/types';
import type { Theme } from '../theme';
import { colorDistance, isNeutral, readableTeamColor } from './color';

/** Below this distance two highlighted lines are too alike (Ohio State and Georgia share a red). */
const MIN_DISTANCE = 15;
/** Used, in order, when neither of a team's colors stands apart from the teams highlighted before it. */
const FALLBACKS = ['#2a78d6', '#d97706', '#0f9d8a', '#8b5cf6'];

/**
 * Gives highlighted teams colors that can be told apart. The first keeps its
 * team color; a later team whose color is too close to an earlier one's uses
 * its alternate color if that is a real (non-gray) readable color, else the
 * first fallback that is distinct. Other series are returned unchanged.
 */
export function withDistinctHighlights(series: BumpSeries[], highlightedIds: string[], teams: Teams, theme: Theme): BumpSeries[] {
  const byId = new Map(series.map((s) => [s.id, s]));
  const taken: string[] = [];
  const overrides = new Map<string, string>();
  const distinct = (c: string) => taken.every((t) => colorDistance(t, c) >= MIN_DISTANCE);

  for (const id of highlightedIds) {
    const s = byId.get(id);
    if (!s) continue;
    let color = s.color;
    if (!distinct(color)) {
      const alt = teams[id]?.altColor;
      const altLine = alt ? readableTeamColor(alt, null, theme.surface, theme.textMuted) : null;
      const options = [...(altLine && !isNeutral(altLine) ? [altLine] : []), ...FALLBACKS.map((f) => readableTeamColor(f, null, theme.surface, f))];
      color = options.find(distinct) ?? color;
      overrides.set(id, color);
    }
    taken.push(color);
  }
  return overrides.size ? series.map((s) => (overrides.has(s.id) ? { ...s, color: overrides.get(s.id)! } : s)) : series;
}
