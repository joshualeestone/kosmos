---
method: challenge-loop
branch: cloudversion-9909
diff_hash: 16d7a87e00e0b0e2469825eeb2b5c50d7a6ebbb403e150e3fc64ca7b8ecd74d2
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
