---
pre_challenge: true
method: challenge-loop
branch: awayunheld-9486
diff_hash: 656d540771475089ed5f91a74ebcd84d526bfe64c4726eced51b0cb02c3027d9
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T13:47:18Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 17: GET /api/away (every agent's hook) finds its sender from the unheld roster, not a blocking
read of every pane on the board's thread (measured 12-05: 1.5 s held in two hours).
Two blind rounds; round 2 found no bug.

#### Iteration 1: 1 SHOULD, fixed in 4121e3d2e0
- [SHOULD] every ask waited for a gather begun after it, so one ask could wait out a running gather and then a new one,
  against the hooks' 1 s cap: only at=startup waits for a fresh gather now; later asks join the running one.

#### Iteration 2: no bug
- [NIT] a startup ask can still wait past 1 s on a busy board, as the old blocking read could (it held the whole
  board meanwhile); a miss is asked again at the next prompts (#9605). Kept.
- [NIT] the route tests run through paneCapture, so only the source pin covers the new call; the queueing itself is
  covered by the file's existing tests. Kept.

#### Controls run by the author (each turned a test red)
- the blocking safeRoster() back on the route · safeRosterUnheld without after · startup no longer the at=startup ask

- Rebased onto main 305eed8407 (07:47 CST 12-08) after slice 4 (#10015) merged: its test and this branch's were appended at the same place in server.sweeproster-unheld-9486.test.js; both kept. server.js has the reviewed patch id; the test file's added lines are identical, only their position moved. 74 tests pass, 0 fail.
- Re-reviewed 1 blind round on the resolution (Sonnet, 07:48 CST 12-08): no findings. The slice 17 test is byte-identical to before the rebase, main's slice 4 test is intact and closed, and the route change still matches its pin against main's current server.js.
