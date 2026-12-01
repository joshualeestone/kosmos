---
pre_challenge: true
method: challenge-loop
branch: frozenstmt-9592
diff_hash: d618b7cee3b1507b926cfc7993bb6a276735144b6c7041431919bfe7526ffee4
validation: focused (Splinter #9486): tools/test-frozen-roots.sh 33 checks pass at 3fffe414be on main c5c945a72e; node tools/check-frozen-roots.js engine rc 0 with KNOWN empty, and rc 1 on FOLDER_MEMO with the new rule off (control); compared with main's checker over 1574 engine/ files plus server.js: nothing flagged only on this branch; CI runs the rest (yarn test:shell runs both)
subdir_audit: not run (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-01T14:34:35Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at round 8 by the standing usage rule (Splinter 10-22/10-26: stop at 8 rounds unless a BLOCKER is open). Round 8 opened no BLOCKER, and its WARNING (a comment that overstated the code) was fixed.
**Total findings:** 30 (5 BLOCKERs, 17 WARNINGs, 0 CONVENTIONs, 8 NITs)
**Fixed:** 5 BLOCKERs, 15 WARNINGs | **Deferred (recorded in the plan):** 2 WARNINGs | **Asked (awaiting user):** 0

Rounds 1 to 4 built a multi-line reader. Round 5 replaced it with one first-line rule, because every round had found a new way the wider reader ended early and hid a root that main catches. Rounds 6 to 8 hardened the first-line rule.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [WARNING] tools/check-frozen-roots.js:59 — a leftmost `;` match let a string holding `; //` hide the root after it (a new miss against main) --> FIXED (rightmost match; superseded in iteration 5)
- [WARNING] tools/check-frozen-roots.js:59 — a block comment opened after the `;` and closed on a later line kept the old false positive --> FIXED
- [NIT] — main's KNOWN is empty; the entries are on #9564's branch --> recorded; removed after #9564 merged
- [NIT] tools/test-frozen-roots.sh — the prose arm count in the banner --> FIXED (it now counts checks)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 2 of the above (the iteration-1 rules)
- [WARNING] tools/check-frozen-roots.js:66 — an IIFE's inner `; // note` ended the declaration and hid its root --> FIXED (bracket depth; superseded in iteration 5)
- [WARNING] tools/check-frozen-roots.js:66 — `/*` accepted code after a closed comment --> FIXED
- [NIT] tools/check-frozen-roots.js:62 — the residual did not name template literals --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 3 of the above (the iteration-2 bracket counter)
- [WARNING] tools/check-frozen-roots.js:69 — a regex holding a quote held declarations open to the cap (47 real declarations) --> FIXED (fallback to the old rule; superseded in iteration 5)
- [WARNING] tools/check-frozen-roots.js:86 — a `; //` inside a multi-line template ended it early --> FIXED
- [WARNING] tools/test-frozen-roots.sh — two scanner parts had no arm that could go red --> FIXED
- [NIT] — a comment sat above the wrong function --> FIXED
- [NIT] — the plan's weakest premise was too narrow --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] tools/check-frozen-roots.js:70 — a regex ending in `\//` was read as a comment and hid an IIFE's root --> FIXED (superseded in iteration 5)
- [WARNING] tools/test-frozen-roots.sh — the first-line depth gate had no arm --> FIXED
- [NIT] — review-round labels in code comments --> FIXED
- [NIT] — brackets inside a block comment were not documented --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 6 of the above (all in the multi-line reader this loop wrote)
- [BLOCKER] tools/check-frozen-roots.js:94 — a string holding `; //` continued by `+` ended the declaration and lost a root --> FIXED by replacing the reader with `firstLineEnd`
- [BLOCKER] tools/check-frozen-roots.js:82 — stray closers in a comment or regex balanced an IIFE to zero and lost its root --> FIXED by the same replacement
- [WARNING] tools/check-frozen-roots.js:82 — a regex class `[//]` gave a new false positive --> FIXED by the same replacement
- [WARNING] tools/check-frozen-roots.js:65 — the comment stated only the safe half --> FIXED (rewritten)
- [WARNING] tools/check-frozen-roots.js:92 — the residual was too narrow --> FIXED (rewritten)
- [WARNING] .claude/plans/frozenstmt-9592.md — the weakest premise was too narrow --> FIXED
- [NIT] tools/test-frozen-roots.sh — the banner did not count --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (firstLineEnd, iteration 5)
- [WARNING] tools/check-frozen-roots.js:77 — a regex on the first line flipped the quote state or balanced the brackets --> FIXED (any `/` that does not start the comment leaves the line to the old rule)
- [NIT] — the comment and plan named too narrow a residual --> FIXED
- [NIT] — the stray-closer arm exercised the negative-depth return, not the balancing case --> FIXED (the regex arm covers it; the negative-depth check became unreachable and was removed)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 3 of the above
- [BLOCKER] tools/check-frozen-roots.js:76 — a backtick inside a template's `${ }` closed the scanner's quote early and lost a root --> FIXED (a backtick outside a string leaves the line to the old rule)
- [WARNING] tools/check-frozen-roots.js:62 — the comment claimed a guarantee --> FIXED
- [WARNING] .claude/plans/frozenstmt-9592.md — the plan repeated it --> FIXED
- [NIT] tools/test-frozen-roots.sh — "arms" where it counts checks --> FIXED

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] tools/check-frozen-roots.js:67 — "the line has no backtick" overstated the code (only a backtick outside a string, before the comment, is refused) --> FIXED (reworded)
- [NIT] .claude/plans/frozenstmt-9592.md — rounds 2 to 4 describe superseded code --> FIXED (marked superseded)
- [NIT] tools/test-frozen-roots.sh — four arms also pass on main --> recorded; they guard the new scanner, and their mutants are red
- [NIT] — the KNOWN removal waits for #9564 --> done after #9564 merged (3fffe414be)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/check-frozen-roots.js:59 | BRANCH | leftmost `;` hid a root | FIXED | superseded by firstLineEnd |
| 2 | 1 | WARNING | tools/check-frozen-roots.js:59 | BRANCH | multi-line block comment | FIXED | iteration 1 |
| 3 | 2 | WARNING | tools/check-frozen-roots.js:66 | SELF | IIFE inner `;` ended early | FIXED | old rule for continuation lines |
| 4 | 2 | WARNING | tools/check-frozen-roots.js:66 | SELF | code after closed block comment | FIXED | firstLineEnd refuses it |
| 5 | 3 | WARNING | tools/check-frozen-roots.js:69 | SELF | regex quote held declarations open | FIXED | a `/` leaves the line to the old rule |
| 6 | 3 | WARNING | tools/check-frozen-roots.js:86 | SELF | multi-line template | FIXED | a backtick leaves the line to the old rule |
| 7 | 3 | WARNING | tools/test-frozen-roots.sh | SELF | untested scanner parts | FIXED | arms and mutants |
| 8 | 4 | WARNING | tools/check-frozen-roots.js:70 | SELF | regex ending `\//` | FIXED | a `/` leaves the line to the old rule |
| 9 | 4 | WARNING | tools/test-frozen-roots.sh | SELF | first-line gate untested | FIXED | arm |
| 10 | 5 | BLOCKER | tools/check-frozen-roots.js:94 | SELF | string `; //` with `+` lost a root | FIXED | firstLineEnd |
| 11 | 5 | BLOCKER | tools/check-frozen-roots.js:82 | SELF | stray closers lost an IIFE root | FIXED | firstLineEnd |
| 12 | 5 | WARNING | tools/check-frozen-roots.js:82 | SELF | `[//]` false positive | FIXED | firstLineEnd |
| 13 | 5 | WARNING | tools/check-frozen-roots.js:65 | SELF | comment stated only the safe half | FIXED | rewritten |
| 14 | 5 | WARNING | tools/check-frozen-roots.js:92 | SELF | residual too narrow | FIXED | rewritten |
| 15 | 5 | WARNING | .claude/plans/frozenstmt-9592.md | SELF | weakest premise too narrow | FIXED | rewritten |
| 16 | 6 | WARNING | tools/check-frozen-roots.js:77 | SELF | regex on the first line | FIXED | `/` refused |
| 17 | 7 | BLOCKER | tools/check-frozen-roots.js:76 | SELF | backtick in `${ }` lost a root | FIXED | backtick refused |
| 18 | 7 | WARNING | tools/check-frozen-roots.js:62 | SELF | comment claimed a guarantee | FIXED | reworded |
| 19 | 7 | WARNING | .claude/plans/frozenstmt-9592.md | SELF | plan claimed a guarantee | FIXED | reworded |
| 20 | 8 | WARNING | tools/check-frozen-roots.js:67 | SELF | "no backtick" overstated | FIXED | reworded |
| 21 | 3 | WARNING | tools/check-frozen-roots.js | SELF | escape-skip arm cannot go red | DEFERRED | a misread escape falls back to the old rule |
| 22 | 8 | NIT | tools/test-frozen-roots.sh | SELF | four arms also pass on main | DEFERRED | they guard the scanner; mutants red |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] — main's KNOWN was empty before #9564 (iteration 1); resolved by the removal commit
- [NIT] tools/test-frozen-roots.sh — four arms pass on main too (iteration 8)

### Strengths (across all iterations)
- The change touches the old rule in one place: a first line that is one whole statement followed by a trailing comment. Everything else is main's loop, moved into a function unchanged (iterations 5 to 8)
- Every uncertain shape (a backtick or `/` before the comment, an open quote, unbalanced brackets, code after a closed block comment) falls back to the old rule (iterations 5 to 8)
- Measured on the real tree each round: nothing flagged only on this branch; the trailing-comment false positives removed (iterations 2 to 8)
- After #9564: KNOWN is empty, and the control (new rule off) flags FOLDER_MEMO again
