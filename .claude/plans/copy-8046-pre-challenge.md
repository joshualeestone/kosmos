---
pre_challenge: true
method: challenge-loop
branch: copy-8046
diff_hash: be00dd99e97e859dc7c39194655c463fe636c1f534ddb58b0978f25273f21d94
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T12:48:36Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7, stacked on older-8046 (slice B, unmerged), itself on perms-8046 (A2, #10329) and choices-8046
(A1, #10325). This branch rebases onto android-shell-8046 once those merge.
**Converged:** Yes. Round 7 (opus) found no BLOCKER, WARNING or CONVENTION; its NITs were fixed in c3fafd4c14.
**Diff reviewed:** `git diff older-8046...HEAD` (C's own change). The hash above is the hook's `origin/main...HEAD`
form, which also carries the branches below it.
**Final validation:** c3fafd4c14 (clean tree, the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 684 tests, 0 failures, 0 errors, 0 skipped, 684 = the `@Test` count in app/src/test.
Emulator checks in the same turn on a read-only Android 15 AVD (port 5590): every menu, copy, tap, link and
large-text check passed, no crash. Since then: the evidence folder (1a0b2d4ba4) and the plan's Verified section only.
(This branch's test count is below older-8046's 698 because its base is older-8046 at an earlier commit; it rebases
onto older-8046's head with the stack.)
**Reviewer models:** opus (rounds 1, 3, 5, 7), sonnet (rounds 2, 4, 6).

### Per-Iteration Breakdown

Each round's findings and what was done, by its commit (the commit message lists every fix; deferred items below).

- [CHALLENGE] Round 1 (19bdc84977): the long press read before a link's; one TalkBack element; Chat.copyText decides
  the rows (tested, blank words none); menus in the card's fill and edge, Delete red; FIXED.
- [CHALLENGE] Round 2 (96b530d6eb): the menu opens at the hold time, finger down, with the long-press tick; Copy text
  is an action on the bubble's own text, so links keep their entries; no More on a kept message; FIXED.
- [CHALLENGE] Round 3 (74aeefc794): one message menu at a time (a menu whose message leaves closes); a short Copied
  on Android 12 and earlier; FIXED.
- [CHALLENGE] Round 4 (517966bd0f): the long press keyed on its menu (a reused slot never opens the old menu); the
  blank-text rule stated as a difference from the iPhone; FIXED.
- [CHALLENGE] Round 5 (cf45c0067d): a press that catches a fling opens no menu; the one-menu state derived per row;
  how the menu differs from the iPhone's sheet stated; FIXED.
- [CHALLENGE] Round 6 (0918b6be8e): CopyMenu keeps one shape with or without a menu; the moving check remembered on
  the list's state; README says there is no long-click action; FIXED.
- [CHALLENGE] Round 7 (c3fafd4c14): NITs only (a row losing its text closes its menu; plan wording; fixture KDoc;
  import order); FIXED. Converged.

### Deferred, with reasons

- None open. The one difference from the iPhone kept on purpose: the menu goes with its message (a popup by the
  bubble), not a sheet, stated in the README and plan.
