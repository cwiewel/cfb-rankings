import type { BumpSeries } from '../chart/BumpChart';
import type { HistorySeason, Teams } from '../data/types';
import type { Theme } from '../theme';
import { readableTeamColor } from './color';

/** One bump-chart series per team ranked in any season's final poll; columns are seasons. */
export function historyToSeries(seasons: HistorySeason[], teams: Teams, theme: Theme): BumpSeries[] {
  const bySeason = seasons.map((s) => new Map(s.ranks.filter((e) => e.rank != null).map((e) => [e.teamId, e])));
  const teamIds = new Set(bySeason.flatMap((m) => [...m.keys()]));
  return [...teamIds].map((id) => {
    const team = teams[id];
    return {
      id: String(id),
      name: team?.school ?? `Team ${id}`,
      color: readableTeamColor(team?.color ?? null, team?.altColor ?? null, theme.surface, theme.textMuted),
      ranks: bySeason.map((m) => m.get(id)?.rank ?? null),
      tied: bySeason.map((m) => m.get(id)?.tied ?? false),
    };
  });
}
