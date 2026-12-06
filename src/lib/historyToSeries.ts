import type { BumpSeries } from '../chart/BumpChart';
import type { HistorySeason, Teams } from '../data/types';
import type { Theme } from '../theme';
import { readableTeamColor } from './color';

/**
 * One bump-chart series per team ranked in any season's final poll; columns are
 * seasons. With a conference, only seasons the team was listed in that
 * conference are shown; the others are gaps (undefined), not "unranked".
 */
export function historyToSeries(seasons: HistorySeason[], teams: Teams, theme: Theme, conference: string | null = null): BumpSeries[] {
  const bySeason = seasons.map((s) => new Map(s.ranks.map((e) => [e.teamId, e])));
  const teamIds = new Set(seasons.flatMap((s) => s.ranks.filter((e) => e.rank != null && (!conference || e.conference === conference)).map((e) => e.teamId)));
  return [...teamIds].map((id) => {
    const team = teams[id];
    return {
      id: String(id),
      name: team?.school ?? `Team ${id}`,
      color: readableTeamColor(team?.color ?? null, team?.altColor ?? null, theme.surface, theme.textMuted),
      ranks: bySeason.map((m) => {
        const e = m.get(id);
        if (!conference) return e?.rank ?? null;
        return e && e.conference === conference ? e.rank : undefined;
      }),
      tied: bySeason.map((m) => m.get(id)?.tied ?? false),
    };
  });
}

/**
 * The `count` teams with the best average final rank over seasons
 * [start, end], used as the multi-season tab's featured teams. A season
 * outside the final poll counts as one spot past its bottom (the app's
 * rankChange rule). Ties go to the team ranked in more seasons, then by name.
 */
export function featuredTeams(seasons: HistorySeason[], series: BumpSeries[], start: number, end: number, count = 3): string[] {
  const span = seasons.slice(start, end + 1);
  if (!span.length) return [];
  return series
    .map((s) => {
      let total = 0;
      let ranked = 0;
      span.forEach((season, i) => {
        const r = s.ranks[start + i];
        if (r != null) ranked++;
        total += r ?? season.pollSize + 1;
      });
      return { id: s.id, name: s.name, avg: total / span.length, ranked };
    })
    .filter((t) => t.ranked > 0)
    .sort((a, b) => a.avg - b.avg || b.ranked - a.ranked || a.name.localeCompare(b.name))
    .slice(0, count)
    .map((t) => t.id);
}
