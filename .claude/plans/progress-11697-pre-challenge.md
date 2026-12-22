---
pre_challenge: true
method: challenge-loop
branch: progress-11697
diff_hash: 8276729a39b4f60af60c3334db4d14fbfc350edf1be90e908a6a5f328b8990f6
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T06:34:40Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap: past round 8 only an open BLOCKER continues, and none is open)
**Converged:** No. Round 8 still found 1 CONVENTION. It and every other round 8 finding are fixed, except one deferred NIT; no round 9 ran.
**Total findings:** 0 BLOCKERs, 27 WARNINGs, 4 CONVENTIONs, about 45 NITs (rounds 1 to 8)
**Fixed:** all WARNINGs and CONVENTIONs; NITs fixed except the four deferred or not taken below | **Deferred:** 4 NITs | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- Meta sweep of 355 files (every test that reads the tree, the audits and guards, and the new files) on 296fe089d8: 9141 tests, 8960 pass, 0 fail, 181 skipped, rc 0. The previous sweep, on 296008090b, failed one test: one-derivation #4183 (the exact-name permit has one home). It was fixed in 296fe089d8 by calling projects.ourCard.
- Rebased onto origin/main afterwards (head 3575a44a3d). A -U0 comparison without hunk headers shows that no line of this branch changed. Guards rerun on the rebased head: one-derivation, all-node-tests-considered-1934, fixture-discipline, tmpscope-first-9104, agent-token-sender-570, nopath-8318 and the two new files, 70 pass, 0 fail.
- Mutants, each restored by cp and checked with cmp, and each turned a test red:
  - the partial-read 500 removed;
  - sharedReader without sharing;
  - sharedReader keeping a failed build;
  - sharedReader with no give-up;
  - sharedReader letting a late build overwrite.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 5 WARNING, 1 CONVENTION, 6 NIT. All fixed (33d53ceefd).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 4 WARNING, 5 NIT. All fixed (17163e32f1).

#### Iteration 3
**Reviewer model:** opus
**New findings:** 2 WARNING, 1 CONVENTION, 6 NIT. All fixed (f7e843ee62) except one NIT: the sign-in match ignores `by`. It has since gone, with the per-state wording.

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 8 WARNING, 2 NIT. These were states worded differently from the page: hedged screen readings, a failed or overdue restart, a billing stop, a held reading, an MCP long step, the survey lookup, and the folder-or-job filter. Fixed by a redesign (14aaa5ead1): the sentence now takes the board's own card word (cardlabel.labelOf, through GET /api/status's rows) for every state except Working and Idle, so no second copy of the page's rules is kept.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 3 WARNING, 5 NIT. Fixed (0cc5ba3b7e): the duplicate removal filter was dropped, the status body is reused for 3 s, the apostrophe is straight, and long gaps are said in days. Deferred NIT: an MCP tool whose last part is a built-in name is said as the built-in, because onestep keeps only that last part.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 3 WARNING, 1 CONVENTION, 3 NIT. All fixed (df8ffb7793):
- a partial read answers 500 instead of 404;
- the guide is left out, as agents/list leaves it out, and this is tested;
- the card word is said as the card shows it;
- asks that arrive together share one build;
- MCP names are said with spaces.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 2 WARNING, 4 NIT. Fixed (8b31ce92ca): sharedReader gives up after 15 s and is unit-tested with slow, failing and hanging builds, and the word in the answer is the word the sentence used. Not taken (NIT): reusing the status route's last body, because that would tie this route to the status route's internals.

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 1 CONVENTION, 7 NIT. Fixed (296008090b):
- named PROGRESS_REUSE_MS and PROGRESS_GIVE_UP_MS;
- a monotonic clock;
- a test that a late build does not overwrite the result;
- comments, the test header and the plan corrected.

Deferred NIT: a working agent with a standing question is said in its card's word (Question). The board word decides, by design.

### Provenance
Iterations 1 to 3 were BRANCH. From iteration 4 on, most findings sat on lines written by loop commits (SELF), and they were fixed like any others. The redesign in iteration 4 was the response to that: each round kept finding the previous round's per-state wording.
