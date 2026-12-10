---
pre_challenge: true
method: challenge-loop
branch: tablelink-10659
diff_hash: 068681ce638ec87bdf3fa758987a4db13d42c0c3ae551653862cc24215acf28e
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T05:45:28Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 2 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, NITs below
**Fixed:** 7 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/Kosmos/BoardLogic.swift:1954 - unlinking every Markdown link whose words matched its address with pipes, then relinking with all pipes as spaces, cut an address with a pipe inside it (family=Roboto|Open+Sans, static map markers) --> FIXED (0988fdf1b8: trim trailing pipes in place)
- [BLOCKER] ios/Kosmos/BoardLogic.swift:1954 - the same cut an autolink and a words-equal-address link written on purpose --> FIXED (0988fdf1b8)
- [WARNING] ios/Kosmos/BoardLogic.swift:1957 - a non-ASCII swallowed address was not matched --> FIXED (0988fdf1b8: trim in place)
- [WARNING] ios/Kosmos/BoardLogic.swift:1965 - all pipes as spaces changes where a match starts; not in the plan --> FIXED (plan)
- [NIT] plan wording; [NIT] UTF-16 mapping note (no action)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/Kosmos/BoardLogic.swift:1989 - all pipes as spaces cut a scheme-less address with an inner pipe (google.com/a|b), measured against main --> FIXED (21aa05cf37: edge pipes only)
- [WARNING] ios/Kosmos/BoardLogic.swift:1957 - the trim cut a Markdown link with words of its own ([site|](...%7C)) --> FIXED (21aa05cf37: words must be the address)
- [NIT] plan overstated the mutants; [NIT] comment overstated Markdown's linking --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/BoardLogic.swift:1966 - the words check used URL(string:), which (reviewer's reading) reads no non-ASCII text before iOS 17, the app's floor being 16.0 --> FIXED (b0fa02f039: compare with the decoded address)
- [NIT] comment overstated "a bare address with a scheme" --> FIXED
- [NIT] scan work for messages with no pipe --> FIXED
- [NIT] a control's label oversold it --> FIXED
- [NIT] the "|." case unnamed in the plan --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/BoardLogic.swift:1978 - "followed by another pipe" as an edge cut google.com/a||b (measured: branch http://google.com/a, main ...a%7C%7Cb) --> FIXED (c40543cab1: the run of pipes decides)
- [NIT] trim of a words-equal-address link written on purpose --> recorded in the plan as the chosen reading
- [NIT] no CRLF or combining-mark test; [NIT] typecheck shows only API availability

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings. Probe of about 40 inputs on main and the branch: every difference is a removed edge-pipe %7C or an edge address now linked.
- [NIT] for "(https://...|)" and "|https://...|." the trim runs but the detector re-links the %7C form (result equals main, as the plan says; the mechanism is the detector's single-link guard) --> DEFERRED (result as planned; reword with the next change here)
- [NIT] a test label says "no query" for an address with a query --> DEFERRED
- [NIT] no test pins the "known and left" cases --> DEFERRED

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | BoardLogic.swift:1954 | BRANCH | inner-pipe addresses cut | FIXED | 0988fdf1b8 |
| 2 | 1 | BLOCKER | BoardLogic.swift:1954 | BRANCH | explicit links cut | FIXED | 0988fdf1b8 |
| 3 | 1 | WARNING | BoardLogic.swift:1957 | BRANCH | non-ASCII unmatched | FIXED | 0988fdf1b8 |
| 4 | 1 | WARNING | BoardLogic.swift:1965 | BRANCH | match start change unplanned | FIXED | plan |
| 5 | 2 | WARNING | BoardLogic.swift:1989 | SELF | scheme-less inner pipe cut | FIXED | 21aa05cf37 |
| 6 | 2 | WARNING | BoardLogic.swift:1957 | SELF | own-words link trimmed | FIXED | 21aa05cf37 |
| 7 | 3 | WARNING | BoardLogic.swift:1966 | SELF | URL(string:) on iOS 16 | FIXED | b0fa02f039 |
| 8 | 4 | WARNING | BoardLogic.swift:1978 | SELF | doubled inner pipe cut | FIXED | c40543cab1 |

### NITs (non-blocking, across all iterations)
- [NIT] iteration 4: trim of a words-equal-address link written on purpose (plan records the reading)
- [NIT] iteration 4: no CRLF or combining-mark test (code handles both; reviewer measured)
- [NIT] iteration 5: the "known and left" mechanism is the detector's guard, not the edge rule alone
- [NIT] iteration 5: one test label
- [NIT] iteration 5: the "known and left" cases are not pinned

### Strengths (across all iterations)
- Every change has a test that fails when it is reverted alone (pipes as spaces, the trim, the words check, the decoding, the run-of-pipes edge)
- A message with no pipe takes main's path unchanged
- Ranges collected before mutation; one UTF-16 unit for one in the scan
- The link sits on the address's letters in the drawn text (range-level check)

Validation: pre-pr passed (70 test files and the gates); subdir audit passed. iOS LogicTests 3153/3153, room 1309/1309, iOS 16.0 typecheck clean.
