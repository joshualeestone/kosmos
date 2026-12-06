# whatsnew-9980: after a rollback, What's New records the version quietly, never "Kosmos has been updated to" it

**Posture:** production

## Finished looks like
1. A rollback to a version with highlights does not open "Kosmos has been updated to <version>", whichever build's page runs after it.
2. A real update still opens it.

## Measured (12-05, the Windows box)
Rolled back 0.8.47 -> 0.8.46 (the helper: "Kosmos has rolled back to 0.8.46."). The window then opened "Kosmos has been updated to 0.8.46": the page keeps a move DOWN quiet, but compares with seen-version.json, which was 0.8.40.

## Shape (decided)
- The rollback press (in the newer build) raises seen-version.json to the target after beginRollback starts (whatsnew.seenAfterRollback: only ever raised, never written when there is no record). Every page, old or new, returns quietly on seen === current. This is the part that works for a rollback to a build without this change, which is every rollback for a while.
- The board's /api/whats-new also says rolledBack when the running version is where a rollback landed (update.rolledBackTo: the journal first, then update-status.json; Windows), and the page records quietly on it (other named worlds, and a press that could not write).
Rejected: only the page and board side (round 1: the older build's page never sees it).

Weakest part: the route's write is pinned by source text, not a request driving the route. Windows only (Kosmos has no rollback press on the Mac).

## Tests
web.whatsnew-rollback-9980.test.js (11): the measured page case and its control; the old page stays quiet once the press recorded the version; seenAfterRollback raises, never lowers, writes nothing with no record; rolledBackTo from the record and from the journal, with controls (forward update, failed outcome, torn and missing record, off Windows, a forward journal beating an older rollback record); the two routes. 8 fail on the old code. 331 What's New, update and policy tests pass.
