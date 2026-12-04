---
pre_challenge: true
method: challenge-loop
branch: wnhl-0846
diff_hash: 91b5b5827e93d6b08abc3a0cf07fa051721802ab96f2c34b33c3d255b8b3b2de
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T13:51:06Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 4 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs)
**Fixed:** 0 actionable | **Deferred:** 0 | **Asked (awaiting user):** 0

Final validation, stated as what was run: the change is two data files and a plan, no code. On the branch rebased
onto origin/main 5cafe60d3f: the eleven test files that read the pool or the built file, named one by one
(engine/whatsnew.test.js, the six tools.whats-new-*.test.js, web.whatsnew-3955.test.js,
web.whatsnew-phone-7839.test.js, engine/releasenotes.test.js, engine/releasenotes-stamps-9841.test.js): 149 tests,
149 pass, 0 fail, 0 cancelled, rc 0. `node tools/whats-new-pool.js build 0.8.46` rebuilds web/whats-new.json to the
same bytes (cmp rc 0) and `prod-check` exits 0. `yarn test:pre-pr` was queued on this Mac at 07:49 behind another
agent's run and had not had its turn when this was written; CI's full suite is the gate for the rest.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** default (the session model)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (nothing had committed from this loop)
**Converged**: no new actionable findings.
- [NIT] .claude/plans/wnhl-0846.md:3 and :22: the plan spoke of #9882 and #9862 as still to merge; both are on main --> fixed in 2d52c0d7da
- [NIT] release/whats-new-pool.json, the third line: "The message sound is a little louder" is the board's message pop; the iPhone's notification sound is unchanged. True for this window's readers (Mac and Windows) --> left; the plan now says so
- [NIT] release/whats-new-pool.json, the second line: "a new switch" is new on the board; the iPhone had one already --> left
- [NIT] release/whats-new-pool.json, the first line: names only updating; going back a version, deleting old builds and automatic updates still ask, as the plan's weakest premise says --> left

What the reviewer verified by running it: icons in the engine's list, titles 41, 42 and 47 characters, lines 100,
137 and 132, ranks 187 to 189 unique and highest, the pool diff one 24-line insertion; the tool's build byte for
byte; each line read against origin/main (server.js step-up list without the two update routes; the label "Show
diagnostic messages" in web/index.html, off unless set true; icon('x') and the chevrons in grid-centred buttons, the
pop's peak 0.12); no em dash in any spelling with a control hit, no non-ASCII byte in the diff.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | NIT | .claude/plans/wnhl-0846.md:3 | BRANCH | Plan in the future tense | FIXED | 2d52c0d7da |
| 2 | 1 | NIT | release/whats-new-pool.json line 3 | BRANCH | Sound is the board's pop only | LEFT | True for this window |
| 3 | 1 | NIT | release/whats-new-pool.json line 2 | BRANCH | "new" on the board only | LEFT | True for this window |
| 4 | 1 | NIT | release/whats-new-pool.json line 1 | BRANCH | Names only updating | LEFT | Accurate as written |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- The four above (iteration 1).

### Strengths (across all iterations)
- The built file is reproducible from the pool with the tool alone.
- Every quoted name was checked against the merged page.

### Not yet proven
- `yarn test:pre-pr` and the full suite on this tree (CI runs them).
- One model reviewed this, once.
