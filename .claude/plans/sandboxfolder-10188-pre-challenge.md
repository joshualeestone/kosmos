---
pre_challenge: true
method: challenge-loop
branch: sandboxfolder-10188
diff_hash: eb510a87c1a3436e9d07fe1ab2b4381f9c94925cca4342a6dd32da11495e94b9
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T06:00:49Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes
**Total findings:** 46 (0 BLOCKERs, 30 WARNINGs, 3 CONVENTIONs, 13 NITs)
**Fixed:** 20 | **Deferred:** 10 | **Asked (awaiting user):** 0

Self-generated counts were not computed by blame in this run; they are left out rather than guessed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] engine/win32job.js:69 - with its own folder, a sandbox's presence read no longer saw the person's same-name agent, so create's duplicate-name refusal no longer stopped it and two supervisors would share the pipe --> FIXED (0b9da116c3, sandboxSameNameRefusal in installPlan)
- [WARNING] engine/win32job.js:601 - #9549 block comment still said a sandbox names Kosmos\ and that presence guards same-name --> FIXED (0b9da116c3)
- [WARNING] engine/win32job.js:55 - taskName now asks guardBoot each call --> DEFERRED: product returns null early; reasoning in plan
- [WARNING] engine/win32job.js:1181 - an upgraded sandbox loses sight of its older Kosmos\ tasks --> FIXED (0b9da116c3, plan accepted limit)
- [CONVENTION] engine/win32uninstall.js:124 - no test that uninstall ignores sandbox tasks --> FIXED (0b9da116c3, later strengthened 6598879fa9)
- [NIT] test /TN filter; same-name test missing (FIXED 0b9da116c3); print-roots line width (FIXED)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
- [WARNING] engine/win32job.js:717 - extra whole-list query per sandbox install undocumented --> FIXED (07ba0734f7, plan)
- [WARNING] engine/win32job.js:56 - no product test with HOME set to the account's own home --> FIXED (07ba0734f7)
- [WARNING] engine/win32job.js:1201 - roster and names computed the prefix separately --> FIXED (07ba0734f7, prefixFor)
- [NIT] kosmosFolderTasks comment; folder constant (FIXED 07ba0734f7)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/win32job.js:58 - fail-closed sandbox now changes the folder --> FIXED in iteration 4 (34d11b7fd3)
- [WARNING] engine/win32job.js:1213 - a new sandbox folder read as unknown on non-English Windows --> FIXED (6598879fa9, locale-free fallback with control)
- [WARNING] tools/print-roots.js:606 - printed note false after the change --> FIXED (6598879fa9)
- [WARNING] test - uninstall test could not fail --> FIXED (6598879fa9, runs kosmosFolderTasks with both folders)
- [WARNING] engine/win32job.js:1173 - leftover sandbox tasks invisible and survive uninstall --> DEFERRED: accepted, filed kosmos#10190
- [NIT] create.js switched-off sentence folder (FIXED 6598879fa9); scope of sandbox kinds (plan); list() comment (FIXED)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT (2 WARNINGs were duplicates)
- [WARNING] engine/win32job.js:662 - fail-closed case could hide real agents --> FIXED (34d11b7fd3, '' keeps the person's folder)
- [WARNING] engine/win32job.js:619 - older-build leftovers stranded --> FIXED (34d11b7fd3, plan states the person's board removes them)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] tools/print-roots.js:606 - note wrong for isolation without a data root --> FIXED (b1ec7bab44)
- [WARNING] engine/win32job.js:1175 - follow-up card not filed --> FIXED (kosmos#10190, plan)
- [WARNING] engine/win32uninstall.js:772 - uninstall in a sandbox acted on the sandbox folder by the person's names --> FIXED (b1ec7bab44, agentsLeftBySandbox)
- [NIT] pins labelled (FIXED 7045328318); switched-off sandbox arm untested; taskPrefix export now used

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs (2 WARNINGs duplicates)
- [WARNING] engine/win32job.js:727 - confirm no non-install path starts a same-name supervisor --> FIXED (7045328318, confirmed and residual in plan)
- [NIT] create.js destructuring by position --> FIXED (7045328318)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32uninstall.js:779 - the sandbox skip in the loop was untested --> FIXED (16cbe74ef4, removeAgentTasks with test; perturbation fails it)
- [WARNING] tools/print-roots.js:608 - note re-implemented the folder rule --> FIXED (16cbe74ef4, asks win32job.sandboxBootPath)
- [NIT] refusal wording (FIXED); JSDoc attachment (FIXED); un-yielded spawn in installSteps; acts pinned to the sandbox folder (FIXED)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs (2 WARNINGs duplicates of documented limits)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/win32job.js:69 | BRANCH | Same-name agent no longer refused | FIXED | 0b9da116c3 |
| 2 | 1 | WARNING | engine/win32job.js:601 | BRANCH | Stale #9549 comment | FIXED | 0b9da116c3 |
| 3 | 1 | WARNING | engine/win32job.js:55 | BRANCH | guardBoot per taskName | DEFERRED | Product returns early |
| 4 | 2 | WARNING | engine/win32job.js:56 | BRANCH | Product HOME arm untested | FIXED | 07ba0734f7 |
| 5 | 2 | WARNING | engine/win32job.js:1201 | BRANCH | Two prefix computations | FIXED | 07ba0734f7 |
| 6 | 3 | WARNING | engine/win32job.js:1213 | BRANCH | Non-English empty folder unknown | FIXED | 6598879fa9 |
| 7 | 3 | WARNING | tools/print-roots.js:606 | BRANCH | Printed note false | FIXED | 6598879fa9 |
| 8 | 3 | WARNING | test | BRANCH | Uninstall test could not fail | FIXED | 6598879fa9 |
| 9 | 3 | WARNING | engine/win32job.js:1173 | BRANCH | Leftovers invisible | DEFERRED | kosmos#10190 |
| 10 | 4 | WARNING | engine/win32job.js:662 | BRANCH | Fail-closed hides agents | FIXED | 34d11b7fd3 |
| 11 | 5 | WARNING | engine/win32uninstall.js:772 | BRANCH | Uninstall in sandbox misdirected | FIXED | b1ec7bab44 |
| 12 | 5 | WARNING | tools/print-roots.js:606 | BRANCH | Note wrong per isolation | FIXED | b1ec7bab44 |
| 13 | 7 | WARNING | engine/win32uninstall.js:779 | BRANCH | Loop skip untested | FIXED | 16cbe74ef4 |
| 14 | 7 | WARNING | tools/print-roots.js:608 | BRANCH | Note re-implements rule | FIXED | 16cbe74ef4 |

### NITs (non-blocking, across all iterations)
- Un-yielded whole-list spawn in installSteps for a sandbox (iteration 7)
- Sandbox arm of the switched-off sentence untested (iteration 5)
- A non-folder-absent failure reads empty when no task is in the folder (iterations 6, 8; correct)
- Fail-closed sandbox uninstall behaves as the product; its acts are refused by sandboxRefusal (iteration 8)

### Strengths (across all iterations)
- The product's names and its roster query are unchanged and pinned by an exact-args test
- One rule (prefixFor) for names and roster
- Sibling folder avoids unmeasured subfolder query behaviour
- Same-name refusal is locale-free, case-blind and fails closed, with a product control
- Each fix has a perturbation that turns its test red
