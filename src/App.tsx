import { useMemo, useState } from 'react';
import { BumpChart } from './chart/BumpChart';
import { RangeSlider } from './controls/RangeSlider';
import { SegmentedControl, type SegmentOption } from './controls/SegmentedControl';
import { useMediaQuery } from './chart/motion';
import { FiltersDrawer } from './controls/FiltersDrawer';
import { TeamSearch, type SelectedTeam, type TeamOption } from './controls/TeamSearch';
import { KNOWN_ISSUES } from './data/knownIssues';
import { PollTooltip } from './components/PollTooltip';
import { WeekMovers } from './components/WeekMovers';
import { useSeason, useStaticData } from './data/useData';
import type { DataIndex, PollKey, Season, Teams } from './data/types';
import { readableTeamColor } from './lib/color';
import { bestRank, filterSeries } from './lib/filterSeries';
import { maxPollSize, pollToSeries } from './lib/pollToSeries';
import { THEMES, useThemeName } from './theme';

const POLL_ORDER: PollKey[] = ['ap', 'coaches', 'cfp'];
const SHORT_POLL_NAMES: Record<PollKey, string> = { ap: 'AP', coaches: 'Coaches', cfp: 'CFP' };
/** First season CFBD has each poll; used to explain disabled options. */
const POLL_FIRST_SEASON: Record<PollKey, number> = { ap: 1936, coaches: 2001, cfp: 2014 };
const TOP_N_CHOICES = [15, 10, 5];
const MAX_HIGHLIGHTS = 3;
/** Below this width the controls move into a drawer. */
const NARROW_QUERY = '(max-width: 719px)';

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

interface ExplorerProps {
  index: DataIndex;
  teams: Teams;
}

function Explorer({ index, teams }: ExplorerProps) {
  const theme = THEMES[useThemeName()];
  const narrow = useMediaQuery(NARROW_QUERY);
  const [year, setYear] = useState(index.defaultSeason);
  const [wantedPoll, setWantedPoll] = useState<PollKey>('ap');
  /** null = every ranked team. Kept across seasons; ignored when the poll is that small or smaller. */
  const [topN, setTopN] = useState<number | null>(null);
  /** Range is tied to one season + poll; any other key means "full range". */
  const [range, setRange] = useState<{ key: string; start: number; end: number } | null>(null);
  /** Highlighted team ids, kept across seasons and polls. */
  const [highlighted, setHighlighted] = useState<string[]>([]);
  /**
   * Week whose movers are shown. Stored by season + alignKey rather than column,
   * so it carries across polls that have the same week (AP and Coaches).
   */
  const [weekFocus, setWeekFocus] = useState<{ year: number; alignKey: string } | null>(null);

  const { season, loading, error } = useSeason(year);
  const summary = index.seasons.find((s) => s.year === year);

  const pollKey = season ? effectivePoll(season, wantedPoll) : null;
  const poll = season && pollKey ? season.polls[pollKey] : undefined;
  const rangeKey = season && pollKey ? `${season.year}-${pollKey}` : '';
  const lastIndex = poll ? poll.releases.length - 1 : 0;
  const [start, end] = range && range.key === rangeKey ? [range.start, range.end] : [0, lastIndex];

  const pollSize = poll ? maxPollSize(poll) : 25;
  const activeTopN = topN != null && topN < pollSize ? topN : null;

  const allSeries = useMemo(() => (poll ? pollToSeries(poll, teams, theme) : []), [poll, teams, theme]);
  const inRange = useMemo(() => filterSeries(allSeries, start, end, null), [allSeries, start, end]);
  const series = useMemo(
    () => filterSeries(allSeries, start, end, activeTopN, new Set(highlighted)),
    [allSeries, start, end, activeTopN, highlighted],
  );
  const seriesById = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);
  /** Highlighted teams shown only because they're highlighted (they'd fail the Top N cut). */
  const extraHighlighted =
    activeTopN == null ? 0 : series.filter((s) => (bestRank(s.ranks.slice(start, end + 1)) ?? Infinity) > activeTopN).length;
  const releases = poll ? poll.releases.slice(start, end + 1) : [];

  // The first visible week can still be explained (its previous week is just off-screen), but Preseason can't.
  const weekBounds: [number, number] = [Math.max(1, start), end];
  const weekColumn =
    weekFocus && poll && season?.year === weekFocus.year
      ? poll.releases.findIndex((r) => r.alignKey === weekFocus.alignKey)
      : -1;
  const focusedWeek = weekColumn >= weekBounds[0] && weekColumn <= weekBounds[1] ? weekColumn : null;
  const focusWeek = (column: number | null) => {
    const release = column == null ? undefined : poll?.releases[column];
    setWeekFocus(release && season ? { year: season.year, alignKey: release.alignKey } : null);
  };

  // Highlighting a team leaves week mode, so the two color systems never mix.
  const toggleHighlight = (id: string) => {
    setWeekFocus(null);
    setHighlighted((h) => (h.includes(id) ? h.filter((x) => x !== id) : h.length < MAX_HIGHLIGHTS ? [...h, id] : h));
  };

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
    <main className="app">
      <header className="app-header">
        <h1>
          {shownYear} {pollName}
        </h1>
        {poll && (
          <p>
            {series.length - extraHighlighted} teams{activeTopN ? ` that reached the top ${activeTopN}` : ''}
            {extraHighlighted > 0 ? ` (plus ${extraHighlighted} highlighted)` : ''}, {releases[0]?.label} to{' '}
            {releases.at(-1)?.label}. Faint dashed lines are teams outside the poll.{' '}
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
            focusedColumn={focusedWeek}
            onFocusColumn={focusWeek}
            renderTooltip={(hover) => (
              <PollTooltip
                hover={hover}
                poll={poll}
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
              poll={poll}
              column={focusedWeek}
              bounds={weekBounds}
              teamName={(id) => teams[id]?.school ?? `Team ${id}`}
              onStep={focusWeek}
              onPickTeam={(id) => {
                // Picking from the list only ever adds a highlight.
                setWeekFocus(null);
                setHighlighted((h) => (h.includes(id) || h.length >= MAX_HIGHLIGHTS ? h : [...h, id]));
              }}
              onClose={() => focusWeek(null)}
            />
          )}
        </div>
      )}
    </main>
  );
}
