---
pre_challenge: true
method: challenge-loop
branch: applastapp-10493
diff_hash: a0ef434baae2a7a6031f008a8b9b407b58f4c31ed06cadbbb2c31097ec985e38
validation: focused
subdir_audit: passed
timestamp: 2026-12-09T06:03:25Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 found no BLOCKER, WARNING or CONVENTION)
**Total findings:** 18 (2 BLOCKERs, 16 WARNINGs, 0 CONVENTIONs, plus NITs below)
**Fixed:** 17 | **Deferred:** 1 | **Asked (awaiting user):** 0

Validation is focused, not the whole suite (the whole suite is CI's): the 33 native-app.*.test.js files plus
fixture-discipline and tmpscope-first, 302/302, and tools/test-scan-hatch-symlink-2125b.sh (compiles the app and
diffs the applast selftest table, then feeds every record the app makes through the board's appLastFrom), PASS at
4996e7bbb9. The run was restarted after iteration 5 (kosmos#9535); the ledger for 1 to 5 is carried from the
handoff written before the restart.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs
**Self-generated:** 0 of the above
- [BLOCKER] native-app/main.swift relaunch() — an update relaunch started the fresh copy before the old one quit, so both wrote the run file --> FIXED (2a2495a8fe): the record ends before openApplication and resumes on failure
- [WARNING] native-app/main.swift start() — a stale app-last.json stayed after a failed write --> FIXED (2a2495a8fe): unlinked
- [WARNING] tools/test-scan-hatch-symlink-2125b.sh — no node on the host passed silently --> FIXED (2a2495a8fe): FAIL

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift quit() — an unbounded wait for the clean write --> FIXED (919446eb0c): 2 s semaphore
- [WARNING] native-app/main.swift — no behaviour test of start/quit/resume --> FIXED (919446eb0c): selftest in a temp folder
- [WARNING] native-app/main.swift appRecordRead — symlink/FIFO/folder reads never exercised --> FIXED (919446eb0c): selftest rows

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs
**Self-generated:** 0 of the above
- [BLOCKER] native-app/main.swift sinceWake — depended on main, so a main thread stuck after the wake hid it --> FIXED (2485875dbf): wall-vs-uptime jump seen on the queue
- [WARNING] native-app/main.swift mainState — a hidden page could read stalled --> FIXED (2485875dbf): pinged only while on screen
- [WARNING] native-app/main.swift quit() — a late clean write could land after the handoff --> FIXED (2485875dbf): abandoned flag, userInitiated QoS
- [WARNING] native-app/main.swift write() — a write failure logged every tick --> FIXED (2485875dbf): once

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift resume() — held main with queue.sync --> FIXED (3375d25ed3): async
- [WARNING] native-app/main.swift relaunch() — clean is written before the fresh copy opens --> DEFERRED: accepted residual in the plan's weakest premise (the window is the fresh copy's own launch; a handoff state is more machinery than that window is worth)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift tick() — the wake was dated late, from main's note --> FIXED (b7aca0cb7b): dated at the tick before the sleep; main's note dropped
- [WARNING] native-app/main.swift selftest — live measurements untested --> FIXED (b7aca0cb7b): every/wallClock injected; main held reads stalled-5s, a clock step reads under-1m

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift tick() — a wake is noticed only at the next 10 s tick, so a force quit in the first seconds awake (#10445's case) missed it --> FIXED (168dc08863): woke() queues a tick at didWake (trigger only), start() sets the first reference point
- [WARNING] native-app/main.swift selftest — the never-quit recorder's 10 s timer could rewrite the run file under the live checks --> FIXED (168dc08863): stopForSelftest()

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/applastapp-10493.md — "at most 10 s early" assumes on-time ticks; App Nap can delay them --> FIXED (4996e7bbb9): the bound is stated as the actual tick gap; strict timer rejected (power cost, still best effort)
- [WARNING] native-app/main.swift selftest — main held 6 s left under 1 s of margin over the 5 s bucket --> FIXED (4996e7bbb9): 9 s, alarm 30 s

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | native-app/main.swift relaunch | BRANCH | fresh copy started before the old quit | FIXED | 2a2495a8fe |
| 2 | 1 | WARNING | native-app/main.swift start | BRANCH | stale app-last after a failed write | FIXED | 2a2495a8fe |
| 3 | 1 | WARNING | tools/test-scan-hatch-symlink-2125b.sh | BRANCH | no node passed silently | FIXED | 2a2495a8fe |
| 4 | 2 | WARNING | native-app/main.swift quit | BRANCH | unbounded quit wait | FIXED | 919446eb0c |
| 5 | 2 | WARNING | native-app/main.swift | BRANCH | no behaviour test of start/quit/resume | FIXED | 919446eb0c |
| 6 | 2 | WARNING | native-app/main.swift appRecordRead | BRANCH | link/FIFO/folder reads untested | FIXED | 919446eb0c |
| 7 | 3 | BLOCKER | native-app/main.swift sinceWake | BRANCH | wake depended on main | FIXED | 2485875dbf |
| 8 | 3 | WARNING | native-app/main.swift mainState | BRANCH | hidden page read stalled | FIXED | 2485875dbf |
| 9 | 3 | WARNING | native-app/main.swift quit | BRANCH | late clean write after the handoff | FIXED | 2485875dbf |
| 10 | 3 | WARNING | native-app/main.swift write | BRANCH | failure logged every tick | FIXED | 2485875dbf |
| 11 | 4 | WARNING | native-app/main.swift resume | BRANCH | queue.sync held main | FIXED | 3375d25ed3 |
| 12 | 4 | WARNING | native-app/main.swift relaunch | BRANCH | clean written before the fresh copy opens | DEFERRED | plan's accepted residual |
| 13 | 5 | WARNING | native-app/main.swift tick | BRANCH | wake dated late | FIXED | b7aca0cb7b |
| 14 | 5 | WARNING | native-app/main.swift selftest | BRANCH | live measurements untested | FIXED | b7aca0cb7b |
| 15 | 6 | WARNING | native-app/main.swift tick | BRANCH | wake seen only at the next 10 s tick | FIXED | 168dc08863 |
| 16 | 6 | WARNING | native-app/main.swift selftest | BRANCH | never-quit recorder's timer under the live checks | FIXED | 168dc08863 |
| 17 | 7 | WARNING | .claude/plans/applastapp-10493.md | BRANCH | 10 s bound ignores App Nap | FIXED | 4996e7bbb9 |
| 18 | 7 | WARNING | native-app/main.swift selftest | BRANCH | stall hold margin under 1 s | FIXED | 4996e7bbb9 |

(Origin: no finding cited a line number blame could resolve, so every entry is BRANCH, the fail-safe value.)

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] native-app/main.swift write — page reads ok at its first write and stalled at the second; the comment does not say so (iteration 6)
- [NIT] native-app/main.swift — app-run.json rewritten atomically every 10 s, 8640 times a day (iterations 6, 8)
- [NIT] native-app.applast-10493.test.js — many pins are source regexes over exact text (iterations 6, 8)
- [NIT] native-app/main.swift mainState — isOnAnotherComputer() reads a small file on main each tick (iteration 7)
- [NIT] native-app/main.swift — selftest-only helpers ship in the production class (iteration 7)
- [NIT] native-app/main.swift logLine — now also called from the recorder queue, unsynchronised append to the harness log (iteration 7)
- [NIT] native-app/main.swift — a sleep under 30 s is not seen as a wake; errs toward none (iteration 8)
- [NIT] native-app.applast-10493.test.js:121 — message read as the opposite of the pin; DEFERRED, every message in the file names the failure state, so it is correct as written (iteration 8)
- [NIT] tools/test-scan-hatch-symlink-2125b.sh — the 4 board-readable records are a hard-coded count (iteration 8)
- [NIT] tools/test-scan-hatch-symlink-2125b.sh — modest selftest headroom on a very slow Mac (iteration 8)

### Strengths (across all iterations)
- One serial queue does every write and tick; the stall is timed from that queue, so a stuck main is recorded while stuck; nothing on the queue waits on main (iterations 6, 7, 8)
- Strict reader: O_NOFOLLOW | O_NONBLOCK, regular file only, cap+1 bytes, fixed value lists, unlink never removes a folder (iterations 6, 7, 8)
- The writer and the board's reader share one contract, checked in node and by feeding every record through appLastFrom on CI's Mac (iterations 6, 7, 8)
- Controls that can fail the other way: a quit after clean writes nothing, woke() with no step reads none (iterations 7, 8)
