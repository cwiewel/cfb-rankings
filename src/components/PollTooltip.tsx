import type { BumpHover, BumpSeries } from '../chart/BumpChart';
import type { Poll, RankEntry, Season } from '../data/types';
import { describeGame, formatRecord, gamesSincePrevious, rankBefore, recordAt } from '../lib/games';

interface Props {
  hover: BumpHover;
  /** The season the poll belongs to, for its games. */
  season: Season;
  poll: Poll;
  /** A second poll to report each team's rank in the same week (e.g. CFP on the AP chart). */
  compare?: { name: string; poll: Poll };
  pollName: string;
  seriesById: Map<string, BumpSeries>;
  highlightedIds: string[];
  maxHighlights: number;
}

const rankLabel = (e: RankEntry) => (e.tied ? `T-${e.rank}` : `#${e.rank}`);

/** " (3 spots higher)" when the other poll ranks the team differently. */
function gapText(here: number, there: number, otherName: string): string {
  if (here === there) return ' (same)';
  const d = Math.abs(here - there);
  return ` (${d} spot${d === 1 ? '' : 's'} ${there < here ? 'higher' : 'lower'} in the ${otherName})`;
}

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

export function PollTooltip({ hover, season, poll, compare, pollName, seriesById, highlightedIds, maxHighlights }: Props) {
  const index = hover.column;
  const release = poll.releases[index];
  const prev = poll.releases[index - 1];
  if (!release) return null;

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
        {release.label}
        <span className="tooltip-sub"> · {hover.unranked ? `dropped out of the ${pollName}` : pollName}</span>
      </div>

      {hover.ids.map((id) => {
        const s = seriesById.get(id);
        const teamId = Number(id);
        const entry = release.ranks.find((e) => e.teamId === teamId);
        const prevEntry = prev?.ranks.find((e) => e.teamId === teamId);
        // The same team in the compared poll that week, if it released one.
        const otherRelease = compare?.poll.releases.find((r) => r.alignKey === release.alignKey);
        const otherEntry = otherRelease?.ranks.find((e) => e.teamId === teamId);
        const otherText = otherRelease
          ? `${compare!.name}: ${otherEntry ? rankLabel(otherEntry) : 'unranked'}${entry && otherEntry ? gapText(entry.rank, otherEntry.rank, compare!.name) : ''}`
          : null;
        // What the team played since the previous poll, and its record so far.
        const games = index > 0 ? gamesSincePrevious(season, poll, index, teamId) : [];
        const record = recordAt(season, poll, index, teamId);
        const idle = index > 0 && record != null && games.length === 0;
        const details = entry
          ? [
              record && record.wins + record.losses + record.ties > 0 ? formatRecord(record) : null,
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
            {otherText && <div className="tooltip-detail tooltip-compare">{otherText}</div>}
            {games.map((tg, i) => (
              <div key={i} className="tooltip-detail">
                {describeGame(tg, rankBefore(poll, index, tg.opponentId))}
              </div>
            ))}
            {idle && <div className="tooltip-detail">Didn't play since {prev!.label}</div>}
            {hover.unranked && prevEntry && (
              <div className="tooltip-detail">
                Was {rankLabel(prevEntry)} in {prev!.label}
                {record ? ` · ${formatRecord(record)}` : ''}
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
