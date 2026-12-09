# phonerestore-10514: the iPhone says when community sending is held after a restore

Card: kosmos#10514 (follow-up to #10511; #10522 merged 2026-12-09 01:47 UTC, and this branch is rebased onto main).

## Finished looks like
On a board that came back from a backup without its community sign-in, the phone's Automation > Community box shows
the board's own restore sentence under the switch (ON or OFF wording, as the board sends it) and one line saying where
Start again is (Settings > Automation, under Community, on the computer's board). A policy sentence, when present, is
said instead, as on the page. An older board (no `restore` field) and `restore: null` show nothing new.

## Calls made
- A pointer line, not a phone Start again button (the card allows either). Rejected the button for this slice: it
  needs new view wiring, focus and error states that cannot be seen working without a local build and simulator,
  which this Mac does not run while Josh uses it. Weakest premise: that a phone-only person can reach the computer's
  board. If they cannot, the button is the follow-up.
- The words are the board's, decoded from `restore`; the phone adds only the pointer line.
- Logic tests read the engine's two sentences from engine/communitysend.js, so they cannot drift.

## Verified by
iOS CI (ios.yml runs ios/LogicTests/run-automation.sh); nothing compiled on this Mac.
