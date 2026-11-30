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

Each ranking entry includes: `rank`, `teamId`, `school`, `conference`, `firstPlaceVotes`, `points`. Each poll snapshot includes `poll` (name) and `isFinal`.

**API key:** Free tier is 1,000 calls/month. A .edu email qualifies for the Academic tier (3,000/month). Either is sufficient. Key is passed as `Authorization: Bearer <key>`.

**Key handling (hard requirement):** CFBD terms prohibit exposing the key in public code. The browser never calls CFBD. A build-time script fetches data and writes static JSON into the repo.

### Verify before building (first tasks in Claude Code)

1. Does `GET /rankings?year=YYYY` (no `week`) return every week and every poll for the season in one call? If yes, full history is ~90 calls.
2. Does the response include "others receiving votes" teams, or only the ranked 25? (Determines whether the NR band can show implied rank 26+, and whether the points-mode stretch goal is viable.)
3. How are preseason and final polls represented? (Expected: preseason as regular week 1, final as postseason.) Confirm and document the mapping.
4. What poll name strings come back (e.g. "AP Top 25", "Coaches Poll", "Playoff Committee Rankings")? Map them to stable internal keys: `ap`, `coaches`, `cfp`.
5. Does the teams endpoint return primary/alternate colors and logo URLs?
6. How are tied ranks represented?

Record findings in a `DATA_NOTES.md`.

### Pipeline

```
scripts/fetch-rankings.(js|ts)
  reads CFBD_API_KEY from .env (gitignored) or GitHub Actions secret
  fetches /rankings per season, /teams once
  normalizes into the model below
  writes public/data/seasons/{year}.json and public/data/teams.json
  writes public/data/index.json (available seasons + polls per season)
```

- Initial backfill: all available seasons (AP back to 1936, Coaches 1950, CFP 2014).
- Ongoing: a GitHub Action on a weekly cron during the season (e.g. Tuesdays, after polls release) refetches only the current season and commits if changed.
- Script should be idempotent and skip seasons already fetched unless `--force`.

### Data model

`public/data/seasons/{year}.json`
```json
{
  "year": 2025,
  "polls": {
    "ap": {
      "releases": [
        {
          "index": 0,
          "label": "Preseason",
          "seasonType": "regular",
          "week": 1,
          "isFinal": false,
          "ranks": [
            { "teamId": 333, "rank": 1, "points": 1550, "firstPlaceVotes": 40, "conference": "SEC" }
          ]
        }
      ]
    },
    "coaches": { "releases": [] },
    "cfp": { "releases": [] }
  }
}
```

`public/data/teams.json`
```json
{ "333": { "school": "Alabama", "color": "#9E1B32", "altColor": "#FFFFFF", "logo": "https://..." } }
```

Notes:
- **Key everything on `teamId`, never school name.**
- Store `conference` per ranking entry, not per team, since conferences change across seasons.
- The x-axis is the **release index**, with `label` for display ("Preseason", "Week 1" ... "Final"). Do not use calendar dates or raw week numbers for positioning; week numbering is inconsistent across years (Week 0, varying start dates).
- Polls that start mid-season (CFP) simply have fewer releases. Align releases across polls by label/week when overlaying.

---

## Features

### Must have (v1)

**Season view (default tab)**
- Season picker. Default: most recent season with data.
- Poll picker: AP / Coaches / CFP. Disable polls with no data for the selected season. Default: AP.
- Bump chart: rank 1 at top, 25 at bottom, one line per team, team color, logo or short label at the line's end.

**Top N filter**
- Options: Top 25 / Top 15 / Top 10 / Top 5.
- Semantics: show teams that were **ever ranked at or above N during the selected range**.
- The y-axis still spans 1–25 (+ NR band) so you can see a filtered team's full trajectory, including the fall. Do not clip the axis.

**Range filter**
- Two-handle slider over release labels (Preseason ... Final).
- Chart, Top N filter, and team list all respect the selected range.

**Teams leaving the poll: NR band**
- An "NR" band below rank 25.
- When a team drops out, its line exits into the band and renders faint/dashed while unranked. If it re-enters, the line comes back up.
- If receiving-votes data exists (see Verify #2), place those teams at implied rank 26, 27, etc. inside the band. Otherwise, park unranked teams at a single NR level.

**Team search + highlight mode**
- Search box with autocomplete over teams appearing in the current season/poll.
- Selecting a team gives it full color, thicker stroke, and rank labels at each point; all other lines gray out.
- Allow up to 3 highlighted teams at once for comparison. Clear-all control.
- Hovering any line temporarily highlights it.

**Tooltip**
- On hover: team, rank, poll, release label, record if available, points, first-place votes, change from previous release (e.g. ▲3, ▼7, "New", "Dropped").

**Tie handling**
- Tied ranks render at the same y position; show "T-12" in tooltips and labels.

### Should have (v1.1)

- **Conference filter:** show only teams from selected conference(s), using the per-entry conference field. (Analogous to the NHL chart's division panels.)
- **Poll overlay for highlighted teams:** for a highlighted team, overlay its AP line (solid) with its CFP line (dashed) to show media vs. committee gaps.
- **Shareable URLs:** encode season, poll, top N, range, and highlighted teams in the URL hash so a view can be linked.
- **Story annotations:** small markers for notable moves (largest single-week drop/rise in the selected range).

### Stretch goals

- **Multi-season tab:** a second tab at the top of the page. Pick a school (or several), x-axis is seasons, y-axis is final rank (or preseason vs. final as paired points). Example: one program's final AP rank 2000–2025.
- **Points mode:** toggle the y-axis from rank to poll points. Continuous scale, shows the gap between #1 and #2, and handles unranked teams naturally if receiving-votes points exist. Only viable if Verify #2 confirms the data.
- **Preseason vs. final scatter:** one dot per team, preseason rank vs. final rank, to surface the biggest overachievers and collapses.

---

## Tech stack

- **Front end:** React + Vite.
- **Chart:** D3 for scales/paths/transitions inside React components (or visx if preferred). Consider building the bump chart as a reusable component; the same rank-over-time pattern applies to the PGA leaderboard project.
- **Styling:** whatever is fastest; keep a light/dark theme in mind.
- **Hosting:** GitHub Pages, static build.
- **Data fetch:** Node script + GitHub Actions cron with `CFBD_API_KEY` as a repo secret.

## UX notes

- Lines that share colors (many teams are red) are why highlight mode matters more than color. Don't rely on color alone to distinguish teams.
- Animate transitions when changing season, poll, or filters so movement is easy to follow.
- Mobile: chart scrolls horizontally inside its container; controls collapse into a drawer.
- Use 2007 as a stress-test season (widely considered one of the most chaotic poll years).

## Milestones

1. **Data:** answer the Verify questions, write `DATA_NOTES.md`, build the fetch script, backfill all seasons, commit JSON.
2. **Static chart:** render one hardcoded season of AP as a bump chart with the NR band.
3. **Controls:** season picker, poll picker, Top N, range slider.
4. **Highlight + search + tooltips + tie handling.**
5. **Polish and deploy:** transitions, mobile layout, GitHub Pages deploy.
6. **Automation:** weekly GitHub Action for in-season refresh.
7. **v1.1 items**, then stretch goals.

## Open questions

- Should the default view open with a featured "story" (e.g. a highlighted team) or a neutral full chart?
- Logos vs. text labels at line ends: logos look better but crowd at 25 teams. Possibly logos only for Top 10 or highlighted teams.
- How far back should the season picker go by default? Pre-1950 seasons have AP only and sparser polls.
