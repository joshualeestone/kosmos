---
pre_challenge: true
method: challenge-loop
branch: iosteamicons-11194
diff_hash: f71e14d1980c276f205825c31fcb1df11729d3584da21a3f1aedf60ecfa41520
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T18:15:27Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, each a fresh blind reviewer over the whole branch, alternating opus and sonnet
**Converged:** Yes, at round 8 of 8: one WARNING left as it is (below), and NITs
**Total findings:** 10 actionable (0 BLOCKERs, 10 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 7 | **Deferred:** 3 | **Asked:** 0

Rounds 1 and 2 ran on 2026-12-15 over the first version. The corner fix (e82767456a, 286e2faa07) came after, so
rounds 3 to 6 ran on 2026-12-18. The branch was then rebased onto main after #11189 (PR #11477) merged; the rebase
dropped #11189's own commits and changed none of this branch's. Full validation passed on the rebased head.

Not seen on a phone by a person: the hosted iPhone run's design shots (light and dark) show the icons with clean
corners, and are on the card.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/NewAgentView.swift - a computer without the icon route answers each row with its whole page --> FIXED (97b3c072c6): the board marks the teams whose icon it holds, and the app asks only for those
- [NIT] a row scrolled away and back could stay without its icon --> FIXED (97b3c072c6)
- [NIT] the design shot could pass with no icon drawn --> FIXED (97b3c072c6)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] an unknown heading shows a people symbol here, a plain square on the page --> LEFT
- [NIT] the icon files and the page's table could drift --> already held by server.test.js

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/NewAgentView.swift:1288 - one 1.07 scale at every tile size, while the page uses 1.09 on its 40 px tile and the phone's tile is 40 pt by default --> FIXED (c42b0e8172): 1.09 under 56 pt, 1.07 at 56; pinned to the page's two rules by a room test (a07d91b779)
- [WARNING] ios/Kosmos/NewAgentLogic.swift:464 - the fallback comment claimed the page's plain square --> FIXED (c42b0e8172): the claim is removed
- [NIT] no chatEpoch guard on the icon load; a failed decode keeps the key asked; AnyView; readdirSync per request; files against the table --> left as they are

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/NewAgentView.swift:~360 - the icon caches are not cleared when the team list reloads --> FIXED (891be42ad6), then taken out in iteration 5
- [NIT] readdirSync per request; files against the table; isKey looser than the route --> left as they are

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/NewAgentView.swift:442 - the reload reset never runs: loadTeams is called only with no list yet, or from Try again after a failed read --> FIXED (12f7357175): the reset and its comment removed
- [WARNING] ios/Kosmos/BoardRoom.swift:1702 - fromTeam is read by nothing on main --> DEFERRED: the reviewer's main was stale; #11188 and #11189 are merged and main's server.js reads fromTeam
- [NIT] fallback symbol, symbol size against the page's 55%, no 1 px ring, readdirSync, isKey, a fixed 1 s wait in the design shot --> left as they are

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js:13203 - the picture mark comes from the files, the page from MARKET_ART, and nothing ties them --> DEFERRED: server.test.js "the page's art table and the pictures in web/market-art agree, file for file" already asserts both directions, icon files included
- [NIT] no ring; the 56 pt threshold is a threshold; caches kept across computers; the scale pin reads source text --> left as they are
No new actionable findings at the time. Splinter then saw that the picture's Marketing row read "A CMO and five specialists" over a "Create 3 agents" button: a sample-data mismatch, fixed in c8f323ff15 (the row shows the sample team's own line). That reopened the loop.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/NewAgentLogic.swift:462 - a team with no heading shows a people symbol, where the page draws a plain square (raised as a NIT in rounds 2 and 5) --> FIXED (76f975b834): the phone draws the plain square in slate, held to the page's MARKET_ICON_PLAIN by a room test
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:259 - the shot's rows all say count 4 while Marketing's sample has 3 --> FIXED (76f975b834)
- [NIT] readdirSync per request; no ring; a failed decode stays asked --> left as they are

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/NewAgentView.swift:1284 - tiles between 41 and 55 pt also get 1.09, a size the page never draws --> DEFERRED: a slightly larger picture only hides the pale corners further; the comment names the page's two sizes, which is what the code matches; the reviewer called it harmless
- [NIT] readdirSync; files against the table (already held by server.test.js); a failed decode; the fixture's look for deal-desk --> left as they are
**Converged** - no new actionable findings (8 of 8 rounds).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/NewAgentView.swift | BRANCH | whole page fetched per row from an older computer | FIXED | 97b3c072c6 |
| 2 | 3 | WARNING | ios/Kosmos/NewAgentView.swift:1288 | BRANCH | one scale at every tile size | FIXED | c42b0e8172, a07d91b779 |
| 3 | 3 | WARNING | ios/Kosmos/NewAgentLogic.swift:464 | BRANCH | comment claimed the page's square | FIXED | c42b0e8172 |
| 4 | 4 | WARNING | ios/Kosmos/NewAgentView.swift:360 | BRANCH | caches not cleared on reload | FIXED | 891be42ad6 |
| 5 | 5 | WARNING | ios/Kosmos/NewAgentView.swift:442 | SELF | the reload reset never runs | FIXED | 12f7357175 |
| 6 | 5 | WARNING | ios/Kosmos/BoardRoom.swift:1702 | BRANCH | fromTeam unread on main | DEFERRED | main reads it since #11188 |
| 7 | 6 | WARNING | server.js:13203 | BRANCH | files and table not tied | DEFERRED | existing file-for-file test |
| 8 | - | WARNING | ios/KosmosUITests/DesignShotsUITests.swift:260 | BRANCH | picture's Marketing line did not match its 3 members | FIXED | c8f323ff15 |
| 9 | 7 | WARNING | ios/Kosmos/NewAgentLogic.swift:462 | BRANCH | people symbol where the page draws a square | FIXED | 76f975b834 |
| 10 | 8 | WARNING | ios/Kosmos/NewAgentView.swift:1284 | BRANCH | 1.09 between 41 and 55 pt | DEFERRED | hides the corners further; harmless |

### NITs (non-blocking, across all iterations)
- readdirSync on each teams request; the folder is small (3, 4, 5, 6)
- isKey accepts a few keys the route refuses; they get a 404 and stay plain (4, 5)
- No chatEpoch guard on the icon load, and the caches outlive a change of computer (3, 6)
- The page's 1 px ring is not drawn; the symbol size is not the page's 55% (5, 6)
- A fixed 1 s wait before the design shot (5)

### Strengths (across all iterations)
- The room tests hold the 16 heading icons, the 10 colours in light and dark, the icon URL and the two scales to the page
- The app asks only for teams the board marks, and checks the WebP header, so an older board's page is never fetched per row
- A row keeps its height when its picture arrives, and the design shot stops if an icon is not a picture

ITER_COMMITS: c42b0e8172e59e61d9f5eaf1b237ab7a1948092d a07d91b7796e479d5eb7804a12d9f340e58df026 891be42ad6164153b8b953f8f0653b62bd00c66c 12f73571750933010f7b08f73ef01d234d285535 c8f323ff156c84698155a1d3e48e7f457b3fca8a 76f975b834af0a335457234a63c3ae04c0cacef8
