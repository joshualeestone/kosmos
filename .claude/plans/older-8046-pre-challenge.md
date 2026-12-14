---
pre_challenge: true
method: challenge-loop
branch: older-8046
diff_hash: d9d9ea5065577788d537a591a310525fe3efa4faebae87e9c2f5058458b7aa2c
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T12:48:05Z
iterations: 17
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 17, stacked on perms-8046 (A2, PR #10329, unmerged), which is stacked on choices-8046 (A1, PR #10325).
This branch rebases onto android-shell-8046 once those merge.
**Converged:** Yes. Round 17 (opus) found no BLOCKER, WARNING or CONVENTION; its NITs were fixed in fe0da66a3a.
**Diff reviewed:** `git diff perms-8046...HEAD` (B's own change). The hash above is the hook's `origin/main...HEAD`
form, which also carries A1's, A2's and the shell branch's commits.
**Final validation:** fe0da66a3a (clean tree, the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 698 tests, 0 failures, 0 errors, 0 skipped, 698 = the `@Test` count in app/src/test. Emulator
checks in the same turn on a read-only Android 15 AVD (port 5590): 0 px landings, failed line in view, one page per
fling, opened at the newest, no crash. Since then: the evidence folder (28fc7d7ac6) and the plan's Verified section
(cde4d0bdf9) only.
**Rebased 2026-12-07 07:3x CST** onto perms-8046 at 6fe5f5d654 (A2 retargeted to android-shell-8046 after #10325
merged; #10324 is on the shell too): B's own patch is byte-identical before and after, so the review stands; diff_hash
above is recomputed for the new base. The recorded Gradle run (fe0da66a3a) was on the old base; CI on the push
re-checks the rebased tree.
**Rebased again 2026-12-07** onto android-shell-8046 at 97b5afa739 (#10329 merged as a merge commit of 6fe5f5d654): the
same commits replayed, the tree byte-identical to 9f00cecd5f's (the head Raiden reviewed), so the hash is unchanged.
**Reviewer models:** opus (odd rounds 1 to 17), sonnet (even rounds 2 to 16).

### Per-Iteration Breakdown

Each round's findings and what was done, by its commit (the commit message lists every fix; deferred items below).

- [CHALLENGE] Round 1 (530cc1a715): gap fill moved beside the read loop; follow-down count kept in step; FIXED. A
  rotation dropping the pages: DEFERRED, stated in README, then filed and taken as kosmos#10334 (rotate-8046).
- [CHALLENGE] Round 2 (02cd84edc8): rows dropped above the reader keep its place and the count; FIXED.
- [CHALLENGE] Round 3 (f8347f353c): carry only after a whole read of this opening; never a key twice (a crash);
  follow-down measures from the last line; blank error fallback; FIXED with tests.
- [CHALLENGE] Round 4 (747362dd22): carried rows take ids by position; a fill error never ends the loop; FIXED.
- [CHALLENGE] Round 5 (19bc2f7ce1): a shrinking conversation restarts the pages (tested); 48 dp Try again; FIXED.
- [CHALLENGE] Round 6 (84094b1b62): a page and a fill in the air together (tested); fill only while pages open; FIXED.
- [CHALLENGE] Round 7 (4695e5d5c1): the delete the shrink guard cannot see, stated in plan and README; FIXED (docs).
- [CHALLENGE] Round 8 (53f83f7038): anchor step in a SideEffect, so a dropped composition moves nothing; FIXED.
- [CHALLENGE] Round 9 (1f22b4080a): anchor on any change of the lines; one scroll request per frame; FIXED.
- [CHALLENGE] Round 10 (37681e47db): a non-object page entry reads as failed, as the iPhone; docs; FIXED.
- [CHALLENGE] Round 11 (85354313fa): anchorMove as a tested function; fill only after an answered read; a read counts
  only for the opening it began in; iPhone loading dots; FIXED.
- [CHALLENGE] Round 12 (96c892fccb): comment placement, an unused test class; FIXED.
- [CHALLENGE] Round 13 (c67c3b8b84): shrink-reset cost stated; failed line spacing as the iPhone; FIXED.
- [CHALLENGE] Round 14 (21a0e730d2): the loop-fill test waits on the fill, not yields; fixture logs each ask; FIXED.
- [CHALLENGE] Round 15 (ef34acbd27): requestScrollToItem moves at the NEXT layout in foundation 1.7.3, not at once; the
  anchor step reworked to replace an ask that still sees its layout; tests for a pre-reopen read and a no-answer read;
  FIXED. This corrected a wrong understanding held since round 1; every anchor change was re-checked against it.
- [CHALLENGE] Round 16 (d3929f4a65): no anchor ask before the open settles at the newest; the fill follows its own
  read's answer; FIXED.
- [CHALLENGE] Round 17 (fe0da66a3a): NITs only (a kept ask's count, a multi-page gap test, KDocs); FIXED. Converged.

### Deferred, with reasons

- [NIT] capsule alpha 0.92: kept, it is the iPhone's value.
- [NIT] Rows equality instead of identity: identity is the intended short-circuit (a new read is a new list).
- [NIT] hand the session back on a page's 401: the next read signs out anyway, one path for it.
- [NIT] fixture first page equal to the window: the fixture models a 200-row page after a 30-row window on purpose.
