import type { BumpHover, BumpSeries } from '../chart/BumpChart';
import type { Poll, RankEntry } from '../data/types';

interface Props {
  hover: BumpHover;
  poll: Poll;
  /** Index of the chart's first column within poll.releases (the range start). */
  offset: number;
  pollName: string;
  seriesById: Map<string, BumpSeries>;
  highlightedIds: string[];
  maxHighlights: number;
}

const rankLabel = (e: RankEntry) => (e.tied ? `T-${e.rank}` : `#${e.rank}`);

/** Movement since the previous release of the same poll (even if that release is outside the selected range). */
function Change({ poll, index, teamId }: { poll: Poll; index: number; teamId: number }) {
  const prev = poll.releases[index - 1];
  if (!prev) return null;
  const now = poll.releases[index]!.ranks.find((e) => e.teamId === teamId);
  const before = prev.ranks.find((e) => e.teamId === teamId);
  if (!now) return null;
  if (!before) {
    const wasRankedEarlier = poll.releases.slice(0, index - 1).some((r) => r.ranks.some((e) => e.teamId === teamId));
    return <span className="change new">{wasRankedEarlier ? 'Back in' : 'New'}</span>;
  }
  const diff = before.rank - now.rank;
  if (diff === 0) return <span className="change same">No change</span>;
  const up = diff > 0;
  return (
    <span className={`change ${up ? 'up' : 'down'}`} title={`${up ? 'Up' : 'Down'} ${Math.abs(diff)} from ${prev.label}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'up ' : 'down '}</span>
      {Math.abs(diff)}
    </span>
  );
}

export function PollTooltip({ hover, poll, offset, pollName, seriesById, highlightedIds, maxHighlights }: Props) {
  const index = offset + hover.column;
  const release = poll.releases[index];
  const prev = poll.releases[index - 1];
  if (!release) return null;

  const firstId = hover.ids[0]!;
  const isHighlighted = highlightedIds.includes(firstId);
  const hint = isHighlighted
    ? 'Click to remove highlight'
    : highlightedIds.length >= maxHighlights
      ? `Up to ${maxHighlights} highlights; remove one to add another`
      : 'Click to highlight';

  return (
    <>
      <div className="tooltip-title">
        {release.label}
        <span className="tooltip-sub"> · {hover.unranked ? `dropped out of the ${pollName}` : pollName}</span>
      </div>

      {hover.ids.map((id) => {
        const s = seriesById.get(id);
        const teamId = Number(id);
        const entry = release.ranks.find((e) => e.teamId === teamId);
        const prevEntry = prev?.ranks.find((e) => e.teamId === teamId);
        const details = entry
          ? [
              entry.conference,
              entry.points != null ? `${entry.points.toLocaleString()} pts` : null,
              entry.firstPlaceVotes ? `${entry.firstPlaceVotes} first-place vote${entry.firstPlaceVotes === 1 ? '' : 's'}` : null,
            ].filter(Boolean)
          : [];

        return (
          <div key={id} className="tooltip-team">
            <div className="tooltip-row">
              <span className="line-key" style={{ background: s?.color }} aria-hidden="true" />
              <span className="tooltip-value">{entry ? rankLabel(entry) : 'Dropped'}</span>
              <span className="tooltip-name">{s?.name}</span>
              {entry && <Change poll={poll} index={index} teamId={teamId} />}
            </div>
            {hover.unranked && prevEntry && (
              <div className="tooltip-detail">
                Was {rankLabel(prevEntry)} in {prev!.label}
              </div>
            )}
            {details.length > 0 && <div className="tooltip-detail">{details.join(' · ')}</div>}
          </div>
        );
      })}

      <div className="tooltip-hint">{hint}{hover.ids.length > 1 ? ` (${seriesById.get(firstId)?.name})` : ''}</div>
    </>
  );
}
