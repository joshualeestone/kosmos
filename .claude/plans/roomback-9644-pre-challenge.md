---
pre_challenge: true
method: challenge-loop
branch: roomback-9644
diff_hash: 8c78e064994fa3dd52cf11226ca477a39f66893b4298c60c6d50ac93560ec97d
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T13:53:08Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 blind reviews, one at a time. Rounds 2, 3 and 4 read the whole branch.
**Converged:** Yes. Round 4 raised nothing above MINOR. The product side was clean from round 2 on; every later finding was in the new UI check.
**Final validation:** validation helper PASSED on bff89c3e54 (rc 0), subdir audit rc 0, 30 of 30 iPhone logic suites (room suite 1284 of 1284), the iPhone routes guard rc 0.
**Not verified:** nothing on a device or simulator. RoomQuickSendsUITests has never been compiled or run: this pull request's CI is its first run. One simulator boot on the fleet's Mac took its load past 100 while the board was in use, so none is booted there.
**Weakest premise:** that build 83's room had no dead box. Nobody tested a room this long on 83.

### Per-Iteration Breakdown

#### Iteration 1
- [MAJOR] The "went blank and was rebuilt" line and its Send button, a fourth build 84 addition, was still on. Fixed: off behind build84("report").
- [MAJOR] The probes could fail a required job (unguarded typing). Fixed: typing guarded, probes print.
- [MAJOR] The dead-box check cannot fail for its stated reason with the drag off. Not fixable without a way to take the keyboard down; the test and plan now say so.
- [MINOR] The side lock's immediate write could stop an animated scroll below iOS 26. Fixed: on only under the room's id anchor.
- [MINOR] Nothing exercised the lock in a room. Fixed: a staged sideways shift check.
- [MINOR] Older pins' words contradict the new ones; a pin tied to a comment; notes cut at 200 characters; an own post still remembered with the pull off; the plan overclaimed "as build 83". All fixed.
- [NIT] Six, fixed or noted (a second publish per sample read, an unbounded wait, stale comments, an untrimmed list, one shared staging flag, a method named run).

#### Iteration 2
- [CRITICAL] The new check found the box by placeholder, which goes once the box holds words: every check would have failed on a healthy room. Fixed: by label.
- [MAJOR] Int() of a null frame would trap the runner. Fixed: n().
- [MAJOR] A row gone between two reads fails a probe. Fixed: probes are expected-failure tests.
- [MAJOR] "Never says it rebuilt" cannot fail with the report off. The sample marker is now printed; not failed, since a keyboard-hold rebuild is build 83's own.
- [MAJOR] RoomKeyboardUITests' drag check ran "drag" without "looks", a pair never run. Fixed: "looks,drag".
- [MINOR] Six: the sideways check's limits (now printed), a nested func named type (renamed), the side lock is a new unrun mechanism (accepted, in the plan), .automatic equals unset only with no ancestor mode (none found).
- [NIT] Two, fixed or noted.

#### Iteration 3
- [MAJOR] The checks' 14 s watch could record a failure on a row leaving the list. Fixed: the watch is a non-strict expected-failure block; it asserts nothing itself.
- [MINOR] hasKeyboardFocus gated the checks (now probes only); the tall-room check fails on loading words (accepted: that would be the old blank, worth a red); the sideways note's wording (fixed).
- [NIT] Two.

#### Iteration 4
- [MINOR] The three checks go red if the room shows its loading words with the looks off; accepted in the plan, and CI's first run is its first evidence.
- [MINOR] The class adds about 5 to 6 minutes to lazy half 2/2, which runs 30 to 35 of its 75 minutes.
- [NIT] Below iOS 26 the side lock still attaches its observer, though it never writes.
