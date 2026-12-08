---
pre_challenge: true
method: challenge-loop
branch: plusunlock-10414
diff_hash: b40b577021a00ad284befcdca9e37de62c56706f1f82ad4b1f83e8de173567d2
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T10:03:48Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (iteration 4: its one WARNING duplicates the deferred known limit; the rest are NITs)
**Total findings:** 10 actionable (0 BLOCKERs, 8 WARNINGs, 2 CONVENTIONs)
**Fixed:** 7 | **Deferred:** 2 | **Asked (awaiting user):** 0

Stacked on origin/marketfields-10403 (kosmos#10412, April's slice A). The diff against origin/main carries those
commits until it merges; this branch is rebased and the proof regenerated then. Reviewers reviewed this branch's own
diff (origin/marketfields-10403...HEAD).

Final validation (6j): the first run was red on two guards, fixed in 29be39b343: #9104 (both new test files now load
tmpscope first) and #1720 (a Browser-check trailer: the web change is plusLead() only, which draws nothing, has no
caller on this branch, and is run by web.pluslead-10414.test.js). The second run passed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js specs route: the lock covers building the team, not its text (every board downloads the catalogue; POST /api/agents takes any instructions) --> DEFERRED: kosmos#10415, accepted for the first release by Splinter (the catalogue repository is public)
- [WARNING] engine/teamseed.js list: the tile mark followed workflowOf (readable blocks) while the lock follows any block, so an unreadable block showed free but was locked --> FIXED (8126f8f548): the team's own plus by the lock's rule, with a test over the question limit
- [CONVENTION] engine/plusteam.test.js: a literal em dash in the guard regex --> FIXED (8126f8f548)
- [NIT] cannot-tell promised "a minute" it cannot keep --> FIXED (8126f8f548)
- [NIT] retry partway through a team re-reads the lock --> noted in the plan's known limits
- [NIT] plusLead has no caller --> by design (slice B)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the text limit, deferred)
- [WARNING] server.js: two catalogue reads, a refresh could land between them --> FIXED (dcd089d111) as a comment: both run in one synchronous stretch, so no refresh can land between them
- [WARNING] engine/plusteam.js: a lapsed account could read cannot-tell --> no change: read() reports the state file's readability, the standing separately; only an empty standing is cannot-tell
- [CONVENTION] engine/teamseed.js: require placed between a doc comment and its function --> FIXED (dcd089d111)
- [NIT] test header named workflow.plus --> FIXED (dcd089d111)
- [NIT] the lock as a one-line block --> FIXED (dcd089d111)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs acted on
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the text limit, deferred; now linked to #10415)
- [NIT] a catalogue read that throws was read as free, leaving the lock to a later step --> FIXED (a83659daa4): thrown, answered 503 at the lock
- [NIT] the sentences said "Settings", which the iPhone app shows too --> FIXED (a83659daa4): "Kosmos Settings on your computer"
- [NIT] plusLead untested --> FIXED (a83659daa4): web.pluslead-10414.test.js runs the page's function
- [NIT] a never-read standing starts a refresh per call --> noted: single-flighted in remote.js

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the text limit, deferred as #10415)
- [NIT] refresh per call while never read (single-flighted)
- [NIT] a cached good standing can be stale until the next refresh, as the sharing lock is
- [NIT] the plusLead control matches text, not a renamed section id
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js specs route | BRANCH | lock on building, not on the text | DEFERRED | kosmos#10415, accepted for the first release |
| 2 | 1 | WARNING | engine/teamseed.js list | BRANCH | tile mark and lock disagreed on unreadable blocks | FIXED | 8126f8f548 |
| 3 | 1 | CONVENTION | engine/plusteam.test.js | BRANCH | literal em dash in a regex | FIXED | 8126f8f548 |
| 4 | 2 | WARNING | server.js | BRANCH | two catalogue reads | FIXED | dcd089d111 (documented: one synchronous stretch) |
| 5 | 2 | WARNING | engine/plusteam.js | BRANCH | lapsed account read as cannot-tell | DEFERRED | not reproducible: read().ok is file readability; standing is separate |
| 6 | 2 | CONVENTION | engine/teamseed.js | BRANCH | require between doc and function | FIXED | dcd089d111 |
| 7 | 3 | NIT | engine/plusteam.js | BRANCH | catalogue throw read as free | FIXED | a83659daa4 |
| 8 | 3 | NIT | engine/plusteam.js | BRANCH | "Settings" ambiguous on the iPhone | FIXED | a83659daa4 |
| 9 | 3 | NIT | web/index.html | BRANCH | plusLead untested | FIXED | a83659daa4 |
| 10 | 6j | BLOCKER | final-validation | BRANCH | #9104 tmpscope, #1720 browser-check trailer | FIXED | 29be39b343 |

### NITs (non-blocking, across all iterations)
- A retry partway through a team re-reads the lock, so a lapse in between leaves a partial team (plan: known limits)
- A never-read standing starts a coordinator refresh per call, single-flighted in remote.js (iterations 3, 4)
- A cached good standing can be stale until the next refresh, as with the existing sharing lock (iteration 4)
- plusLead has no caller until April's slice B (all rounds)

### Strengths (across all iterations)
- Fails closed everywhere: signed out before any standing read, every throwing read is a no, an unreadable workflow block still locks (all rounds)
- The lock is on the one route that builds a catalogue team, before any spec is made; free teams never read Kosmos+, proven by a read counter (all rounds)
- Tests carry controls: the subscriber builds through the same route; a mutant without the lock line fails exactly the lock test (iterations 1, 3, 4)

#### Rebase after kosmos#10412 merged
Moved only this branch's own commits onto origin/main (April's slice B landed as rewritten commits). The added and removed lines are identical before and after (compared line by line), so the hash changed only through context; no line was re-reviewed because none changed. On the new base the four new test files and engine.reachable.test.js pass, 56 of 56; the full suite runs in CI on the pull request.

#### Iteration 5
**Reviewer model:** opus (rebase onto main after #10459 merged; web/index.html resolved by hand: #10405's setup-step block, then plusLead(), then openTeamCreate(key, opts))
- Checked: web/index.html carries only #10414's 5 lines; one openTeamCreate; nothing of #10405 lost; the branch's added/removed lines identical before and after (489 each); 69 tests pass.
- [CONVENTION] no test runs the lock with setup answers and a project --> FIXED (73d00b08a3): a refused call keeps no answers file, a subscriber's same call does; measured red with the lock moved after the write
- [NIT] guidedSetupOpen does not read plus.have --> NO CHANGE here: nothing calls it until slice B; told April (m12106) to check plus.have on Add
- [NIT] the Team dropdown shows the 403 sentence without a join link --> NO CHANGE: nothing is made, and the sentence names Kosmos+

#### Iteration 6
**Reviewer model:** sonnet (the new test alone)
- No finding above NIT (two NITs on how the test builds the file path; a drift turns its control red) --> converged.

#### Iteration 7
**Reviewer model:** opus (a093d48e8b: #10405's setup-step browser check runs as a Kosmos+ subscriber; on this branch it failed 10 checks, on main 61 of 61 pass)
- Checked: plusteam.js reads engine/remote through the module object at call time, so the stub reaches the lock; set before any request; no other browser check makes a workflow team through the specs route; ALL PASSED.
- [NIT] remote.read stub never reached; [NIT] four statements on one line --> NO CHANGE (matches server.teamseed-4557.test.js)
- Noted: no page check of a computer WITHOUT Kosmos+ on this branch --> covered by the stacked follow-up setupplus-10414 (guidedSetupOpen sends it to Settings; its browser arm fails without the fix)

