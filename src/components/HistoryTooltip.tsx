import type { BumpHover, BumpSeries } from '../chart/BumpChart';
import type { HistoryEntry, HistorySeason } from '../data/types';

interface Props {
  hover: BumpHover;
  seasons: HistorySeason[];
  pollName: string;
  seriesById: Map<string, BumpSeries>;
  highlightedIds: string[];
  maxHighlights: number;
}

const rankLabel = (e: HistoryEntry) => (e.rank == null ? 'NR' : e.tied ? `T-${e.rank}` : `#${e.rank}`);
/** "13–2", or null when the season has no game data. */
export const historyRecord = (e: HistoryEntry | undefined) =>
  e?.wins == null ? null : `${e.wins}–${e.losses}${e.ties ? `–${e.ties}` : ''}`;

/** Change from the previous season's final poll, when the team was ranked in both. */
function Change({ prev, now }: { prev: HistorySeason | undefined; now: HistoryEntry }) {
  const before = prev?.ranks.find((e) => e.teamId === now.teamId && e.rank != null);
  if (!prev || now.rank == null) return null;
  if (!before) return <span className="change new">Unranked in {prev.year}</span>;
  const diff = before.rank! - now.rank;
  if (diff === 0) return <span className="change same">Same as {prev.year}</span>;
  const up = diff > 0;
  return (
    <span className={`change ${up ? 'up' : 'down'}`} title={`${up ? 'Up' : 'Down'} ${Math.abs(diff)} from ${prev.year}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'up ' : 'down '}</span>
      {Math.abs(diff)}
    </span>
  );
}

/** Tooltip for the multi-season chart: a team's final rank in one season, with its first-poll rank. */
export function HistoryTooltip({ hover, seasons, pollName, seriesById, highlightedIds, maxHighlights }: Props) {
  const season = seasons[hover.column];
  if (!season) return null;
  const prev = seasons[hover.column - 1];

  const firstId = hover.ids[0]!;
  const isHighlighted = highlightedIds.includes(firstId);
  const action = { pointer: 'Click', touch: 'Tap again', keyboard: 'Press Enter' }[hover.source];
  const hint = isHighlighted
    ? `${action} to remove highlight`
    : highlightedIds.length >= maxHighlights
      ? `Up to ${maxHighlights} highlights; remove one to add another`
      : `${action} to highlight`;

  return (
    <>
      <div className="tooltip-title">
        {season.year} {season.lastLabel}
        <span className="tooltip-sub">
          {' '}
          · {hover.unranked ? `not in the ${pollName}` : pollName}
          {season.inProgress ? ' (season in progress)' : ''}
        </span>
      </div>

      {hover.ids.map((id) => {
        const s = seriesById.get(id);
        const entry: HistoryEntry = season.ranks.find((e) => e.teamId === Number(id)) ?? {
          teamId: Number(id),
          rank: null,
          tied: false,
          firstRank: null,
        };
        const record = historyRecord(entry);
        const first =
          season.firstLabel === season.lastLabel
            ? null
            : entry.firstRank != null
              ? `${season.firstLabel}: #${entry.firstRank}`
              : `Unranked in ${season.firstLabel}`;
        return (
          <div key={id} className="tooltip-team">
            <div className="tooltip-row">
              <span className="line-key" style={{ background: s?.color }} aria-hidden="true" />
              <span className="tooltip-value">{rankLabel(entry)}</span>
              <span className="tooltip-name">{s?.name}</span>
              <Change prev={prev} now={entry} />
            </div>
            {(record || first) && (
              <div className="tooltip-detail">
                {[record && (season.inProgress ? `${record} so far` : record), first].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        );
      })}

      <div className="tooltip-hint">
        {hint}
        {hover.ids.length > 1 ? ` (${seriesById.get(firstId)?.name})` : ''}
      </div>
    </>
  );
}
