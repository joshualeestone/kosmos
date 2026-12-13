---
pre_challenge: passed
method: challenge-loop
branch: leaveit-10161
diff_hash: 3b5013ed4386398c51768acef5decd7df9557de16705a1f9b407f6fad4e3fdae
validation: pre-pr
subdir_audit: n/a
timestamp: 2026-12-13T22:56:02Z
iterations: 11
converged: true
---

The full findings, and what each round changed, are in .claude/plans/leaveit-10161.md (iterations 1 to 11).

#### Iterations 1 to 5
- [WARNING] Buttons did nothing while a request was in the air. They dim and disable now.
- [WARNING] onAppear cleared every notice. Only Leave it's line is cleared now.
- [WARNING] heldFound did not reset the flag. Fixed with setNotice.
- [WARNING] Token race. Fixed with Tasks.LeaveFlight.
- [WARNING] The notice rules were untested. Moved into Tasks.TabNotice and tested.
- [NIT] VoiceOver label now names the project and chain.

#### Iteration 6 (Opus)
- [WARNING] The raw-assignment check missed self., _ and line-ending forms. Fixed, with controls.
- [WARNING] The leaveMissedWords comment was displaced. Moved back.

#### Iteration 7 (Sonnet)
- [WARNING] Wiring checks false-failed on reformatting. Now read with comments cut and whitespace collapsed.
- [WARNING] Wiring checks missed the busy flag, the busy guard and the epoch guard. Checks added.

#### Iteration 8 (Opus)
- [BLOCKER] After a successful Leave it, the row stayed under Needs Your Decision. Fixed: keepingPlaces takes `released`.
- [WARNING] The VoiceOver action's rule was untested. Check added.

#### Iteration 9 (Sonnet)
- [WARNING] A 409 left the row in place. Any answer now releases it.
- [WARNING] Released rows were re-appended on every read. Fixed.

#### Iteration 10 (Opus)
- [BLOCKER] server.ios-routes-6838.test.js could not read the new request. Fixed with a SITES entry.
- [WARNING] A left row moved on every group change. Now it moves once.
- [WARNING] A poll landing first left the row stuck. Fixed with onChange(of: leftIds).

#### Iteration 11 (Sonnet)
- No blocker, no warning.
- [NIT] leftIds is never pruned. Filed as a follow-up, per the 8-round rule.
- [NIT] A left row that misses again keeps its group until the next layout, as every live-read row does.
- [NIT] Wiring-test brittleness.
