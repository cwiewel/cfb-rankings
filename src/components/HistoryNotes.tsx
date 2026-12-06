import { Fragment, useMemo, type ReactNode } from 'react';
import type { HistorySeason } from '../data/types';
import { historyRecord } from './HistoryTooltip';
import { releasePhrase } from '../lib/games';
import { historyNotes, type HistoryNoteItem, type HistoryNoteKey } from '../lib/historyNotes';

interface Props {
  seasons: HistorySeason[];
  /** The CFP's first ranking comes mid-season, so it's named differently. */
  isCfp: boolean;
  /** True while the chart is filtered to a conference; the notes still cover every team. */
  filtered?: boolean;
  /** Selected range of seasons; the notes cover only these. */
  start: number;
  end: number;
  teamName: (id: string) => string;
  onPickTeam: (id: string) => void;
  /** Opens a season on the Season tab. */
  onOpenSeason: (year: number) => void;
  /** Lights up a team's line while its note is hovered; null when none is. */
  onPreviewTeam: (id: string | null) => void;
}

/** Ties beyond this are summed up as "+N more". */
const MAX_LISTED = 4;
const rankText = (r: number | null | undefined) => (r == null ? 'NR' : `#${r}`);

const TITLES: Record<HistoryNoteKey, string> = {
  rise: 'Biggest rise',
  fall: 'Biggest fall',
  'from-unranked': 'Best finish from unranked',
  'top-to-unranked': 'Highest start that ended unranked',
  'most-top5': 'Most top-5 finishes',
  'most-ones': 'Most #1 finishes',
};

const SECTIONS: { title: string; detail: string; keys: HistoryNoteKey[] }[] = [
  { title: 'Season to season', detail: 'each final poll against the year before', keys: ['rise', 'fall'] },
  { title: 'Within a season', detail: 'first poll against the final poll', keys: ['from-unranked', 'top-to-unranked'] },
  { title: 'Over these seasons', detail: 'final polls', keys: ['most-top5', 'most-ones'] },
];

/**
 * Superlatives for the selected poll and seasons: the biggest moves from one
 * final poll to the next, the biggest swings within a season, and who finished
 * near the top most often. Click a team to highlight it, or a year to open it.
 */
export function HistoryNotes({ seasons, isCfp, filtered, start, end, teamName, onPickTeam, onOpenSeason, onPreviewTeam }: Props) {
  const result = useMemo(() => historyNotes(seasons, start, end), [seasons, start, end]);
  const { notes, skipped } = result;
  if (!notes.length || !result.seasons.length) return null;
  const first = result.seasons[0]!.year;
  const last = result.seasons.at(-1)!.year;
  const covered = result.seasons.length;

  const yearLink = (year: number, title = `Open the ${year} season`) => (
    <button type="button" className="note-week" onClick={() => onOpenSeason(year)} title={title}>
      {year}
    </button>
  );
  /** "a", "a and b", "a, b and c" for React nodes. */
  const listing = (parts: ReactNode[]) =>
    parts.map((p, i) => (
      <Fragment key={i}>
        {i > 0 && (i === parts.length - 1 ? ' and ' : ', ')}
        {p}
      </Fragment>
    ));

  /** What happened, in a sentence after the team's name. */
  const sentence = (key: HistoryNoteKey, item: HistoryNoteItem) => {
    const season = seasons.find((s) => s.year === item.year);
    const entry = season?.ranks.find((e) => String(e.teamId) === item.teamId);
    const record = historyRecord(entry);
    const from = rankText(item.from);
    const to = rankText(item.to);
    if (key === 'rise' || key === 'fall') {
      const year = item.year!;
      const before = `${year - 1}`;
      const link = yearLink(year, `${year - 1} final to ${year} final; open ${year}`);
      const lead =
        key === 'rise'
          ? item.from == null
            ? `went from unranked in ${before} to ${to} in `
            : `climbed from ${from} in ${before} to ${to} in `
          : item.to == null
            ? `went from ${from} in ${before} to unranked in `
            : `fell from ${from} in ${before} to ${to} in `;
      return (
        <>
          {lead}
          {link}
          {record ? `, finishing ${record}.` : '.'}
        </>
      );
    }
    if (key === 'from-unranked' || key === 'top-to-unranked') {
      const label = season?.firstLabel ?? 'Preseason';
      const firstPoll = label === 'Preseason' ? releasePhrase(label) : isCfp ? 'the first CFP ranking' : 'the first poll';
      return (
        <>
          started {yearLink(item.year!)}{' '}
          {key === 'from-unranked' ? `unranked in ${firstPoll} and finished ${to}` : `at ${from} in ${firstPoll} and finished unranked`}
          {record ? `, going ${record}.` : '.'}
        </>
      );
    }
    // Counting notes: how often, and which seasons.
    const years = item.years ?? [];
    const what = key === 'most-top5' ? 'finished in the top 5' : 'finished #1';
    if (item.count === covered) return `${what} in all ${covered} seasons.`;
    return (
      <>
        {what} in {item.count} of {covered} seasons ({listing(years.map((y) => yearLink(y)))}).
      </>
    );
  };

  const row = (key: HistoryNoteKey, item: HistoryNoteItem) => (
    <li
      key={`${item.teamId}-${item.year ?? ''}`}
      className="note-sentence"
      onPointerEnter={(e) => e.pointerType !== 'touch' && onPreviewTeam(item.teamId)}
      onPointerLeave={() => onPreviewTeam(null)}
    >
      {item.gain != null && (
        <span className={`change ${item.gain > 0 ? 'up' : 'down'}`}>
          {item.gain > 0 ? '▲' : '▼'}
          {Math.abs(item.gain)}
          {item.open ? '+' : ''}
        </span>
      )}{' '}
      <button type="button" className="mover-team" onClick={() => onPickTeam(item.teamId)} title={`Highlight ${teamName(item.teamId)}`}>
        {teamName(item.teamId)}
      </button>{' '}
      {sentence(key, item)}
    </li>
  );

  return (
    <section className="notes-panel sentence-notes" aria-labelledby="history-notes-title">
      <h2 id="history-notes-title">
        Notes{' '}
        <span className="mover-detail">
          {filtered ? 'all ranked teams, ' : ''}
          {first} to {last}
          {skipped ? `; ${skipped.year} is left out until its final poll` : ''}
        </span>
      </h2>
      {SECTIONS.map((section) => {
        const shown = notes.filter((n) => section.keys.includes(n.key));
        if (!shown.length) return null;
        return (
          <div key={section.title} className="note-section">
            <h3>
              {section.title} <span className="mover-detail">{section.detail}</span>
            </h3>
            <div className="week-movers-groups">
              {shown.map((note) => {
                const listed = note.items.slice(0, MAX_LISTED);
                const more = note.items.length - listed.length;
                return (
                  <div key={note.key} className="mover-group">
                    <h4>{TITLES[note.key]}</h4>
                    <ul>
                      {listed.map((item) => row(note.key, item))}
                      {more > 0 && <li className="mover-detail">+{more} more</li>}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
