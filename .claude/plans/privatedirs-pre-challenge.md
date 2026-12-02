---
pre_challenge: true
method: challenge-loop
branch: privatedirs
diff_hash: 296ad3956a8d51346fe963744f11d6ea0f86561f3f0a533c88e38194f1e90736
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T18:50:20Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (cap 8, Splinter's standing rule)
**Converged:** Yes (iteration 4: no BLOCKER or WARNING, three NITs)
**Total findings:** 24 (0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 17 NITs)
**Fixed:** 16 | **Deferred:** 8 | **Asked (awaiting user):** 0

Security hardening item (detail private): findings below are worded without attack detail, as the plan is.

Final validation: test:pre-pr and build PASSED at 8aef58c7b6 (1943 tests, 1914 pass, 0 fail; validation-log hash
296ad3956a8d), subdir CLAUDE.md audit passed. Two earlier runs at the same commit were red on one timing test
(engine/kosmos-report-hook.win32-killguard-8406.test.js, "long lines stay fast", a 1500 ms CPU bound): both ran under
taskpolicy -b, which on this Mac moves the run onto efficiency cores, where the same guard call measured 1130 to 1803 ms
of CPU against 210 to 300 ms at normal priority. This branch does not touch that guard. The passing run was at normal
priority.

Reviewer findings recovered from the reviewers' own transcripts after a session restart (the loop itself ran in the
previous session, 11:20 to 11:45 CST 12-01); dispositions from the plan's per-iteration notes and the fix commits.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos-report-hook.sh:483, engine/kosmos-report-hook.js:672 - a refused folder is never recovered, so that pane's reports are not throttled --> DEFERRED: accepted cost, stated in the plan (a refused folder is never removed or replaced)
- [WARNING] engine/kosmos-report-hook.js:673, bin/agy-report-bridge.js:136 - the refused-folder fallback under the null device was only shown to fail on POSIX --> FIXED (c3afd64b95): points under the source file, shown to fail on every system
- [NIT] engine/privatedir.test.js:51 - the engine and bridge copies were not compared on the tighten path --> FIXED (c3afd64b95): compared case by case, loose folder included
- [NIT] engine/privatedir.test.js:67 - the shell test did not cover the tighten arm --> FIXED (c3afd64b95): its control starts from a 0755 folder
- [NIT] engine/privatedir.js:18 - an odd umask could give a mode-000 folder the rule accepted --> FIXED (c3afd64b95): the rule requires exactly 0700, both copies
- [NIT] install/kosmos-report-hook.sh:478 - two more process starts on every hook event --> DEFERRED: accepted cost, in the plan

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the plan's wording about the shell fallback, written in iteration 1)
- [WARNING] engine/agyusage.js:74 - a failed private folder fell back to the shared temp folder as the working folder --> FIXED (1318c3cf9d): gives up instead, as agystatus
- [WARNING] engine/agentbrowser.js:488 - a refused output folder turned the browser off with nothing said --> FIXED (f4c9995059): said once on the console
- [WARNING] engine/agentbrowser.test.js, engine/orgchartfile.test.js - two refusal sites untested --> FIXED for the agent browser (f4c9995059); DEFERRED for the org chart read, whose refusal answers through a path already tested for other failures (in the plan)
- [NIT] install/kosmos-report-hook.sh:481 - the plan said the shell fallback was under the source file --> FIXED (f4c9995059): plan corrected
- [NIT] install/kosmos-report-hook.sh:479 - the shell copy did not re-check after tightening, as the Node copy does --> FIXED (f4c9995059)
- [NIT] engine/privatedir.test.js:99 - the shell test could finish before the Stop event's background writes --> FIXED (087f83529b): a control waits for the Stop's mark, the arm waits as long
- [NIT] engine/privatedir.test.js:48 - an already-correct 0700 folder is not compared between the copies --> DEFERRED: the fresh case covers that path

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 6 NITs
**Self-generated:** 4 of the above (agyusage and agystatus giving up, the Grok socket helper's place and comment, from iteration 2's fixes)
- [WARNING] engine/agyusage.js:75 - a local folder failure read as signed out and stopped usage reads --> FIXED (087f83529b): it throws, and the caller answers no reading without stopping
- [NIT] engine/agystatus.js:74 - a local folder failure shows the signed-out wording --> DEFERRED: rare, noted in the plan
- [NIT] engine/agystatus.js:77, engine/agyusage.js:78 - dead temp-folder checks in cleanup --> FIXED (087f83529b)
- [CONVENTION] engine/grokaccounts.js:853 - grokSocketPath sat between startGrokLogin and its doc comment --> FIXED (087f83529b)
- [NIT] engine/grokaccounts.js:884 - the older socket comment still said the temp folder --> FIXED (087f83529b)
- [NIT] engine/agentbrowser.js:489 - on a Mac the console line is never seen (the launch discards that output) --> DEFERRED: by design, stated in the plan
- [NIT] install/kosmos-report-hook.sh:480 - mkdir and chmod on every event --> DEFERRED: accepted, in the plan
- [NIT] .claude/plans/privatedirs.md:5 - "Finished means" listed three folders, not six --> FIXED (087f83529b)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (the browser line's test and the Grok socket move, from iterations 2 and 3)
- [NIT] engine/agentbrowser.test.js:890 - the one-time console line was captured but not asserted --> FIXED (8aef58c7b6): asserted said exactly once
- [NIT] engine/grokaccounts.js:892 - sockets an older version left in the temp folder are not looked for --> DEFERRED: the system clears its temp folder; said beside the new path (8aef58c7b6)
- [NIT] install/kosmos-report-hook.sh:538 - with the folder refused, a Stop's failed first report is not retried and no failure note is written --> DEFERRED: accepted cost, stated in full in the plan (8aef58c7b6)

### Deferred, in one place
All eight are accepted costs or by-design behaviour written in .claude/plans/privatedirs.md; none changes what the change
protects. Weakest premise of the whole change, from the plan: that every place these folders are used is covered by the
sites listed there; a later reader should search for os.tmpdir() and TMPDIR with a fixed name before adding another.
