/** Shapes of the static JSON written by scripts/fetch-rankings.mjs. See project.md. */

export type PollKey = 'ap' | 'coaches' | 'cfp';

export interface RankEntry {
  teamId: number;
  rank: number;
  tied: boolean;
  /** null when this release didn't report points. */
  points: number | null;
  /** null when this release didn't report first-place votes. */
  firstPlaceVotes: number | null;
  conference: string | null;
}

export interface Release {
  index: number;
  label: string;
  seasonType: 'regular' | 'postseason';
  week: number;
  alignKey: string;
  isFinal: boolean;
  /** 10, 20, or 25 depending on the era. */
  pollSize: number;
  ranks: RankEntry[];
}

export interface Poll {
  hasPoints: boolean;
  hasFirstPlaceVotes: boolean;
  releases: Release[];
}

export interface Season {
  year: number;
  polls: Partial<Record<PollKey, Poll>>;
}

export interface Team {
  school: string;
  abbreviation: string | null;
  color: string | null;
  altColor: string | null;
  logo: string | null;
  logoDark: string | null;
}

/** Keyed by teamId (as a string, since it's a JSON object key). */
export type Teams = Record<string, Team>;

export interface SeasonSummary {
  year: number;
  inProgress: boolean;
  polls: Partial<Record<PollKey, { releaseCount: number; hasPoints: boolean; hasFirstPlaceVotes: boolean }>>;
}

export interface DataIndex {
  defaultSeason: number;
  polls: Record<PollKey, string>;
  seasons: SeasonSummary[];
}
