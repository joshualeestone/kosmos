---
pre_challenge: true
method: challenge-loop
branch: afterrestartunread-11928
diff_hash: 668fed06f8d24c13401d698987a439df5b9861db4d75098b6cd090f89e6fec84
validation: passed
subdir_audit: passed
timestamp: 2026-12-28T10:03:44Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 12 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 9 NITs)
**Fixed:** 3 WARNINGs and 5 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Baseline: tools/pre-pr.sh passed (553 tests, exit 0) before iteration 1; final validation_log_run_or_skip passed at 6j (hash 668fed06f8d2).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] engine/afterrestart.js:109: leaving unread agents out of `on` in the JSON means an older words module never names them --> FIXED (a1933aa2f4): `on` keeps them; the words take them out when switchNotRead is sent
- [NIT] engine/afterrestartwords.js:78: "whether it is switched on" for a list --> FIXED (a1933aa2f4): "whether each is switched on"

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the WARNING, on the removal loop iteration 1 wrote)
- [WARNING] engine/afterrestartwords.js:73: removal by shown name drops every match, so a read-on agent sharing a name with an unread one vanished (measured) --> FIXED (11ce3e7570): one entry removed per unread name; twin-name test, mutant caught
- [NIT] engine/afterrestart.js:118: stale comment "is not called on" --> FIXED (11ce3e7570, then removed in dfbc6a0bf6)
- [NIT] engine/afterrestart-11825.test.js: no case with every switch unread --> FIXED (11ce3e7570)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/afterrestartwords.js:75: the covering sentence for an older board still says "has not read yet", the promise this card removes --> FIXED (18c969d063): "could not read"; the no-"yet" check now applies to that case too
- [NIT] engine/afterrestartwords.js:78: "each" reads oddly for one agent (the opposite of iteration 1's nit) --> left as is, matching the house sentence
- [NIT] plan Tests section understates coverage --> FIXED (18c969d063)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the plan's "no version mix" sentence, written in iteration 3)
- [NIT] plan: "no version mix promises a later read" is false for a newer board with older words --> FIXED (dfbc6a0bf6): sentence replaced by what is true
- [NIT] engine/afterrestartwords.js:71: partial with an empty list says every agent as on --> FIXED (dfbc6a0bf6): split needs a non-empty list; test added
- [NIT] engine/afterrestart.js:118: leftover one-line comment --> FIXED (dfbc6a0bf6): removed
- [NIT] plan file name has no timestamp --> left: the pre-challenge gate finds the plan by branch name

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] engine/afterrestartwords.js:78: "them"/"each" for one agent --> left (house style, same as iteration 3)
- [NIT] engine/afterrestartwords.js:86: the notRead line ("could not tell yet") still says "yet"; a different case (no job row), out of scope --> follow-up named on the card
- [NIT] plan weakest premise holds by construction in engine/win32job.js switchedOffNames --> noted
**Converged**: no new actionable findings; every line committed was reviewed by this round.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/afterrestart.js:109 | BRANCH | older words never name unread agents | FIXED | a1933aa2f4 |
| 2 | 2 | WARNING | engine/afterrestartwords.js:73 | SELF | duplicate shown names dropped | FIXED | 11ce3e7570 |
| 3 | 3 | WARNING | engine/afterrestartwords.js:75 | BRANCH | "not read yet" kept for older boards | FIXED | 18c969d063 |

### NITs (non-blocking, across all iterations)
- "each" vs "it" for a single agent (iterations 1, 3, 5): settled on "each"
- notRead line still says "yet" (iteration 5): follow-up
- plan file name lacks a timestamp (iteration 4)

### Strengths (across all iterations)
- All four board/words version mixes stay correct, and switchesPartial keeps its meaning (iterations 3, 4, 5)
- The new test has a real all-read control and would fail on revert; two mutants were caught (iterations 1, 3, 5)
- Mac and Linux output is unchanged: their readers send no unread set (iteration 3)
