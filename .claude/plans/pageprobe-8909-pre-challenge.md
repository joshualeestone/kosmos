---
pre_challenge: true
method: challenge-loop
branch: pageprobe-8909
diff_hash: 2351b90e04720b589a6ccb581339ae0a9337bb5dc3be582e5e37feba32a42e29
validation: all 29 native-app test files and the tree guards (fixture-discipline, no-brand-refs, no-name-refs, the tmpscope files), 299 tests, 0 fail, run from the repo folder (four files read native-app/main.swift relative to it); a Debug build (swiftc -Onone) of HEAD, --kosmos-app-page-probe-selftest "all good" (3 refused under the policy including a connect 1 s after load, 0 with none, no query or fragment printed, rules on the window); the board probe refuses a same-document pair (exit 2) and fails loudly on an unreachable board (exit 1). The whole suite runs in CI on the pull request.
subdir_audit: passed
timestamp: 2026-12-07T15:46:57Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4, plus Angel's blind round of 09:39 (read alongside round 3).
**Converged:** Yes, at iteration 4 (no BLOCKER, no WARNING; two NITs, not taken).
**Total findings:** 1 BLOCKER, 13 WARNINGs, about 20 NITs. **Fixed:** the BLOCKER, every WARNING, most NITs | **Deferred:** NITs named below and in the plan.

One blind reviewer per round, read-only, alternating Sonnet and Opus. Each round's findings and what was done with
them are in .claude/plans/pageprobe-8909.md ("Review round 1" to "Review round 3").

#### Iteration 1 (Sonnet, the whole branch after the rebase)

- [BLOCKER] whole addresses printed (credential-name hiding only). FIXED: origin and path only; selftest row; pinned.
- [WARNING] x5: a refused or slow navigation read as 0 refusals; an offscreen window might be throttled; no exit 1
  without the app's rules; report-only refusals unlabelled; could read this computer's own board token. All FIXED.
- Plus three native-app tests this branch broke (found by me after the round): the flag renamed to a selftest so it
  carries the #10144 warning, and two hook counts that include the probe's one setter, pinned.

#### Iteration 2 (Opus, the whole branch)

- [WARNING] x3: the address match could fail on a correct load (spelling differences); fragment-only pairs could never
  count; the browser hand-off printed a whole address. All FIXED. NITs on h() FIXED, with a test that runs it.

#### Iteration 3 (Sonnet, the round-2 commit) and Angel's blind round

- No BLOCKER or WARNING from round 3. Angel: [WARNING] the reopen logic could ask a page to reopen a kept computer or
  forget it, in the installed app's settings when run inside the bundle. FIXED: reopen marked as asked before the
  first load; refuses to run inside an app bundle. Raw location print and the error line FIXED.

#### Iteration 4 (Opus, the round-3 commit)

- No BLOCKER or WARNING. Measured: the plain app/bin/kosmos-app has no __info_plist section and no bundle
  identifier, so its saved settings are the kosmos-app domain, not the installed app's (com.chaoskosmos.kosmos); an
  Info.plist beside it is refused too. The probe's AppDelegate is never NSApp's delegate, so no quit path runs.
- [NIT] not taken: probing a Kosmos+ computer address can still write a kept reopen host, but only in the plain
  file's own kosmos-app domain. [NIT] not taken: the "never finished loading" line prints location raw for a
  non-web scheme (a main-frame navigation the board window's policy refuses).
