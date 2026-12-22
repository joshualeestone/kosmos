---
pre_challenge: true
method: challenge-loop
branch: mutehead-11485
diff_hash: e26c00e07ca8618cf892404646045b802bf9031953ade2e98032e64e6c2932d5
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T04:41:31Z
iterations: 8
converged: false
---

# Proof for the folded branch (mutehead-11485 with titlebell-11485 folded in, Baron m17725)

This branch is two reviewed parts plus a review of the combined change. The frontmatter describes the last loop
(the combined change): 8 rounds, the cap, stopped there under the standing rule that only an open BLOCKER earns a
ninth round; none was open. Part 1 and Part 2 below are the earlier loops' records, kept as written.

## Part 3: the combined change (8 rounds, opus and sonnet alternating)

Final validation: PASSED (stack=typescript, hash e26c00e07ca8), subdir audit 0, on head 0b2585858b.
render-titletrunc-9608 360/0 (Chromium and WebKit); dm-sideways 93/0, convmode 32/0, newlook 347/0, dm-chatfirst 413/0,
talk-fill 60/0, agentmute 34/0, agentdm 40/0, railkeep 48/0; web.titletrunc-9608 source test 5/5; all 11
browser-checks-*.test.js pass.

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/mutehead-11485.md - "Not in this branch" said the title fix goes in a second PR --> FIXED (ea3f88f8a1)
- [WARNING] .claude/plans/titlebell-11485.md:3 - "Stacked on mutehead-11485" --> FIXED (ea3f88f8a1)
- [NIT] web/index.html:12713 - the zero-width input in the container query was unpinned --> pinned (ea3f88f8a1); control: removed, the source test fails 1 of 5
- [NIT] render-titletrunc-9608.js - no expected count; header mixes two red conditions

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] render-titletrunc-9608.js:80 - the 8 px reading may not count end padding in WebKit --> DEFERRED: measured, the 3rem-floor control fails in WebKit as in Chromium (titlebell loop); plan now says so
- [WARNING] render-titletrunc-9608.js:107 - the 8 px can come from the crumb lead, labels read as slack --> FIXED (cfe51f729e): labels and plan say slack or the lead
- [CONVENTION] docs/browser-checks/README.md - sideways row said 73 and no bell; convmode row no C21 --> FIXED (cfe51f729e)
- [NIT] web/index.html:12692 - comment's row list lacked the bell --> FIXED (cfe51f729e)
- [NIT] pointer: coarse vs hover: none; sideways bell hides state

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] render-titletrunc-9608.js:88 - a skipped 440/500 px block would pass silently --> FIXED (5a91028970): pinnedRuns === 2 per engine; control (block skipped): red in both engines
- [WARNING] web/index.html:95677 - the pill handlers run on touch, untested --> plan note (5a91028970), scoped in iteration 4
- [NIT] keyboard Tab arm; plan counts; proof file in diff

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:95678 - pill handlers run on the phone's full-width pill --> FIXED (653b68be9d): act only where the pill is a query container
- [WARNING] web/index.html:14014 - sideways idle row hides a muted agent's bell --> DEFERRED: by design per the mutehead plan's known limits (Baron accepted the sideways shots); the muted mark shows in rail and card names
- [WARNING] README and header lacked the slack-or-lead qualifier --> FIXED (653b68be9d)
- [NIT] 500 px is read-aloud on; pointer queries; 4.5rem margin; indentation (fixed)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:12713 - Tab opening the collapsed pill untested --> FIXED (6701f09468): Tab check; control (no :focus-within arm): red in 4 runs
- [WARNING] touch path on a desktop touch screen --> duplicate of iteration 3/4, plan note stands
- [CONVENTION] README: new arms are new-look only --> FIXED (6701f09468)
- [NIT] README "Red with"; 5.75rem caveat; sideways count fine

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:12712 - with the search open and empty, a click on the bell or read-aloud was lost (the pill closed under the press and the bell slid away); reproduced in Chromium and WebKit --> FIXED (8c02f255a2): a row mousedown guard while the field is focused; check added; control (guard off): red in 4 runs
- [WARNING] render-titletrunc-9608.js - the classic look's collapse unchecked --> FIXED (8c02f255a2): classic 730 px arm, classicRuns === 2
- [NIT] body.consolidated uncovered --> plan known limit (8c02f255a2); sideways hidden bell; plan count wording (fixed)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the row guard's focus behaviour, from iteration 6's fix)
- [WARNING] web/index.html:95689 - focus stays in the search after a press on a row button --> plan known limit (d906708c51), pinned in iteration 8
- [WARNING] web/index.html:12712 - nothing checks the name is shown while a search holds the pill --> FIXED (d906708c51)
- [WARNING] the 8 px claim not scoped to a fine pointer --> FIXED (d906708c51): README and plan
- [NIT] 4.5rem vs 5.75rem wording; plan count sentence; recorded reds

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the click-counter comment)
- [WARNING] render-titletrunc-9608.js:1 - the surface line did not name the bell or read-aloud --> FIXED (0b2585858b)
- [WARNING] web/index.html:14014 - on a sideways phone a tap on the bell with the search focused and empty can miss --> plan known limit (0b2585858b); inherited from read-aloud since #5624
- [WARNING] focus after the press unpinned --> FIXED (0b2585858b): the bell check asserts focus stays in the search
- [NIT] render-titletrunc-9608.js:151 - the comment misdescribed what the press does --> claim deleted (0b2585858b)
- [NIT] caret on a pad press; runtime proof the phone pill is not a container

**Stopped at the cap of 8** with no open BLOCKER.

### Strengths (combined review)
- The two parts sit in complementary media blocks and do not collide; the JS guards key on the same CSS property the shrink block sets.
- Every new arm has a control that can come out the other way, and skipped blocks are red (pinnedRuns, classicRuns).
- Counts agree across code, README, headers and plans (dm-sideways 93).

---

## Part 1: mutehead-11485 (its own loop, as recorded)

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 7 (0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 12 NITs)
**Fixed:** 6 | **Deferred:** 1 | **Asked (awaiting user):** 0

Plus one defect found outside review: iteration 2's new sideways assertions left the check's pinned count at 83
(the check then failed "ran 93 checks, expected 83"); found by running the check after iteration 3, fixed in
7b2e0a0d2e, then two more blind rounds ran.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-convmode-5624.js:178 - C21b collected searchWidth but never asserted it; a zero basis could squeeze the search --> FIXED (ff630ce692: searchWidth >= 120; control with a 250 px bell fails, 150 px passes)
- [WARNING] docs/browser-checks/render-convmode-5624.js:1 - surface tokens lacked d-mute/mutebtn (and dm-sideways lacked d-mute), so a bell-only change would not select these checks --> FIXED (ff630ce692)
- [NIT] C21 header and labels still said the toggle sits just before its search --> fixed (ff630ce692)
- [NIT] commit a93addd carried no convmode trailer
- [NIT] comment did not name the new-look own-row override --> fixed (ff630ce692)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-dm-sideways-3969.js:1 - no direct assertion that the bell hides in the idle row or returns while filtering --> FIXED (533063feef; control without the bell in the rule: 8 fails)
- [CONVENTION] commit trailers - Co-Authored-By names Opus 5.5 --> DEFERRED: the commits were written on Opus 5.5, the trailer is correct
- [NIT] no floor below about 300 px --> plan Known limits line added (533063feef)
- [NIT] comment "below" wording
- [NIT] C21b shown failing on main only through the forced-width control

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] C1 header still said "beside the search"
- [NIT] no convmode trailer (same as iteration 1's NIT)
(Converged here; then the pinned-count defect above was found and fixed, so the loop continued.)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the plan's C21b sentence, written in ff630ce692's era)
- [WARNING] .claude/plans/mutehead-11485.md:5 - plan said C21b asserts gaps; only C21 does --> FIXED (dab8a07d89, sentence rewritten to what each asserts)
- [WARNING] .claude/plans/mutehead-11485.md:25 - plan said all counts are in trailers; convmode had none --> FIXED (dab8a07d89 carries the convmode trailer, 32 pass 0 fail)
- [NIT] plan did not mention the two new sideways assertions or 93 --> fixed (dab8a07d89)
- [NIT] "2 mouse" wording in the count comment --> fixed (dab8a07d89)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] web/index.html:7994 - the #2622 comment says the phone row wraps; on touch phones it now shrinks
- [NIT] commit 533063f is red alone (count fixed in 7b2e0a0)
- [NIT] ff630ce's render-shell-noscroll trailer reads as if that file changed
- [NIT] plan's "12-21 23:28" carries no zone

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | render-convmode-5624.js:178 | BRANCH | searchWidth not asserted | FIXED | ff630ce692 |
| 2 | 1 | WARNING | render-convmode-5624.js:1 | BRANCH | surface tokens lack d-mute | FIXED | ff630ce692 |
| 3 | 2 | WARNING | render-dm-sideways-3969.js:1 | BRANCH | no direct bell assertion | FIXED | 533063feef |
| 4 | 2 | CONVENTION | commit trailers | BRANCH | model attribution | DEFERRED | written on Opus 5.5 |
| 5 | - | (run) | render-dm-sideways-3969.js:167 | SELF | pinned count left at 83 | FIXED | 7b2e0a0d2e |
| 6 | 4 | WARNING | mutehead-11485.md:5 | SELF | C21b gap claim | FIXED | dab8a07d89 |
| 7 | 4 | WARNING | mutehead-11485.md:25 | BRANCH | convmode trailer missing | FIXED | dab8a07d89 |

### NITs (non-blocking, across all iterations)
- C21 wording (1, fixed); convmode trailer (1, 3; fixed at 4); new-look comment (1, fixed); floor below 300 px (2, plan); comment "below" (2); C21b only via control (2); C1 header wording (3); sideways plan line and "2 mouse" (4, fixed); #2622 comment (5); intermediate red commit (5); noscroll trailer wording (5); plan time zone (5)

### Strengths (across all iterations)
- The zero basis is confined to the phone block; the new-look own-row rule and the desktop complement are untouched (1, 3, 5)
- The sideways selector shares the search's idle condition, so the bell hides and returns with it; no JS sets its display (1, 3, 5)
- C1/C21/C21b and the sideways assertions each fail for a real defect, with recorded controls (1, 2, 4, 5)
- The plan names its limits and keeps the titletrunc design question out of scope (2, 3, 5)

---

## Part 2: titlebell-11485 (its own loop, as recorded, before the fold)

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the review cap of 8 rounds (a standing fleet rule: only an open BLOCKER earns a ninth round). Round 8 raised no BLOCKER.
**Stacked:** on mutehead-11485 (PR #11680); reviewers saw only this branch's diff (origin/mutehead-11485...HEAD). The hash covers origin/main...HEAD and is regenerated after the rebase onto main.
**Asked (awaiting user):** 0. One design question went to the designer mid-loop (Baron, 20:41: keep the magnifier at every desktop width for long names), answered and recorded in the plan.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 2 NITs
- [WARNING] web/index.html:12703 - between the floors the pill showed a clipped placeholder --> FIXED (016bb06312): a container query hides it.
- [WARNING] render-titletrunc-9608.js:124 - the read-aloud assertion still allowed the old 5.5rem floor --> FIXED: 40 px, label names the magnifier.
- [WARNING] web/index.html:95663 - clicking the magnifier of an open, empty field collapsed it (blur on mousedown) --> FIXED: mousedown preventDefault off the input.
- [WARNING] render-titletrunc-9608.js:106 - dispatchEvent does not hit-test --> FIXED: real page.mouse.click at the magnifier.
- [CONVENTION] docs/browser-checks/README.md:410 - entry lacked the new checks --> FIXED.
- [NIT] coarse pointers got a 34 px tap target --> FIXED: 44 px under (pointer: coarse).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] render-titletrunc-9608.js:113 - getComputedStyle ::placeholder may misread in WebKit --> DEFERRED: measured, the check passes in WebKit with the rule and fails in WebKit without it (169,169,169).
- [WARNING] web/index.html:12707 - container-type and overflow apply at every width --> FIXED (fed4ba3a50): stated in the comment; the basis is a length so size does not come from content.
- [WARNING] render-titletrunc-9608.js:104 - the 500 px 8 px check did not require the search at its floor --> FIXED: cs2.search <= 40.
- [CONVENTION] plan:10 - "magnifier alone below 5.5rem" overstated --> FIXED.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html:12709 - a long name now takes the search to the magnifier at every desktop width --> FIXED (173c693004): stated in the plan and put to Baron, who ruled to keep it.
- [WARNING] render-titletrunc-9608.js:120 - the placeholder check had no opposite arm --> FIXED: visible once open.

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] web/index.html:12690 - the #9608 comment still said "to 5.5rem" and the 5.5rem line was dead --> FIXED (c7026aa8b8).

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] render-titletrunc-9608.js:80 - the 8 px probe might not detect a squeeze in WebKit --> DEFERRED: measured, a 3rem floor fails the 8 px check in both chromium and webkit.

#### Final validation (first run)
- [BLOCKER] final-validation: web.titletrunc-9608.test.js pinned the old 5.5rem floor and its block regex could not see nested at-rules --> FIXED (7d96720e7d); control: the old floor fails it.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] render-titletrunc-9608.js - "holds a search, not focused" never measured --> FIXED (22aa392db1): typed, blurred, 128 px; cleared, 34 px. Control: without the :has arm it fails in all four runs.
- [WARNING] web.titletrunc-9608.test.js - container rule and handlers unpinned --> FIXED: source pins.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html:12709 - at the 44 px touch floor the magnifier sat off centre --> FIXED (87f38b87d7): centred when narrow; check reads it at 44 px (off 5 before, 0 after).
- [WARNING] web/index.html:12712 - at a touch screen's 16 px "Search" could still be cut just above 5.5rem --> FIXED: threshold 5.75rem.

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] render-titletrunc-9608.js:109 - the coarse-pointer 44 px rule is pinned only in source --> DEFERRED: the source pin fails if it is removed; the desktop browsers here do not emulate a coarse pointer.
- [NIT] web.titletrunc-9608.test.js:58 - comment said 5.5rem --> FIXED (b5fc1b72bc).

### Final validation
- validation PASSED (stack=typescript, hash 321e7cba76f4), subdir audit 0.
- render-titletrunc-9608 344/0; convmode 32/0, railkeep 48/0, talk-fill 60/0, newlook 347/0, dm-chatfirst 413/0, agentdm 40/0, dm-sideways 93/0, agentmute 34/0.

### Strengths
- [STRENGTH] CSS order and specificity hold in every layout the block reaches; the 8rem open state outranks both floors (rounds 6 to 8).
- [STRENGTH] Real hit-tested clicks and state restored after every reading (rounds 5 to 8).
- [STRENGTH] The plan records the decision, the rejected options, the designer's ruling and the weakest premise (rounds 3 to 8).
