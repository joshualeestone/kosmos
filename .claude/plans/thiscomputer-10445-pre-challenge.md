---
pre_challenge: true
method: challenge-loop
branch: thiscomputer-10445
diff_hash: 72b2b6a5cc03eacea0fb3aff46f1b3b82a1cf1fb018409177dc5050c5decd14c
validation: focused (tools/pre-pr.sh at a4cc78c45e, 2026-12-07 23:18: PASSED, 549 test files and the gates, 0 failures; render-computers-4648 browser check ran on this branch 23:12, 144 passed; both browser gates green)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-08T05:18:56Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8 (Opus) raised NITs only, no new BLOCKER, WARNING or CONVENTION. It is also the 8-round cap.
**Total findings:** 46 (0 BLOCKERs, 21 WARNINGs, 3 CONVENTIONs, 22 NITs)
**Fixed:** 17 actionable | **Deferred:** 7 actionable | **Asked (awaiting user):** 0

Validation is FOCUSED, not the whole suite (Splinter 11-30): tools/pre-pr.sh runs the guards and the tests the change
touches; CI runs the rest. Self-generated counts were not measured by blame; they are marked "not measured".

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36374 - computersFromPart fell back to this board's address with no kept home --> FIXED (26903a321e)
- [WARNING] web/index.html:36521 - the launch reopen (the card's exact path) never set COMPUTERS_THIS_ADDRESS --> FIXED (26903a321e)
- [WARNING] web/index.html:35940 - the top-left button still said "This computer" on a far board --> FIXED (26903a321e)
- [NIT] unsigned kfrom; [NIT] loose host shape; [NIT] a wrong-shape fixture that failed early

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36639 - a failed read reset the button on a far window --> FIXED (bfa406b47e: only an answer changes it)
- [WARNING] plan:28 - the gate page does drop the fragment --> FIXED (bfa406b47e: plan says so; kosmos-relay#949 filed)
- [WARNING] plan:26 - Josh's app mode may be the uncovered one --> FIXED (bfa406b47e: the Mac no-home rule; card comment 7506531037)
- [NIT] a kept home preferred on a page served here (fixed); [NIT] test count in the plan

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION (a confirmation, no violation), 3 NITs
**Self-generated:** not measured
- [WARNING] plan:57 - a claim about a main.swift comment --> FIXED (d465dc41c6)
- [WARNING] web/index.html:36377 - the button depended on a flag set only by a list --> FIXED (d465dc41c6: the Mac rule needs no list)
- [WARNING] web/index.html:36651 - "any non-loopback page in the app is another's" is a premise --> DEFERRED: named in the plan's weakest premises
- [WARNING] web/index.html:36651 - render-computers-4648 loads from file:// --> FIXED (d465dc41c6 plan note; 7a1a2a905e asserts the state word)
- [NIT] let to var (fixed); [NIT] reset only on an answer; [NIT] test count

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36379 - on Windows the home row lands on a page that labels it wrong --> FIXED (d04b2b35ad: the no-home rule is the Mac app's only)
- [WARNING] web/index.html:36387 - #6585 runs only in some modes --> DEFERRED: connect-mode switch with a kept home noted in code and plan
- [WARNING] web.computers-home-10445.test.js:89 - the failed-read test could not fail --> FIXED (d04b2b35ad: runs on Windows, mutant red)
- [CONVENTION] web/index.html:36652 - COMPUTERS_ON_FAR duplicated the rule --> FIXED (d04b2b35ad: it decides on Windows only)
- [NIT] test count; [NIT] host shape accepts no dot

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36663 - Mac connect mode leaves the person's own row unnamed --> DEFERRED: native change, kosmos#10448 filed; plan says so
- [WARNING] web/index.html:36670 - the offline-home link is safe only where #6585 runs --> DEFERRED: as iteration 4
- [WARNING] web/index.html:36624 - a kfrom link chooses which listed row is labelled --> DEFERRED: the label is advisory, never a link target; plan says so (250e13484c)
- [NIT] aria wording before a me row; [NIT] long one-line if; [NIT] name the 4648 arm (plan)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36706 - the older-Kosmos mark dropped from the home row on Windows too --> FIXED (7a1a2a905e: Mac only, with a Windows arm)
- [NIT] reopen skipped computerAddressOk (fixed 7a1a2a905e); [NIT] a ticket minted for the home row; [NIT] dash guard spellings (fixed 7a1a2a905e)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:36361 - pin the loopback rule with a test --> FIXED (acb7e9855f: both directions)
- [WARNING] web/index.html:36657 - the reset comment sat in the wrong branch --> FIXED (acb7e9855f)
- [CONVENTION] web/index.html:36375 - typeof guards for lifted tests --> DEFERRED: the page's existing pattern, each one commented
- [NIT] long comments; [NIT] first aria-current row

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
**Converged** - no new actionable findings. The three NITs were applied in a4cc78c45e (plan note superseded, a comment on the validated rows, the ticket's immediate 403 in the plan).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:36374 | BRANCH | own-address fallback | FIXED | 26903a321e |
| 2 | 1 | WARNING | web/index.html:36521 | BRANCH | reopen address | FIXED | 26903a321e |
| 3 | 1 | WARNING | web/index.html:35940 | BRANCH | top-left button word | FIXED | 26903a321e |
| 4 | 2 | WARNING | web/index.html:36639 | BRANCH | failed read resets | FIXED | bfa406b47e |
| 5 | 2 | WARNING | plan:28 | BRANCH | gate drops fragment | FIXED | bfa406b47e |
| 6 | 2 | WARNING | plan:26 | BRANCH | Josh's mode uncovered | FIXED | bfa406b47e |
| 7 | 3 | WARNING | plan:57 | BRANCH | main.swift claim | FIXED | d465dc41c6 |
| 8 | 3 | WARNING | web/index.html:36377 | BRANCH | button needs a list | FIXED | d465dc41c6 |
| 9 | 3 | WARNING | web/index.html:36651 | BRANCH | non-loopback premise | DEFERRED | weakest premise, pinned by test |
| 10 | 3 | WARNING | web/index.html:36651 | BRANCH | file:// browser check | FIXED | d465dc41c6, 7a1a2a905e |
| 11 | 4 | WARNING | web/index.html:36379 | BRANCH | Windows home label | FIXED | d04b2b35ad |
| 12 | 4 | WARNING | web/index.html:36387 | BRANCH | #6585 modes | DEFERRED | noted in code and plan |
| 13 | 4 | WARNING | web.computers-home-10445.test.js:89 | BRANCH | vacuous failed-read test | FIXED | d04b2b35ad |
| 14 | 4 | CONVENTION | web/index.html:36652 | BRANCH | duplicated flag | FIXED | d04b2b35ad |
| 15 | 5 | WARNING | web/index.html:36663 | BRANCH | connect mode unnamed | DEFERRED | kosmos#10448 |
| 16 | 5 | WARNING | web/index.html:36670 | BRANCH | offline-home link modes | DEFERRED | as #12 |
| 17 | 5 | WARNING | web/index.html:36624 | BRANCH | kfrom chooses label | DEFERRED | advisory label |
| 18 | 6 | WARNING | web/index.html:36706 | BRANCH | Windows older mark | FIXED | 7a1a2a905e |
| 19 | 7 | WARNING | web/index.html:36361 | BRANCH | loopback pin | FIXED | acb7e9855f |
| 20 | 7 | WARNING | web/index.html:36657 | BRANCH | reset comment place | FIXED | acb7e9855f |
| 21 | 7 | CONVENTION | web/index.html:36375 | BRANCH | typeof guards | DEFERRED | page pattern |

Origin is BRANCH throughout: provenance was not classified by blame during this run, and BRANCH is the fail-safe value.

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- kfrom is unsigned; it only labels a listed row (iterations 1, 5)
- The host shape is loose (iterations 1, 4)
- Test counts in the plan (iterations 2, 3, 4)
- A Mac click on the home row still asks the far board for a ticket; it answers 403 at once (iterations 6, 8)
- Long comments (iteration 7)

### Strengths (across all iterations)
- The tests run the shipped functions lifted from web/index.html, with controls that can fail (iterations 6, 7, 8)
- A page served from loopback never lets a kept value rename it (iterations 5, 6, 8)
- Mac and Windows rules are kept apart, each tested on both sides (iteration 8)
- The plan names its weakest premises and files its follow-ups (iterations 6, 7)
