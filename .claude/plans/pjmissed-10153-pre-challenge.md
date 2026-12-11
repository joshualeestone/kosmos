---
pre_challenge: true
method: challenge-loop
branch: pjmissed-10153
diff_hash: 47229db7d9d4208987c1a201e0784aa47e22c118a3a9ce0faf4134b6a9a5ffe1
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T04:23:40Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at Splinter's 8-round cap (a round past 8 only for a BLOCKER). Round 8 found no BLOCKER and no WARNING: three NITs, one fixed and two deferred as intended, below.
**Total findings:** 30 (0 BLOCKER, 10 WARNINGs, 3 CONVENTIONs, 17 NITs)
**Fixed:** 25 | **Deferred:** 5, each stated below | **Asked (awaiting user):** 0
**Design review:** Mona Lisa: the "Missed run" label and its ranking (m10394); "Leave it" as the row's button, asking the agent not clearing it (m10396).
**Validation at 000ba14b57:** the full web suite (504 files, 4168 tests, 0 failed, 5 skipped); engine and server tests touching the repeat logic (30 files, 454 tests, 0 failed); iPhone logic room 1290/1290 and taskpage 1239/1239; browser checks headless, light and dark: render-tasks-view-3559 (presses Leave it) and the seven the surface gate named, all passed; both browser-check gates pass.
**Stacked on:** missedtell-10146 (PR #10156); this diff is taken against origin/main, as the gate does, so it includes #10156.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] no test covered the person-reviewed path (#4787) of the project count --> FIXED (test)
- [NIT] the summary walks each open repeating task on every projects list (38 ms at 50x40 with 200 long down times) --> DEFERRED, measured and tolerable; join down times once per list if it shows
- [NIT] comments did not name the new case (pjNeedsPerson, the iPhone's word order) --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] a refused leave still wrote the project store --> FIXED (reads first, mutate only on success; tested)
- [NIT] a task nobody is on could be left --> FIXED (whoOf guard; tested)
- [NIT] tskLeaveMissed covered only by source regexes --> FIXED (lifted and run with a stubbed fetch)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] after Leave it the row stayed red --> FIXED (dueSlot floor; tested)
- [WARNING] the agent was still nudged for the left run --> FIXED (the same floor; tested)
- [WARNING] a leave wrote nothing to the task's history --> FIXED ('missed-left', page and engine phrasers)
- [CONVENTION] the button's spoken name did not start with its visible words --> FIXED
- [CONVENTION] the route split the #4787 comment from its route --> FIXED
- [NIT] the server test did not check the icon --> FIXED
- [NIT] no hover on the button --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 0
- [NIT] a run for a left slot was stamped late --> FIXED (runIsLate floor; tested with control)
- [NIT] the history line did not say how many runs were left --> FIXED
- [NIT] the summary's comment claimed the icon's rule exactly --> FIXED (comment)
- [NIT] stopping the repeat kept repeatMissedLeftAt --> FIXED (tested)
- [CONVENTION] the route sat between the built-mark comment and its route --> FIXED
- [NIT] summary cost --> DEFERRED (as iteration 1)

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] the iPhone history showed the bare word "missed-left" --> FIXED (TaskPageLogic.swift, logic checks)
- [WARNING] the paused/archived guard had no failing test --> FIXED (test with control)
- [NIT] kosmos task show said "since then" of left runs --> FIXED
- [NIT] closing kept repeatMissedLeftAt --> FIXED (both close paths; tested)
- [NIT] the button sat at the end of the line --> FIXED (after its sentence)

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] the iPhone offers "leave it for the next run" with no button --> DEFERRED to kosmos#10161 (true there: waiting lets the next run clear it)
- [NIT] a 409 from another tab read as an error --> FIXED ("no longer waiting on you")
- [NIT] "99 or more" against "More than 99" --> FIXED (three surfaces)
- [NIT] the run list's treatment of left runs was unpinned --> FIXED (kept as missed, pinned by a test)
- [NIT] the button's fallback placement was untested --> FIXED

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] the never-run missedLine dropped left runs without saying so --> FIXED (tested)
- [WARNING] the run list called a run late that runIsLate did not --> FIXED (same floor; tested with control)
- [NIT] the pill's "?" glyph --> DEFERRED, Mona Lisa approved the label knowing it uses the calm Question style

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** 0
- [NIT] the 44px inline-flex touch rule grew the button's mid-sentence line on phones --> FIXED (padding cancelled by margins; measured in a touch context: tap area 50px, line 45px as without the rule, 66px before)
- [NIT] a person-reviewed missed run counts on the pill with no Leave it --> DEFERRED, intended (it clears when the task runs or its reviewer changes)
- [NIT] the summary counts without the icon's needs-you map --> DEFERRED, harmless and stated in the comment

### Mutants (each guard removed once; a named test failed every time)
pill, tile, Question-held suppression, person-reviewed count, route screen check, leave honoured, write-on-refusal, whoOf guard, r.ok branch, 409 wording, fallback placement, dueSlot floor, history record, runIsLate floor, clear on stop, paused/archived guard, missedLine left words (both branches), run-list late floor.

### Addendum: server.test.js unread list (test only)
CI's Windows shard 2 failed "no field the board sends is unknown to the page": #10146 listed missedForYou as unread on
purpose, and this branch's project tile reads it. Taken off the list; server.test.js 371 tests, 0 failed (370 pass, 1
skipped). No product code changed; diff_hash recomputed.

#### Rebase onto missedtell-10146 at 8550db8070 (2026-12-08 12:19 CST)
Resolved by hand, re-reviewed 1 round (sonnet, blind): the only conflict was server.test.js's UNREAD_ON_PURPOSE, where main had added the boardMemory entries; kept them, removed only missedForYou as before. Every other file's patch-id is identical to the reviewed range. No findings. 41 tests of this card and the unread-list test pass.

### Rebased 2026-12-10 onto current main (off the merged #10146)
Only this branch's 19 commits moved (the old #10146 commits it sat on are on main). Conflicts, each kept both sides:
- server.task-repeat-4787.test.js: main's #10696 tests and this branch's Leave it test, side by side.
- engine/taskrepeat.js missedLine: main's new wording (gone.one / gone.many, "No run is recorded yet" beside the question) with this branch's "earlier missed runs were left" words on both branches (reviews 5 and 7). Diffed against main: only those additions.
- server.test.js: main's boardMemory entries, minus missedForYou (this branch's page reads it).
On the new base: the 14 test files naming the missed-run code, server.test.js 370/370, taskactphrase, iOS LogicTests 3146/3146.
