---
pre_challenge: true
method: challenge-loop
branch: signinkeep-8046
diff_hash: ead88336fa0e50778fbb3a21760e91854458a4b82514da48f51f6c3448afcc23
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T02:39:42Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5, on origin/android-shell-8046 at 1531ab50f7.
**Converged:** Yes. Round 4 (sonnet) raised one WARNING that duplicated round 2's (an ended session under the chat
relies on the chat's own hand-back; both readers use the same `Agents.sessionEnded`). Between rounds 4 and 5 the
author found that the web sign-in route is not reachable (`onWeb` is never called), corrected the claims in
b359ede5f8, and ran round 5 (opus) on the corrected branch: NITs only. Two doc NITs fixed in 84fb7565f2 before the
final validation.
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form, which also carries the shell branch's own commits.
**Final validation:** 84fb7565f2 (clean tree), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 604 tests, 0 failures, 0 errors, 0 skipped, 604 = the `@Test` count in app/src/test. No
device reading (Liu Kang m8505: (1) is not reachable on a device, (2) needs a live Mac). Since then: the plan's
Verified section only.
**Reviewer models:** opus (rounds 1, 3, 5), sonnet (rounds 2, 4).

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [WARNING] AgentsTabTest: the 401 and null arms of the ended-under-chat loop never left their grace, so they did not
  reach the new branch. FIXED in f3c2436d9a: each is read twice, the grace apart, with the grace asserted.
- [WARNING] NativeSignInTest and plan claimed the rotation was pinned; only the pure rule is. FIXED: worded as wiring.
- [WARNING] AgentsPoller run KDoc still said a chat stops the run. FIXED.
- [NIT] stale test name, Close-after-end grace not in the plan, defensive case unlabelled: FIXED.

#### Iteration 2 (sonnet)
- [WARNING] the ended session under the chat relies on the chat's own hand-back. ANSWERED by measurement in the plan
  (Chat.readThread maps 401 and the gate page to SignedOut at once; ChatLogicTest:170-171, ChatPollerTest).
- [WARNING] one run spans open and close; Close after an end had no test. FIXED in 3ef45be386 (test added).
- [NIT] unused first read in the gate-page arm: FIXED. [NIT] audit follow-up a stub: FIXED (spelled out).

#### Iteration 3 (opus)
- [WARNING] android/README.md:81 still said the list stops under a chat. FIXED in b744e72769, with two stale chat
  lines (clear() and "not opened yet").
- [WARNING] an end under the chat left a fresh 401 grace for after Close (up to 15 s late). FIXED: the run counts as
  having listed nothing since (`listedThisRun = false`), tested with a control (a list read in between restores the
  grace).
- [NIT] plan's iPhone stop rule left out the hide path: FIXED. [NIT] assertion re-ran afterRead: FIXED.

#### Iteration 4 (sonnet)
- [WARNING] the chat's hand-back as the only guard, gate page coverage: DUPLICATE of round 2 (same classifier,
  ChatLogicTest:171 covers the gate page).
- [NIT] web route persists after process death; pure test cannot fail on the saveable wiring: noted.
- Author finding after round 4: `NativeSignInScreen` never calls `onWeb`, so (1)'s route is not reachable. Plan,
  comments and test corrected (b359ede5f8); Liu Kang decided to keep (1) as defensive (m8505).

#### Iteration 5 (opus)
- No BLOCKER, WARNING or CONVENTION. Converged.
- [NIT] README hand-back bullet and BoardApp KDoc out of step: FIXED in 84fb7565f2. [NIT] `fresh` stays true for one
  read after an end under the chat: DEFERRED (behaviour change; the plan accepts the one-read window). [NIT] no test
  of the saveable wiring: DEFERRED (the route is not reachable; disclosed).

### Final Ledger

| # | Round | Category | Where | Outcome |
|---|---|---|---|---|
| 1 | 1 | WARNING | AgentsTabTest ended arms | fixed |
| 2 | 1 | WARNING | rotation claim | fixed (worded) |
| 3 | 1 | WARNING | AgentsPoller KDoc | fixed |
| 4 | 2 | WARNING | chat hand-back reliance | answered by measurement |
| 5 | 2 | WARNING | Close after end untested | fixed (test) |
| 6 | 3 | WARNING | README reading rule | fixed |
| 7 | 3 | WARNING | fresh grace after Close | fixed (listedThisRun) |
| 8 | 4 | WARNING | chat hand-back, gate page | duplicate of 4 |

### Outstanding questions (ASKED, still unresolved when the run ended)

None.

### NITs (non-blocking, across all iterations)

Listed per iteration above; deferred ones carry their reason.

### Strengths (across all iterations)

The iPhone claims were checked line by line by three reviewers; one read loop, no new request; the ended-session
cases tested with controls that fail without the change; the screen rule pulled into a pure, tested step.
