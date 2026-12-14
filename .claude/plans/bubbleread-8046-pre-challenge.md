---
pre_challenge: true
method: challenge-loop
branch: bubbleread-8046
diff_hash: 68c0ca596f50c0225828d0ffb2d7f0a8d46a14805394fd6d21bc894d647bb3ff
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T10:16:32Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

Second loop, after the rebase onto android-shell-8046 at 818e29cd41 (Reply, reactions, the emoji picker and More).
The rebase merged this branch's MessageRow lines with the shell's reaction arguments and pills, and changed two KDocs,
so the code was reviewed again under Splinter's 8-round cap (Liu Kang m8850, m9003). 4 iterations, opus and sonnet
alternating, reviewers blind and diffing against origin/android-shell-8046. **Converged** at iteration 4: its one
finding was a speculative nit, deferred after reading the code. No BLOCKER in any round.

All four rounds checked the combination and found it correct: the label and every CopyMenu action (Reply, the
reactions, More, Copy text) sit on the bubble's one text node; nothing is merged or cleared but the time line; the
pills, the reply line and the failed line stay their own stops; a blank message keeps its label with no actions.

The first loop (8 rounds before the rebase, converged false under the cap) and the TalkBack device read are recorded
in the plan and in android/evidence/bubbleread-8046. The device read predates the rebase and was not retaken; Reply and
the reaction actions are checked from the code, and the plan and README say so.

### Per-Iteration Breakdown

#### Iteration 1 (opus)

- [WARNING] files messages (FilesBubble branch) get no label and keep a readable time line --> FIXED (named in the plan as a follow-up with what was rejected and why; a file-only message has no words bubble to carry who and when)
- [NIT] done-when 2 said "each link's own stop" --> FIXED (each link's entry in TalkBack's Links menu)
- [NIT] plan said pending bubbles "keep their own labels" --> FIXED (they have none yet)
- [NIT] Reply and reactions not heard on a device after the rebase --> FIXED (plan and README say they are checked from the code)
- [NIT] ReactionPills KDoc said the bubble's links are their own stops --> FIXED (their entries, in the Links menu)

#### Iteration 2 (sonnet)

- [NIT] Chat.selfName is an English literal --> FIXED (KDoc says English, as every word the chat speaks is; nothing in the chat uses string resources)
- [NIT] links() KDoc said TalkBack actions for links are not wired --> FIXED (TalkBack offers each in its Links menu)
- [NIT] Reply and reactions not re-measured on a device --> DUPLICATE (iteration 1)

#### Iteration 3 (opus)

- [NIT] replyHead still wrote the literal "You" beside Chat.selfName --> FIXED (replyHead uses selfName; same value, its tests unchanged)
- [NIT] README said the branch is not yet rebased onto #10392 --> FIXED (dated to when the dumps were taken)

#### Iteration 4 (sonnet)

- [NIT] the spoken and drawn times could drift if the time line's format changed --> DEFERRED: both come from the one time function today (r.at?.let(time) and time(it)), so there is no failure; nothing changes the format

## Final validation

On head 394d2d4783 (on android-shell-8046 at 818e29cd41):
Gradle `:app:testDebugUnitTest` through queued-heavy rc 0, 65 suites, 877 tests, 0 failures, 0 errors
(`bubbleSpokenNamesTheSpeakerAndTime` ran); `validation_log_run_or_skip` PASSED, hash=68c0ca596f50 (the diff_hash
above), SCOPED pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; subdir audit exit 0.

**Iterations:** 4 (models alternated: 1 opus, 2 sonnet, 3 opus, 4 sonnet)
**Converged:** Yes (iteration 4 found nothing NEW to fix)
