---
pre_challenge: true
method: challenge-loop
branch: groupcorrects-10591
diff_hash: 4c0785524dd624a139172fefbf03dc3b8a71f5217d30d783ba700aa7a2459b91
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T17:54:15Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 26 (1 BLOCKER, 13 WARNINGs, 1 CONVENTION, 11 NITs, before dedup)
**Fixed:** 13 | **Deferred:** 6 | **Asked (awaiting user):** 0

Controls: every fix was committed, then taken back out and the named test watched red (7 at the first commit, 6 after
iteration 1, 2 after iteration 2, 1 each after iterations 3 and 5).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [BLOCKER] engine/messages.js correctAsync - a group's correction cited the group id, which its agents never saw --> FIXED (746fd77ff4): each copy cites that agent's own copy of the first message (`cites`)
- [WARNING] engine/messages.js correctAsync - concurrent corrections all saw zero before any row was written --> FIXED (746fd77ff4): CORRECTIONS_IN_FLIGHT
- [WARNING] engine/messages.js correctAsync - a copy of a group had its own cap of 3 --> FIXED (746fd77ff4): a copy counts against its group's root
- [WARNING] install/kosmos retry - a correction with no send id was asked again after a dropped line --> FIXED (746fd77ff4): `_once`, with a control arm
- [WARNING] .claude/plans - the plan said the CLI refuses names beside --corrects --> FIXED (746fd77ff4): plan says the CLI cannot tell a name from the text
- [NIT] install/kosmos - an empty --corrects became a message to the next word --> FIXED (746fd77ff4), tested
- [NIT] engine/messages.js - a could_not message could be corrected --> FIXED (746fd77ff4): refused, tested
- [NIT] server.js - route refusals are logged only with an agent token --> plan states it (as the group branch does)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 WARNING (the hourly-limit exemption: the plan's call)
- [WARNING] engine/messages.js in-flight set - overlapping calls with one send id shared one entry --> FIXED (6875fbf72b): one entry per call, one count per send id
- [WARNING] engine/messages.js citeFor - fell back to the group id for an agent with no copy --> FIXED (6875fbf72b): that agent is left out, tested with an edited log
- [NIT] usage line placement; [NIT] stand-in phrase wording (see iteration 4)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the in-flight count added in 746fd77ff4)
- [WARNING] engine/messages.js cap - a group correction in flight counted twice (its row, written before groupSend's first await, and its in-flight entry) --> FIXED (9c9fd7940a): the entry is dropped once the row exists
- [WARNING] engine/groupcorrects-10591.test.js - no concurrent group-correction test --> FIXED (9c9fd7940a)
- [NIT] a single correction could cite a group id from an edited log --> FIXED (9c9fd7940a): `!groupRow(root)`
- [NIT] late-flag usage names an agent; [NIT] "Placed with ..." wording; [NIT] CLI id stricter than messageIdOf; [NIT] refused rows with a message id as `to`

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos - "Placed with everyone m12 went to." for one agent --> FIXED (9b7cf703ab): "whoever m12 went to"
- [WARNING] engine/messages.js single path - possible double count between row and in-flight entry --> DEFERRED: sendWithDelivery writes the row and returns in one synchronous step; a new correction arrives as a new request, never between them
- [WARNING] engine/messages.js reached() - a held then dropped copy gets a correction --> DEFERRED: a correction passes every hold the board has; only the hourly pair limit is skipped, by design
- [NIT] skipped agents not named in the report; [NIT] `--corrects --stdin` usage text; [NIT] parent proofs in the stacked diff

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the send-id exclusion from 746fd77ff4)
- [WARNING] engine/messages.js cap - one send id with new words made uncounted group corrections --> FIXED (c7a3a92868): only the send this one would fold into is left out; in-flight entries key on send id and words
- [NIT] correcting A, B, then A again folds into the first; [NIT] held-then-dropped copy (as iteration 4); [NIT] no agent name on a single receipt; [NIT] late-flag usage; [NIT] refused `to` is a message id

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs (one line confirming the plan exists), 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] first usage line silent on lists (slice 3); [NIT] sed key order (pinned by a test); [NIT] edited-log refusal text; [NIT] reused group re-resolves names

### Final Ledger (deferrals)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | engine/messages.js pairCount | BRANCH | corrections skip the hourly limit | DEFERRED | The card's ask; the cap of 3 per message is the bound (plan) |
| 2 | 4 | WARNING | engine/messages.js correctAsync | BRANCH | single-path row and in-flight double count | DEFERRED | Row written and returned synchronously; no request interleaves |
| 3 | 4 | WARNING | engine/messages.js reached | BRANCH | held then dropped copy | DEFERRED | The correction passes every hold itself |
| 4 | 1 | NIT | server.js | BRANCH | route refusal logged only with a token | DEFERRED | As the group branch; plan says so |
| 5 | 3 | NIT | engine/messages.js | BRANCH | refused row `to` is a message id | DEFERRED | Same shape as the group refusal (typed names) |
| 6 | 2 | NIT | install/kosmos usage | BRANCH | --corrects not in the first usage line | DEFERRED | Slice 3 (help text) |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### Strengths (across all iterations)
- Recipients come from the record, never the command line, so a correction cannot reach anyone the original did not; another agent's id gets the same refusal as a missing one.
- The cap holds across chained corrections, copies of a group, retries and concurrency, each pinned by a test with a control.
- `corrects` is in every fold and reuse key, so a correction with the original's words is still sent.
- Engine, route and CLI coverage; the CLI never keeps a correction in the outbox and never re-asks without a send id.

Validation 6 on c7a3a92868 (final HEAD): 6250 pass, 0 fail, hash 137adba9c5c1.

Restamped 2026-12-09T17:54:15Z: rebased onto groupstatus-10591 f09095e05e after #10597 merged; own patch id 5b9acbf8cab9 unchanged.
