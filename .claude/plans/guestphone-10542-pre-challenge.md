---
pre_challenge: true
method: challenge-loop
branch: guestphone-10542
diff_hash: 8f51876495fa9bed0ec2f94aed86d9a7206f727bcc85c73e56d740021f557476
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T07:19:05Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (iteration 2 returned no BLOCKER, WARNING or CONVENTION)
**Total findings:** 2 actionable (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs) and 3 NITs
**Fixed:** 2 | **Deferred:** 0 | **Asked (awaiting user):** 0

The change: the iPhone decodes the projects answer's `shared` (an object, sent only for a member's link) and
`sharedRoom`, so a project joined from another account says "None of your agents are on this project yet." in its empty
Members section, and its empty room says posting works, as the board says both. The loop ran on 12-08; the PR waited
for iPhone UI runs to resume. On 12-10 the branch was rebased onto current main with no conflict, the board's lines and
server.js withShared were checked unchanged on that main, and the final validation ran on the rebased head.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/RoomView.swift - the empty room told a guest "Put an agent on this project and the room opens." where the board (#4649) says posting works in a shared room --> FIXED (f2a81afa55): sharedRoom decoded, Board.emptyRoomLine is the board's three-way line; mutation (ignore sharedRoom) reds the logic test
- [NIT] ios/LogicTests/room/main.swift - the `"shared":true` row is a shape the server never sends, not a control --> FIXED (f2a81afa55): renamed
- [NIT] shard 2/2 grows by two cold launches (about 1 to 2 min) --> left
- [NIT] the owner's description (#5287) is not shown on the phone --> left (out of scope)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/GuestMembersUITests.swift - the launch wait was shorter than sibling UI tests use --> FIXED (520d9f174c): 30 s
- [NIT] the UI test has never been seen red, only the logic suite's mutations --> left; CI runs it on this PR
**Converged:** no further actionable findings.

#### Final validation (12-10, rebased head 520d9f174c)
- PASSED: 78 test files and the gates, hash 8f51876495fa (the diff this proof names); subdir audit passed.
- All 30 iOS LogicTests runners pass; ios.*.test.js 155/155.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/RoomView.swift | BRANCH | empty room line wrong for a guest | FIXED | f2a81afa55 |
| 2 | 2 | WARNING | ios/KosmosUITests/GuestMembersUITests.swift | BRANCH | short launch wait | FIXED | 520d9f174c |

### NITs (non-blocking, across all iterations)
- the shared:true row renamed (iteration 1, fixed)
- shard 2/2 two cold launches longer (iteration 1)
- owner's description not on the phone (iteration 1, out of scope)
- the UI test never seen red (iteration 2)

### Strengths (across all iterations)
- One parse decides both lines, and every shape the server sends is a logic-test row
- The phone's wording matches the board character for character
- An own project keeps the old line: the UI test's control
