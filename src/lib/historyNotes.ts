import { rankChange } from '../chart/BumpChart';
import type { HistorySeason } from '../data/types';

export type HistoryNoteKey = 'rise' | 'fall' | 'from-unranked' | 'top-to-unranked' | 'most-top5' | 'most-ones';

export interface HistoryNoteItem {
  teamId: string;
  /** Season the note is about (for a season-to-season move, the later one). */
  year?: number;
  /** Rank at the start and end of the move; null = unranked. */
  from?: number | null;
  to?: number | null;
  /** Spots gained (positive) or lost, using the app's one rule (`rankChange`). */
  gain?: number;
  /** True when the team entered or left the poll, so `gain` is a minimum ("24+"). */
  open?: boolean;
  /** For counting notes: how many seasons, and which. */
  count?: number;
  years?: number[];
}

export interface HistoryNote {
  key: HistoryNoteKey;
  /** Every team that shares the superlative, best first. */
  items: HistoryNoteItem[];
}

export interface HistoryNotesResult {
  notes: HistoryNote[];
  /** Seasons the notes cover (seasons still in progress are left out). */
  seasons: HistorySeason[];
  /** A season in the range left out because it has no final poll yet. */
  skipped?: HistorySeason;
}

/**
 * Superlatives over the seasons [start, end] of one poll, from final polls
 * (and each season's first poll). A season still in progress is left out: its
 * "final" is only the latest week. Notes with no qualifying team, or whose
 * best value is too common to say anything (one #1 finish each), are left out.
 */
export function historyNotes(all: HistorySeason[], start: number, end: number): HistoryNotesResult {
  const range = all.slice(start, end + 1);
  const seasons = range.filter((s) => !s.inProgress);
  const skipped = range.find((s) => s.inProgress);
  const finals = seasons.map((s) => new Map(s.ranks.filter((e) => e.rank != null).map((e) => [String(e.teamId), e.rank!])));
  const notes: HistoryNote[] = [];

  /** Keeps every item tied for the best score (higher is better). */
  const add = (key: HistoryNoteKey, items: HistoryNoteItem[], score: (i: HistoryNoteItem) => number, minScore = -Infinity) => {
    if (!items.length) return;
    const best = Math.max(...items.map(score));
    if (best < minScore) return;
    // On equal values an open-ended move ranks first (it's at least that big), then the earlier season.
    const tied = items.filter((i) => score(i) === best);
    tied.sort((a, b) => Number(b.open ?? 0) - Number(a.open ?? 0) || (a.year ?? 0) - (b.year ?? 0));
    notes.push({ key, items: tied });
  };

  // Season to season: one final poll to the next season's.
  const moves: HistoryNoteItem[] = [];
  for (let i = 1; i < seasons.length; i++) {
    if (seasons[i]!.year !== seasons[i - 1]!.year + 1) continue;
    const before = finals[i - 1]!;
    const after = finals[i]!;
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const from = before.get(id) ?? null;
      const to = after.get(id) ?? null;
      const gain = -rankChange(from, to, seasons[i]!.pollSize);
      if (gain !== 0) moves.push({ teamId: id, year: seasons[i]!.year, from, to, gain, open: from == null || to == null });
    }
  }
  add('rise', moves.filter((m) => m.gain! > 0), (m) => m.gain!);
  add('fall', moves.filter((m) => m.gain! < 0), (m) => -m.gain!);

  // Within a season: first poll to final poll.
  const within = seasons.flatMap((s) =>
    s.firstLabel === s.lastLabel ? [] : s.ranks.map((e) => ({ teamId: String(e.teamId), year: s.year, from: e.firstRank, to: e.rank })),
  );
  add('from-unranked', within.filter((m) => m.from == null && m.to != null), (m) => -m.to!);
  add('top-to-unranked', within.filter((m) => m.from != null && m.to == null), (m) => -m.from!);

  // Over the seasons: counts of top finishes. Only worth saying when someone did it twice.
  const counts = (test: (rank: number) => boolean) => {
    const c = new Map<string, number[]>();
    finals.forEach((m, i) => {
      for (const [id, r] of m) if (test(r)) c.set(id, [...(c.get(id) ?? []), seasons[i]!.year]);
    });
    return [...c].map(([teamId, years]) => ({ teamId, count: years.length, years }));
  };
  add('most-top5', counts((r) => r <= 5), (i) => i.count!, 2);
  add('most-ones', counts((r) => r === 1), (i) => i.count!, 2);

  // A team that rose from unranked to #2 in one year is often also the biggest
  // season-to-season rise (TCU 2022). Say it once.
  const ids = (k: HistoryNoteKey) =>
    notes.find((n) => n.key === k)?.items.map((i) => `${i.teamId}@${i.year}`).sort().join();
  const drop = new Set<HistoryNoteKey>();
  if (ids('from-unranked') != null && ids('from-unranked') === ids('rise')) drop.add('from-unranked');
  if (ids('top-to-unranked') != null && ids('top-to-unranked') === ids('fall')) drop.add('top-to-unranked');
  return { notes: notes.filter((n) => !drop.has(n.key)), seasons, skipped };
}
