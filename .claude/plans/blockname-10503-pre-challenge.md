---
pre_challenge: true
method: challenge-loop
branch: blockname-10503
diff_hash: 55be9fb971efd2eb8b3499f4be82dcaf43f8b7e74060e83f0f7f14e30b038561
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T17:11:25Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 (opus, blind) raised no BLOCKER, WARNING or CONVENTION.
**Total findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Fixed:** 3 | **Deferred:** 1 (routed to kosmos#10515) | **Asked (awaiting user):** 0

kosmos#10503: the Blocked list (Settings, Your Profile) stored the name a guest's side sent, so unnamed guests were all
"someone who joined". server.js roomBlock now stores the owner's label for that account in this room
(fedmembers.labelsFor, the key the room uses for invited_as) when there is one, else the sender's name; the 200 answer
carries the same name.

Validation: yarn test:pre-pr at 2d65c83cee PASSED (65 test files, 490 pass, 0 fail, the gates green).
server.room-block-10503.test.js 4/4 through the real route and a real invites record; mutants: the label never used
reds 2; a global account-to-label map (any project) reds the cross-project control. Neighbours room-block-8625 and
-8631 green (17 pass).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- Checked clean: the key (a guest's stamp is a bare account, as the room read uses); other projects' labels; removed or
  re-invited members (newest invite wins, as in the room); where the label goes (the web toast and the phone, which
  already get it as invited_as; the report mail never uses the stored name); length (80 both sides).
- [NIT] server.room-block-10503.test.js - no arm for a label stored under another project --> FIXED (control arm + mutant)
- [NIT] ios/Kosmos/ProjectsView.swift:660 - the phone's toast uses its own local name, not the answer's --> DEFERRED (phone change, added to kosmos#10515)
- [NIT] server.js:29065 - the comment could read as a list-wide name --> FIXED (the blocking room's label; a later block replaces it)
- [NIT] plan: why a failed read keeps the sender's name --> FIXED (labelsFor answers an empty Map)
