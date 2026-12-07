---
pre_challenge: true
method: challenge-loop
branch: perms-8046
diff_hash: 602a03f7e575b4bf040ad4c199302e917711357c896f476dd1ad8065b168c922
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T07:54:02Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, on origin/choices-8046 at eba286d5c1 (A1, PR #10325, unmerged; this branch rebases onto
android-shell-8046 once it merges).
**Converged:** Yes. Round 3 (opus) found no BLOCKER, WARNING or CONVENTION; its NITs are deferred below with reasons.
**Diff reviewed:** `git diff origin/choices-8046...HEAD` (A2's own change). The hash above is the hook's
`origin/main...HEAD` form, which also carries A1's and the shell branch's commits.
**Final validation:** 247b9943da (clean tree, the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 665 tests, 0 failures, 0 errors, 0 skipped, 665 = the `@Test` count in app/src/test. Since
then: the evidence folder (f7f1baa915) and the plan's Verified section (66200b5946) only. Fixture screenshots on a
read-only Android 15 emulator (port 5590) at 247b9943da, no crash. No live-Mac press: no Mac on the test account can
raise a permission prompt (named in the PR, Liu Kang m8525).
**Rebased 2026-12-07 07:3x CST** onto origin/android-shell-8046 at 5b6a27a6dd (#10325 merged; #10324 also on the
shell), off choices-8046: A2's own patch (`git diff <base>...HEAD`) is byte-identical before and after, so the review
stands; diff_hash above is recomputed for the new base. The recorded Gradle run (247b9943da) was on the old base: the
rebased tree is re-checked by CI on the push and by a queued Gradle run.
**Reviewer models:** opus (rounds 1 and 3), sonnet (round 2).

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [WARNING] Allow/Deny row carried its own contentDescription, an extra TalkBack stop; Show details read its arrow
  glyph aloud. FIXED (a traversal group with no label; clearAndSetSemantics "Show details" with its Open/Closed state).
- [WARNING] the poller dropped the ETag on liveChoices != null while withoutChoices drops on any denyOnly row; could
  drift. FIXED (drops(t) = withoutChoices(t) !== t, used at reopen, Refused and NoAnswer; tested on reopen and a
  refused read, with a keep-the-tag control).
- [NIT] follow key lacked waiting/approval. FIXED. [NIT] bringIntoView on the details only left the card's end under
  the composer. FIXED (the whole card). [NIT] Chat.denyOnly unused in main code. FIXED (folded into parseDenyOnly).
  [NIT] plan named askedLine. FIXED. [NIT] details state keyed by row id: plan note, then round 2.
  [NIT] branch base behind main: by design (stacked on A1, rebases after it merges).

#### Iteration 2 (sonnet)
- [WARNING] Show details open state carried across prompts on one row. FIXED (remember(choices.key)).
- [WARNING] evidence predated the round 1 card changes. FIXED (retaken at 247b9943da).
- [WARNING] ChoicesView's choice of card untested. FIXED (Chat.shape, pure and tested, including the card that does
  not fit falling back to the question's buttons; a card Deny asserted not deny-only).
- [NIT] duplicate withoutChoices KDoc. FIXED. [NIT] asking fixture's route. FIXED (comment).
  [NIT] cardButtons computed on the deny-only branch. FIXED (by Chat.shape).

#### Iteration 3 (opus)
- [NIT] fixture accepts denyonly + choice armed, a state a No (never lasting) cannot reach. DEFERRED: debug-only, no
  shot uses it.
- [NIT] an armed lasting choice re-opens details (and scrolls) if the card is scrolled away and back within the 15 s
  arm window; delay(50) before bringIntoView. DEFERRED: narrow window, the arm note stays visible, which is the intent.
- [NIT] Allow/Deny returning after the 6 s answered lock is not followed down. DEFERRED: the same as the base branch's
  question buttons and the iPhone; a sure answer normally clears the prompt on the next read.
- [NIT] waitsOnAnswer builds its set each call. DEFERRED: three strings, no measurable cost.
- [NIT] no Compose-level test of the screen glue. DEFERRED: the glue is thin over Chat.shape and Chat.askingNow, both
  tested; the screenshots cover the drawn states.
- No new BLOCKER, WARNING or CONVENTION: CONVERGED.

### Deferred

- The round 3 NITs above.
- The iPhone's "Choices" / "Other choices" TalkBack group labels (plan: a label would add a stop).
- Out of scope: the main-only iPhone work (#9923, #9644, #9857).
