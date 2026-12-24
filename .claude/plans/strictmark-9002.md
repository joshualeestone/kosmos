# strictmark-9002: the #9002 fold check's expected-failure mark becomes non-strict

Card: kosmos#9002 item 2. Asked by Baron (Fleet Builders m18466, m18469): #10079 went red on the phone job in this test
with no related change, and the pool does not merge past a red.

## Finished looks like
testALongBubbleFollowsItsPaneThroughAFoldAndAnUnfold passes on main whether or not the fold bug shows on that run, so
no unrelated PR's phone job turns red on it. When the bug shows, the check still records a known failure.

## Evidence
- Same tree, both results: #10079 passed the sideways job at 20:23 and 22:38 (head 44ad3ca1cd) and failed at
  93627788c9, an empty commit on top (Kitty, m18468). Job 159032963888 read 340 of 511 unfolded, 652 of 874 folded:
  the bubbles widened, and the strict mark fails when its inner check passes.
- Runs 51421088194 (main) and 51437286640 (#11781) read 340 of 874 folded. So the bug is timing, not deterministic.

## Decided
- `strict: false`, the form KnownBelowIOS18.swift already uses. Rejected: removing the check (loses the record of the
  bug when it shows) and a skip (loses the measurement).
- Weakest premise: that a non-strict mark is still worth keeping. It no longer fails the day the fix lands; the fix
  (#11781) removes the wrapper itself, so nothing depends on it failing.
