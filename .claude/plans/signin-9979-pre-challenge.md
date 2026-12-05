---
pre_challenge: true
method: challenge-loop
branch: signin-9979
diff_hash: 812b9f3214ad0c7dd5f8db15c8cd9900fe0c893a828d49130681804e477dd4ba
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running every launcher test file, the new test with its compiled probe, verify-launcher.ps1, and the policy tests, listed below)
subdir_audit: passed
timestamp: 2026-12-05T04:42:32Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 (a fresh blind reviewer each round, given the code and the card's background, not my conclusions)
**Converged:** Yes. Round 2 found nothing above NIT; its NITs were fixed in the exe commit (comments only).

#### Iteration 1
- [WARNING] once the busy page was up, a single RecoverBoard look that read NoListener or TokenUnreadable (a board letting go of its port to restart, a token held a moment) switched to the refusal page: the #9979 symptom again on a restart. FIXED: StopsSayingBusy ends the busy words only on NotProven or past the patience; the probe pins every case.
- [NIT] the field comment said the stopwatch is null except while busy; it is not cleared on a start-over (harmless: read only under recheckRefused). FIXED: the comment says when it is set and read.
- [NIT] "starting, or just updated" is also shown for a stall mid-session. FIXED: "Kosmos is busy and has not answered this window yet."

#### Iteration 2
- No issues above NIT. Checked: never busy when the window cannot recover by itself (the AutoRecoveriesLimit gate); never stuck (a proof, a non-proving answer, or the patience ends it); visit bookkeeping and in-flight checks; nothing signed-in loads before a proof; each refusal site passes its check; C# 5 build, no array literals, no em dashes.
- [NIT] ShowsStillStarting is called with 0 in the window; the time argument is for the one rule and the probe. FIXED: a comment says so.
- [NIT] two #6882 comments said a failed check shows NotConfirmedPage. FIXED: they name the busy page.
- [NIT] a board not listening at all within the full check's 20 s still shows the refusal first (the measured case was NoAnswer). Kept, stated in the plan.

## Validation run on this box
- tools.win-launcher-busy-9979.test.js 6/6 (probe compiled with the v4.0.30319 csc and run).
- 25 launcher test files plus 6 policy test files: 518 tests, all pass after the exe commit.
- verify-launcher.ps1: OK, the committed Kosmos.exe, less its Authenticode signature, reproduces from the committed KosmosLauncher.cs; signature Valid (Kosmos Agent Manager, Inc.), timestamped.
