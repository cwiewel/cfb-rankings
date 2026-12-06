import { moveKind, rankChange } from '../chart/BumpChart';
import type { Poll, RankEntry, Season } from '../data/types';
import { describeGame, gamesSincePrevious, rankBefore, shortGame } from '../lib/games';

interface Props {
  /** The season the poll belongs to, for its games. */
  season: Season;
  poll: Poll;
  /** Release index being explained; compared with the release before it. */
  column: number;
  /** First and last release the user can step to. */
  bounds: [number, number];
  teamName: (id: string) => string;
  onStep: (column: number) => void;
  onPickTeam: (id: string) => void;
  onClose: () => void;
}

interface Move {
  id: string;
  prev: RankEntry | undefined;
  now: RankEntry | undefined;
}

const SHOWN = 3;
const rankLabel = (e: RankEntry) => (e.tied ? `T-${e.rank}` : `#${e.rank}`);

/**
 * The story of one week: biggest rises and falls, and who entered or left the
 * poll. Covers the whole poll, not just the teams the Top N filter shows.
 */
export function WeekMovers({ season, poll, column, bounds, teamName, onStep, onPickTeam, onClose }: Props) {
  const release = poll.releases[column];
  const prevRelease = poll.releases[column - 1];
  if (!release || !prevRelease) return null;

  const before = new Map(prevRelease.ranks.map((e) => [String(e.teamId), e]));
  const after = new Map(release.ranks.map((e) => [String(e.teamId), e]));
  const moves: Move[] = [...new Set([...before.keys(), ...after.keys()])].map((id) => ({
    id,
    prev: before.get(id),
    now: after.get(id),
  }));
  const of = (kind: string) => moves.filter((m) => moveKind(m.prev?.rank, m.now?.rank) === kind);
  const change = (m: Move) => rankChange(m.prev?.rank, m.now?.rank, release.pollSize);
  const delta = (m: Move) => Math.abs(change(m));
  /** Entering or leaving the poll is measured from just past the last spot, so it's a minimum ("21+"). */
  const open = (m: Move) => !m.prev || !m.now;

  // Equal moves: an open-ended one ranks first (it's at least that big), then the higher-ranked team.
  const rises = [...of('up'), ...of('new')].sort(
    (a, b) => delta(b) - delta(a) || Number(open(b)) - Number(open(a)) || a.now!.rank - b.now!.rank,
  );
  const falls = [...of('down'), ...of('dropped')].sort(
    (a, b) => delta(b) - delta(a) || Number(open(b)) - Number(open(a)) || a.prev!.rank - b.prev!.rank,
  );
  const entered = of('new').sort((a, b) => a.now!.rank - b.now!.rank);
  const dropped = of('dropped').sort((a, b) => a.prev!.rank - b.prev!.rank);

  const team = (m: Move) => (
    <button type="button" className="mover-team" onClick={() => onPickTeam(m.id)} title={`Highlight ${teamName(m.id)}`}>
      {teamName(m.id)}
    </button>
  );
  const rankOrNR = (e: RankEntry | undefined) => (e ? rankLabel(e) : 'NR');
  const moveRow = (m: Move, dir: 'up' | 'down') => (
    <li key={m.id}>
      {team(m)}{' '}
      <span className={`change ${dir}`}>
        {dir === 'up' ? '▲' : '▼'}
        {delta(m)}
        {open(m) ? '+' : ''}
      </span>{' '}
      <span className="mover-detail">
        {rankOrNR(m.prev)} → {rankOrNR(m.now)}
      </span>
      <GamesSince season={season} poll={poll} column={column} teamId={Number(m.id)} />
    </li>
  );

  const groups = [
    { title: 'Biggest rises', kind: 'up', items: rises.slice(0, SHOWN).map((m) => moveRow(m, 'up')) },
    { title: 'Biggest falls', kind: 'down', items: falls.slice(0, SHOWN).map((m) => moveRow(m, 'down')) },
    {
      title: 'New in the poll',
      kind: 'new',
      items: entered.map((m) => (
        <li key={m.id}>
          {team(m)} <span className="mover-detail">at {rankLabel(m.now!)}</span>
        </li>
      )),
    },
    {
      title: 'Dropped out',
      kind: 'dropped',
      items: dropped.map((m) => (
        <li key={m.id}>
          {team(m)} <span className="mover-detail">was {rankLabel(m.prev!)}</span>
        </li>
      )),
    },
  ];

  return (
    <section className="week-movers" aria-labelledby="week-movers-title">
      <div className="week-movers-header">
        <h2 id="week-movers-title">
          {release.label} movers <span className="mover-detail">compared with {prevRelease.label}</span>
        </h2>
        <div className="week-movers-nav">
          <button type="button" onClick={() => onStep(column - 1)} disabled={column <= bounds[0]} aria-label="Previous week">
            ‹
          </button>
          <button type="button" onClick={() => onStep(column + 1)} disabled={column >= bounds[1]} aria-label="Next week">
            ›
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <div className="week-movers-groups">
        {groups.map((g) => (
          <div key={g.title} className="mover-group">
            <h3>
              <span className={`mover-swatch ${g.kind}`} aria-hidden="true" />
              {g.title}
            </h3>
            {g.items.length ? <ul>{g.items}</ul> : <p className="mover-detail">None</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * The team's games since the previous poll, in short form ("L 32–34 vs. App
 * State"), with the full sentence on hover. Nothing without game data.
 */
export function GamesSince({ season, poll, column, teamId }: { season: Season; poll: Poll; column: number; teamId: number }) {
  const games = gamesSincePrevious(season, poll, column, teamId);
  if (!season.games || poll.releases[column]?.gamesThrough == null) return null;
  if (!games.length) return <span className="mover-game">idle</span>;
  return (
    <span className="mover-game" title={games.map((tg) => describeGame(tg, rankBefore(poll, column, tg.opponentId))).join('\n')}>
      {games.map((tg) => shortGame(tg, rankBefore(poll, column, tg.opponentId))).join(', ')}
    </span>
  );
}
