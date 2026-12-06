import { useEffect, useMemo, useRef, useState } from 'react';
import { BumpChart } from './chart/BumpChart';
import { RangeSlider } from './controls/RangeSlider';
import { SegmentedControl, type SegmentOption } from './controls/SegmentedControl';
import { useMediaQuery } from './chart/motion';
import { FiltersDrawer } from './controls/FiltersDrawer';
import { ShareButton } from './controls/ShareButton';
import { TeamSearch, type SelectedTeam, type TeamOption } from './controls/TeamSearch';
import { KNOWN_ISSUES } from './data/knownIssues';
import { PollTooltip } from './components/PollTooltip';
import { SeasonNotes } from './components/SeasonNotes';
import { WeekMovers } from './components/WeekMovers';
import { useSeason, useStaticData } from './data/useData';
import type { DataIndex, PollKey, Season, Teams } from './data/types';
import { readableTeamColor } from './lib/color';
import { withDistinctHighlights } from './lib/highlightColors';
import { bestRank, filterSeries } from './lib/filterSeries';
import { maxPollSize, pollToSeries } from './lib/pollToSeries';
import { THEMES, useThemeName } from './theme';
import { MAX_HIGHLIGHTS, NARROW_QUERY, POLL_FIRST_SEASON, POLL_ORDER, SHORT_POLL_NAMES, TOP_N_CHOICES } from './config';
import { HistoryExplorer } from './HistoryExplorer';
import {
  formatHash,
  parseHash,
  releaseIndex,
  slugify,
  tabOf,
  teamSlugMaps,
  type HashContext,
  type Tab,
  type View,
} from './lib/viewHash';

const needsSeason = (view: View) => Boolean(view.from || view.to || view.week);

/** A conference as shown in the filter: "FBS Independents" reads as "Independents". */
const conferenceName = (c: string) => c.replace(/^FBS /, '');

/** The user's chosen poll if the season has it, else the first poll it does have. */
function effectivePoll(season: Season, wanted: PollKey): PollKey | null {
  if (season.polls[wanted]) return wanted;
  return POLL_ORDER.find((p) => season.polls[p]) ?? null;
}

export function App() {
  const data = useStaticData();
  if (!data) return <Shell status="Loading…" />;
  if ('error' in data) return <Shell status={data.error} />;
  return <Explorer index={data.index} teams={data.teams} />;
}

function Shell({ status }: { status: string }) {
  return (
    <main className="app">
      <p className="status">{status}</p>
    </main>
  );
}

const TABS: { value: Tab; label: string }[] = [
  { value: 'season', label: 'Season' },
  { value: 'history', label: 'Across seasons' },
];

interface ExplorerProps {
  index: DataIndex;
  teams: Teams;
}

/**
 * Two tabs: one season week by week, and final ranks across seasons. Both stay
 * mounted once opened, so switching tabs keeps each one's settings; the URL
 * hash says which tab is showing.
 */
function Explorer({ index, teams }: ExplorerProps) {
  const hashContext: HashContext = useMemo(
    () => ({ index, ...teamSlugMaps(teams), topChoices: TOP_N_CHOICES, maxTeams: MAX_HIGHLIGHTS }),
    [index, teams],
  );
  const [tab, setTab] = useState<Tab>(() => tabOf(window.location.hash));
  /** The multi-season tab (and its data file) loads the first time it's opened. */
  const [historyOpened, setHistoryOpened] = useState(tab === 'history');
  /**
   * Bumped when the URL changes from outside (Back/Forward, an edited hash).
   * One listener here, not one per tab: React can re-render between separate
   * listeners, and the tab being switched to would write its old settings
   * before its own listener read the new URL.
   */
  const [urlVersion, setUrlVersion] = useState(0);
  useEffect(() => {
    const onHashChange = () => {
      const next = tabOf(window.location.hash);
      setTab(next);
      if (next === 'history') setHistoryOpened(true);
      setUrlVersion((v) => v + 1);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <main className="app">
      <nav className="tabs" aria-label="View">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            className="tab"
            aria-current={tab === t.value ? 'page' : undefined}
            onClick={() => {
              setTab(t.value);
              if (t.value === 'history') setHistoryOpened(true);
            }}
          >
            {t.label}
          </button>
        ))}
        <ShareButton />
      </nav>
      <SeasonExplorer index={index} teams={teams} hashContext={hashContext} active={tab === 'season'} urlVersion={urlVersion} />
      {historyOpened && (
        <HistoryExplorer
          index={index}
          teams={teams}
          hashContext={hashContext}
          active={tab === 'history'}
          urlVersion={urlVersion}
        />
      )}
    </main>
  );
}

interface SeasonExplorerProps extends ExplorerProps {
  hashContext: HashContext;
  /** Only the visible tab writes the URL. */
  active: boolean;
  /** Changes when the URL changes from outside; the tab then reads it. */
  urlVersion: number;
}

/** The season tab: one season and poll, week by week. */
function SeasonExplorer({ index, teams, hashContext, active, urlVersion }: SeasonExplorerProps) {
  const theme = THEMES[useThemeName()];
  const narrow = useMediaQuery(NARROW_QUERY);
  /** The view the page opened with, read from the URL hash. */
  const [initialView] = useState(() => parseHash(window.location.hash, hashContext));
  const [year, setYear] = useState(initialView.year);
  const [wantedPoll, setWantedPoll] = useState<PollKey>(initialView.poll);
  /** null = every ranked team. Kept across seasons; ignored when the poll is that small or smaller. */
  const [topN, setTopN] = useState<number | null>(initialView.topN);
  /** Range is tied to one season + poll; any other key means "full range". */
  const [range, setRange] = useState<{ key: string; start: number; end: number } | null>(null);
  /** Highlighted team ids, kept across seasons and polls. */
  const [highlighted, setHighlighted] = useState<string[]>(initialView.teams);
  /** Conference slug to show, kept across seasons; ignored in a season where no ranked team is in it. */
  const [conference, setConference] = useState<string | null>(initialView.conference ?? null);
  /** Overlay the other poll (CFP on AP/Coaches, AP on CFP) for highlighted teams. */
  const [compare, setCompare] = useState(Boolean(initialView.compare));
  /**
   * Week whose movers are shown. Stored by season + alignKey rather than column,
   * so it carries across polls that have the same week (AP and Coaches).
   */
  const [weekFocus, setWeekFocus] = useState<{ year: number; alignKey: string } | null>(null);
  /**
   * Range and week from a URL, waiting for their season to load (they name
   * releases, which only the season file knows). URL writes pause meanwhile.
   */
  const [pending, setPending] = useState<View | null>(() => (needsSeason(initialView) ? initialView : null));

  // Back/Forward, a pasted link, or an edited URL that lands on this tab: show
  // that view. Done during render, so this tab never writes its old settings
  // over the new URL first.
  const [seenUrl, setSeenUrl] = useState(urlVersion);
  /** Set when the view was just read from the URL: tidying that URL replaces it rather than adding a Back step. */
  const fromUrl = useRef(false);
  if (urlVersion !== seenUrl) {
    setSeenUrl(urlVersion);
    if (tabOf(window.location.hash) === 'season') {
      fromUrl.current = true;
      const view = parseHash(window.location.hash, hashContext);
      setYear(view.year);
      setWantedPoll(view.poll);
      setTopN(view.topN);
      setHighlighted(view.teams);
      setConference(view.conference ?? null);
      setCompare(Boolean(view.compare));
      setRange(null);
      setWeekFocus(null);
      setPending(needsSeason(view) ? view : null);
    }
  }

  const { season, loading, error } = useSeason(year);
  const summary = index.seasons.find((s) => s.year === year);

  const pollKey = season ? effectivePoll(season, wantedPoll) : null;
  const poll = season && pollKey ? season.polls[pollKey] : undefined;
  const rangeKey = season && pollKey ? `${season.year}-${pollKey}` : '';
  const lastIndex = poll ? poll.releases.length - 1 : 0;

  // Resolve a URL's range and week as soon as their season is here. Done during
  // render (not in an effect) so the chart never draws the full range first.
  if (pending && (error || (season && season.year === pending.year))) {
    setPending(null);
    if (poll && season) {
      const from = releaseIndex(poll, pending.from);
      const to = releaseIndex(poll, pending.to);
      if (pending.from || pending.to) {
        const s = from >= 0 ? from : 0;
        const e = to >= 0 ? to : lastIndex;
        if (s < e) setRange({ key: rangeKey, start: s, end: e });
      }
      const week = releaseIndex(poll, pending.week);
      if (week > 0) setWeekFocus({ year: season.year, alignKey: poll.releases[week]!.alignKey });
    }
  }
  const [start, end] = range && range.key === rangeKey ? [range.start, range.end] : [0, lastIndex];

  const pollSize = poll ? maxPollSize(poll) : 25;
  const activeTopN = topN != null && topN < pollSize ? topN : null;

  // Each ranked team's conference in the selected weeks (its latest listing), and
  // the conferences on offer. Teams can change conference between seasons.
  const conferenceByTeam = useMemo(() => {
    const m = new Map<string, string>();
    if (poll) for (let i = start; i <= end; i++) for (const e of poll.releases[i]?.ranks ?? []) if (e.conference) m.set(String(e.teamId), e.conference);
    return m;
  }, [poll, start, end]);
  const conferenceOptions = useMemo(
    () => [...new Set(conferenceByTeam.values())].sort((a, b) => conferenceName(a).localeCompare(conferenceName(b))),
    [conferenceByTeam],
  );
  const activeConference = conference ? (conferenceOptions.find((c) => slugify(c) === conference) ?? null) : null;

  const allSeries = useMemo(() => (poll ? pollToSeries(poll, teams, theme) : []), [poll, teams, theme]);
  const inRange = useMemo(() => filterSeries(allSeries, start, end, null), [allSeries, start, end]);
  const series = useMemo(() => {
    const keep = new Set(highlighted);
    const filtered = filterSeries(allSeries, start, end, activeTopN, keep).filter(
      (s) => !activeConference || keep.has(s.id) || conferenceByTeam.get(s.id) === activeConference,
    );
    return withDistinctHighlights(filtered, highlighted, teams, theme);
  }, [allSeries, start, end, activeTopN, activeConference, conferenceByTeam, highlighted, teams, theme]);
  const seriesById = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);

  // Compare polls: the CFP over AP or Coaches, or AP over the CFP, for highlighted
  // teams. Releases line up by alignKey (CFP "Week 10" and AP "Week 10" follow
  // the same games).
  const comparePollKey: PollKey = pollKey === 'cfp' ? 'ap' : 'cfp';
  const comparePoll = season && pollKey ? season.polls[comparePollKey] : undefined;
  const canCompare = Boolean(comparePoll) && pollKey !== comparePollKey;
  const comparing = compare && canCompare;
  const overlays = useMemo(() => {
    if (!comparing || !poll || !comparePoll) return undefined;
    const byAlign = new Map(comparePoll.releases.map((r) => [r.alignKey, r]));
    return highlighted.map((id) => ({
      id,
      ranks: poll.releases.map((r) => {
        const other = byAlign.get(r.alignKey);
        return other ? (other.ranks.find((e) => String(e.teamId) === id)?.rank ?? null) : undefined;
      }),
    }));
  }, [comparing, poll, comparePoll, highlighted]);
  /** Highlighted teams shown only because they're highlighted (they'd fail the Top N or conference cut). */
  const extraHighlighted = series.filter(
    (s) =>
      (activeTopN != null && (bestRank(s.ranks.slice(start, end + 1)) ?? Infinity) > activeTopN) ||
      (activeConference != null && conferenceByTeam.get(s.id) !== activeConference),
  ).length;
  const releases = poll ? poll.releases.slice(start, end + 1) : [];

  // The first visible week can still be explained (its previous week is just off-screen), but Preseason can't.
  const weekBounds: [number, number] = [Math.max(1, start), end];
  const weekColumn =
    weekFocus && poll && season?.year === weekFocus.year
      ? poll.releases.findIndex((r) => r.alignKey === weekFocus.alignKey)
      : -1;
  const focusedWeek = weekColumn >= weekBounds[0] && weekColumn <= weekBounds[1] ? weekColumn : null;
  /**
   * Week shown on the chart while a season note's week link is hovered, without
   * opening its movers. Tied to the season + poll it was set in.
   */
  const [previewWeek, setPreviewWeek] = useState<{ key: string; column: number } | null>(null);
  const previewColumn = previewWeek && previewWeek.key === rangeKey ? previewWeek.column : null;
  const focusWeek = (column: number | null) => {
    const release = column == null ? undefined : poll?.releases[column];
    setWeekFocus(release && season ? { year: season.year, alignKey: release.alignKey } : null);
  };

  // Highlighting a team leaves week mode, so the two color systems never mix.
  const toggleHighlight = (id: string) => {
    setWeekFocus(null);
    setHighlighted((h) => (h.includes(id) ? h.filter((x) => x !== id) : h.length < MAX_HIGHLIGHTS ? [...h, id] : h));
  };
  // Picking a team from the movers panel or the season notes only ever adds a highlight.
  const pickTeam = (id: string) => {
    setWeekFocus(null);
    setHighlighted((h) => (h.includes(id) || h.length >= MAX_HIGHLIGHTS ? h : [...h, id]));
  };
  const teamName = (id: string) => teams[id]?.school ?? `Team ${id}`;

  // Keep the URL hash in step with the view. Season and poll changes add a
  // history entry (so Back returns to the previous season); smaller changes
  // update the current entry in place.
  const seasonReady = season != null && season.year === year;
  const hash = formatHash(
    {
      year,
      poll: seasonReady && pollKey ? pollKey : wantedPoll,
      topN,
      teams: highlighted,
      from: seasonReady && poll && start > 0 ? slugify(poll.releases[start]!.label) : undefined,
      to: seasonReady && poll && end < lastIndex ? slugify(poll.releases[end]!.label) : undefined,
      week: seasonReady && poll && focusedWeek != null ? slugify(poll.releases[focusedWeek]!.label) : undefined,
      conference: conference ?? undefined,
      compare: compare || undefined,
    },
    hashContext,
  );
  const lastWritten = useRef({ year, poll: wantedPoll, active });
  useEffect(() => {
    if (!active) {
      lastWritten.current.active = false;
      return;
    }
    if (pending) return;
    const next = hash ? `#${hash}` : '';
    const was = lastWritten.current;
    lastWritten.current = { year, poll: wantedPoll, active };
    const adopted = fromUrl.current;
    fromUrl.current = false;
    if (next === window.location.hash) return;
    // Coming back to this tab also counts as a big change, so Back returns to the other tab.
    const big = !adopted && (!was.active || was.year !== year || was.poll !== wantedPoll);
    const url = next || window.location.pathname + window.location.search;
    if (big) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }, [hash, pending, year, wantedPoll, active]);

  // Search covers every team ranked in the selected weeks, ignoring Top N.
  const searchOptions: TeamOption[] = useMemo(
    () => inRange.map((s) => ({ id: s.id, name: s.name, color: s.color, bestRank: bestRank(s.ranks.slice(start, end + 1)) ?? Infinity })),
    [inRange, start, end],
  );
  const selectedTeams: SelectedTeam[] = highlighted.map((id) => {
    const team = teams[id];
    const inView = seriesById.get(id);
    return {
      id,
      name: team?.school ?? `Team ${id}`,
      color: inView?.color ?? readableTeamColor(team?.color ?? null, team?.altColor ?? null, theme.surface, theme.textMuted),
      inView: Boolean(inView),
    };
  });

  const pollOptions: SegmentOption[] = POLL_ORDER.map((p) => {
    const available = Boolean(summary?.polls[p]);
    return {
      value: p,
      label: SHORT_POLL_NAMES[p],
      disabled: !available,
      title: available ? index.polls[p] : `No ${index.polls[p]} data for ${year} (available from ${POLL_FIRST_SEASON[p]})`,
    };
  });

  const topNOptions: SegmentOption[] = [
    { value: 'all', label: `Top ${pollSize}` },
    ...TOP_N_CHOICES.filter((n) => n < pollSize).map((n) => ({ value: String(n), label: `Top ${n}` })),
  ];

  // The AP poll was a Top 20 or Top 10 in older seasons; name it by its real size.
  const pollName = pollKey === 'ap' ? `AP Top ${pollSize}` : pollKey ? index.polls[pollKey] : '';
  const shownYear = season?.year ?? year;
  const dataNote = season && pollKey ? KNOWN_ISSUES[`${season.year}-${pollKey}`] : undefined;
  const filterSummary = [
    year,
    pollKey ? SHORT_POLL_NAMES[pollKey] : null,
    `Top ${activeTopN ?? pollSize}`,
    activeConference ? conferenceName(activeConference) : null,
    comparing ? `vs. ${SHORT_POLL_NAMES[comparePollKey]}` : null,
    releases.length ? `${releases[0]!.label}–${releases.at(-1)!.label}` : null,
    highlighted.length ? `${highlighted.length} highlighted` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const controlFields = (
    <>
      <label className="control">
        <span className="control-label">Season</span>
        <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[...index.seasons].reverse().map((s) => (
            <option key={s.year} value={s.year}>
              {s.year}
              {s.inProgress ? ' (in progress)' : ''}
            </option>
          ))}
        </select>
      </label>

      <SegmentedControl
        label="Poll"
        options={pollOptions}
        value={pollKey ?? wantedPoll}
        onChange={(v) => setWantedPoll(v as PollKey)}
      />

      {poll && (
        <RangeSlider
          label="Weeks"
          steps={poll.releases.map((r) => r.label)}
          value={[start, end]}
          onChange={([s, e]) => setRange({ key: rangeKey, start: s, end: e })}
        />
      )}

      <SegmentedControl
        label="Show"
        options={topNOptions}
        value={activeTopN == null ? 'all' : String(activeTopN)}
        onChange={(v) => setTopN(v === 'all' ? null : Number(v))}
      />

      {canCompare && (
        <label className="control toggle" title={`Dashed lines show highlighted teams in the ${index.polls[comparePollKey]}`}>
          <span className="control-label">Compare</span>
          <span className="toggle-row">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
            {SHORT_POLL_NAMES[comparePollKey]} lines
          </span>
        </label>
      )}

      <label className="control">
        <span className="control-label">Conference</span>
        <select value={activeConference ? slugify(activeConference) : ''} onChange={(e) => setConference(e.target.value || null)}>
          <option value="">All conferences</option>
          {conferenceOptions.map((c) => (
            <option key={c} value={slugify(c)}>
              {conferenceName(c)}
            </option>
          ))}
        </select>
      </label>

      <TeamSearch
        options={searchOptions}
        selected={selectedTeams}
        max={MAX_HIGHLIGHTS}
        onAdd={toggleHighlight}
        onRemove={toggleHighlight}
        onClear={() => setHighlighted([])}
      />
    </>
  );

  return (
    <div hidden={!active}>
      <header className="app-header">
        <h1>
          {shownYear} {pollName}
        </h1>
        {poll && (
          <p>
            {series.length - extraHighlighted} {activeConference ? `${conferenceName(activeConference)} ` : ''}teams
            {activeTopN ? ` that reached the top ${activeTopN}` : ''}
            {extraHighlighted > 0 ? ` (plus ${extraHighlighted} highlighted)` : ''}, {releases[0]?.label} to{' '}
            {releases.at(-1)?.label}. Faint dashed lines are teams outside the poll.{' '}
            {comparing
              ? highlighted.length
                ? `Bold dashed lines with hollow points are the highlighted teams in the ${index.polls[comparePollKey]}. `
                : `Highlight a team to compare its ${SHORT_POLL_NAMES[pollKey!]} and ${SHORT_POLL_NAMES[comparePollKey]} ranks. `
              : ''}
            {narrow
              ? `Tap a point for details; tap it again or tap a team name to highlight (up to ${MAX_HIGHLIGHTS} teams). Tap a week to see who moved.`
              : `Hover for details; click a line, a team name, or search to highlight up to ${MAX_HIGHLIGHTS} teams. Click a week to see who moved.`}
          </p>
        )}
        {dataNote && (
          <p className="data-note">
            <strong>Data note:</strong> {dataNote}
          </p>
        )}
      </header>

      {narrow ? (
        <FiltersDrawer summary={filterSummary}>{controlFields}</FiltersDrawer>
      ) : (
        <div className="controls">{controlFields}</div>
      )}

      {error && <p className="status">{error}</p>}
      {!season && !error && <p className="status">Loading…</p>}
      {season && !poll && <p className="status">No poll data for {season.year}.</p>}
      {poll && (
        <div className={loading ? 'chart-frame stale' : 'chart-frame'} aria-busy={loading}>
          <BumpChart
            key={rangeKey}
            columns={poll.releases.map((r) => r.label)}
            visibleRange={[start, end]}
            emphasizedColumns={poll.releases.flatMap((r, i) => (r.isFinal ? [i] : []))}
            maxRank={Math.max(...releases.map((r) => r.pollSize))}
            series={series}
            highlightedIds={highlighted}
            onToggleHighlight={toggleHighlight}
            overlays={overlays}
            focusedColumn={previewColumn ?? focusedWeek}
            onFocusColumn={focusWeek}
            renderTooltip={(hover) => (
              <PollTooltip
                hover={hover}
                season={season!}
                poll={poll}
                compare={comparing && comparePoll ? { name: SHORT_POLL_NAMES[comparePollKey], poll: comparePoll } : undefined}
                pollName={pollName}
                seriesById={seriesById}
                highlightedIds={highlighted}
                maxHighlights={MAX_HIGHLIGHTS}
              />
            )}
            ariaLabel={`${shownYear} ${pollName} rankings, ${releases[0]?.label} to ${releases.at(-1)?.label}, ${series.length} teams`}
          />
          {focusedWeek != null && (
            <WeekMovers
              season={season!}
              poll={poll}
              column={focusedWeek}
              bounds={weekBounds}
              teamName={teamName}
              onStep={focusWeek}
              onPickTeam={pickTeam}
              onClose={() => focusWeek(null)}
            />
          )}
          <SeasonNotes
            season={season!}
            poll={poll}
            start={start}
            end={end}
            teamName={teamName}
            onPickTeam={pickTeam}
            onFocusWeek={focusWeek}
            onPreviewWeek={(column) => setPreviewWeek(column == null ? null : { key: rangeKey, column })}
          />
        </div>
      )}
    </div>
  );
}
