# roommissed-10858: hosted-simulator pictures for #10858 (a room post held for an agent)

Splinter (12-27 06:14): light and dark pictures on each needs-device iPhone card. #10858 had none. Since Josh's 12-18
ruling (#11466) a post Kosmos still holds for an agent says nothing of the wait; #11470 added a line under a post that
never reached an agent within a day.

Stacked on heldshots-11466 (behind it in the iPhone line): both change DesignShotsUITests and its count in ui-sample.sh.

## What this changes
- ios/Kosmos/ProjectsView.swift: KOSMOS_SAMPLE_ROOM_MISSED=1 makes the person's last sample post (m5, to Dana) waiting
  for Dana with no unanswered line (the board does not count a held post as silence), and adds a post of theirs from the
  day before (id m7, to Eli: a board-shaped id no other switch uses; m0 is taken by KOSMOS_SAMPLE_CORRECTS) missed for Eli.
- ios/KosmosUITests/DesignShotsUITests.swift: testARoomPostSaysOnlyWhoItNeverReached, light and dark. m5's combined
  label must hold none of "has not got it", "passes it on", "waiting", "has not answered" or "did not reach"; m7's must
  carry "This did not reach Eli within a day. Post it again if it still matters." (the control that a line under a post
  reaches its label). Kept as 10858-room-post-held-says-nothing and 11470-room-post-missed.
- ios/tools/ui-sample.sh: one more DesignShotsUITests method (30 with heldshots-11466's one, on main's 28).

## Decided
- Two posts, not one: the board starts each agent's day at about the same moment for one post, so one post is not
  held for one agent and missed for another. The control is on the other post; both are read the same way.
- Not a test of the line under the box after posting (the card's first wording): the 12-18 ruling removed it.

## Not done
- A look on a real phone. needs-device stays.
