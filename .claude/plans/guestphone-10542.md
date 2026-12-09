# guestphone-10542: the iPhone's empty Members line on a project joined from outside (kosmos#10542)

Twin of #10536 (Mona Lisa, board side, branch guestmembers-10536). The board's projects answer carries `shared` (an
object) only for a member's link (server.js withShared); the board then says "None of your agents are on this project
yet." in an empty Members card instead of "No agents on this project yet.".

## Change
- `ios/Kosmos/BoardRoom.swift`: ProjectRow gains `joinedFromOutside` (default false), parsed as `p["shared"] is
  [String: Any]` (absent, null, true and an own-computer join's `sharedRoom` all read false). `Board.noAgentsLine(_:)`
  is the board's pjNoAgentsLine.
- `ios/Kosmos/ProjectInfoView.swift`: the Members section's empty line uses it.
- `ios/Kosmos/ProjectsView.swift`: Debug sample `KOSMOS_SAMPLE_JOINED=1` adds `guestwork` (shared, no members) and
  `ownempty` (own, no members).
- `ios/KosmosUITests/GuestMembersUITests.swift` (2): the joined project shows the new line; the own one keeps the old
  (control). Added to `ios/tools/ui-sample.sh`'s lazy-arm list so CI runs it (ProjectInfoUITests is opt-in and is not).

## Tests
- run-room.sh: five rows (shared object; none; sharedRoom only; null; true): only the first is joined, and the line
  follows. Mutation `joinedFromOutside: false` reds both checks. All 30 LogicTests runners pass.
- The UI test typechecks against the simulator SDK (control: ConnUITests the same way, 0 errors). It is run on CI, not
  here (no simulator on the fleet Mac while Josh is active, per the card).
- ios.*.test.js 138/138, the other 13 tests that read iOS sources 85/85.

## Review rounds
- 1 (Opus 5.5, blind): no blocker. MINOR taken (fix the class, same guest screen): the phone's empty ROOM line told a
  guest "Put an agent on this project and the room opens." where the board (#4649) says posting works in a shared room.
  Now `sharedRoom` is decoded (a JSON true only, isTrue) and `Board.emptyRoomLine` is the board's three-way line;
  RoomView uses it. Logic: 5 rows, mutation (ignore sharedRoom) reds it; 30/30 runners. The guestwork sample now carries
  sharedRoom:true as the real answer does. NIT taken: the `"shared":true` row is named a shape the server never sends,
  not a control. Left: shard 2/2 grows by two cold launches (about 1 to 2 min); the owner's description (#5287) is not
  shown on the phone (out of scope).
- 2 (Sonnet 5.5, blind): no BLOCKER or MAJOR. Verified both lines match the board for every shape the server sends,
  and the room wording character for character. Taken: the launch wait is 30 s, as sibling UI tests use. Checked:
  ProjectRow is built only by parseProjects and one logic-test helper (both compile in the runners). Left: the UI test
  has never been seen red (only the logic suite's mutations); "Add a member" on a guest's Members card is unchanged, as
  the board's is. Converged.

## PR
Not opened on 12-08: Splinter's CI line (17:59, PigeonPete m12640) runs no iPhone UI tests tonight for a PR not already
mid-test. Open it when PigeonPete says iPhone runs are back.
