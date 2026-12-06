import type { DataIndex, Poll, PollKey, Teams } from '../data/types';

/**
 * The shareable part of the view, as stored in the URL hash:
 *
 *   #2007/ap?top=10&from=week-3&to=final&teams=michigan,lsu&week=week-2&conf=sec&compare=1
 *
 * Weeks and teams are readable slugs ("Week 3" -> week-3, "Texas A&M" ->
 * texas-am). Anything at its default is left out; the default view has no hash.
 */
export interface View {
  year: number;
  poll: PollKey;
  /** null = the whole poll. */
  topN: number | null;
  /** Highlighted team ids. */
  teams: string[];
  /** Release label slugs; absent means the ends of the season. */
  from?: string;
  to?: string;
  /** Release label slug of the week whose movers are shown. */
  week?: string;
  /** Conference slug ("sec", "big-ten"); absent means every conference. */
  conference?: string;
  /** Overlay the other poll (CFP on AP/Coaches, AP on CFP) for highlighted teams. */
  compare?: boolean;
}

export interface HashContext {
  index: DataIndex;
  teamIdBySlug: Map<string, string>;
  teamSlugById: Map<string, string>;
  topChoices: number[];
  maxTeams: number;
}

const POLLS: PollKey[] = ['ap', 'coaches', 'cfp'];

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Slug <-> id maps. A team whose slug collides with another keeps its numeric id. */
export function teamSlugMaps(teams: Teams) {
  const counts = new Map<string, number>();
  for (const t of Object.values(teams)) counts.set(slugify(t.school), (counts.get(slugify(t.school)) ?? 0) + 1);
  const teamIdBySlug = new Map<string, string>();
  const teamSlugById = new Map<string, string>();
  for (const [id, t] of Object.entries(teams)) {
    const slug = slugify(t.school);
    const key = counts.get(slug) === 1 ? slug : id;
    teamIdBySlug.set(key, id);
    teamSlugById.set(id, key);
  }
  return { teamIdBySlug, teamSlugById };
}

export function defaultView(index: DataIndex): View {
  return { year: index.defaultSeason, poll: 'ap', topN: null, teams: [] };
}

/** Reads a view from a hash. Unknown seasons, polls, teams, or sizes fall back to defaults. */
export function parseHash(hash: string, ctx: HashContext): View {
  const fallback = defaultView(ctx.index);
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [yearPart, pollPart] = path.split('/');
  const year = Number(yearPart);
  if (!ctx.index.seasons.some((s) => s.year === year)) return fallback;

  const params = new URLSearchParams(query);
  const top = Number(params.get('top'));
  const teams: string[] = [];
  for (const token of (params.get('teams') ?? '').split(',')) {
    const id = ctx.teamIdBySlug.get(token) ?? (ctx.teamSlugById.has(token) ? token : undefined);
    if (id && !teams.includes(id) && teams.length < ctx.maxTeams) teams.push(id);
  }
  const slug = (name: string) => {
    const v = params.get(name);
    return v && /^[a-z0-9-]+$/.test(v) ? v : undefined;
  };

  return {
    year,
    poll: POLLS.includes(pollPart as PollKey) ? (pollPart as PollKey) : 'ap',
    topN: ctx.topChoices.includes(top) ? top : null,
    teams,
    from: slug('from'),
    to: slug('to'),
    week: slug('week'),
    conference: slug('conf'),
    compare: params.get('compare') === '1' || undefined,
  };
}

/** Writes a view as a hash (without the leading #); '' for the default view. */
export function formatHash(view: View, ctx: HashContext): string {
  const params: string[] = [];
  if (view.topN != null) params.push(`top=${view.topN}`);
  if (view.from) params.push(`from=${view.from}`);
  if (view.to) params.push(`to=${view.to}`);
  if (view.teams.length) params.push(`teams=${view.teams.map((id) => ctx.teamSlugById.get(id) ?? id).join(',')}`);
  if (view.week) params.push(`week=${view.week}`);
  if (view.conference) params.push(`conf=${view.conference}`);
  if (view.compare) params.push('compare=1');
  if (view.year === ctx.index.defaultSeason && view.poll === 'ap' && params.length === 0) return '';
  return `${view.year}/${view.poll}${params.length ? `?${params.join('&')}` : ''}`;
}

/** Index of the release whose label matches a slug, or -1. */
export function releaseIndex(poll: Poll, slug: string | undefined): number {
  return slug ? poll.releases.findIndex((r) => slugify(r.label) === slug) : -1;
}

export type Tab = 'season' | 'history';

/** Which tab a hash belongs to: "#history..." is the multi-season tab, anything else the season view. */
export function tabOf(hash: string): Tab {
  return /^#\/?history(?:[/?]|$)/.test(hash) ? 'history' : 'season';
}

/**
 * The multi-season tab's view, stored as
 *
 *   #history/coaches?from=2001&to=2025&top=10&teams=michigan,ohio-state
 *
 * The poll is left out for AP, the seasons when they're the default range.
 * With no `teams`, the tab shows its featured teams; `teams=none` means none.
 */
export interface HistoryViewState {
  poll: PollKey;
  topN: number | null;
  /** Highlighted team ids; null = the tab's featured teams (no `teams` in the URL). */
  teams: string[] | null;
  /** First and last season shown; absent means the default range. */
  from?: number;
  to?: number;
  /** Conference slug ("sec"); absent means every conference. */
  conference?: string;
}

export function parseHistoryHash(hash: string, ctx: HashContext): HistoryViewState {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const pollPart = path.split('/')[1];
  const params = new URLSearchParams(query);
  const top = Number(params.get('top'));
  // "teams=none" (or any list with no known team) is an explicit empty choice.
  const teams: string[] | null = params.has('teams') ? [] : null;
  for (const token of (params.get('teams') ?? '').split(',')) {
    const id = ctx.teamIdBySlug.get(token) ?? (ctx.teamSlugById.has(token) ? token : undefined);
    if (teams && id && !teams.includes(id) && teams.length < ctx.maxTeams) teams.push(id);
  }
  const year = (name: string) => {
    const v = Number(params.get(name));
    return Number.isInteger(v) && ctx.index.seasons.some((s) => s.year === v) ? v : undefined;
  };
  return {
    poll: POLLS.includes(pollPart as PollKey) ? (pollPart as PollKey) : 'ap',
    topN: ctx.topChoices.includes(top) ? top : null,
    teams,
    from: year('from'),
    to: year('to'),
    conference: /^[a-z0-9-]+$/.test(params.get('conf') ?? '') ? params.get('conf')! : undefined,
  };
}

/** Writes the multi-season view as a hash, without the leading #. */
export function formatHistoryHash(view: HistoryViewState, ctx: HashContext): string {
  const params: string[] = [];
  if (view.from != null) params.push(`from=${view.from}`);
  if (view.to != null) params.push(`to=${view.to}`);
  if (view.topN != null) params.push(`top=${view.topN}`);
  if (view.conference) params.push(`conf=${view.conference}`);
  if (view.teams) {
    params.push(`teams=${view.teams.length ? view.teams.map((id) => ctx.teamSlugById.get(id) ?? id).join(',') : 'none'}`);
  }
  return `history${view.poll === 'ap' ? '' : `/${view.poll}`}${params.length ? `?${params.join('&')}` : ''}`;
}
