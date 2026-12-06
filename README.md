# CFB Rankings Over Time

[![Deploy](https://github.com/cwiewel/cfb-rankings/actions/workflows/deploy.yml/badge.svg)](https://github.com/cwiewel/cfb-rankings/actions/workflows/deploy.yml)
[![Data refresh](https://github.com/cwiewel/cfb-rankings/actions/workflows/refresh-data.yml/badge.svg)](https://github.com/cwiewel/cfb-rankings/actions/workflows/refresh-data.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An interactive bump chart of college football poll rankings: the AP poll back to 1936, the Coaches Poll from 2001, and the College Football Playoff rankings from 2014. See how every team rose and fell week by week, what game caused each big move, and how programs have done across decades.

**[Open the live site →](https://cwiewel.github.io/cfb-rankings/)**

![The 2022 AP Top 25 with TCU, Georgia, and Michigan highlighted](docs/images/season-2022.png)

## Features

**Season view**
- One line per team, week by week, with an "NR" band for teams that fall out of the poll.
- Highlight up to three teams to follow them through the noise.
- Hover a point (or tap on a phone) for the game behind it: *"Lost to App State (FCS) 34–32 at home · Was #5 in Preseason · 0–1."*
- Click a week to see its biggest movers, and read season notes in plain sentences: *"Florida climbed from #21 to #8 in Week 5, after beating No. 4 Ole Miss 52–28 at home."*
- **Compare polls:** overlay a team's CFP ranking on its AP line to see where the media and the committee disagreed.
- Filter by conference, by Top N, or by a range of weeks.

**Across seasons view**
- Every team's final rank, season by season, from 1936 to today.
- Opens on the best programs of the last ten seasons; filter by conference (a team counts for the conference it was in that year).
- Notes on the biggest season-to-season swings and the most top-5 and #1 finishes. Click any year to jump into that season.

![Final AP rankings, 2017 to 2026, with Georgia, Ohio State, and Alabama highlighted](docs/images/across-seasons.png)

**Everywhere**
- Every view has a shareable link (the URL holds the season, poll, range, filters, and highlights), with a Copy link button.
- Works on phones, in dark mode, and from the keyboard.

![AP vs. CFP rankings in 2014: dashed lines show where the committee ranked TCU, Ohio State, and Baylor](docs/images/cfp-compare-2014.png)

## How it works

```
CollegeFootballData API ──► scripts/fetch-rankings.mjs ──► public/data/*.json ──► React app on GitHub Pages
   /rankings, /games            normalize, match games          static files,            loads one season
   (one call per season)        to poll weeks                   committed to git          at a time
```

- **No server.** A Node script pulls rankings and game results from the [CollegeFootballData](https://collegefootballdata.com) API and writes static JSON that's committed to the repo. The browser never calls the API.
- **Games matched to polls.** Poll "Week N" usually follows game week N−1, but older seasons are offset differently. The script picks the offset for each season and poll by checking which game week's losses best explain the drops (a 97% match in the median season).
- **Small downloads.** The site loads one season at a time, about 15 KB compressed. The Across seasons view uses a separate summary file instead of loading all 91 seasons.
- **Updates itself.** During the season, a GitHub Action refetches the current season every Monday and Wednesday morning, commits any new polls, and redeploys.

More detail: [data notes](docs/DATA_NOTES.md) (API quirks, known data gaps) and the [project plan](docs/PLAN.md).

## Built with

React · TypeScript · Vite · D3 (scales and curves; React renders the SVG) · GitHub Actions · GitHub Pages

## Run it locally

Requires Node 21.7 or later. The data is already in the repo, so no API key is needed to run the site.

```bash
npm install
npm run dev
```

To refresh the data yourself, get a free API key from [CollegeFootballData](https://collegefootballdata.com/key), put it in a `.env` file as `CFBD_API_KEY=...`, and run:

```bash
npm run fetch-data -- --current
```

## Project layout

```
src/                     the React app
  chart/BumpChart.tsx    the reusable bump chart (generic series, not poll-specific)
  App.tsx                tabs and the Season view
  HistoryExplorer.tsx    the Across seasons view
  lib/                   notes, game matching, URL state, colors
scripts/                 data fetch and normalization
public/data/             the committed JSON
docs/                    plan, data notes, screenshots
.github/workflows/       deploy and scheduled data refresh
```

## Data and license

Poll and game data comes from [CollegeFootballData.com](https://collegefootballdata.com). A few known gaps in the source data (for example, the missing December 2, 2007 AP poll) are noted on the affected seasons and in the [data notes](docs/DATA_NOTES.md).

The code is released under the [MIT License](LICENSE).
