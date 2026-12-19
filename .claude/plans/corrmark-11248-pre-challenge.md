---
pre_challenge: true
method: challenge-loop
branch: corrmark-11248
diff_hash: b322f8618c656e3f359501f99d2f3df69a9bddd6411b32033a2561da6734cebb
validation: passed for the iPhone suites at f060785d69 (room LogicTests 1551/1551, files 142/142, newtask 127/127, taskpage 1372/1372, models 113/113; iOS 16.0 simulator typecheck exit 0, nothing stubbed), and at 33cec7cefc, which adds one test only: room LogicTests 1552/1552. 16 deliberate breaks of withCorrections each fail the room suite; a comment-only control passes. Rebased 2026-12-19 onto main d128211c0f from a local base of main + #11218 (now merged); the one conflict was ios/Kosmos/ProjectsView.swift, resolved by hand (main removed heldSayCheck in kosmos#11470; the withCorrections line kept without it). Never seen on a device or simulator; the full run-tests was not run here (iOS-only change, CI is that run).
subdir_audit: passed (no CLAUDE.md under ios/; the root CLAUDE.md is the only one in scope)
timestamp: 2026-12-19T09:03:14Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#11248, iPhone half (the Android half is #11497). In a live project room, an earlier post already loaded is marked
Replaced when a later correction of it by the same agent arrives on a newest page that does not carry it. With several
corrections the newest stands, and when the correction goes, the mark goes too. A read the computer could not answer
(ok:false) never takes a mark off. The rule is the board's own (correctionRoots and replacedPosts in engine/messages.js),
plus one addition agreed with Kano on the card: posts of one agent that name the same post not held are one family.

## Round 1 (Opus, blind, read only), 12-16, at 0202182016
- [FINDING] A mark could point at a post itself replaced, when the board joins two families the phone cannot: FIXED in
  887ceb89c7 (a mark follows its target to the end of the line); the ok:false guard got its own test.
- Kano's close case (the board's post not held, a later one of the same agent's corrects it), from the card: FIXED in
  20d692b48d, as on Android.

## Round 2 (Opus, blind, read only), 12-19, at 2059a5a78a (after the rebase)
- The hand-resolved ProjectsView.swift hunk re-read against main: nothing lost or duplicated. Every other place that sets
  room rows was checked: the earlier-page path applies the rule too; archive pages keep the board's marks on purpose.
- [WARNING] An ok:false read's copy of a post can lack the board's word. The mark survived that read, but the next good
  read then dropped it. A test of that sequence FAILED before the fix (1 of 1551). FIXED in f060785d69: an ok:false read
  keeps the board's word as well as the mark. The test now passes, and a new deliberate break of the fix fails it.
- [NIT] A newest read in flight can clear a word naming a post written after it started: recovers at the next newest read,
  except in the board-joined case. Android records the same race as its weakest part. Not changed.
- [NIT] The Debug sample room's first reads skip the rule (sample only). Not changed.
- [NIT] A correction naming a held row that is not a post is grouped where the board would not; the board is unlikely to
  accept one. Not changed.
- [NIT] A correction taken away keeps its mark until the room is read again (delete re-reads it at once), as on Android.

## Round 3 (Opus, blind, read only), 12-19, at 33cec7cefc (the fix only)
No real bug. Kept words cannot make a mark stay: the next good newest read still drops a word whose post is not held.
- [NIT] The drop line reads r.replacedBySent beside next's out.replacedBySent; equal on every good read. Not changed.
- [NIT] An ok:false read that brings a later correction of the kept word's post moves the mark; no test. Not changed.
- [NIT] A comment by withoutGone says an ok:false page does not reach a refresh today (that read answers 503), so
  the round 2 case may not happen now; the fix is a guard for when it does. Not checked against the server.
33cec7cefc was added after round 2 because the fix made the older break (the mark kept on ok:false) pass: its one test
was covered twice. The new test pins that path alone, and the break fails again.

## Weakest part
RoomStore and the room view are not in the LogicTests build, so the two calls in ProjectsView.swift are pinned by their
text only. Nothing here has been seen on a screen: the simulator is not allowed on this computer yet.
