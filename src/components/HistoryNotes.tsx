import { useMemo } from 'react';
import type { HistorySeason } from '../data/types';
import { historyRecord } from './HistoryTooltip';
import { historyNotes, type HistoryNoteItem, type HistoryNoteKey } from '../lib/historyNotes';

interface Props {
  seasons: HistorySeason[];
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
export function HistoryNotes({ seasons, start, end, teamName, onPickTeam, onOpenSeason, onPreviewTeam }: Props) {
  const result = useMemo(() => historyNotes(seasons, start, end), [seasons, start, end]);
  const { notes, skipped } = result;
  if (!notes.length || !result.seasons.length) return null;
  const first = result.seasons[0]!.year;
  const last = result.seasons.at(-1)!.year;
  const covered = result.seasons.length;

  const row = (key: HistoryNoteKey, item: HistoryNoteItem) => (
    <li
      key={`${item.teamId}-${item.year ?? ''}`}
      onPointerEnter={(e) => e.pointerType !== 'touch' && onPreviewTeam(item.teamId)}
      onPointerLeave={() => onPreviewTeam(null)}
    >
      <button type="button" className="mover-team" onClick={() => onPickTeam(item.teamId)} title={`Highlight ${teamName(item.teamId)}`}>
        {teamName(item.teamId)}
      </button>
      {item.gain != null && (
        <span className={`change ${item.gain > 0 ? 'up' : 'down'}`}>
          {item.gain > 0 ? '▲' : '▼'}
          {Math.abs(item.gain)}
          {item.open ? '+' : ''}
        </span>
      )}
      {item.count != null ? (
        <span className="mover-detail">
          {item.count} of {covered} seasons
        </span>
      ) : (
        <span className="mover-detail">
          {rankText(item.from)} → {rankText(item.to)}
        </span>
      )}
      {item.year != null && <SeasonRecord seasons={seasons} year={item.year} teamId={item.teamId} />}
      {item.year != null && (
        <button
          type="button"
          className="note-week"
          onClick={() => onOpenSeason(item.year!)}
          title={key === 'rise' || key === 'fall' ? `${item.year! - 1} final to ${item.year} final; open ${item.year}` : `Open the ${item.year} season`}
        >
          {item.year}
        </button>
      )}
    </li>
  );

  return (
    <section className="notes-panel" aria-labelledby="history-notes-title">
      <h2 id="history-notes-title">
        Notes{' '}
        <span className="mover-detail">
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

/** The team's record that season ("13–2"), or nothing without game data. */
function SeasonRecord({ seasons, year, teamId }: { seasons: HistorySeason[]; year: number; teamId: string }) {
  const entry = seasons.find((s) => s.year === year)?.ranks.find((e) => String(e.teamId) === teamId);
  const record = historyRecord(entry);
  return record ? <span className="mover-game">{record}</span> : null;
}
