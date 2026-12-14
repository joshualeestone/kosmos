---
pre_challenge: true
method: challenge-loop
branch: chatjump-11094
diff_hash: d0c639551585171ff1450e2276370d37090b794a78f08f69db8fcad37ecbac31
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T19:11:46Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

Re-run after PR #11097's first CI run went red on Linux (render-dm-picture-hold-11094: the held message ended 345 px
off after a reply). The fix under review starts at 8fbf338406 (the picture size watch). An earlier run of this loop
converged on a60d49f23d over 4 iterations; this proof replaces it and covers the whole branch diff.

**Iterations:** 4
**Converged:** Yes
**Total findings:** 8 actionable (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs), 13 NITs
**Fixed:** 6 | **Deferred:** 2 | **Asked (awaiting user):** 0

Outside the reviewers, the thread browser-check batch caught a regression the CI fix itself introduced (the
observer's first report ran the hold at every repaint, red in render-dm-earlier-5841, #6086); it is fixed in
iteration 1's commit and counted below as ledger item 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (ITER_COMMITS was empty; 8fbf338406 predates this loop)
- [WARNING] web/index.html:48087 setThread / 91681 paintThreadInto: a paint ending at the newest message returns through pinToBottom before pointing the size watch at its pictures --> FIXED (7c14857ad2: watch right after the write, before any return)
- [WARNING] web.picture-hold-11094.test.js:149: the repaint arm only checks that `.__watchPictures()` occurs somewhere --> FIXED (7c14857ad2: asserts after the write and before the first return; mutant "watch at the tail" fails it)
- [NIT] web/index.html:48236: observer keeps detached imgs until the next watch (resolved by the first fix)
- [NIT] web/index.html:48165: readerAnchor cost per scroll
- [NIT] web/index.html:48186: rows assumed to share one offsetParent
- [NIT] docs/browser-checks/render-dm-picture-hold-11094.js: Chromium only (raised again in iteration 3 as a WARNING)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (the cited lines are readerAnchor / putReaderBack from earlier commits)
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] web/index.html:48203: a box hidden and shown again. As stated (a stale place restored) it cannot happen: hidden rows have no height, so readerAnchor returns null. The real residue: after showing, no place until the first scroll, so a picture loading then is not held --> FIXED (a87a46bf4d: the box observer re-reads the place when the box gets its height back; test fails on the mutant, 15 pass 1 fail)
- [NIT] web/index.html:48186: readerAnchor comment says "in the box" for a viewport position
- [NIT] web/index.html:48182: scroll handler cost on old WebKit

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-dm-picture-hold-11094.js:72: Chromium only, while the Mac app runs on WebKit --> FIXED (c082aa7248: ENGINES like render-msg-linespacing-1106, own run_one line with ENGINES=chromium,webkit; WebKit on origin/main moves the message 104 -> 783 px and the room post 178 -> 1034 px; branch 54 of 54 pass)
- [NIT] web/index.html:48181: "one rect read" understates the per-scroll cost (threadRowWordsTop)
- [NIT] web/index.html:48211: a write during momentum is accepted in the case it targets
- [NIT] web/index.html:48184: a pending send row can be the held message (benign, a send pins to the floor)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (both deferred), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:48210: readerAnchor scans rows linearly per scroll --> DEFERRED: a few hundred offsetTop reads on clean layout per moving scroll, microseconds; the reviewer called it not a correctness bug; a binary search adds risk for no measured gain. Recorded in the plan.
- [WARNING] web/index.html: a programmatic jump followed in the same frame by a picture growing --> DEFERRED: putReaderBack sees scrollTop moved and re-reads the new place, never restoring the old one, so the worst case is one picture moving the reader as on main, within one frame. Recorded in the plan as a known limit.
- [NIT] web/index.html:48225: a width resize reflowing pictures also holds the reader (intended)
- [NIT] web.resize-floor.test.js:65: the fake keeps the last observer, order-dependent (commented)
- [NIT] docs/browser-checks/render-dm-picture-hold-11094.js:130: the room arm attaches the hold per repaint
- [NIT] WebKit runs only the 400 px steps (stated in README and the file)
**Converged**: no new actionable findings after the two deferrals.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 0 | batch | WARNING | web/index.html (picture observer) | BRANCH | first observer report ran the hold at every repaint; render-dm-earlier-5841 red | FIXED | 7c14857ad2 |
| 1 | 1 | WARNING | web/index.html:48087, 91681 | BRANCH | watch not pointed on the pinToBottom return path | FIXED | 7c14857ad2 |
| 2 | 1 | WARNING | web.picture-hold-11094.test.js:149 | BRANCH | repaint arm cannot see the order | FIXED | 7c14857ad2 |
| 3 | 2 | WARNING | web/index.html:48203 | BRANCH | box shown again holds nothing until the first scroll | FIXED | a87a46bf4d |
| 4 | 3 | WARNING | docs/browser-checks/render-dm-picture-hold-11094.js:72 | BRANCH | Chromium only | FIXED | c082aa7248 |
| 5 | 4 | WARNING | web/index.html:48210 | BRANCH | linear row scan per scroll | DEFERRED | microseconds on clean layout; plan |
| 6 | 4 | WARNING | web/index.html (hold) | BRANCH | programmatic jump + same-frame picture | DEFERRED | never worse than main; plan |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### Checks run on the final code
- Validation on 584a956225: pre-pr PASSED, 598 test files and the gates; subdir audit 0.
- Thread browser-check batch (27 checks naming d-dmthread or pj-room) on a87a46bf4d: all 27 rc 0 (index.html unchanged since).
- render-dm-picture-hold-11094 with ENGINES=chromium,webkit on c082aa7248: 54 of 54 pass. On origin/main, WebKit with anchoring off: 12 red.
- Unit: web.picture-hold-11094 16/16, web.resize-floor 10/10, web.room-scroll 13/13, web.talk-scroll-1926 5/5, web.thread-scroll 8/8, browser-checks-reason-grep 7/7, browser-checks-indexed 1/1, tools.browser-checks-wired 11/11.
- Mutants: no size watch (3 unit tests and the 450 px reply arm fail, 16 -> 358 px, the CI numbers); acting on first reports (unit fails); watch at the tail (unit fails); no re-read on show (unit fails).

### NITs (non-blocking, across all iterations)
- readerAnchor per-scroll cost and its comment's wording (iterations 1, 2, 3)
- rows assumed to share one offsetParent (iteration 1)
- momentum write accepted where it is the fix (iteration 3)
- pending send row as held message, benign (iteration 3)
- resize-floor fake observer order (iteration 4)
- the check's room arm attaches the hold per repaint (iteration 4)

### Strengths (across all iterations)
- Every write is guarded by "the box has not moved since the hold last read or put it", so the hold never fights a scroll or an anchoring engine (iterations 1, 3)
- First observer report only records, so repaints placed by other code are left alone (iterations 2, 3)
- Unit tests break each rule alone with controls that can fail; the browser check proves the pictures grew before trusting "did not move" (iterations 1 to 4)
