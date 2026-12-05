---
pre_challenge: true
method: challenge-loop
branch: anchor-9985
diff_hash: d085f8aacecc11c54971a4ddd8e5c49b966158977309a1784c2070015c102a3e
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running every win32board, hand-off, uninstall and policy test file with the no-schtasks preload, listed below)
subdir_audit: passed
timestamp: 2026-12-05T05:49:26Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (a fresh blind reviewer each round, given the code and the card's background)
**Converged:** Yes. Round 3 found nothing above NIT; its comment NITs are fixed.

#### Iteration 1
- [BLOCKER] the new test's expected anchor used a posix temp path with backslashes and failed on macOS/Linux. FIXED (path.win32 on both sides; the redesign below).
- [WARNING] the first rule compared with the anchor the existing task names, so a task already hijacked to a test folder that still exists could never heal. FIXED by the redesign: the account's own anchor, from the account.
- [WARNING] a missing task was still registered from a redirected launch (the rule read only an existing task's line). FIXED: the rule applies in every state, before any schtasks call.
- [WARNING] Settings' start-at-sign-in could still register the watchdog from a redirected launch. FIXED: ensureWatchdog refuses.
- [NIT] a path spelled differently (8.3, junction) compared by text. FIXED: realpath before comparing.

#### Iteration 2
- [WARNING] Settings' switch (enable/disable) and the uninstaller could still change or delete the person's tasks from a redirected launch. FIXED for Settings (setStartAtSignIn refuses); the uninstaller is left on purpose (the person's act on the install that asked, with its own folders), said in the plan.
- [NIT] the trailing-separator strip matched '+'. FIXED.
- [NIT] the boot comment described the first rule. FIXED.
- [NIT] the sandbox control asserts only "not this rule's answer". Kept.

#### Iteration 3
- No issues above NIT. Checked: the logon-task board, first registration, named worlds, AGENT_WORKFORCE_HOME set to the own home, update and relocate (they never register), the hand-off, sameAnchor on real 8.3 and junction paths, seams unreachable from production input, tests never touch the real anchor or Task Scheduler.
- [NIT] the realpath arm has no automated test (checked by hand). Kept.
- [NIT] the accepted-limit comment did not name a person-set LOCALAPPDATA. FIXED.
- [NIT] the fail-open on an unreadable account was not said. FIXED.

## Validation run on this box
- engine/win32board.anchor-9985.test.js 9/9; 5 fail on the old code (measured case, missing task, Settings watchdog, Settings switch, boot sentence).
- Every win32board, win32handoff, win32boardwatch, win32uninstall file and every file requiring win32board, plus the policy tests: 911 tests, 877 pass, 34 skipped (platform skips), 0 fail.
