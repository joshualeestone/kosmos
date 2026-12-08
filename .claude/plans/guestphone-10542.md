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
