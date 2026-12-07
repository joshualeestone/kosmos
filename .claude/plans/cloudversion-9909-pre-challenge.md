---
method: challenge-loop
branch: cloudversion-9909
diff_hash: 03ce5c1cac53da3436e62670a1ce6a7e4c5f2baa67865ed2acd84a88442b7f52
date: 2026-12-04 11:51 CST
---

Method detail: one blind general-purpose reviewer over BOTH halves (this board branch and the local relay
branch), given the card and the diffs only, then each fix verified.

Round 1 findings that touch this half:
- [WARNING] The reason can carry the installer's full path (update.js spawn error). FIXED: every absolute path
  becomes <path> before the report leaves the machine; test added.
- [STRENGTH] A person's own computer sends nothing new; only a Cloud machine adds the key.
- [STRENGTH] kosmosReport is wrapped so a failing read never costs the standing call.

Round 1 findings on the coordinator half (not in this PR): failures with no exit code were never counted, and
"behind" could not see a fleet-wide failure; fixed there with not_taken. Admin summary no longer fails whole.

Verification: node --test engine/mac-standing.test.js 32 of 32. Mutant dropping body.kosmos fails exactly 1
test. Sibling files: account-computers 10, communityowner-7215 53, remote-report 17, remote-standing-refresh 12,
remote-unreadable-4308 8, remote 252, all pass.

Converged: round 1 raised no blocker, and its only finding on this half is fixed and tested.

Update 12:19 CST: CI found setCloudCheck exported, tested and reachable from nowhere (engine.reachable.test.js); excused as a test seam, as its siblings are. That file passes 8 of 8 locally.

#### Rebase onto main, 2026-12-07
One conflict: engine.reachable.test.js, where main and this branch each added one entry to the list of excused test seams. Both kept. The branch's own added and removed lines are identical to its reviewed head d436c65f14. engine/mac-standing.test.js and engine.reachable.test.js: 40 of 40.
