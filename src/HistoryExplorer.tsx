import { useEffect, useMemo, useRef, useState } from 'react';
import { BumpChart } from './chart/BumpChart';
import { useMediaQuery } from './chart/motion';
import { HistoryNotes } from './components/HistoryNotes';
import { HistoryTooltip } from './components/HistoryTooltip';
import { conferenceName, MAX_HIGHLIGHTS, NARROW_QUERY, POLL_FIRST_SEASON, POLL_ORDER, SHORT_POLL_NAMES, TOP_N_CHOICES } from './config';
import { FiltersDrawer } from './controls/FiltersDrawer';
import { RangeSlider } from './controls/RangeSlider';
import { SegmentedControl, type SegmentOption } from './controls/SegmentedControl';
import { TeamSearch, type SelectedTeam, type TeamOption } from './controls/TeamSearch';
import { useHistory } from './data/useData';
import type { DataIndex, PollKey, Teams } from './data/types';
import { readableTeamColor } from './lib/color';
import { withDistinctHighlights } from './lib/highlightColors';
import { bestRank, filterSeries } from './lib/filterSeries';
import { featuredTeams, historyToSeries } from './lib/historyToSeries';
import { formatHash, formatHistoryHash, parseHistoryHash, slugify, tabOf, type HashContext } from './lib/viewHash';
import { THEMES, useThemeName } from './theme';

/** Seasons shown when the URL doesn't name a range: the latest 10. Longer spans squeeze the columns into spiky lines. */
const DEFAULT_SPAN = 10;
/**
 * Season columns only need room for a year, so they can be narrower than week
 * columns. Phones scroll sideways anyway, so they get wider, gentler columns.
 */
const SEASON_COL = 40;
const SEASON_COL_NARROW = 56;

interface Props {
  index: DataIndex;
  teams: Teams;
  hashContext: HashContext;
  /** Only the visible tab writes the URL. */
  active: boolean;
  /** Changes when the URL changes from outside; the tab then reads it. */
  urlVersion: number;
}

/** The multi-season tab: every team's final rank in each season, as a bump chart. */
export function HistoryExplorer({ index, teams, hashContext, active, urlVersion }: Props) {
  const theme = THEMES[useThemeName()];
  const narrow = useMediaQuery(NARROW_QUERY);
  const history = useHistory();

  const [initialView] = useState(() => parseHistoryHash(window.location.hash, hashContext));
  const [pollKey, setPollKey] = useState<PollKey>(initialView.poll);
  const [topN, setTopN] = useState<number | null>(initialView.topN);
  /** Teams the user chose; null = still showing the featured teams. */
  const [chosen, setChosen] = useState<string[] | null>(initialView.teams);
  /** Conference slug; kept across polls and ranges, ignored where no ranked team is in it. */
  const [conference, setConference] = useState<string | null>(initialView.conference ?? null);
  /** First and last season, by year so the range carries across polls. null = the default range. */
  const [years, setYears] = useState<{ from?: number; to?: number } | null>(
    initialView.from != null || initialView.to != null ? { from: initialView.from, to: initialView.to } : null,
  );

  // Back/Forward or an edited URL that lands on this tab: show that view.
  // Done during render, so this tab never writes its old settings over the new URL.
  const [seenUrl, setSeenUrl] = useState(urlVersion);
  /** Set when the view was just read from the URL: tidying that URL replaces it rather than adding a Back step. */
  // Opened by a link (not a tab click) counts as read from the URL too.
  const fromUrl = useRef(tabOf(window.location.hash) === 'history');
  if (urlVersion !== seenUrl) {
    setSeenUrl(urlVersion);
    if (tabOf(window.location.hash) === 'history') {
      fromUrl.current = true;
      const view = parseHistoryHash(window.location.hash, hashContext);
      setPollKey(view.poll);
      setTopN(view.topN);
      setChosen(view.teams);
      setConference(view.conference ?? null);
      setYears(view.from != null || view.to != null ? { from: view.from, to: view.to } : null);
    }
  }

  const seasons = useMemo(() => (history && !('error' in history) ? history.polls[pollKey] : []), [history, pollKey]);
  const lastIndex = Math.max(0, seasons.length - 1);
  const defaultStart = Math.max(0, seasons.length - DEFAULT_SPAN);
  // Map the chosen years onto this poll's seasons; fall back to the default range if they don't fit.
  let [start, end] = [defaultStart, lastIndex];
  if (years && seasons.length) {
    const s = years.from == null ? defaultStart : seasons.findIndex((x) => x.year >= years.from!);
    const e = years.to == null ? lastIndex : seasons.findLastIndex((x) => x.year <= years.to!);
    if (s >= 0 && e >= 0 && s < e) [start, end] = [s, e];
  }
  const shown = seasons.slice(start, end + 1);
  const pollSize = shown.length ? Math.max(...shown.map((s) => s.pollSize)) : 25;
  const activeTopN = topN != null && topN < pollSize ? topN : null;

  // Conferences of the teams ranked in these seasons' final polls.
  const conferenceOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of seasons.slice(start, end + 1)) for (const e of s.ranks) if (e.rank != null && e.conference) set.add(e.conference);
    return [...set].sort((a, b) => conferenceName(a).localeCompare(conferenceName(b)));
  }, [seasons, start, end]);
  const activeConference = conference ? (conferenceOptions.find((c) => slugify(c) === conference) ?? null) : null;

  const allSeries = useMemo(() => historyToSeries(seasons, teams, theme), [seasons, teams, theme]);
  // With a conference: only the seasons each team spent in it (option A: Texas counts for the SEC from 2024).
  const confSeries = useMemo(
    () => (activeConference ? historyToSeries(seasons, teams, theme, activeConference) : allSeries),
    [activeConference, seasons, teams, theme, allSeries],
  );
  const inRange = useMemo(() => filterSeries(allSeries, start, end, null), [allSeries, start, end]);
  // Until the user picks teams, open with a story: the best average finishes in the range (in the conference, if one is picked).
  const featured = useMemo(() => featuredTeams(seasons, confSeries, start, end, MAX_HIGHLIGHTS), [seasons, confSeries, start, end]);
  const highlighted = chosen ?? featured;
  const series = useMemo(() => {
    const keep = new Set(highlighted);
    // Highlighted teams always show every season, in or out of the conference.
    const allById = new Map(allSeries.map((s) => [s.id, s]));
    const base = activeConference
      ? [...confSeries.filter((s) => !keep.has(s.id)), ...highlighted.flatMap((id) => allById.get(id) ?? [])]
      : allSeries;
    return withDistinctHighlights(filterSeries(base, start, end, activeTopN, keep), highlighted, teams, theme);
  }, [allSeries, confSeries, activeConference, start, end, activeTopN, highlighted, teams, theme]);
  const seriesById = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);
  /** Highlighted teams shown only because they're highlighted (they'd fail the Top N or conference cut). */
  const extraHighlighted = useMemo(() => {
    const confById = new Map(confSeries.map((s) => [s.id, s]));
    return series.filter((s) => {
      if (!highlighted.includes(s.id)) return false;
      const ranks = (confById.get(s.id) ?? (activeConference ? undefined : s))?.ranks.slice(start, end + 1);
      const best = ranks ? bestRank(ranks) : null;
      return best == null || (activeTopN != null && best > activeTopN);
    }).length;
  }, [series, confSeries, highlighted, activeConference, start, end, activeTopN]);

  // Changing a featured team makes the set the user's own.
  const toggleHighlight = (id: string) =>
    setChosen((c) => {
      const h = c ?? featured;
      return h.includes(id) ? h.filter((x) => x !== id) : h.length < MAX_HIGHLIGHTS ? [...h, id] : h;
    });

  // URL: written only while this tab is showing. Opening the tab or changing
  // the poll adds a history entry; other changes update it in place.
  const firstYear = shown[0]?.year;
  const lastYear = shown.at(-1)?.year;
  const isDefaultRange = start === defaultStart && end === lastIndex;
  const hash = formatHistoryHash(
    {
      poll: pollKey,
      topN,
      teams: chosen,
      conference: conference ?? undefined,
      from: seasons.length && !isDefaultRange ? firstYear : years?.from,
      to: seasons.length && !isDefaultRange ? lastYear : years?.to,
    },
    hashContext,
  );
  const lastWritten = useRef<{ active: boolean; poll: PollKey }>({ active: false, poll: pollKey });
  useEffect(() => {
    const was = lastWritten.current;
    lastWritten.current = { active, poll: pollKey };
    if (!active) return;
    const adopted = fromUrl.current;
    fromUrl.current = false;
    const next = `#${hash}`;
    if (next === window.location.hash) return;
    if (!adopted && (!was.active || was.poll !== pollKey)) window.history.pushState(null, '', next);
    else window.history.replaceState(null, '', next);
  }, [hash, active, pollKey]);

  // A season label opens that season on the Season tab, in the same poll, with
  // the same teams highlighted. It goes through the URL, so Back returns here.
  /** Team whose note is hovered; its line lights up on the chart. */
  const [previewTeam, setPreviewTeam] = useState<string | null>(null);
  const openSeasonYear = (year: number) => {
    setPreviewTeam(null);
    const view = { year, poll: pollKey, topN: null, teams: highlighted };
    window.location.hash = formatHash(view, hashContext) || `${year}/${pollKey}`;
  };
  const openSeason = (column: number) => {
    const year = seasons[column]?.year;
    if (year != null) openSeasonYear(year);
  };
  // Picking a team from the notes only ever adds a highlight.
  const pickTeam = (id: string) =>
    setChosen((c) => {
      const h = c ?? featured;
      return h.includes(id) || h.length >= MAX_HIGHLIGHTS ? h : [...h, id];
    });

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

  const pollOptions: SegmentOption[] = POLL_ORDER.map((p) => ({
    value: p,
    label: SHORT_POLL_NAMES[p],
    title: `${index.polls[p]}, ${POLL_FIRST_SEASON[p]} on`,
  }));
  const topNOptions: SegmentOption[] = [
    { value: 'all', label: `Top ${pollSize}` },
    ...TOP_N_CHOICES.filter((n) => n < pollSize).map((n) => ({ value: String(n), label: `Top ${n}` })),
  ];

  const pollName = pollKey === 'ap' ? 'AP poll' : index.polls[pollKey];
  const inProgress = shown.at(-1)?.inProgress ? shown.at(-1) : undefined;
  // Older AP final polls ranked 20 (or 10) teams, so a team outside them shows as NR.
  const smaller = [...new Set(shown.filter((s) => s.pollSize < pollSize).map((s) => s.pollSize))].sort((a, b) => b - a);
  const filterSummary = [
    SHORT_POLL_NAMES[pollKey],
    firstYear != null ? `${firstYear}–${lastYear}` : null,
    `Top ${activeTopN ?? pollSize}`,
    activeConference ? conferenceName(activeConference) : null,
    chosen == null && highlighted.length ? 'featured teams' : highlighted.length ? `${highlighted.length} highlighted` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const controlFields = (
    <>
      <SegmentedControl label="Poll" options={pollOptions} value={pollKey} onChange={(v) => setPollKey(v as PollKey)} />
      {seasons.length > 1 && (
        <RangeSlider
          label="Seasons"
          steps={seasons.map((s) => String(s.year))}
          value={[start, end]}
          onChange={([s, e]) => setYears({ from: seasons[s]!.year, to: seasons[e]!.year })}
        />
      )}
      <SegmentedControl
        label="Show"
        options={topNOptions}
        value={activeTopN == null ? 'all' : String(activeTopN)}
        onChange={(v) => setTopN(v === 'all' ? null : Number(v))}
      />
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
        onClear={() => setChosen([])}
      />
    </>
  );

  return (
    <div hidden={!active}>
      <header className="app-header">
        <h1>
          {SHORT_POLL_NAMES[pollKey]} final rankings{firstYear != null ? `, ${firstYear}–${lastYear}` : ''}
        </h1>
        {shown.length > 0 && (
          <p>
            {series.length - extraHighlighted} {activeConference ? `${conferenceName(activeConference)} ` : ''}teams
            {activeTopN ? ` that finished in the top ${activeTopN}` : ' ranked in a final poll'}
            {extraHighlighted > 0 ? ` (plus ${extraHighlighted} highlighted)` : ''}, {firstYear} to {lastYear}.
            Each point is a team's rank in that season's final {pollName}.
            {inProgress ? ` ${inProgress.year} is still in progress, so it shows the latest poll (${inProgress.lastLabel}).` : ''}
            {smaller.length ? ` Some seasons here ranked only ${smaller.join(' or ')} teams.` : ''}
            {activeConference
              ? ` Lines show only the seasons a team was in the ${conferenceName(activeConference)}; highlighted teams show every season.`
              : ''}
            {chosen == null && featured.length
              ? ` Highlighted: the ${featured.length === 1 ? 'best average finish' : `${featured.length} best average finishes`} over these seasons.`
              : ''}{' '}
            {narrow
              ? `Tap a point for details; tap it again or tap a team name to highlight (up to ${MAX_HIGHLIGHTS} teams). Tap a year to open that season.`
              : `Hover for details; click a line, a team name, or search to highlight up to ${MAX_HIGHLIGHTS} teams. Click a year to open that season.`}
          </p>
        )}
      </header>

      {narrow ? <FiltersDrawer summary={filterSummary}>{controlFields}</FiltersDrawer> : <div className="controls">{controlFields}</div>}

      {history == null && <p className="status">Loading…</p>}
      {history && 'error' in history && <p className="status">{history.error}</p>}
      {shown.length > 0 && (
        <div className="chart-frame">
          <BumpChart
            key={pollKey}
            columns={seasons.map((s) => String(s.year))}
            visibleRange={[start, end]}
            maxRank={pollSize}
            series={series}
            highlightedIds={highlighted}
            onToggleHighlight={toggleHighlight}
            minColumnWidth={narrow ? SEASON_COL_NARROW : SEASON_COL}
            onOpenColumn={openSeason}
            previewIds={previewTeam ? [previewTeam] : undefined}
            openColumnTitle={(i) => `Open the ${seasons[i]?.year} season`}
            unrankedLines="active"
            renderTooltip={(hover) => (
              <HistoryTooltip
                hover={hover}
                seasons={seasons}
                pollName={pollName}
                seriesById={seriesById}
                highlightedIds={highlighted}
                maxHighlights={MAX_HIGHLIGHTS}
              />
            )}
            ariaLabel={`${SHORT_POLL_NAMES[pollKey]} final rankings, ${firstYear} to ${lastYear}, ${series.length} teams`}
          />
          <HistoryNotes
            seasons={seasons}
            isCfp={pollKey === 'cfp'}
            filtered={activeConference != null}
            start={start}
            end={end}
            teamName={(id) => teams[id]?.school ?? `Team ${id}`}
            onPickTeam={pickTeam}
            onOpenSeason={openSeasonYear}
            onPreviewTeam={setPreviewTeam}
          />
        </div>
      )}
    </div>
  );
}
