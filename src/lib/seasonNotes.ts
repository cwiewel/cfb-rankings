import { rankChange } from '../chart/BumpChart';
import type { Poll, RankEntry } from '../data/types';

/** One team's move between two polls. Either end may be unranked. */
export interface NoteMove {
  teamId: string;
  from: RankEntry | undefined;
  to: RankEntry | undefined;
  /** Spots gained (positive) or lost (negative), using the app's one rule (`rankChange`). */
  gain: number;
  /** True when the team entered or left the poll, so `gain` is a minimum ("21+"). */
  open: boolean;
  /** Release the move ended in, for one-week moves. */
  column?: number;
}

export type NoteKey =
  | 'biggest-rise'
  | 'biggest-fall'
  | 'highest-drop-out'
  | 'best-entry'
  | 'span-gain'
  | 'span-drop'
  | 'best-unranked-start'
  | 'best-start-unranked-end';

export interface SeasonNote {
  key: NoteKey;
  /** Every team that shares the superlative, best first. */
  moves: NoteMove[];
}

/**
 * Superlatives for one poll over the releases `start`..`end`. One-week moves
 * only count weeks whose previous poll is also in the range. Covers the whole
 * poll, not just the teams the Top N filter shows. Notes with no qualifying
 * team are left out.
 */
export function seasonNotes(poll: Poll, start: number, end: number): SeasonNote[] {
  const releases = poll.releases;
  const byTeam = (c: number) => new Map(releases[c]!.ranks.map((e) => [String(e.teamId), e]));
  const move = (from: RankEntry | undefined, to: RankEntry | undefined, teamId: string, pollSize: number, column?: number): NoteMove => ({
    teamId,
    from,
    to,
    gain: -rankChange(from?.rank, to?.rank, pollSize),
    open: !from || !to,
    column,
  });
  const between = (a: number, b: number, column?: number) => {
    const before = byTeam(a);
    const after = byTeam(b);
    return [...new Set([...before.keys(), ...after.keys()])].map((id) =>
      move(before.get(id), after.get(id), id, releases[b]!.pollSize, column),
    );
  };

  const weekly: NoteMove[] = [];
  for (let c = start + 1; c <= end; c++) weekly.push(...between(c - 1, c, c));
  const span = between(start, end);

  const notes: SeasonNote[] = [];
  /** Keeps every move tied for the best score (higher is better), ordered by `order`. */
  const add = (key: NoteKey, moves: NoteMove[], score: (m: NoteMove) => number, order: (a: NoteMove, b: NoteMove) => number) => {
    if (!moves.length) return;
    const best = Math.max(...moves.map(score));
    notes.push({ key, moves: moves.filter((m) => score(m) === best).sort(order) });
  };
  // On equal values an open-ended move ranks first (it's at least that big), matching the week movers panel.
  const openFirst = (a: NoteMove, b: NoteMove) => Number(b.open) - Number(a.open);
  const byColumn = (a: NoteMove, b: NoteMove) => (a.column ?? 0) - (b.column ?? 0);

  add('biggest-rise', weekly.filter((m) => m.gain > 0), (m) => m.gain, (a, b) => openFirst(a, b) || byColumn(a, b));
  add('biggest-fall', weekly.filter((m) => m.gain < 0), (m) => -m.gain, (a, b) => openFirst(a, b) || byColumn(a, b));
  add('highest-drop-out', weekly.filter((m) => m.from && !m.to), (m) => -m.from!.rank, byColumn);
  add('best-entry', weekly.filter((m) => !m.from && m.to), (m) => -m.to!.rank, byColumn);

  const rankedBoth = span.filter((m) => m.from && m.to);
  const byStartRank = (a: NoteMove, b: NoteMove) => a.from!.rank - b.from!.rank;
  add('span-gain', rankedBoth.filter((m) => m.gain > 0), (m) => m.gain, byStartRank);
  add('span-drop', rankedBoth.filter((m) => m.gain < 0), (m) => -m.gain, byStartRank);
  add('best-unranked-start', span.filter((m) => !m.from && m.to), (m) => -m.to!.rank, () => 0);
  add('best-start-unranked-end', span.filter((m) => m.from && !m.to), (m) => -m.from!.rank, () => 0);

  // The highest-ranked drop-out is often also the biggest fall (and the best
  // entry the biggest rise). Say each move once: drop it from the drop-out (or
  // entry) note when the fall (or rise) note already lists it, and drop the
  // note if nothing is left.
  const listed = (k: NoteKey) => new Set(notes.find((n) => n.key === k)?.moves.map((m) => `${m.teamId}@${m.column}`));
  const covered: Partial<Record<NoteKey, Set<string>>> = {
    'highest-drop-out': listed('biggest-fall'),
    'best-entry': listed('biggest-rise'),
  };
  return notes.flatMap((n) => {
    const seen = covered[n.key];
    if (!seen) return [n];
    const moves = n.moves.filter((m) => !seen.has(`${m.teamId}@${m.column}`));
    return moves.length ? [{ ...n, moves }] : [];
  });
}
