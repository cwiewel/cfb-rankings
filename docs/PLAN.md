# CFB Rankings Over Time

An interactive web app that visualizes college football poll rankings week by week across a season, so you can see how teams rise, fall, and drop out of the poll. Inspired by r/hockey's "wins above league average" charts, adapted for ordinal poll rankings.

The core story it should tell well: a team starts the season highly ranked (often on preseason hype) and then falls, or an unranked team climbs to the top.

## Goals

- Show a full season of poll rankings as a **bump chart** (rank on the y-axis, poll releases on the x-axis).
- Make a 25+ line chart readable through filtering, highlighting, and search.
- Support the major polls: AP, Coaches, and CFP.
- Ship as a static site on GitHub Pages with no API key exposed to the browser.

## Non-goals (v1)

- Multi-season views (see Stretch Goals).
- Points-based y-axis (see Stretch Goals).
- FCS or non-major polls.
- Live, real-time updates. Weekly refresh is enough.

---

## Data

### Source

CollegeFootballData (CFBD) API, `GET /rankings`. Docs: https://apinext.collegefootballdata.com

Each ranking entry includes: `rank`, `teamId`, `school`, `conference`, `firstPlaceVotes`, `points`. Each poll snapshot includes `poll` (name) and `isFinal`. See `DATA_NOTES.md` for what these fields actually contain and which seasons have them.

**API key:** Free tier is 1,000 calls/month. A .edu email qualifies for the Academic tier (3,000/month). Either is sufficient. Key is passed as `Authorization: Bearer <key>`.

**Key handling (hard requirement):** CFBD terms prohibit exposing the key in public code. The browser never calls CFBD. A build-time script fetches data and writes static JSON into the repo.

### Verified data facts (details in `DATA_NOTES.md`)

1. **One call per season.** `GET /rankings?year=YYYY` returns every week and every poll; `GET /games?year=YYYY&seasonType=both` adds the season's games. A full backfill is 183 calls (91 seasons of each, plus `/teams`).
2. **No "others receiving votes."** Only ranked teams come back, so the NR band uses a single NR level and points mode can't place unranked teams.
3. **Preseason and final.** Regular week 1 is the preseason poll (AP had no preseason poll before 1950), regular week N is the poll after week N−1's games, and postseason is the post-bowl final. The CFP's selection-day ranking is the one marked `isFinal`.
4. **Poll names.** `AP Top 25` → `ap`, `Coaches Poll` → `coaches`, `Playoff Committee Rankings` → `cfp`. BCS, FCS, and Division II/III polls are dropped.
5. **Teams.** `/teams` has colors for every team and logos for most. 28 ever-ranked teams, all programs that no longer play, have no logo.
6. **Ties.** Tied teams share a rank and the next rank is skipped, so a poll can have 26 entries.

Things that changed the plan:
- **Coaches Poll coverage starts in 2001** in CFBD, not 1950.
- **Poll size varies by era:** AP was a Top 20 for most seasons before 1989 and a Top 10 in 1962–1967. Each release stores its own `pollSize`.
- **Points** exist for AP from 2014 and Coaches from 2001. AP first-place votes go back to 2001. CFP has neither.
- **Known gaps:** 2007 is missing its Dec 2 post-championship poll, and the 2001 "Final" is a copy of the pre-bowl poll. Other smaller issues are listed in `DATA_NOTES.md`.

### Pipeline

```
scripts/fetch-rankings.mjs   (plain Node, no dependencies)
  reads CFBD_API_KEY from the environment or .env (gitignored)
  stage 1: fetches /rankings per season and /teams into data/raw/ (gitignored cache)
  stage 2: normalizes into the model below
    writes public/data/seasons/{year}.json
    writes public/data/teams.json (ever-ranked teams only)
    writes public/data/index.json (available seasons + polls per season)
    writes public/data/history.json (final ranks by season, for the multi-season tab)
```

- Backfill is done: all 91 seasons (AP 1936–2026, Coaches 2001–2026, CFP 2014–2026) are committed in `public/data/`.
- Flags: `--year`, `--from`/`--to`, `--current` (current season only), `--force`, `--teams`, `--offline` (rebuild from the cache with no API calls).
- Skips seasons already fetched unless `--force`, and always refetches the current season. Output is deterministic, so a file only changes when its data does.
- Ongoing: `.github/workflows/refresh-data.yml` runs `--current` on Monday and Wednesday mornings, August through January (after the Sunday AP/Coaches and Tuesday CFP releases). It commits only if something changed, then redeploys.

### Data model

`public/data/seasons/{year}.json`
```json
{
  "year": 2025,
  "polls": {
    "ap": {
      "hasPoints": true,
      "hasFirstPlaceVotes": true,
      "releases": [
        {
          "index": 0,
          "label": "Preseason",
          "seasonType": "regular",
          "week": 1,
          "alignKey": "regular-1",
          "isFinal": false,
          "pollSize": 25,
          "ranks": [
            { "teamId": 251, "rank": 1, "tied": false, "points": 1552, "firstPlaceVotes": 25, "conference": "SEC" }
          ]
        }
      ]
    },
    "coaches": { "hasPoints": true, "hasFirstPlaceVotes": true, "releases": [] },
    "cfp": { "hasPoints": false, "hasFirstPlaceVotes": false, "releases": [] }
  }
}
```
A poll key is left out when the season doesn't have that poll.

`public/data/teams.json`
```json
{ "333": { "school": "Alabama", "abbreviation": "ALA", "color": "#9e1b32", "altColor": "#ffffff", "logo": "https://.../logos/128/333.png", "logoDark": "https://.../logos-dark/128/333.png" } }
```

`public/data/history.json` (one file for the multi-season tab, so it doesn't load every season; 317 KB, 20 KB gzipped). Per poll, per season: every team ranked in the last release (Final, or the latest week while in progress), plus teams ranked only in the first release (`rank: null`).
```json
{ "polls": { "ap": [ { "year": 2023, "inProgress": false, "pollSize": 25, "firstLabel": "Preseason", "lastLabel": "Final",
  "ranks": [ { "teamId": 130, "rank": 1, "tied": false, "firstRank": 2 } ] } ] } }
```

`public/data/index.json`
```json
{
  "defaultSeason": 2026,
  "polls": { "ap": "AP Top 25", "coaches": "Coaches Poll", "cfp": "CFP Rankings" },
  "seasons": [
    { "year": 2026, "inProgress": true, "polls": { "ap": { "releaseCount": 14, "hasPoints": true, "hasFirstPlaceVotes": true } } }
  ]
}
```

Notes:
- **Key everything on `teamId`, never school name.**
- Store `conference` per ranking entry, not per team, since conferences change across seasons.
- The x-axis is the **release index**, with `label` for display ("Preseason", "Week 2" ... "Final", "CFP Final"). Do not use calendar dates or raw week numbers for positioning; week numbering is inconsistent across years (Week 0, skipped weeks, varying start dates).
- `pollSize` (10, 20, or 25) is per release. The NR band sits below it.
- `points` and `firstPlaceVotes` are `null` when that release didn't report them. Hide them in the UI rather than showing 0.
- Polls that start mid-season (CFP) simply have fewer releases. Align releases across polls by `alignKey` when overlaying. A CFP ranking with `alignKey: "cfp-selection"` is selection day, not post-bowl.

---

## Features

### Must have (v1)

**Season view (default tab)**
- Season picker. Default: most recent season with data.
- Poll picker: AP / Coaches / CFP. Disable polls with no data for the selected season (Coaches before 2001, CFP before 2014). Default: AP.
- Bump chart: rank 1 at top, the poll's size (25, or 20/10 in older seasons) at the bottom, one line per team, team color, logo or short label at the line's end.

**Top N filter**
- Options: Top 25 / Top 15 / Top 10 / Top 5.
- Semantics: show teams that were **ever ranked at or above N during the selected range**.
- The y-axis still spans the full poll (+ NR band) so you can see a filtered team's full trajectory, including the fall. Do not clip the axis.
- In Top 10 seasons (1962–1967), Top 15, Top 25, and Top 20 all show the same teams; that's fine.

**Range filter**
- Two-handle slider over release labels (Preseason ... Final).
- Chart, Top N filter, and team list all respect the selected range.

**Teams leaving the poll: NR band**
- An "NR" band below the last rank.
- When a team drops out, its line exits into the band and renders faint/dashed while unranked. If it re-enters, the line comes back up.
- Unranked teams sit at a single NR level. CFBD has no receiving-votes data, so implied ranks 26+ aren't possible.

**Team search + highlight mode**
- Search box with autocomplete over teams appearing in the current season/poll.
- Selecting a team gives it full color, thicker stroke, and rank labels at each point; all other lines gray out.
- Allow up to 3 highlighted teams at once for comparison. Clear-all control.
- Hovering any line temporarily highlights it.

**Tooltip**
- On hover: team, rank, poll, release label, record if available, points and first-place votes when the release has them, change from previous release (e.g. ▲3, ▼7, "New", "Dropped").

**Tie handling**
- Tied ranks render at the same y position; show "T-12" in tooltips and labels.

### Should have (v1.1)

- ~~**Conference filter:**~~ Done on the Season tab: a Conference dropdown lists the conferences of the teams ranked in the selected weeks (a team's latest listing in the range, since teams change conferences). Highlighted teams from other conferences stay visible. The choice is kept across seasons and ignored in a season where no ranked team is in it. URL: `conf=sec`. On the Across seasons tab too: `history.json` entries carry each season's conference, and a team's line shows only the seasons it was in the chosen conference (Texas counts for the SEC from 2024; earlier seasons are gaps, not "unranked"). Highlighted teams show every season, featured teams come from the conference, and the notes stay national. Original plan: show only teams from selected conference(s), using the per-entry conference field.
- ~~**Poll overlay for highlighted teams:**~~ Done on the Season tab: a Compare toggle draws highlighted teams' CFP ranks as dashed lines with hollow points over the AP or Coaches chart (or AP over the CFP chart). Releases line up by alignKey; the tooltip adds "CFP: #6 (2 spots lower in the CFP)". URL: `compare=1`. Original plan: for a highlighted team, overlay its AP line (solid) with its CFP line (dashed) to show media vs. committee gaps.
- ~~**Shareable URLs:** encode season, poll, top N, range, and highlighted teams in the URL hash so a view can be linked.~~ Done (`src/lib/viewHash.ts`), and the selected week is included too. Example: `#2007/ap?top=10&from=week-2&teams=michigan,lsu&week=week-2`.
  - ~~**Copy link** button~~ Done (`src/controls/ShareButton.tsx`, in the tab bar): the share sheet on touch devices that have one, the clipboard elsewhere (with a fallback for browsers that block the Clipboard API).
  - Week and season labels on the chart work from the keyboard: the label row is one tab stop; Left/Right/Home/End move between labels, and Enter or Space activates one. The chart's role is "group" (not "img") so those buttons are exposed.
- **Story annotations:** small markers for notable moves (largest single-week drop/rise in the selected range).
- ~~**Season notes:**~~ Done (`src/lib/seasonNotes.ts`, `src/components/SeasonNotes.tsx`), shown below the chart in two groups, "Week to week" and first poll → last poll. Clicking a team highlights it; clicking a week opens its movers. A drop-out or entry note that repeats the biggest fall or rise is hidden. Original plan: a short panel of superlatives for the selected season and poll. Clicking a note highlights that team, and the same calculations can drive the story-annotation markers. Everything comes from data already in `public/data`; no new API calls.
  - Biggest one-week rise and biggest one-week fall, using the same rule as the week movers panel (`rankChange`): entering or leaving the poll counts, measured from one spot past the bottom and shown as a minimum ("21+").
  - Highest-ranked team to fall out of the poll, and best debut or re-entry.
  - Biggest gain and biggest drop from the first poll to the last, counting only teams ranked in both.
  - Best finish by a team unranked in the first poll, and best first-poll team unranked at the end. These are often the biggest stories, e.g. 2007 Missouri (unranked → #4) and 2025 Penn State (#2 → unranked).
  - Respect the range slider: "first poll" and "last poll" mean the ends of the selected range (Preseason and Final by default). Before 1950 there's no preseason poll, so label it "first poll", not "preseason".
  - Compare tied teams by their rank number. When several teams share a superlative, list them all.
  - Sample output for 2007 AP: biggest rise South Florida ▲12, #18 → #6 (Week 6); biggest fall Michigan ▼21+, #5 → NR (Week 2), then UCLA ▼15+ and Wisconsin ▼14; highest to fall out Michigan #5 (Week 2); Preseason → Final best Georgia #13 → #2, worst Wisconsin #7 → #24.

### Stretch goals

- ~~**Multi-season tab:**~~ Done. Original plan: a second tab at the top of the page. Pick a school (or several), x-axis is seasons, y-axis is final rank (or preseason vs. final as paired points). Example: one program's final AP rank 2000–2025.
  - Built as an "Across seasons" tab (`src/HistoryExplorer.tsx`). It shows every team's final rank per season as a bump chart, with highlights up to 3 teams, a seasons range, Top N, and a poll picker. Dashed out-of-poll lines are drawn only for highlighted or hovered teams. URL: `#history/coaches?from=2001&to=2025&top=10&teams=michigan`.
  - First view: the latest 10 seasons (25 squeezed the columns into spiky lines), opening with the 3 best average final ranks in the range highlighted (`featuredTeams`; a season outside the poll counts as pollSize + 1). Featured teams aren't written to the URL; picking or removing one makes the set the user's own, and `teams=none` means none.
  - A notes panel below the chart (`src/lib/historyNotes.ts`, `src/components/HistoryNotes.tsx`), written as sentences like the season notes ("TCU went from unranked in 2021 to #2 in 2022, finishing 13–2."), follows the range and poll: biggest season-to-season rise and fall (final poll vs. the year before, the movers rule, e.g. TCU ▲24+ NR → #2 in 2022), best finish from unranked and highest start that ended unranked within a season, and most top-5 and #1 finishes (shown only when someone has 2+). A season still in progress is left out until its final poll. A within-season note that repeats the rise or fall is hidden. Hovering a note lights up that team's line; years open the season.
  - Clicking a year opens that season on the Season tab, in the same poll and with the same teams highlighted (through the URL, so Back returns).
  - Highlighted teams with clashing colors (Ohio State and Georgia share a red) get distinct ones: the first keeps its color, later ones use a non-gray alternate color or a fallback (`src/lib/highlightColors.ts`). Applies to both tabs.
- ~~**Points mode:**~~ Dropped. There's no receiving-votes data, so unranked teams can't be placed, and AP only has points from 2014. A ranked-teams-only version would be possible for recent seasons if it ever seems worth it.
- **Preseason vs. final scatter:** one dot per team, preseason rank vs. final rank, to surface the biggest overachievers and collapses.
- **Explain big moves with the game behind them:** version 1 done. Games come from `/games` and are matched to poll weeks per season (see DATA_NOTES.md). The Season tooltip lists the games since the previous poll, with the opponent's rank at the time and the record so far ("Lost to App State (FCS) 34–32 at home · 0–1"). Movers rows add a short result ("L 32–34 vs. App State"), season notes read as sentences ("Florida climbed from #21 to #8 in Week 5, after beating No. 4 Ole Miss 52–28 at home."), and the Across seasons tooltip and notes show season records. Still open: explaining moves by other teams' results ("Idle; moved up 2 after No. 1 and No. 2 lost").
  - Original plan: when hovering a large rise or drop, say why, e.g. "No. 5 Michigan lost 34–32 at home to unranked App State → dropped out" or "No. 22 [team] beat No. 3 [team] → up 11". It should also cover teams that move without playing, e.g. "Idle; moved up 2 after No. 1 and No. 2 lost". Pairs naturally with the v1.1 story annotations, and it would also supply the win–loss records missing from the tooltip.
  - **Data (checked 2026-11-29):** CFBD `GET /games?year=YYYY&seasonType=both` returns every game with `homeId`/`awayId` (the same IDs as the polls), scores, `week`, `seasonType`, `startDate`, and `neutralSite`. That's one call per season: about 91 to backfill, plus 1 per week for the current season. Raw responses are 0.5–1 MB per season, mostly FCS games, so the fetch script should keep only games involving a team ranked that season. All 33 ranked teams in 1936 have scored games, so coverage goes all the way back.
  - **Matching games to poll releases:** in modern seasons, poll "Week N" reflects game week N−1, and the postseason "Final" reflects the bowls. Example: Michigan lost to App State in game week 1 and dropped out in poll "Week 2" of 2007. Older seasons are offset differently because the AP poll started mid-season. In 1936, Northwestern beat Minnesota in game week 7 and took #1 in poll "Week 3". The offset needs to be worked out per season, either by matching ranked teams' losses to their drops or from game dates. Game dates could also catch missing polls like 2007's Dec 2 release.
  - An opponent's rank should be its rank in the previous release of the same poll, i.e. its rank when the game was played.

---

## Tech stack

- **Front end:** React + Vite + TypeScript.
- **Chart:** D3 modules (`d3-scale`, `d3-shape`) for scales and paths; React renders the SVG. The bump chart is a reusable component that takes generic series, not poll data, so the same rank-over-time pattern can serve the PGA leaderboard project.
- **Styling:** whatever is fastest; keep a light/dark theme in mind.
- **Hosting:** GitHub Pages, static build.
- **Data fetch:** Node script + GitHub Actions cron with `CFBD_API_KEY` as a repo secret.

## UX notes

- Lines that share colors (many teams are red) are why highlight mode matters more than color. Don't rely on color alone to distinguish teams.
- Animate transitions when changing season, poll, or filters so movement is easy to follow.
- Mobile: chart scrolls horizontally inside its container; controls collapse into a drawer.
- Use 2007 as a stress-test season (widely considered one of the most chaotic poll years). Note that the CFBD data is missing its Dec 2 poll.
- Team colors can disappear against the background (navy on a dark theme, white on a light one). Fall back to the alternate color when the primary has too little contrast.

## Milestones

1. ~~**Data:** answer the Verify questions, write `DATA_NOTES.md`, build the fetch script, backfill all seasons, commit JSON.~~ Done.
2. ~~**Static chart:** render one hardcoded season of AP as a bump chart with the NR band.~~ Done.
3. ~~**Controls:** season picker, poll picker, Top N, range slider.~~ Done. The mobile drawer for controls is still part of Milestone 5.
4. ~~**Highlight + search + tooltips + tie handling.**~~ Done. Records aren't in the tooltip yet: they'd need CFBD's `/records` or `/games` data, which the fetch script doesn't pull.
5. **Polish and deploy:** transitions, mobile layout, GitHub Pages deploy. Decide whether to hand-patch the known data gaps (2007 Dec 2 poll, 2001 final).
   - Done: animated range zoom, fades for filtered teams and season changes (all off with reduced motion), a mobile filters drawer, tap-to-inspect on touch, and the deploy workflow (`.github/workflows/deploy.yml`).
   - Data gaps: not patched. Affected seasons show a "Data note" instead (`src/data/knownIssues.ts`).
   - ~~Still open: team names scroll off-screen with the chart on phones.~~ Done: when the chart is wider than the screen, the left names stay pinned and relabel to the leftmost week on screen. They fade out once the right-hand names scroll into view.
6. ~~**Automation:** weekly GitHub Action for in-season refresh.~~ Done: `.github/workflows/refresh-data.yml` (twice a week Aug–Jan, plus a manual run button). It calls `deploy.yml` after a data commit, because pushes made by the workflow's own token don't trigger other workflows.
7. **v1.1 items**, then stretch goals.

## Before sharing publicly

- [x] **Rework how the week movers panel scores and words big moves.** Done. Entering or leaving the poll counts as a rise or fall, measured from one spot past the bottom of the poll and shown as a minimum: Michigan #5 to out in a Top 25 is "▼21+ #5 → NR". Every row shows both ends of the move. On equal values the open-ended move is listed first. The rule lives in `rankChange` in `src/chart/BumpChart.tsx` and the wording in `src/components/WeekMovers.tsx`; season notes should use the same rule.

## Open questions

- Should the default view open with a featured "story" (e.g. a highlighted team) or a neutral full chart?
- Logos vs. text labels at line ends: logos look better but crowd at 25 teams. Possibly logos only for Top 10 or highlighted teams.
- How far back should the season picker go by default? Before 2001 there's only AP, with no points or first-place votes. Before 1989 it's a Top 20 (Top 10 in 1962–1967), and before 1950 there's no preseason poll.
