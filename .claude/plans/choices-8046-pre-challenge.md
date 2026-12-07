---
pre_challenge: true
method: challenge-loop
branch: choices-8046
diff_hash: cdf8f8129857d8cbb4991089df7c54e3820b1ed31fc6660ee7a9c702467d1eb5
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T06:29:23Z
iterations: 16
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 16, on origin/android-shell-8046 at 381bba2ccd (the shell did not move during the loop).
**Converged:** Yes. Round 14 (sonnet) deduplicated to nothing new; a failing test expectation then changed a test
after it, so round 15 (opus) ran on that and found real doc errors (fixed), and round 16 (sonnet) raised one WARNING
it marked informational (no race needing a fix; its cancellation residual is rounds 6, 12 and 14's, tested) and NITs.
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form, which also carries the shell branch's own commits.
**Final validation:** 2173cc6cbc (clean tree, the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 648 tests, 0 failures, 0 errors, 0 skipped, 648 = the `@Test` count in app/src/test. Since
then: the evidence folder and the plan's Verified section only (acaa6ec4a9). Fixture screenshots on a read-only
Android 15 emulator (port 5590) at 2173cc6cbc, no crash. No live-Mac press: no Mac on the test account can raise a
question (named in the PR, Liu Kang m8525).
**Reviewer models:** opus (odd rounds), sonnet (even rounds).

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [BLOCKER] the wait line was wiped by the box refill (onDraft clears the note). FIXED: hold checked before the box
  empties, said again after a refill.
- [BLOCKER] Try again was not guarded while a press was in the air. FIXED: retryPending and retryRow hold.
- [WARNING] reopen kept the press line. FIXED. [NIT] a11y hint, README: FIXED. Live region on first appearance: DEFERRED
  (plan).

#### Iteration 2 (sonnet)
- [WARNING] the screen's clock was not the poller's. FIXED (clock passed through).
- [WARNING] the screen's Send wiring was untested. FIXED: moved into Chat.submit, with tests.
- [WARNING] rotation behaviour undocumented. FIXED (README). Dispatcher question: ANSWERED (Main.immediate).

#### Iteration 3 (opus)
- [WARNING] the screen's button-state helper and redraw timer were untested. FIXED: shownChoicesState and
  choicesChangeAt, tested.
- [NIT] a null session now hands back; README wording; pressLineKey on every result: FIXED.

#### Iteration 4 (sonnet)
- [WARNING] Try again held for a press before checking the row is offered. FIXED (offer first), assertion kept.
- [NIT] press line comment: FIXED. Two WARNINGs duplicated or accepted.

#### Iteration 5 (opus)
- [BLOCKER] retryRow could post while a press went into the air during its session read (which suspends on IO).
  FIXED: hold again after the read; test with a gated session read, shown to FAIL without the fix (control run).
- [WARNING] no test with a suspending session read: FIXED (same test). [WARNING] comment overstated when buttons come
  back: FIXED. NITs: one fixed (KDoc names the sign-in difference), rest style.

#### Iteration 6 (sonnet)
- [WARNING] arming blocked while a typed send is in the air, undocumented. FIXED (KDoc).
- [CONVENTION] comment cited an unreachable spec. FIXED (cites ChatView.send).
- [WARNING] cancelled press records no lock: matches the iPhone's epoch check. NO CHANGE (recorded).

#### Iteration 7 (opus)
- [WARNING] a live permission's options could draw under an older question's words (A1 split). FIXED: buttons only
  while the live ask is a question with no request; tested with a control.
- [WARNING] press KDoc said macName names the computer with no session. FIXED: KDoc lists each difference.
- [NIT] cancelled press untested: FIXED (test).

#### Iteration 8 (sonnet)
- [WARNING] every unreported question row drew the live buttons. FIXED: live row only (plan Decision); tested.
- [WARNING] KDoc said a send with no session hands back. FIXED (only a read does).

#### Iteration 9 (opus)
- [WARNING] buttons arriving on a row already shown did not follow down. FIXED: follow key carries the question key.
- [WARNING] Try again vs press collision order differs from the iPhone, undocumented. FIXED (KDoc).
- [NIT] question bubble width, "never" claim: FIXED.

#### Iteration 10 (sonnet)
- [WARNING] a 304 already in the air after a drop keeps the buttons away one poll. ACCEPTED and documented where
  applied (no wrong press possible). [NIT] comment wrap: FIXED.

#### Iteration 11 (opus)
- [WARNING] the line under the buttons grew the last row without following. FIXED: follow key carries it.
- [WARNING] press did not check its question is still the conversation's. FIXED: stale key sends nothing; tested with
  a control. [NIT] iPhone also draws on permission rows: FIXED (docs).

#### Iteration 12 (sonnet)
- [WARNING] cancelled press: DUPLICATE of round 6.
- [WARNING] README silent on the no-session hand-back. FIXED. [WARNING] A2 must lift guards together: FIXED (plan).
- [CONVENTION] a 200-column comment line. FIXED.

#### Iteration 13 (opus)
- [WARNING] QuestionBubble never drawn. FIXED: fixture mode for each state; screenshots taken after the cut (see
  validation).
- [NIT] retryRow no-session line ignored a press in the air; Sent keeps the press line; README permission wording:
  FIXED.

#### Iteration 14 (sonnet)
- [WARNING] cancelled press: DUPLICATE (rounds 6, 12; the poller is dropped with its scope by ChatPollers.clear).
- [WARNING] reopen hides buttons until a read: NOT AN ISSUE (run() reads at once).
- [WARNING] in-flight read after a cancelled press: follows from the first. No new findings.
- Validation then failed on one test expectation (a stale press keeps the earlier refusal's line, correctly). FIXED
  in the test (236c13472a).

#### Iteration 15 (opus)
- [WARNING] choicesFor's KDoc said the Mac sets `permission` only on the live row; server.js puts it on every
  unreported question row. FIXED (KDoc and plan say what the server sends; A2 keeps the live-row rule).
- [WARNING] plan overstated "never drawn". FIXED. [WARNING] no evidence folder: FIXED (android/evidence/choices-8046),
  and two line heights fixed from the screenshots.
- [NIT] denyOnly and submit KDocs, TalkBack hint wording: FIXED.

#### Iteration 16 (sonnet)
- [WARNING] informational: every overlap traced, no race needing a fix; cancellation residual is the known duplicate.
- [NIT] fixture clock fixed; the not-sure line twice (matches the evidence README); fixture states reachable.
- No new findings: CONVERGED.

### Deferred

- Live region announcing the note on its first appearance, and a "Choices" group label for TalkBack (plan).
- The option number not spoken by TalkBack: matches the iPhone (`spoken: o.label`).
