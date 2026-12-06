import { useMemo } from 'react';
import type { Poll, RankEntry, Season } from '../data/types';
import { formatRecord, gamesClause, recordAt, releasePhrase } from '../lib/games';
import { seasonNotes, type NoteKey, type NoteMove } from '../lib/seasonNotes';

interface Props {
  /** The season the poll belongs to, for its games. */
  season: Season;
  poll: Poll;
  /** Selected range of releases; the notes cover only these. */
  start: number;
  end: number;
  teamName: (id: string) => string;
  onPickTeam: (id: string) => void;
  /** Opens the week movers panel for a release. */
  onFocusWeek: (column: number) => void;
  /** Shows a week on the chart (as if clicked) while its link is hovered; null when it isn't. */
  onPreviewWeek: (column: number | null) => void;
}

/** Ties beyond this are summed up as "+N more". */
const MAX_LISTED = 4;
const rankText = (e: RankEntry | undefined) => (e ? (e.tied ? `T-${e.rank}` : `#${e.rank}`) : 'NR');

function titleFor(key: NoteKey, first: string, last: string): string {
  switch (key) {
    case 'biggest-rise':
      return 'Biggest rise';
    case 'biggest-fall':
      return 'Biggest fall';
    case 'highest-drop-out':
      return 'Highest-ranked to drop out';
    case 'best-entry':
      return 'Best entry into the poll';
    case 'span-gain':
      return 'Biggest gain';
    case 'span-drop':
      return 'Biggest drop';
    case 'best-unranked-start':
      return `Best in ${last}, unranked in ${first}`;
    case 'best-start-unranked-end':
      return `Best in ${first}, unranked in ${last}`;
  }
}

/** One-week moves; the rest compare the first poll in the range with the last. */
const WEEKLY: NoteKey[] = ['biggest-rise', 'biggest-fall', 'highest-drop-out', 'best-entry'];

/** Notes that show the size of the move; the others are about where a team was or ended up. */
const SHOWS_CHANGE: NoteKey[] = ['biggest-rise', 'biggest-fall', 'span-gain', 'span-drop'];

/**
 * Superlatives for the selected season, poll, and weeks: the biggest one-week
 * moves, entries and exits, and the biggest changes from the first poll in
 * the range to the last. Click a team to highlight it, or a week to see who moved.
 */
export function SeasonNotes({ season, poll, start, end, teamName, onPickTeam, onFocusWeek, onPreviewWeek }: Props) {
  const notes = useMemo(() => seasonNotes(poll, start, end), [poll, start, end]);
  const first = poll.releases[start]?.label ?? '';
  const last = poll.releases[end]?.label ?? '';
  if (!notes.length) return null;

  /** The week a move happened in, as a link: hover previews it on the chart, click opens its movers. */
  const weekLink = (column: number) => (
    <button
      type="button"
      className="note-week"
      onClick={() => onFocusWeek(column)}
      // Touch has no hover: a tap opens the week instead.
      onPointerEnter={(e) => e.pointerType !== 'touch' && onPreviewWeek(column)}
      onPointerLeave={() => onPreviewWeek(null)}
      title={`See who moved in ${poll.releases[column]!.label}`}
    >
      {releasePhrase(poll.releases[column]!.label)}
    </button>
  );

  /** What happened, in a sentence after the team's name: "climbed from #21 to #8 in Week 7, after beating ...". */
  const sentence = (key: NoteKey, m: NoteMove) => {
    const from = rankText(m.from);
    const to = rankText(m.to);
    if (m.column != null) {
      const what =
        key === 'biggest-rise'
          ? m.from
            ? `climbed from ${from} to ${to} in `
            : `jumped into the poll at ${to} in `
          : key === 'best-entry'
            ? `entered the poll at ${to} in `
            : m.to
              ? `fell from ${from} to ${to} in `
              : `dropped out of the poll from ${from} in `;
      const why = gamesClause(season, poll, m.column, Number(m.teamId));
      return (
        <>
          {what}
          {weekLink(m.column)}
          {why ? `, ${why}.` : '.'}
        </>
      );
    }
    // First poll to last: where the team started and ended, and its record if the range ends at the season's end.
    const a = releasePhrase(first);
    const b = releasePhrase(last);
    const what =
      key === 'span-gain'
        ? `climbed from ${from} in ${a} to ${to} in ${b}`
        : key === 'span-drop'
          ? `fell from ${from} in ${a} to ${to} in ${b}`
          : key === 'best-unranked-start'
            ? `was unranked in ${a} and ${to} in ${b}`
            : `was ${from} in ${a} and unranked in ${b}`;
    // "Finishing" only when the range ends at a final poll; mid-season (or this season so far) it's the record then.
    const record = recordAt(season, poll, end, Number(m.teamId));
    const recordText = !record ? '' : poll.releases[end]?.isFinal ? `, finishing ${formatRecord(record)}` : `, with ${/^(8|11|18)(–|$)/.test(formatRecord(record)) ? 'an' : 'a'} ${formatRecord(record)} record`;
    return `${what}${recordText}.`;
  };

  const row = (key: NoteKey, m: NoteMove) => (
    <li key={`${m.teamId}-${m.column ?? ''}`} className="note-sentence">
      {SHOWS_CHANGE.includes(key) && (
        <span className={`change ${m.gain > 0 ? 'up' : 'down'}`}>
          {m.gain > 0 ? '▲' : '▼'}
          {Math.abs(m.gain)}
          {m.open ? '+' : ''}
        </span>
      )}{' '}
      <button type="button" className="mover-team" onClick={() => onPickTeam(m.teamId)} title={`Highlight ${teamName(m.teamId)}`}>
        {teamName(m.teamId)}
      </button>{' '}
      {sentence(key, m)}
    </li>
  );

  return (
    <section className="season-notes notes-panel" aria-labelledby="season-notes-title">
      <h2 id="season-notes-title">
        Season notes{' '}
        <span className="mover-detail">all ranked teams, {first} to {last}</span>
      </h2>
      {[
        { title: 'Week to week', notes: notes.filter((n) => WEEKLY.includes(n.key)) },
        { title: `${first} → ${last}`, notes: notes.filter((n) => !WEEKLY.includes(n.key)) },
      ].map(
        (section) =>
          section.notes.length > 0 && (
            <div key={section.title} className="note-section">
              <h3>{section.title}</h3>
              <div className="week-movers-groups">
                {section.notes.map((note) => {
                  const listed = note.moves.slice(0, MAX_LISTED);
                  const more = note.moves.length - listed.length;
                  return (
                    <div key={note.key} className="mover-group">
                      <h4>{titleFor(note.key, first, last)}</h4>
                      <ul>
                        {listed.map((m) => row(note.key, m))}
                        {more > 0 && <li className="mover-detail">+{more} more</li>}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          ),
      )}
    </section>
  );
}
