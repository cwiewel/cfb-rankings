import type { Game, Poll, Season } from '../data/types';

/** A game from one team's side. */
export interface TeamGame {
  game: Game;
  result: 'W' | 'L' | 'T';
  /** The team's points, then the opponent's. */
  us: number;
  them: number;
  opponentId: number;
  opponentName: string;
  /** "FCS", "Div. II", ... for a lower-division opponent. */
  opponentDivision?: string;
  site: 'home' | 'away' | 'neutral';
}

export interface WinLoss {
  wins: number;
  losses: number;
  ties: number;
}

/** Order of game weeks within a season; the same scale as Release.gamesThrough. */
export const gameKey = (g: Game) => (g.seasonType === 'postseason' ? 100 + g.week : g.week);

const DIVISIONS: { [key: string]: string } = { fcs: 'FCS', ii: 'Div. II', iii: 'Div. III', 'ii/iii': 'Div. II/III' };

function teamGame(g: Game, teamId: number): TeamGame | null {
  const home = g.homeId === teamId;
  if (!home && g.awayId !== teamId) return null;
  const us = home ? g.homePoints : g.awayPoints;
  const them = home ? g.awayPoints : g.homePoints;
  const division = home ? g.awayDivision : g.homeDivision;
  return {
    game: g,
    result: us > them ? 'W' : us < them ? 'L' : 'T',
    us,
    them,
    opponentId: home ? g.awayId : g.homeId,
    opponentName: home ? g.awayTeam : g.homeTeam,
    opponentDivision: division ? (DIVISIONS[division] ?? division.toUpperCase()) : undefined,
    site: g.neutral ? 'neutral' : home ? 'home' : 'away',
  };
}

/**
 * The team's games between release `index - 1` and release `index` of a poll:
 * what it played since the previous poll. Empty for the first release, or when
 * the season has no game data.
 */
export function gamesSincePrevious(season: Season, poll: Poll, index: number, teamId: number): TeamGame[] {
  const now = poll.releases[index]?.gamesThrough;
  const before = poll.releases[index - 1]?.gamesThrough;
  if (!season.games || now == null || before == null) return [];
  return season.games.flatMap((g) => {
    const k = gameKey(g);
    const tg = k > before && k <= now ? teamGame(g, teamId) : null;
    return tg ? [tg] : [];
  });
}

/** The team's record through a release (null without game data). */
export function recordAt(season: Season, poll: Poll, index: number, teamId: number): WinLoss | null {
  const through = poll.releases[index]?.gamesThrough;
  if (!season.games || through == null) return null;
  const rec: WinLoss = { wins: 0, losses: 0, ties: 0 };
  for (const g of season.games) {
    if (gameKey(g) > through) continue;
    const tg = teamGame(g, teamId);
    if (tg?.result === 'W') rec.wins++;
    else if (tg?.result === 'L') rec.losses++;
    else if (tg) rec.ties++;
  }
  return rec;
}

export const formatRecord = (r: WinLoss) => `${r.wins}–${r.losses}${r.ties ? `–${r.ties}` : ''}`;

/** Opponent as named in text: "No. 18 Kansas State", "App State (FCS)". */
function opponentText(tg: TeamGame, opponentRank: number | null): string {
  return `${opponentRank != null ? `No. ${opponentRank} ` : ''}${tg.opponentName}${tg.opponentDivision ? ` (${tg.opponentDivision})` : ''}`;
}

/**
 * One game in a sentence, winner's score first: "Beat No. 18 Kansas State
 * 38–28", "Lost to App State (FCS) 34–32 at home". `opponentRank` is the
 * opponent's rank when the game was played (in the previous release).
 */
export function describeGame(tg: TeamGame, opponentRank: number | null): string {
  const opp = opponentText(tg, opponentRank);
  // A bowl or playoff game names itself instead of the site.
  const where = tg.game.event
    ? ` · ${tg.game.event === 'Bowl game' ? 'bowl game' : tg.game.event}`
    : tg.site === 'home'
      ? ' at home'
      : tg.site === 'away'
        ? ' away'
        : ' (neutral site)';
  if (tg.result === 'W') return `Beat ${opp} ${tg.us}–${tg.them}${where}`;
  if (tg.result === 'L') return `Lost to ${opp} ${tg.them}–${tg.us}${where}`;
  return `Tied ${opp} ${tg.us}–${tg.them}${where}`;
}

/** A game in a few characters, the team's score first: "L 32–34 vs. App State", "W 38–31 at Kansas". */
export function shortGame(tg: TeamGame): string {
  const where = tg.site === 'away' ? 'at' : 'vs.';
  return `${tg.result} ${tg.us}–${tg.them} ${where} ${tg.opponentName}`;
}

/** The opponent's rank in the release before `index` (its rank when the game was played), or null. */
export function rankBefore(poll: Poll, index: number, teamId: number): number | null {
  return poll.releases[index - 1]?.ranks.find((e) => e.teamId === teamId)?.rank ?? null;
}
