import type { BumpSeries } from '../chart/BumpChart';
import type { Poll, Teams } from '../data/types';
import type { Theme } from '../theme';
import { readableTeamColor } from './color';

/** Converts one poll's releases into bump-chart series, one per team ever ranked. */
export function pollToSeries(poll: Poll, teams: Teams, theme: Theme): BumpSeries[] {
  const entryByRelease = poll.releases.map((rel) => new Map(rel.ranks.map((e) => [e.teamId, e])));
  const teamIds = new Set(poll.releases.flatMap((rel) => rel.ranks.map((e) => e.teamId)));

  return [...teamIds].map((id) => {
    const team = teams[id];
    return {
      id: String(id),
      name: team?.school ?? `Team ${id}`,
      color: readableTeamColor(team?.color ?? null, team?.altColor ?? null, theme.surface, theme.textMuted),
      ranks: entryByRelease.map((m) => m.get(id)?.rank ?? null),
      // From the poll itself, so a tie still shows when the partner is filtered out.
      tied: entryByRelease.map((m) => m.get(id)?.tied ?? false),
    };
  });
}

/** The tallest poll in the season (pollSize can change mid-season, e.g. 1961). */
export function maxPollSize(poll: Poll): number {
  return Math.max(...poll.releases.map((r) => r.pollSize));
}
