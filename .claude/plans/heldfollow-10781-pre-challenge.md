---
pre_challenge: true
method: challenge-loop
branch: heldfollow-10781
diff_hash: c79d40bc285d7b0ab80f46575397065c7dccf8c5ff2b22c4f019b982da2a3780
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T06:27:17Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Ended at the operator's standing review-loop cap of 8 rounds (only an open BLOCKER earns a ninth; round 8 raised no BLOCKER). Every finding of round 8 was fixed or recorded as a tradeoff before the final validation.
**Total findings (BLOCKER/WARNING/CONVENTION):** 1 BLOCKER, 27 WARNINGs, 4 CONVENTIONs, plus NITs below
**Fixed:** 29 | **Deferred:** 3 | **Asked (awaiting user):** 0

Reviewers reviewed only `origin/heldupdate-10781...HEAD` while the branch was stacked on PR #11506. After #11506 squash-merged, the branch's own 18 commits were replayed onto origin/main (`git rebase --onto origin/main origin/heldupdate-10781`, no conflicts). The reviewed patch and the rebased patch have the same `git patch-id --stable` (11 files, +828 -1), so the code reviewed is the code hashed here. Validation passed again on the new base (c79d40bc285d at 093d18160d). The diff_hash is against origin/main, as the gate computes it.
Validation: passed at 413e1634838e, 769198f11176, 9a04c60d3d78, bc25a28d3c9b, and the final e565a75d3f03 (cb13d3c7c4, clean tree). One run at f50d1b7aaf was spoiled by an edit during the run and was not counted.
Self-generated (Origin SELF) counts were not measured by the blame lookup in this run, so each iteration records `unknown` rather than a judged number.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** unknown
- [BLOCKER] tools/windows-tests.js - the new engine test file skipped every test on Windows with no ALL_SKIP_OK entry --> FIXED (ALL_SKIP_OK entry with reason; server file's page and hold-off tests run on Windows)
- [WARNING] web/index.html paintFollowRow - no page tests --> FIXED (vm page test against real fleet cards)
- [WARNING] engine/heldclaude.js pick - named-world session names not handled --> FIXED in iteration 2
- [NIT] sort on write, header comment, runner check, aria-describedby, disabled reset --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** unknown
- [WARNING] engine/heldclaude.js pick - world session does not follow its agent --> FIXED (split on '+', NAME_RE refuses '+', pinned)
- [WARNING] server test - real removal path untested --> FIXED (real remove in sandboxed board)
- [WARNING] web/index.html - disabled while saving drops keyboard focus --> FIXED (aria-disabled)
- [NIT] version on the FOLLOW record --> DEFERRED then, FIXED in iteration 8

#### Validation between 2 and 3
- [BLOCKER] synthetic: fixture-discipline lint (hand-built sessionName cards) --> FIXED (page test moved to server file using fleet.install)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 4 NITs
**Self-generated:** unknown
- [WARNING] web/index.html - provider switch did not redraw the row --> FIXED (call beside paintModelPicker in the provider handler, regex-pinned)
- [WARNING] server.js - Codex 409 reused the hold-off words --> FIXED (own sentence, tested)
- [WARNING] world-session removal clearing --> superseded by iteration 5/6 design
- [CONVENTION] heldclaude.js header omitted follow.json; plan checklist stale --> FIXED
- [NIT] network failure words, null body, markup test, Claude config sandbox --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** unknown
- [WARNING] forget comment contradicted code --> FIXED
- [WARNING] '+' in names unpinned --> FIXED (NAME_RE test)
- [WARNING] overlapping paints could draw a stale answer --> FIXED (FOLLOW_PAINT counter, tested)
- [NIT] status line placement, comments --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** unknown
- [WARNING] a new agent of a reused name could inherit a choice --> FIXED (dropFollow in create.js)
- [WARNING] Put back lost the choice --> FIXED (removal keeps it; Delete what is left clears it)
- [WARNING] untested route branches (500, cross-site, world) --> FIXED
- [NIT] plan order, duplicate comment, next field --> FIXED; four other NITs left (listed below)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** unknown
- [WARNING] engine/delete-leftover.js:1629 dropFollow split on '+' could clear a live agent's choice --> FIXED (exact name)
- [WARNING] engine/heldfollow-10781.test.js:79 create/delete wiring only regex-tested --> FIXED (real createAgent and real delete-leftover del in the route suite, Trash sandboxed)
- [WARNING] engine/heldclaude.js dropFollow comment read as a guarantee --> FIXED (says best effort)
- [WARNING] web/index.html one agent's save blocked another's switch --> FIXED (per-agent FOLLOW_SAVING set)
- [NIT] busy style, plan checklist, unreadable-file comment --> FIXED; world GET 404 already tested

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 2 CONVENTIONs, 4 NITs
**Self-generated:** unknown
- [WARNING] web/index.html:69183 one agent's save ending cleared another busy agent's mark --> FIXED (followBusyMark derives from the agent on screen; three-save order test, perturbed both ways)
- [WARNING] engine/heldclaude.js:158,167 comments claimed removal changes follow.json --> FIXED (claims deleted, not rewritten)
- [CONVENTION] engine/heldfollow-10781.test.js:7 header said removal clears --> FIXED
- [CONVENTION] plan finish line said removal clears --> FIXED
- [NIT] Saving words lost on redraw --> FIXED; version on FOLLOW, reason code name, heldfetch timing and HOME in test --> left (below)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown
- [WARNING] engine/heldclaude.js:146 follower record carried the held version --> FIXED (version null, tested)
- [WARNING] web/index.html:69188 same-agent redraw hid the switch and wiped Saved --> FIXED (kept until the answer says otherwise; failed read keeps it; not offered hides; other agent starts blank; perturbed)
- [WARNING] engine/heldclaude.js:166 no lock on follow.json --> DEFERRED: both writers are a person's own actions and the window is one synchronous read and write; recorded in the plan's Known tradeoffs. Not claimed in a comment that every writer is in the board process, because that was not verified.
- [NIT] regex wiring check now a backstop, comment pointer to the NAME_RE test, contrast at .6 opacity --> left

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/windows-tests.js | BRANCH | Windows all-skip without ALL_SKIP_OK | FIXED | b9d8d9fada |
| 2 | 1 | WARNING | web/index.html | BRANCH | page untested | FIXED | 2642a2241f |
| 3 | 1 | WARNING | engine/heldclaude.js | BRANCH | world names | FIXED | 40c45743ff |
| 4 | 2 | WARNING | engine/heldclaude.js | BRANCH | world follows agent | FIXED | 40c45743ff |
| 5 | 2 | WARNING | server test | BRANCH | real removal untested | FIXED | 40c45743ff |
| 6 | 2 | WARNING | web/index.html | BRANCH | disabled drops focus | FIXED | 40c45743ff |
| 7 | v | BLOCKER | fixture-discipline | BRANCH | synthetic validation failure | FIXED | 40c45743ff |
| 8 | 3 | WARNING | web/index.html | BRANCH | provider redraw | FIXED | ef60d7507d |
| 9 | 3 | WARNING | server.js | BRANCH | Codex 409 words | FIXED | ef60d7507d |
| 10 | 3 | WARNING | engine/remove.js | BRANCH | world removal | DEFERRED | superseded by 5/6 design |
| 11 | 3 | CONVENTION | heldclaude.js, plan | BRANCH | header and checklist | FIXED | ef60d7507d |
| 12 | 4 | WARNING | engine/heldclaude.js | BRANCH | forget comment | FIXED | d81342ff54 |
| 13 | 4 | WARNING | engine/create.js | BRANCH | '+' unpinned | FIXED | d81342ff54 |
| 14 | 4 | WARNING | web/index.html | BRANCH | overlapping paints | FIXED | d81342ff54 |
| 15 | 5 | WARNING | engine/create.js | BRANCH | new agent inherits | FIXED | f50d1b7aaf |
| 16 | 5 | WARNING | engine/remove.js | BRANCH | Put back loses choice | FIXED | f50d1b7aaf |
| 17 | 5 | WARNING | server.js | BRANCH | untested branches | FIXED | f50d1b7aaf |
| 18 | 6 | WARNING | engine/delete-leftover.js:1629 | BRANCH | '+' split clears live choice | FIXED | 04bd948c1a |
| 19 | 6 | WARNING | engine/heldfollow-10781.test.js:79 | BRANCH | regex-only wiring | FIXED | 04bd948c1a |
| 20 | 6 | WARNING | engine/heldclaude.js | BRANCH | best-effort read as guarantee | FIXED | 04bd948c1a |
| 21 | 6 | WARNING | web/index.html | BRANCH | global save lock | FIXED | 04bd948c1a |
| 22 | 7 | WARNING | web/index.html:69183 | BRANCH | busy mark cleared by other save | FIXED | c7dc8f5b2f, 1cd44f743d, 39ded9c7d4 |
| 23 | 7 | WARNING | engine/heldclaude.js:158 | BRANCH | removal claims in comments | FIXED | c7dc8f5b2f (deleted) |
| 24 | 7 | CONVENTION | test header, plan | BRANCH | removal clears wording | FIXED | c7dc8f5b2f |
| 25 | 8 | WARNING | engine/heldclaude.js:146 | BRANCH | held version on follower | FIXED | cb13d3c7c4 |
| 26 | 8 | WARNING | web/index.html:69188 | BRANCH | same-agent redraw hides | FIXED | cb13d3c7c4 |
| 27 | 8 | WARNING | engine/heldclaude.js:166 | BRANCH | no lock | DEFERRED | plan Known tradeoffs |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html - a not-offered 409 on save could also hide the row (iteration 5)
- [NIT] web/index.html - show() vs a shared paintSwitch helper (iteration 5)
- [NIT] server.js - a GET and a POST can race; the page's paint counter handles what is drawn (iteration 5)
- [NIT] engine/heldclaude.js - reason code `follows-newest` keeps wording the design review dropped (iteration 7)
- [NIT] server.heldfollow-10781.test.js - heldfetch's timer and HOME/USERPROFILE not pinned in the test (iteration 7)
- [NIT] engine/heldfollow-10781.test.js - the regex wiring check is now a backstop to the real create/delete tests (iteration 8)
- [NIT] engine/heldclaude.js - point the '+' comment at the NAME_RE test (iteration 8)
- [NIT] web/index.html - check the off state's contrast at .6 opacity while saving (iteration 8)

### Strengths (across all iterations)
- pick honours the choice before the held copy is looked at, with a missing-program control (iterations 6, 7, 8)
- The route mirrors the model route's guards, refuses with plain reasons, and validates names on read and write (iterations 6, 7, 8)
- The page test runs the real paintFollowRow source against real fleet cards, covering paint order, stale panels, per-agent saves and failure words (iterations 6, 7, 8)
- Every rule added in every round was perturbed and seen to fail its test before it was kept
