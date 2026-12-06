# Data Notes: CFBD `/rankings` and `/teams`

Findings from test calls on 2026-11-29 against `https://apinext.collegefootballdata.com` (Academic tier, 3,000 calls/month). 25 calls were used.

Seasons sampled: **2007** (primary), plus 1936, 1950, 1960, 1965, 1975, 1985, 1990, 1998, 2001–2006, 2010–2014, 2020, 2025, and 2026 (in progress). `/teams` was called once.

The remaining call budget comes back in the `x-calllimit-remaining` response header.

---

## Response shape

`GET /rankings?year=YYYY` returns an array of **snapshots**, one for each `(seasonType, week)`. The array is **not sorted**.

```jsonc
[
  {
    "season": 2007,
    "seasonType": "regular",        // "regular" | "postseason"
    "week": 1,
    "polls": [
      {
        "poll": "AP Top 25",
        "isFinal": null,             // see Q3: null for AP/Coaches, bool for CFP
        "ranks": [                   // NOT sorted by rank
          { "rank": 23, "teamId": 127, "school": "Michigan State",
            "conference": "Big Ten", "firstPlaceVotes": 0, "points": 167 }
        ]
      }
    ]
  }
]
```

- No release date is included anywhere. Only `seasonType` and `week` identify a release.
- No field was `null` in any rank entry. A missing value shows up as `0` instead (see "Points and first-place votes").

---

## Q1. Does one call return the whole season?

**Yes.** `GET /rankings?year=YYYY`, with no `week` or `seasonType`, returns every regular and postseason snapshot for every poll in that season.

- Full backfill for 1936–2026 is **91 calls**, plus 1 for `/teams`, so **92 total**.
- Refreshing the current season each week costs 1 call (or 2 with teams).

## Q2. Does it include "others receiving votes"?

**No.** Each poll has only the ranked teams. A poll has more entries than its size only when there's a tie at the last spot. For example, the 2007 Coaches Poll in week 5 has 26 entries because Arizona State and Purdue tied at #25 with 151 points each.

**Implications for the spec:**
- The NR band can't show implied ranks 26, 27, and so on. Teams that drop out of the poll go to a **single NR level**.
- **Points mode** (stretch goal) can't place unranked teams. It could only work for ranked teams in seasons that have points data (see below). It's probably not worth building.

## Q3. How are preseason and final polls represented?

Confirmed mapping (`r` = regular, `p` = postseason):

| CFBD | Meaning | Evidence |
|---|---|---|
| `regular`, week 1 | **Preseason** poll (released before week 1 games) | 2007 AP wk1: Michigan #5, then gone in wk2 after the App State loss. 2025 AP wk1: Texas #1, then Ohio State #1 in wk2 after OSU beat Texas. |
| `regular`, week N | Poll released **after week N−1 games** (before week N) | 2007 AP wk14: Missouri #1, which is the Nov 25 poll after Missouri beat Kansas. |
| `postseason`, week 1 | **Final** post-bowl poll (AP and Coaches) | 2007: LSU #1. 2014 AP: Ohio State #1. 2025 AP: Indiana #1. |

- Any "week 0" games are folded into the week 1 release. There is no `week: 0` snapshot.
- Week numbers can skip. In 2020 the AP regular-season weeks are 1, 3, 4, …, 16, with no week 2. This confirms the spec: **position by release index, not by week**.
- **AP and Coaches `isFinal` is always `null`.** Identify their final poll by `seasonType: "postseason"`.
- **CFP `isFinal`** is a real boolean, and `true` marks the selection-day ranking. Where it appears isn't consistent:
  - 2014: `isFinal: true` is on **regular week 16**. There's also a **postseason** CFP entry with `isFinal: false` that is an exact duplicate of it. Drop the duplicate.
  - 2020: the `isFinal: true` ranking sits at **postseason week 1** (Dec 20 selection day), after regular weeks 13–16.
  - 2025: `isFinal: true` is at regular week 16, and there's no postseason entry.
  - The rule that covers all three: **keep CFP releases up to and including the `isFinal: true` one, and drop any after it.** The CFP never publishes a post-bowl ranking.
- **Preseason before 1950 (not verifiable from the data):** the AP poll had no preseason edition until 1950. For 1936–1949, week 1 is the first in-season poll, so it shouldn't be labeled "Preseason". The data has no dates to confirm this.

### Data gap: 2007 is missing its post-championship poll

The 2007 regular season stops at week 14, which is the Nov 25 poll with Missouri #1. The Dec 2 poll released after championship weekend (Ohio State #1, LSU #2) **is not in the data**, so the release order goes straight from Missouri #1 to the post-bowl final. Other seasons such as 2014 and 2025 do include this poll at regular week 16. Some other seasons may have the same gap. The fetch script should flag these as warnings, and the chart will be missing a key 2007 moment unless it gets backfilled by hand.

## Q4. Poll name strings

| CFBD `poll` string | Internal key | CFBD coverage (observed) |
|---|---|---|
| `AP Top 25` | `ap` | 1936 to present (same name even when the poll was a Top 20 or Top 10) |
| `Coaches Poll` | `coaches` | **2001 to present** (missing from 1950, 1965, 1975, 1985, 1990, 1998, and 2000) |
| `Playoff Committee Rankings` | `cfp` | 2014 to present |
| `BCS Standings` | (ignored; could be `bcs`) | Spotty: 2001, 2007, 2010–2013, but missing 1998 and 2002–2006 |
| `FCS Coaches Poll` | ignored | |
| `AFCA Division II Coaches Poll` | ignored | |
| `AFCA Division III Coaches Poll` | ignored | |

**Spec mismatch:** `project.md` expects Coaches data from 1950. CFBD only has it from **2001**. Before 2001, the Coaches option in the poll picker will be disabled.

### Poll size changes over time

The `ranks` array holds as many entries as the poll had in that era:

AP poll size by season, from the full backfill:

| Seasons | Poll size |
|---|---|
| 1936–1960, 1968–1988 | Top 20 |
| 1961 | Mix of Top 20 and Top 10 releases |
| 1962–1967 | Top 10 |
| 1989 onward | Top 25 |

The NR band has to sit below each release's own poll size. It can't be fixed at 25 for every season. Each release stores a `pollSize`: the smallest standard size (10, 20, or 25) that covers its highest rank.

### Points and first-place votes

| Poll | `points` | `firstPlaceVotes` |
|---|---|---|
| AP, 1936–2000 | always 0 | always 0 |
| AP, 2001–2013 | always 0 (2003 week 1 is an exception) | present |
| AP, 2014 onward | present | present |
| Coaches, 2001 onward | present | present |
| CFP | always 0 (the committee doesn't vote) | always 0 |

A `0` means "not available," not "zero points." The normalizer will write `null` when a whole poll release has no points or first-place votes, so the tooltip can leave that line out.

## Q5. Does `/teams` include colors and logos?

**Yes, with gaps.** `GET /teams` returns 1,933 teams with `id`, `school`, `abbreviation`, `mascot`, `conference` (current), `classification`, `color`, `alternateColor`, `logos`, and a few others.

- Every team has `color` (lowercase hex, e.g. `#9e1b32`). It's sometimes a non-distinct value: six FBS teams use `#000000`.
- `logos` is an array of 16 URLs: light and dark versions at 500, 256, 128, 96, 64, 48, 32, and 16 px. The URL pattern is predictable: `https://cdn.collegefootballdata.com/logos[-dark]/{size}/{id}.png`.
- 1,288 teams have **no logos**. After the full backfill, 28 of the 173 teams that were ever ranked have no logo. They're all programs that no longer play: WWII military teams such as Iowa Pre-Flight and Randolph Field, and schools like Marquette, Santa Clara, and NYU. The chart needs a text-label fallback for them.
- Every `teamId` in every sampled poll matched a team in `/teams`.
- `classification` reflects today's status, so it can't be used to filter teams from older seasons. Princeton, Yale, and Fordham are all ranked in the early years.

## Q6. How are tied ranks represented?

Tied teams get the **same `rank`**, and the next rank is **skipped**. This is standard competition ranking.

- 2007 AP week 2: two teams at #5, no #6.
- 2007 Coaches week 14: ties at #5 and #21, no #6 or #22.
- A tie at the last spot makes the poll one entry longer (26 entries with a 2-way tie at #25).

So: draw tied teams at the same y position, label them `T-N`, and never assume ranks are contiguous or that there are exactly 25 entries.

---

## Other observations

- `conference` on each rank entry reflects that season, so storing it per entry is the right call. The 1936 data shows `Big 6`, `Southwest`, `Pacific`, and `FBS Independents`.
- `school` comes in each rank entry, but it's only for display and debugging. Always key on `teamId`.
- The current season (2026) is partly published. On Sunday Nov 29, AP and Coaches already had the week 14 release, but CFP only went to week 13 because CFP rankings come out on Tuesdays. The refresh workflow runs Monday (after AP and Coaches) and Wednesday (after CFP), so it picks up all three.
- Raw response sizes are about 16 KB (1936), 94 KB (2007), and 220 KB (2025). Most of the size in newer seasons comes from FCS and Division II/III polls that we drop.

---

## Known data issues (full backfill, 1936–2026)

The fetch script prints these as warnings. It doesn't change the data.

| Season | Issue | Likely cause |
|---|---|---|
| 2001 | AP and Coaches "Final" are identical to the Week 16 pre-bowl poll (Miami, Oregon, Colorado, Nebraska). The real post-bowl final, which had Florida #3, is missing. | CFBD data error |
| 2001 | AP and Coaches each have only 14 releases. Weeks 4, 5, and 9 are missing. | The week after 9/11 was postponed, but some gaps look like missing data |
| 1962, 1966 | AP "Final" is identical to the last regular poll | Probably correct: AP ran its final poll before the bowl games in most seasons from that era |
| 1978 | AP Week 13 and Week 14 are identical | Probably a duplicated poll |
| 2013 | Coaches Week 6 and Week 7 are identical | Probably a duplicated poll |
| 1964, 1967, 1986 | AP has 2 or more fewer releases than nearby seasons | Not investigated |
| 2007 | The Dec 2 post-championship poll is missing (see Q3) | The script can't catch this one. It has no release dates, and only CFP-era seasons have a selection-day ranking to compare against. |

---

## Fetch script: `scripts/fetch-rankings.mjs`

Plain Node ESM with no dependencies. Needs Node 21.7 or later (it was run on Node 22). It reads `CFBD_API_KEY` from the environment, or from `.env` if that isn't set.

```bash
node scripts/fetch-rankings.mjs              # backfill 1936 through the current season
node scripts/fetch-rankings.mjs --year 2007  # one season (also --from/--to)
node scripts/fetch-rankings.mjs --current    # current season only, for the weekly refresh
node scripts/fetch-rankings.mjs --offline    # no API calls; rebuild public/data from data/raw
# --force refetches seasons that are already cached; --teams refetches /teams
```

**Stages**
1. **Fetch.** Raw responses go to `data/raw/rankings/{year}.json` and `data/raw/teams.json`. This folder is gitignored. A season is skipped if it already has a raw cache or a public season file. The current season (Aug–Jul = that year) is always refetched. The script stops before a call if fewer than 100 calls remain, and retries 429 and 5xx errors with backoff.
2. **Normalize.** The script writes `public/data/seasons/{year}.json` for every selected season that has a raw cache. It then rebuilds `index.json`, `teams.json`, and `history.json` from **all** season files on disk, so a `--current` run in CI (with no raw cache for older seasons) still produces complete files. Output is deterministic, and a file is only rewritten when its content changes. That way the weekly job can commit only when something changed.

**What normalization does**
- Keeps only `ap`, `coaches`, and `cfp`. Releases are sorted regular season (by week) first, then postseason, and `index` counts from 0.
- Drops any CFP release after the one with `isFinal: true` (removes the duplicate in 2014).
- `label`: regular week 1 is "Preseason" (AP from 1950, Coaches always). Other regular weeks are "Week N", where N is the CFBD week. The postseason release is "Final", and the CFP's selection-day release is "CFP Final".
- `isFinal`: true for the AP/Coaches postseason release and the CFP selection-day release.
- `alignKey`: `"{seasonType}-{week}"`, for lining up polls when overlaying them. A CFP ranking filed under postseason (as in 2020) is a selection-day ranking, not a post-bowl one, so it gets `"cfp-selection"` instead.
- `pollSize`: 10, 20, or 25, set for each release.
- Ranks are sorted by rank, then points. Each has a `tied` flag. `points` and `firstPlaceVotes` are `null` when the whole release reports 0 for them.
- Each poll gets `hasPoints` and `hasFirstPlaceVotes`.
- `teams.json` includes only teams that were ever ranked (173). Each has `school`, `abbreviation`, `color`, `altColor`, `logo`, and `logoDark` (128 px URLs, or `null`).
- `index.json` has `defaultSeason` (latest year), display names for each poll, and per-season entries with `inProgress` plus each poll's `releaseCount`, `hasPoints`, and `hasFirstPlaceVotes`.

**Checks** (reported as warnings; nothing is changed):
- a team listed twice in one release
- a rank above 25
- back-to-back releases with identical rankings
- a season with 2 or more fewer releases than the median of the seasons within 3 years
- an AP/Coaches season with no poll for the CFP selection-day week
- teams in a poll that aren't in `/teams` (the script refetches `/teams` once before warning)

**Cost:** a full backfill is 183 calls (91 seasons of `/rankings`, 91 of `/games`, plus `/teams`). A `--current` run is 2 calls locally, and 3 in CI (it also fetches `/teams`, since CI has no raw cache). Twice a week that's about 24 calls a month.

**Games.** `GET /games?year=YYYY&seasonType=both` (one call per season) returns every game, FCS and lower included. The script keeps only completed games involving a team ranked in some poll that season and stores them in the season file (`games`, oldest first). Each release gets `gamesThrough`, the last game week it reflects, on a scale where regular week w is w and postseason week w is 100 + w:
- Regular-season poll "Week w" reflects games through game week w − `gameWeekOffset`. The offset is picked per season and poll: the one under which ranked teams that lost most often dropped in the next poll. It is 1 in modern seasons (poll Week 2 follows game week 1), 0 or 1 from the 1950s to the 1990s, and −3 to −6 in the 1930s and 1940s, when the AP poll started mid-season. Across all seasons, the median match is 97% (lowest: 2001, 82%, the season 9/11 postponed games).
- A postseason ("Final") release reflects every game, bowls included, except the AP before 1968 (and not 1965), whose final poll came out before the bowls, and the CFP's selection-day ranking. Those reflect regular-season games only.
- Postseason games carry `event`: the playoff round (e.g. "CFP Semifinal (Peach Bowl)") or just "Bowl game", since bowl names in the data include sponsors and vary by year. Lower-division opponents carry `homeDivision`/`awayDivision` (`fcs`, `ii`, `iii`, `ii/iii`).
- `history.json` entries include the team's record (`wins`, `losses`, `ties`) through the season's last release, and its `conference` as listed in that release (for the Across seasons conference filter).

**Output size:** 11 MB across 91 season files with games (the largest is about 240 KB), plus a 39 KB `teams.json` and `history.json`. The app loads one season at a time.
