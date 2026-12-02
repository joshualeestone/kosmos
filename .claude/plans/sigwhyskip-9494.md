# #9494: the old mini skips the sigwhy-8316 pwsh cases, with the reason said

Splinter, 2026-11-30 19:05: skip the pwsh arm on that runner only, provided it still runs on another CI job.

## Measured
- Three reds on 2026-11-30 (PR #9503 18:59, PR #9509 17:04 and 18:59): the pwsh harness silent for 60 s, twice, on kosmos-ci-agent1s (the #9503 red) and kosmos-ci-agent1s-2 (both #9509 reds).
- The other job: PR #9509's hosted "windows shard 1" ran the file with [25 tests, 0 skipped] (12 pwsh, 12 Windows PowerShell, 1 that a
  PowerShell is here). The Windows workflow has no path filter and runs on every PR.

## Built
- test-support/pwsh.js pwshTooSlowHere: null, or the reason, for RUNNER_NAME kosmos-ci-agent1s or kosmos-ci-agent1s-<n> off Windows. The file skips on it and does
  not start pwsh. Hand runs and hosted runners are unchanged (RUNNER_NAME unset or different).
- Tests: which runners, the reason, never Windows; and that tools/windows-tests.js still selects the file.

## Weakest premise
- That the runners keep that name. If renamed the cases run again there, which is safe: they could only go red again, never unrun.

## Review 1 (blind): 1 BLOCKER fixed, 3 MINOR (2 fixed, 1 said here), 1 NIT fixed
- BLOCKER: the first form needed a number after the name, so it missed the first runner, the one the #9503 red was on. Real names read from GitHub.
- MINOR, not changed: engine/win32-psquote-8213, engine/delete-leftover.win32-recyclebin-7820 and tools.win-publish-node-bounded-7951 also
  start pwsh on those runners. No red of theirs was seen today; they stay as they are.
