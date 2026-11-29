---
pre_challenge: true
method: challenge-loop
branch: restartold-9374
diff_hash: ad07c83a8a8975adc16d3dcbbac065495ba8b15c7380103d0971833eb5bdca2d
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T09:31:00Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped by the fleet's 8-round review rule after iteration 8 (one reviewer at a time, last round whole-branch), with no BLOCKER open. Not a user stop.
**Validation:** full local suite PASSED on head bcff745c22 (node: 32177 tests, 0 failing; shell shards green; validation-log hash ad07c83a8a89, the hash above).
**Total findings (BLOCKER/WARNING/CONVENTION):** 1 BLOCKER, 21 WARNINGs, 1 CONVENTION. **Fixed:** 13 | **Deferred:** 10 | **Asked:** 0
**Stacked:** this branch contains legacycodex-8593 (#9380), reviewed and validated separately; it merges after it.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [BLOCKER] engine/runnerrestart.js — a restart alone does not move the agent: the supervisor runs its job's third argument and remove.restart reloads that same job --> FIXED (create.setRunnerBin repoints the job first; no restart if refused; tick test asserts the real job names the pin at restart) commit e6a55761e6
- [WARNING] engine/runnerrestart-9374.test.js — every tick test faked restartAsync, so nothing could see what the agent runs --> FIXED (end-to-end test on the real launch job) e6a55761e6
- [WARNING] server.js — comments claimed behaviour that did not happen --> FIXED e6a55761e6
- [WARNING] engine/runnerrestart.js — tmux+ps every minute; model read before the cheap check --> FIXED (order) / DEFERRED (per-minute read: same cost #8598 pays while ready)
- [WARNING] engine/runnerrestart.js — the two sweeps shared tries keys --> FIXED (old-codex prefix, tested) e6a55761e6

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/runnerrestart.js — no cross-tick exclusion between the passes --> DEFERRED: their process sets cannot overlap
- [WARNING] engine/create.js — job left pointed at the pin after a refused restart --> DEFERRED: intended, retried, any later restart lands on the pin
- [WARNING] engine/runnerrestart.js — relative launcher path reads unreadable --> DEFERRED: fails safe, logged hourly
- [WARNING] engine/runners.js — CODEX_MODEL_MIN upkeep --> FIXED (pin-runs-every-listed-model test with a control) fd878fea6b

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 (a test name that claimed more than it proved)
- [WARNING] engine/runnerrestart.js — the repoint ran before restartAsync's busy/deleting checks --> FIXED (restartAsync beforeSteps, tested on the real function) 5fd63952f7
- [WARNING] engine/runnerrestart.js — tables read every minute; pre-filter on the job --> DEFERRED: the job is not the process; a job filter skips the refused-restart retries
- [WARNING] engine/runnerrestart.js — model chosen outside the job not read --> FIXED (named in NOT COVERED) 5fd63952f7

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/runnerrestart.js — a refusal after the repoint did not say the job changed --> FIXED (tested) e14be76cf2
- [WARNING] engine/runnerrestart.js — a Codex the agent starts mistaken for its own --> DEFERRED: breadth-first from the pane's process finds the agent's own first
- [WARNING] engine/runners.js — table covers only gpt-6 --> DEFERRED: the named weakest premise

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the comment "being deleted or held")
- [WARNING] engine/runnerrestart.js — the move hold was checked before the slow reread, and restartAsync does not refuse a held agent --> FIXED (held asked again in beforeSteps; tested; mutant red) 250052688a
- [WARNING] engine/runnerrestart-9374.test.js — no test of a shell job appearing on the reread --> FIXED 250052688a

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0
- [WARNING] engine/runnerrestart.js — a bare relative codex read against the board's folder --> FIXED (absolute paths only; tested) 0877e604c8
- [WARNING] engine/create.js — the retry's unchanged shortcut --> DEFERRED: tested at create.setRunnerBin
- [WARNING] engine/remove.js — restartAsync lacks restart's quiet/cap checks --> DEFERRED: those apply only to quiet: true (a person's restart)
- [CONVENTION] engine/runnerrestart.js — no-managed-codex in the log filter --> DEFERRED: it is the other pass's act

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the plan's round-4 reason, corrected)
- [NIT] engine/runnerrestart.js — unreadable/pin-too-old noise for agents that cannot be stuck (taken: runs-model before any version read; tested) 8e2e4e107b
- [NIT] engine/runnerrestart.js — hourly-log comment out of date (taken) 8e2e4e107b

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/runnerrestart.js — a refusal before beforeSteps ran spent a try --> FIXED (tested; mutant red) bcff745c22
- [WARNING] engine/runners.js — resolveBin reads a person's Codex version off disk (8593's code) --> DEFERRED: a realpath plus at most two small reads beside resolveBin's existing checks; ends once the pin is installed

### Outstanding questions (ASKED)
- none

### Mutants run (each red)
skip repoint check, never repoint, shared tries key, drop model on rewrite, no runner check, no absolute-path check, beforeSteps before busy check, ignore beforeSteps refusal, count restart without repoint, tick drops beforeSteps, no held check at write, reread ignores job, absolute-version gate, no try refund, drop runs-model, drop pin-too-old, drop has-job, drop shared budget, drop managed exclusion, idle once only, drop reread, canRun ignores version, table min above the pin.

### Strengths
- What the restarted agent runs is tested end to end on the real launch job.
- Every unknown (version, model, launcher shape) leaves the agent alone; a restart costs the conversation.
