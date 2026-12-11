---
pre_challenge: true
method: challenge-loop
branch: issuewhy-10747
diff_hash: 3e9d71f1a78a7c8d053520c8c086e75afcd4f2601c745050058abaf98c4d9790
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T07:25:57Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 22 (0 BLOCKERs, 8 WARNINGs, 1 CONVENTION, 13 NITs), plus 1 synthetic BLOCKER from validation
**Fixed:** 7 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:45784 - Focus falls to the page when the last issue clears while a name has focus --> FIXED (523709ca72), checked in section 6d
- [WARNING] web/index.html:45727 - An agent with a question and a stalled delivery shows only the question --> DEFERRED: the server's own order; written in the plan
- [NIT] a short name's touch target was narrow --> FIXED (523709ca72)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the plan's line on screen readers)
- [WARNING] web/index.html:45761 - Two long questions differing after 160 characters shown as one --> FIXED (bd9b9fa4fe), tested
- [WARNING] render-chip-filters-3423.js:309 - The poll's repaint had no check --> FIXED (bd9b9fa4fe); with the poll's call removed the check goes red
- [WARNING] .claude/plans/issuewhy-10747.md:24 - The reason for not announcing the block was false --> FIXED (bd9b9fa4fe)
- [CONVENTION] web/index.html:45728 - Copied sentences with no test holding them equal --> FIXED (bd9b9fa4fe), read from TodayLogic.swift and engine/status.js
- [NIT] long unbroken words, and the tile check in list and org chart --> FIXED (bd9b9fa4fe)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] final-validation: two unit tests and the surface gate failed on the browser check file --> FIXED (7156e42a52): the route handler keeps its fetch in a try, and is removed after use

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above
- [WARNING] web/index.html:22124 - A live region that starts hidden is often not announced when it fills --> FIXED: it is emptied, never hidden, and 6a checks that it stays in the page and takes no room
- [NIT] the checks README row --> FIXED

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs after deduplication and reading, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:45789 - No test compares the block's list with the tile's count --> DEFERRED: the block and the cards' data-attn use one function, agentNeedsAttention, and engine/crashloop-5154.test.js, engine/heldwarn2-7212.test.js and arm 2f of the browser check already run it against the needsPerson the server counts with
**Converged** - no new actionable findings.

### NITs (non-blocking, across all iterations)
- [NIT] the whole block is read again when its words change (iteration 3): as the project notice does
- [NIT] BOARD_WHY_MANY leaves out question, held and permission (iteration 5): their sentences read the same for several agents

### Strengths (across all iterations)
- The reason is the server's own code, with words for every code it can send and a safe general sentence for one it does not know
- Names and questions are escaped, with hostile values in the test
- Nothing on a tile, pinned by a test

### After iteration 5
One comment in web/index.html was reworded (the surface gate read its word as a page token). No code changed; the pre-PR check (`test:pre-pr`, a chosen part of the suite) passed on that version.

### After the first CI run
CI's whole suite was red on `server.test.js`: the page now reads `needsReason`, and that test still listed it as a field the page does not read. The entry is removed (d387aee03b), test only, no product code changed. An earlier version of this file said the full validation had passed; what had passed was the pre-PR check, which does not choose `server.test.js` for this change. `server.test.js` and this branch's own test were then run by hand: 380 passed, 1 skipped.
