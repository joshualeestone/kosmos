---
pre_challenge: true
method: challenge-loop
branch: copy-8046
diff_hash: 567cbfa775695bc34c6b56f3d92ed905e85d8e9477c90164562f422905f53eb8
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T14:50:56Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7, stacked on older-8046 (slice B, unmerged), itself on perms-8046 (A2, #10329) and choices-8046
(A1, #10325). This branch rebases onto android-shell-8046 once those merge.
**Converged:** Yes. Round 7 (opus) found no BLOCKER, WARNING or CONVENTION; its NITs were fixed in c3fafd4c14.
**Diff reviewed:** `git diff older-8046...HEAD` (C's own change). The hash above is the hook's `origin/main...HEAD`
form, which also carries the branches below it.
**Final validation:** 927d3e7900 (C's converged code c3fafd4c14 rebased onto older-8046's converged code fe0da66a3a,
C's own patch byte-identical), Gradle testDebugUnitTest + assembleDebug through tools/queued-heavy.sh: 700 tests,
0 failures, 0 errors, 0 skipped; emulator checks in the same turn on a read-only Android 15 AVD (port 5590): every menu,
copy, tap, link and large-text check passed, no crash. The same checks passed at c3fafd4c14 on the earlier base (684).
**Rebased** since, with the stack (A2 retargeted onto android-shell-8046 after #10325 merged, #10324 also there; B
rebased onto it): C's own patch is byte-identical again, and CI on the push checks the new tree. Since the code: the
evidence folder, the plan's Verified section and this proof only.
**Rebased 2026-12-07** onto android-shell-8046 at 7801a59e49 (#10347 merged): C's own patch byte-identical; the only
tree change is older-8046's proof note (2 lines), which moved the hash. Raiden's review at 46a79cc8b6 covers this patch.
**Reviewer models:** opus (rounds 1, 3, 5, 7), sonnet (rounds 2, 4, 6).

### Per-Iteration Breakdown

Each round's findings and what was done, by its commit (the commit message lists every fix; deferred items below).

#### Iteration 1 (opus)
- Findings fixed in 19bdc84977: the long press read before a link's; one TalkBack element; Chat.copyText decides
  the rows (tested, blank words none); menus in the card's fill and edge, Delete red; FIXED.
#### Iteration 2 (sonnet)
- Findings fixed in 96b530d6eb: the menu opens at the hold time, finger down, with the long-press tick; Copy text
  is an action on the bubble's own text, so links keep their entries; no More on a kept message; FIXED.
#### Iteration 3 (opus)
- Findings fixed in 74aeefc794: one message menu at a time (a menu whose message leaves closes); a short Copied
  on Android 12 and earlier; FIXED.
#### Iteration 4 (sonnet)
- Findings fixed in 517966bd0f: the long press keyed on its menu (a reused slot never opens the old menu); the
  blank-text rule stated as a difference from the iPhone; FIXED.
#### Iteration 5 (opus)
- Findings fixed in cf45c0067d: a press that catches a fling opens no menu; the one-menu state derived per row;
  how the menu differs from the iPhone's sheet stated; FIXED.
#### Iteration 6 (sonnet)
- Findings fixed in 0918b6be8e: CopyMenu keeps one shape with or without a menu; the moving check remembered on
  the list's state; README says there is no long-click action; FIXED.
#### Iteration 7 (opus)
- Findings fixed in c3fafd4c14: NITs only (a row losing its text closes its menu; plan wording; fixture KDoc;
  import order); FIXED. Converged.
- [NIT] a row that loses its text closes its menu: FIXED. [NIT] plan wording on the phone-sent menu: FIXED.
  [NIT] fixture KDoc on the saved text size: FIXED. [NIT] import order: FIXED.

### Deferred, with reasons

- None open. The one difference from the iPhone kept on purpose: the menu goes with its message (a popup by the
  bubble), not a sheet, stated in the README and plan.
