#!/usr/bin/env node
/**
 * Fetches college football poll rankings from the CFBD API and writes
 * normalized static JSON for the front end. The browser never calls CFBD.
 *
 * Two stages:
 *   1. fetch     -> data/raw/rankings/{year}.json, data/raw/games/{year}.json,
 *                   data/raw/teams.json (gitignored cache)
 *   2. normalize -> public/data/seasons/{year}.json, public/data/teams.json, public/data/index.json,
 *                   public/data/history.json (final ranks by season, for the multi-season view)
 *
 * Usage:
 *   node scripts/fetch-rankings.mjs                    backfill FIRST_SEASON..current season
 *   node scripts/fetch-rankings.mjs --year 2007        one season
 *   node scripts/fetch-rankings.mjs --from 2000 --to 2010
 *   node scripts/fetch-rankings.mjs --current          current season only (weekly refresh)
 *   node scripts/fetch-rankings.mjs --offline          no API calls; rebuild from data/raw
 *
 * Flags:
 *   --force   refetch selected seasons even if already cached/written
 *   --teams   refetch /teams even if cached
 *
 * Seasons that already have a raw cache or a public season file are skipped
 * unless --force. The current season is always refetched (it is in progress).
 * Games (/games, one call per season) are fetched the same way, and stored in
 * each season file with the game weeks each poll release reflects.
 *
 * Reads CFBD_API_KEY from the environment, or from .env at the repo root.
 * See docs/DATA_NOTES.md for the API quirks handled here.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_RANKINGS_DIR = path.join(ROOT, 'data/raw/rankings');
const RAW_TEAMS_PATH = path.join(ROOT, 'data/raw/teams.json');
const RAW_GAMES_DIR = path.join(ROOT, 'data/raw/games');
const OUT_DIR = path.join(ROOT, 'public/data');
const OUT_SEASONS_DIR = path.join(OUT_DIR, 'seasons');

const API_BASE = 'https://apinext.collegefootballdata.com';
const FIRST_SEASON = 1936;
const MIN_REMAINING_CALLS = 100;
const REQUEST_DELAY_MS = 250;
const MAX_ATTEMPTS = 4;

/** CFBD poll name -> stable internal key. Every other poll is dropped. */
const POLL_KEYS = {
  'AP Top 25': 'ap',
  'Coaches Poll': 'coaches',
  'Playoff Committee Rankings': 'cfp',
};
const POLL_ORDER = ['ap', 'coaches', 'cfp'];
const STANDARD_POLL_SIZES = [10, 20, 25];
/** The AP poll had no preseason edition before 1950. */
const AP_PRESEASON_FIRST_YEAR = 1950;
const LOGO_SIZE = 128;

// ---------------------------------------------------------------------------
// CLI

function parseArgs(argv) {
  const opts = { force: false, teams: false, offline: false, current: false, from: null, to: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v)) die(`${arg} needs a year`);
      return v;
    };
    switch (arg) {
      case '--force': opts.force = true; break;
      case '--teams': opts.teams = true; break;
      case '--offline': opts.offline = true; break;
      case '--current': opts.current = true; break;
      case '--year': opts.from = opts.to = next(); break;
      case '--from': opts.from = next(); break;
      case '--to': opts.to = next(); break;
      case '-h':
      case '--help':
        console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, ''));
        process.exit(0);
      default: die(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function die(msg) {
  console.error(`error: ${msg}`);
  process.exit(1);
}

/** Season year for "now": Aug–Dec is that year's season; Jan–Jul still belongs to last year's. */
function currentSeason(now = new Date()) {
  return now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
}

function range(from, to) {
  const out = [];
  for (let y = from; y <= to; y++) out.push(y);
  return out;
}

// ---------------------------------------------------------------------------
// Files

const rawSeasonPath = (year) => path.join(RAW_RANKINGS_DIR, `${year}.json`);
const outSeasonPath = (year) => path.join(OUT_SEASONS_DIR, `${year}.json`);
const rawGamesPath = (year) => path.join(RAW_GAMES_DIR, `${year}.json`);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeRaw(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

/**
 * Pretty-prints with 2-space indent but keeps "leaf" objects (no nested
 * objects/arrays, e.g. a single rank entry) on one line. Readable diffs,
 * reasonable size. Output is deterministic, so unchanged data -> unchanged file.
 */
function writeOutput(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = JSON.stringify(data, null, 2).replace(/\{[^{}[\]]*\}/g, (m) => m.replace(/\s*\n\s*/g, ' '));
  const next = `${text}\n`;
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (prev !== next) fs.writeFileSync(file, next);
  return prev !== next;
}

// ---------------------------------------------------------------------------
// API

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadApiKey() {
  if (!process.env.CFBD_API_KEY) {
    try {
      process.loadEnvFile(path.join(ROOT, '.env'));
    } catch {
      // no .env file; rely on the environment (e.g. a GitHub Actions secret)
    }
  }
  const key = process.env.CFBD_API_KEY?.trim();
  if (!key) die('CFBD_API_KEY is not set (add it to .env or the environment)');
  return key;
}

function createClient() {
  const key = loadApiKey();
  const state = { calls: 0, remaining: null };

  async function get(pathAndQuery) {
    if (state.remaining !== null && state.remaining < MIN_REMAINING_CALLS) {
      throw new Error(`Stopping: only ${state.remaining} CFBD calls left this month (minimum ${MIN_REMAINING_CALLS})`);
    }
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (state.calls > 0) await sleep(REQUEST_DELAY_MS);
      state.calls++;
      const res = await fetch(API_BASE + pathAndQuery, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      });
      const remaining = res.headers.get('x-calllimit-remaining');
      if (remaining !== null) state.remaining = Number(remaining);

      if (res.ok) return res.json();
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === MAX_ATTEMPTS) {
        const body = (await res.text()).slice(0, 200);
        throw new Error(`GET ${pathAndQuery} failed: ${res.status} ${res.statusText} ${body}`);
      }
      const wait = 1000 * 2 ** attempt;
      console.warn(`  ${res.status} on ${pathAndQuery}, retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }

  return { get, state };
}

// ---------------------------------------------------------------------------
// Games

/**
 * Order of game weeks within a season: regular week w is w, postseason week w
 * is POSTSEASON_GAMES + w. A release's `gamesThrough` uses the same scale.
 */
const POSTSEASON_GAMES = 100;
/** gamesThrough for a release that reflects every regular-season game but no bowls. */
const THROUGH_REGULAR = POSTSEASON_GAMES - 1;
/** gamesThrough for a release that reflects every game, bowls included. */
const THROUGH_ALL = 999;
/** The AP's final poll came out after the bowls only in 1965 and from 1968 on. */
const apFinalAfterBowls = (year) => year === 1965 || year >= 1968;

const gameKey = (g) => (g.seasonType === 'postseason' ? POSTSEASON_GAMES + g.week : g.week);
const lowerDivision = (c) => (c && c !== 'fbs' ? c : undefined);

/** Completed games involving a team ranked in any poll this season, oldest first, in a compact shape. */
function compactGames(rawGames, rankedIds) {
  return rawGames
    .filter((g) => g.homePoints != null && g.awayPoints != null && (rankedIds.has(g.homeId) || rankedIds.has(g.awayId)))
    .map((g) => {
      const out = {
        week: g.week,
        seasonType: g.seasonType,
        date: g.startDate ? g.startDate.slice(0, 10) : null,
        homeId: g.homeId,
        homeTeam: g.homeTeam,
        homePoints: g.homePoints,
        awayId: g.awayId,
        awayTeam: g.awayTeam,
        awayPoints: g.awayPoints,
        neutral: Boolean(g.neutralSite),
      };
      // Postseason games say what they were. Bowl names in the data carry
      // sponsors and vary by year, so only playoff games are named.
      if (g.seasonType === 'postseason') {
        const p = g.playoff;
        out.event = p ? `CFP ${p.roundName}${p.bowlName ? ` (${p.bowlName})` : ''}` : 'Bowl game';
      }
      // Only lower divisions are noted ("App State (FCS)"); FBS and unknown are left out.
      if (lowerDivision(g.homeClassification)) out.homeDivision = g.homeClassification;
      if (lowerDivision(g.awayClassification)) out.awayDivision = g.awayClassification;
      return out;
    })
    .sort((a, b) => gameKey(a) - gameKey(b) || (a.date ?? '').localeCompare(b.date ?? '') || a.homeId - b.homeId);
}

/**
 * How far a poll's week numbers run ahead of the game weeks they reflect:
 * regular-season poll "Week w" reflects games through game week w - offset.
 * Modern seasons use 1 (poll Week 2 follows game week 1); older seasons,
 * where the AP poll started mid-season, are offset differently. Picks the
 * offset under which ranked teams that lost most often dropped in the next
 * poll, among offsets that cover at least half of the losses.
 */
function detectGameOffset(releases, games) {
  const results = [];
  for (let k = -15; k <= 3; k++) {
    let losses = 0;
    let dropped = 0;
    for (let i = 1; i < releases.length; i++) {
      const r = releases[i];
      const p = releases[i - 1];
      if (r.seasonType !== 'regular' || p.seasonType !== 'regular') continue;
      const before = new Map(p.ranks.map((e) => [e.teamId, e.rank]));
      const after = new Map(r.ranks.map((e) => [e.teamId, e.rank]));
      for (const g of games) {
        if (g.seasonType !== 'regular' || g.week <= p.week - k || g.week > r.week - k) continue;
        for (const [id, pts, opp] of [
          [g.homeId, g.homePoints, g.awayPoints],
          [g.awayId, g.awayPoints, g.homePoints],
        ]) {
          if (pts >= opp || !before.has(id)) continue;
          losses++;
          if ((after.get(id) ?? Infinity) > before.get(id)) dropped++;
        }
      }
    }
    results.push({ k, losses, rate: losses ? dropped / losses : 0 });
  }
  const most = Math.max(0, ...results.map((r) => r.losses));
  const eligible = results.filter((r) => r.losses >= Math.max(3, most / 2));
  if (!eligible.length) return { offset: 1, rate: null };
  eligible.sort((a, b) => b.rate - a.rate || Math.abs(a.k - 1) - Math.abs(b.k - 1));
  return { offset: eligible[0].k, rate: eligible[0].rate };
}

/**
 * Adds the season's games and, on each release, `gamesThrough`: the last game
 * week (see gameKey) the release reflects. The games since the previous
 * release are those with gameKey in (previous gamesThrough, gamesThrough].
 */
function attachGames(year, season, games, warn) {
  season.games = games;
  for (const [key, poll] of Object.entries(season.polls)) {
    const { offset, rate } = detectGameOffset(poll.releases, games);
    if (rate !== null && rate < 0.8) warn(year, `${key}: game-week match is weak (${Math.round(rate * 100)}% of ranked losers dropped)`);
    poll.gameWeekOffset = offset;
    let last = -Infinity;
    for (const r of poll.releases) {
      if (r.seasonType === 'regular') r.gamesThrough = Math.max(0, r.week - offset);
      else if (key === 'cfp') r.gamesThrough = THROUGH_REGULAR; // selection day, before the bowls
      else if (key === 'ap' && !apFinalAfterBowls(year)) r.gamesThrough = THROUGH_REGULAR;
      else r.gamesThrough = THROUGH_ALL;
      if (r.gamesThrough < last) warn(year, `${key} ${r.label}: gamesThrough goes backwards`);
      last = r.gamesThrough;
    }
  }
}

/** Wins, losses, and ties in games through `through` (a gameKey). */
function recordThrough(games, teamId, through) {
  const rec = { wins: 0, losses: 0, ties: 0 };
  for (const g of games) {
    if (gameKey(g) > through) continue;
    const home = g.homeId === teamId;
    if (!home && g.awayId !== teamId) continue;
    const [us, them] = home ? [g.homePoints, g.awayPoints] : [g.awayPoints, g.homePoints];
    if (us > them) rec.wins++;
    else if (us < them) rec.losses++;
    else rec.ties++;
  }
  return rec;
}

// ---------------------------------------------------------------------------
// Normalization

function sortSnapshots(a, b) {
  const typeOrder = (s) => (s.seasonType === 'regular' ? 0 : 1);
  return typeOrder(a) - typeOrder(b) || a.week - b.week;
}

function pollSizeFor(maxRank) {
  return STANDARD_POLL_SIZES.find((s) => s >= maxRank) ?? maxRank;
}

function releaseLabel(pollKey, year, snap, isFinal) {
  if (snap.seasonType === 'postseason') return pollKey === 'cfp' ? 'CFP Final' : 'Final';
  if (isFinal) return 'CFP Final';
  if (snap.week === 1 && pollKey !== 'cfp' && (pollKey !== 'ap' || year >= AP_PRESEASON_FIRST_YEAR)) {
    return 'Preseason';
  }
  return `Week ${snap.week}`;
}

/**
 * Turns one raw CFBD season response into the app's season model.
 * Returns null if the season has none of the polls we keep.
 */
function normalizeSeason(year, raw, warn) {
  // Group raw poll releases by internal key, in release order.
  const byPoll = {};
  for (const snap of [...raw].sort(sortSnapshots)) {
    for (const p of snap.polls) {
      const key = POLL_KEYS[p.poll];
      if (!key) continue;
      (byPoll[key] ??= []).push({ snap, poll: p });
    }
  }
  if (Object.keys(byPoll).length === 0) return null;

  // CFP: keep releases through the one marked isFinal; anything after is a
  // duplicate (2014) — the committee never publishes a post-bowl ranking.
  if (byPoll.cfp) {
    const finalIdx = byPoll.cfp.findIndex((r) => r.poll.isFinal === true);
    if (finalIdx !== -1 && finalIdx < byPoll.cfp.length - 1) {
      byPoll.cfp = byPoll.cfp.slice(0, finalIdx + 1);
    }
  }

  const polls = {};
  for (const key of POLL_ORDER) {
    const entries = byPoll[key];
    if (!entries) continue;

    const releases = entries.map(({ snap, poll }, index) => {
      const isFinal = key === 'cfp' ? poll.isFinal === true : snap.seasonType === 'postseason';
      const sorted = [...poll.ranks].sort(
        (a, b) => a.rank - b.rank || (b.points ?? 0) - (a.points ?? 0) || a.school.localeCompare(b.school),
      );
      const rankCounts = new Map();
      for (const r of sorted) rankCounts.set(r.rank, (rankCounts.get(r.rank) ?? 0) + 1);
      // A 0 across the whole release means "not reported", not "zero".
      const hasPoints = sorted.some((r) => r.points > 0);
      const hasFpv = sorted.some((r) => r.firstPlaceVotes > 0);
      const maxRank = Math.max(...sorted.map((r) => r.rank));
      const label = releaseLabel(key, year, snap, isFinal);

      const seen = new Set();
      for (const r of sorted) {
        if (seen.has(r.teamId)) warn(year, `${key} ${label}: team ${r.teamId} (${r.school}) listed twice`);
        seen.add(r.teamId);
      }
      if (maxRank > 25) warn(year, `${key} ${label}: rank ${maxRank} exceeds 25`);

      return {
        index,
        label,
        seasonType: snap.seasonType,
        week: snap.week,
        // For overlaying polls: releases with the same alignKey came out the
        // same week. A CFP ranking filed under postseason (2020) is selection
        // day, not post-bowl, so it gets its own key.
        alignKey: key === 'cfp' && snap.seasonType === 'postseason' ? 'cfp-selection' : `${snap.seasonType}-${snap.week}`,
        isFinal,
        pollSize: pollSizeFor(maxRank),
        ranks: sorted.map((r) => ({
          teamId: r.teamId,
          rank: r.rank,
          tied: rankCounts.get(r.rank) > 1,
          points: hasPoints ? r.points : null,
          firstPlaceVotes: hasFpv ? r.firstPlaceVotes : null,
          conference: r.conference ?? null,
        })),
      };
    });

    // Consecutive releases with identical rankings usually mean duplicated data.
    for (let i = 1; i < releases.length; i++) {
      const sig = (rel) => rel.ranks.map((r) => `${r.teamId}:${r.rank}`).join(',');
      if (sig(releases[i]) === sig(releases[i - 1])) {
        warn(year, `${key} ${releases[i - 1].label} and ${releases[i].label} are identical`);
      }
    }

    polls[key] = {
      hasPoints: releases.some((r) => r.ranks.some((e) => e.points !== null)),
      hasFirstPlaceVotes: releases.some((r) => r.ranks.some((e) => e.firstPlaceVotes !== null)),
      releases,
    };
  }

  // The AP/Coaches poll after championship weekend should exist whenever the
  // CFP's selection-day ranking does (it lines up with that same week).
  const cfpFinal = polls.cfp?.releases.find((r) => r.isFinal && r.seasonType === 'regular');
  if (cfpFinal) {
    for (const key of ['ap', 'coaches']) {
      const regular = polls[key]?.releases.filter((r) => r.seasonType === 'regular') ?? [];
      const lastWeek = regular.at(-1)?.week ?? 0;
      if (lastWeek < cfpFinal.week) {
        warn(year, `${key} has no poll for week ${cfpFinal.week} (CFP final); last regular poll is week ${lastWeek}`);
      }
    }
  }

  return { year, polls };
}

/** Picks the {size}px light/dark logo URLs from a CFBD logos array. */
function pickLogos(logos) {
  if (!logos?.length) return { logo: null, logoDark: null };
  const find = (dark) =>
    logos.find((u) => u.includes(`/${dark ? 'logos-dark' : 'logos'}/${LOGO_SIZE}/`)) ?? null;
  return { logo: find(false) ?? logos[0], logoDark: find(true) };
}

function buildTeams(seasonFiles, rawTeams, warn) {
  const byId = new Map(rawTeams.map((t) => [t.id, t]));
  const ids = new Set();
  for (const season of seasonFiles) {
    for (const poll of Object.values(season.polls)) {
      for (const rel of poll.releases) for (const r of rel.ranks) ids.add(r.teamId);
    }
  }
  const teams = {};
  const unresolved = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const t = byId.get(id);
    if (!t) {
      unresolved.push(id);
      continue;
    }
    teams[id] = {
      school: t.school,
      abbreviation: t.abbreviation ?? null,
      color: t.color ?? null,
      altColor: t.alternateColor ?? null,
      ...pickLogos(t.logos),
    };
  }
  if (unresolved.length) warn(null, `teamIds missing from /teams: ${unresolved.join(', ')}`);
  return { teams, unresolved };
}

function buildIndex(seasonFiles, curSeason) {
  const seasons = seasonFiles.map((s) => {
    const polls = {};
    for (const [key, p] of Object.entries(s.polls)) {
      polls[key] = {
        releaseCount: p.releases.length,
        hasPoints: p.hasPoints,
        hasFirstPlaceVotes: p.hasFirstPlaceVotes,
      };
    }
    const hasFinal = Object.values(s.polls).some((p) => p.releases.some((r) => r.seasonType === 'postseason'));
    return { year: s.year, inProgress: s.year === curSeason && !hasFinal, polls };
  });
  return {
    defaultSeason: seasons.at(-1)?.year ?? null,
    polls: { ap: 'AP Top 25', coaches: 'Coaches Poll', cfp: 'CFP Rankings' },
    seasons,
  };
}

/**
 * One small file for the multi-season view, so it doesn't need all ~90 season
 * files: for each poll and season, every team ranked in the season's last
 * release (the final poll, or the latest one while the season is in progress),
 * plus teams ranked in the first release but not the last (rank null).
 */
function buildHistory(seasonFiles, index) {
  const polls = {};
  for (const key of POLL_ORDER) {
    polls[key] = [];
    for (const s of seasonFiles) {
      const releases = s.polls[key]?.releases;
      if (!releases?.length) continue;
      const first = releases[0];
      const last = releases.at(-1);
      const firstRank = new Map(first.ranks.map((e) => [e.teamId, e.rank]));
      // Record through the season's last release, when the season has games.
      const record = (teamId) => (s.games && last.gamesThrough != null ? recordThrough(s.games, teamId, last.gamesThrough) : {});
      // Conference as listed in that release (teams change conferences between seasons).
      const ranks = last.ranks.map((e) => ({
        teamId: e.teamId,
        rank: e.rank,
        tied: e.tied,
        firstRank: firstRank.get(e.teamId) ?? null,
        conference: e.conference ?? null,
        ...record(e.teamId),
      }));
      const inLast = new Set(last.ranks.map((e) => e.teamId));
      for (const e of first.ranks) {
        if (!inLast.has(e.teamId)) {
          ranks.push({ teamId: e.teamId, rank: null, tied: false, firstRank: e.rank, conference: e.conference ?? null, ...record(e.teamId) });
        }
      }
      polls[key].push({
        year: s.year,
        inProgress: index.seasons.find((x) => x.year === s.year)?.inProgress ?? false,
        pollSize: last.pollSize,
        firstLabel: first.label,
        lastLabel: last.label,
        ranks,
      });
    }
  }
  return { polls };
}

/** Flags seasons whose regular-season release count is well below nearby seasons. */
function checkReleaseCounts(index, warn) {
  for (const key of POLL_ORDER) {
    const counts = new Map(
      index.seasons
        .filter((s) => s.polls[key] && !s.inProgress)
        .map((s) => [s.year, s.polls[key].releaseCount]),
    );
    for (const [year, count] of counts) {
      const nearby = [];
      for (let y = year - 3; y <= year + 3; y++) if (y !== year && counts.has(y)) nearby.push(counts.get(y));
      if (nearby.length < 3) continue;
      nearby.sort((a, b) => a - b);
      const median = nearby[Math.floor(nearby.length / 2)];
      if (count <= median - 2) warn(year, `${key} has ${count} releases; nearby seasons have ~${median}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Main

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cur = currentSeason();
  let years;
  if (opts.current) years = [cur];
  else years = range(opts.from ?? FIRST_SEASON, opts.to ?? opts.from ?? cur);
  if (years.length === 0) die('empty season range');

  const warnings = [];
  const warn = (year, msg) => warnings.push(year === null ? msg : `${year}: ${msg}`);

  // Stage 1: fetch
  const client = opts.offline ? null : createClient();
  let fetched = 0;
  let skipped = 0;
  let teamsFetched = false;

  async function fetchTeams() {
    console.log('fetch  teams');
    writeRaw(RAW_TEAMS_PATH, await client.get('/teams'));
    teamsFetched = true;
  }

  if (client) {
    for (const year of years) {
      const cached = fs.existsSync(rawSeasonPath(year)) || fs.existsSync(outSeasonPath(year));
      if (cached && !opts.force && year !== cur) {
        skipped++;
        continue;
      }
      process.stdout.write(`fetch  ${year} ... `);
      const data = await client.get(`/rankings?year=${year}`);
      writeRaw(rawSeasonPath(year), data);
      fetched++;
      console.log(`${data.length} snapshots (${client.state.remaining ?? '?'} calls left)`);
    }
    for (const year of years) {
      const out = fs.existsSync(outSeasonPath(year)) ? readJson(outSeasonPath(year)) : null;
      const cached = fs.existsSync(rawGamesPath(year)) || Boolean(out?.games);
      if (cached && !opts.force && year !== cur) continue;
      process.stdout.write(`fetch  ${year} games ... `);
      const data = await client.get(`/games?year=${year}&seasonType=both`);
      writeRaw(rawGamesPath(year), data);
      console.log(`${data.length} games (${client.state.remaining ?? '?'} calls left)`);
    }
    if (opts.teams || !fs.existsSync(RAW_TEAMS_PATH)) await fetchTeams();
  }

  // Stage 2: normalize every selected season that has a raw cache.
  let written = 0;
  let unchanged = 0;
  for (const year of years) {
    if (!fs.existsSync(rawSeasonPath(year))) continue;
    const season = normalizeSeason(year, readJson(rawSeasonPath(year)), warn);
    if (!season) {
      warn(year, 'no AP, Coaches, or CFP polls; no season file written');
      continue;
    }
    // Games come from the raw cache, or else from the season file already on
    // disk (CI has no raw cache for past seasons).
    const rankedIds = new Set(Object.values(season.polls).flatMap((p) => p.releases.flatMap((r) => r.ranks.map((e) => e.teamId))));
    const previous = fs.existsSync(outSeasonPath(year)) ? readJson(outSeasonPath(year)) : null;
    const games = fs.existsSync(rawGamesPath(year)) ? compactGames(readJson(rawGamesPath(year)), rankedIds) : previous?.games;
    if (games) attachGames(year, season, games, warn);
    else warn(year, 'no games cached; season file written without games');
    if (writeOutput(outSeasonPath(year), season)) written++;
    else unchanged++;
  }

  // Rebuild index and teams from every season file on disk, not just the
  // selected ones, so a single-season refresh keeps the full picture.
  const seasonFiles = fs.existsSync(OUT_SEASONS_DIR)
    ? fs
        .readdirSync(OUT_SEASONS_DIR)
        .filter((f) => /^\d{4}\.json$/.test(f))
        .map((f) => readJson(path.join(OUT_SEASONS_DIR, f)))
        .sort((a, b) => a.year - b.year)
    : [];

  const index = buildIndex(seasonFiles, cur);
  writeOutput(path.join(OUT_DIR, 'index.json'), index);
  writeOutput(path.join(OUT_DIR, 'history.json'), buildHistory(seasonFiles, index));
  checkReleaseCounts(index, warn);

  if (fs.existsSync(RAW_TEAMS_PATH)) {
    let teamWarnings = [];
    let result = buildTeams(seasonFiles, readJson(RAW_TEAMS_PATH), (_, m) => teamWarnings.push(m));
    if (result.unresolved.length && client && !teamsFetched) {
      console.log('Some teamIds are missing from the cached /teams; refetching it.');
      await fetchTeams();
      teamWarnings = [];
      result = buildTeams(seasonFiles, readJson(RAW_TEAMS_PATH), (_, m) => teamWarnings.push(m));
    }
    teamWarnings.forEach((m) => warn(null, m));
    writeOutput(path.join(OUT_DIR, 'teams.json'), result.teams);
  } else {
    warn(null, 'no cached /teams response; teams.json not rebuilt (run without --offline)');
  }

  // Summary
  console.log('');
  if (client) {
    console.log(`API calls: ${client.state.calls}, remaining this month: ${client.state.remaining ?? 'unknown'}`);
  }
  console.log(`Seasons fetched: ${fetched}, skipped (cached): ${skipped}`);
  console.log(`Season files written: ${written}, unchanged: ${unchanged}, total on disk: ${seasonFiles.length}`);
  if (warnings.length) {
    console.log(`\n${warnings.length} warning(s):`);
    for (const w of warnings) console.log(`  - ${w}`);
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
