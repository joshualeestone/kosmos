---
pre_challenge: true
method: challenge-loop
branch: wakehello-10835
diff_hash: fa445980080914f8ce1c1ba98ab1db40795d670668ba179a766711e68c65397e
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T01:09:46Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Iteration 6 raised only findings already decided in the plan (duplicates); final validation then failed on the repo rule that every test file loads tmpscope first (#9104), fixed in fb200d5, so the loop resumed. Iteration 7 had only NITs, and final validation passed (4647 tests, 0 fail; audit clean).
**Total findings:** 12 actionable (1 BLOCKER, 8 WARNINGs, 1 CONVENTION, 1 synthetic final-validation BLOCKER, plus duplicates) and NITs
**Fixed:** 7 | **Deferred:** 4 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

Self-generated counts were not measured with the blame lookup during this run except where stated.

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 (no loop commit existed yet)
- [WARNING] web/index.html dmRow: "said hello" claimed for a missing or unknown delivery state --> FIXED (5800e30: only placed claims it; unknown reads as not reached)
- [NIT] could_not dropped delivery.because --> fixed in 5800e30 (reason escaped and shown)
- [NIT] em-dash assertion only on one arm --> fixed (all variants checked)
- [NIT] held arm unreachable for a real wake --> removed
- [NIT] no time on the wake line; dm-wake class has no CSS; unconfirmed wording vs notice

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs (its CONVENTION line was a positive note)
**Self-generated:** not recorded
- [WARNING] web/index.html dmRow: any automatic "hello" (the #8864 forwarder) reads as the wake --> DEFERRED: recorded in the plan's Decided and Known limits (f8552cc); telling them apart needs a mark on the request, an iPhone change that needs Liu Kang's go-ahead
- [NIT] no Try again on a failed wake --> decided in plan (the server never marks an automatic row retryable)
- [NIT] old rows redrawn; dm-wake hook; cloudWords not lifted

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** not recorded
- [BLOCKER] web/index.html dmRow: browser-check surface gate red on the new surface tokens --> FIXED (b5e86ed: Browser-check-surface trailers; gate rc 0)
- [WARNING] web/index.html dmReplyWho: a reply quoting the wake said "You" --> FIXED (b5e86ed: names Kosmos)
- [NIT] em dash only checked on placed --> fixed; plan list blank line --> fixed; held test case --> removed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (+1 duplicate of iteration 2), 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the copied predicate was written by b5e86ed)
- [WARNING] web/index.html dmRow/dmReplyWho: the wake predicate copied by hand --> FIXED (a94f355: one shape line, held identical by a test)
- [WARNING] forwarded hello --> duplicate of iteration 2, DEFERRED as recorded

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** not recorded
- [WARNING] web/index.html dmRow: the wake row has no "..." menu, so it cannot be deleted --> DEFERRED: decided in the plan (b45522a); it is Kosmos's line, like other dm-kosmos lines, and what would change the decision is written there
- [WARNING] the predicate stated twice --> FIXED (b45522a: a test ties the senders' words to the recogniser; copies pinned identical, per repo convention #5)
- [CONVENTION] web/index.html: raw 'hello' literal in four places --> DEFERRED: the iPhone logic test pins the page's wake request literally; a constant would hide that pin (plan, Decided)
- [NIT] plan negative-control line out of date --> fixed; plan list structure --> fixed
- [NIT] tmpscope require not needed --> removed in b45522a; this was wrong (see iteration 6's final validation)
- [NIT] deliverPickup restart wake not covered --> plan known limit

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 NEW after deduplication (2 WARNINGs duplicate iteration 2's forwarded hello and iteration 5's no-menu decision), 3 NITs, 1 CONVENTION note (trailer model, matches the authoring model, no defect)
**Self-generated:** 0
- Converged; final validation then failed:
- [BLOCKER] final-validation: test:pre-pr failed, test-support.tmpscope-first-9104 red (the new test file did not load tmpscope first, after the iteration 5 removal) --> FIXED (fb200d5)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged:** no new actionable findings. Final validation passed on fb200d5.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html dmRow | BRANCH | success claimed on unknown state | FIXED | 5800e30 |
| 2 | 2 | WARNING | web/index.html dmRow | BRANCH | forwarded hello reads as the wake | DEFERRED | plan known limit; needs iPhone mark |
| 3 | 3 | BLOCKER | web/index.html dmRow | BRANCH | surface gate red | FIXED | b5e86ed |
| 4 | 3 | WARNING | web/index.html dmReplyWho | BRANCH | reply header said You | FIXED | b5e86ed |
| 5 | 4 | WARNING | web/index.html dmReplyWho | SELF | predicate copied by hand | FIXED | a94f355 |
| 6 | 5 | WARNING | web/index.html dmRow | BRANCH | wake row cannot be deleted | DEFERRED | plan Decided |
| 7 | 5 | WARNING | web/index.html dmRow/dmReplyWho | BRANCH | predicate stated twice | FIXED | b45522a |
| 8 | 5 | CONVENTION | web/index.html | BRANCH | raw 'hello' literal | DEFERRED | iOS test pins the literal |
| 9 | 6 | BLOCKER | final-validation | BRANCH | test file must load tmpscope first | FIXED | fb200d5 |
| 10 | CI | BLOCKER | ios.dmfailed-7136.test.js CONTROL | BRANCH | the wake shape's no-files clause came earlier in the page, so the control's first-match BOARD.replace changed it instead of dmFailedLine and the pin stayed green (CI suite node linux 1/3, run 48847021585) | FIXED | b09bab9b2a |

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html paintTalkThread: the wake still counts as the person's newest row for DM_NEWEST_MINE_AT, so a failed earlier message loses Try again after a wake (pre-existing; iteration 7)
- [NIT] web.wakehello-10835.test.js: sender-tie regex floor >= 2 could be === 2 (iteration 7)
- [NIT] a typeof-guarded helper could replace the two pinned copies (iteration 7)
- [NIT] the wake line has no time, like other dm-kosmos lines (iterations 1, 3)
- [NIT] dm-wake class has no CSS (iterations 1, 2, 4)
- [NIT] phone apps still draw the wake as the person's bubble; follow-up card (iteration 6)

### Strengths (across all iterations)
- Recognised by the stored row's own shape, so existing rows draw right and no request changes (iterations 6, 7)
- Only placed claims the hello was said; unknown reads as not reached; reason and name escaped (iterations 6, 7)
- Single-field controls prove the typed, other-word, file and agent hellos still draw as messages (iterations 4, 7)
- No em dashes in the diff (iterations 2, 7)

### After the loop: CI red (2026-12-11)
- CI on 19e202b failed one test: ios.dmfailed-7136.test.js, CONTROL. It passes on current main and failed on this branch alone.
- Cause: the control changes the board with a bare BOARD.replace, which takes the FIRST match in the whole page. The two wakeHello lines this branch adds carry the same no-files clause earlier than dmFailedLine, so the swap landed there and the pin saw no change.
- Fix (b09bab9b2a): the control makes each board change inside the named function (dmFailedLine, dmRetrySend) and asserts the function holds the words. Test-only; web/index.html unchanged.
- Checked: the file passes on this branch (2 of 2) and on main's page (2 of 2); with the helper made a no-op the control goes red (1 failed), so it can still fail. No other test does a first-match swap on the wake line's clauses (git grep, with a positive control on origin/main).
- Fresh blind reader on b09bab9's diff (Liu Kang, m9787): **Sonnet 5.5** (a different model from the loop's), given the code only. No BLOCKER, WARNING or CONVENTION. One NIT: the guard checked the words were present, not that they occur once.
- Raiden also read b09bab9 (m9788): sound, no blocker. One NIT: a string replacement reads $ patterns; use callbacks. His suggested line is used as given, with the inner replace made a callback too.
- Both NITs fixed in 3e782b2d1d: the helper asserts the words occur exactly once in the function, and both replaces take callbacks. Re-checked: 2 of 2 on the branch and on main's page; with the helper a no-op the control still goes red (1 failed).
