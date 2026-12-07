# noprobe-9644: remove build 84's three room probes (kosmos#9644)

**Finished looks like:** RoomQuickSendsUITests runs its four checks and no probes; ui-sample.sh expects 4 tests from it,
not 7; the iPhone UI job's 2/2 half is about 4.6 minutes shorter.

**Why:** the three probes (testProbeBuild84ShortRoom, testProbeBuild84RoomWithATallPost, testProbeBuild84DragOnly, added
by #10110) took about 4.6 minutes of 2/2 on run 47763414104 (12-07), the half near its 75-minute limit (#10345). Mona Lisa,
who wrote them, read their prints from that run on #9644 and said on 12-07 (Kosmos m11228) she needs none of them: with
build 84's changes off, "the list was rebuilt" reads false on every probe, so they never reach their case.

**Change:**
- ios/KosmosUITests/RoomQuickSendsUITests.swift: the three probe tests and their comments removed; the header says so.
- ios/tools/ui-sample.sh: RoomQuickSendsUITests:7 becomes :4 (the number is the test count the tally near the end of the script checks;
  left at 7 the job would report the class short); its comment says the probes were removed.

**Kept, decided:** stage()'s build84 path and KOSMOS_SAMPLE_ROOM_84 stay, so a revert brings the probes back unchanged.
Rejected: removing that path too, a bigger change to a test the room's checks still run through, for no time saved.
What would change it: build 84's room changes coming back for another try (then revert this).

**Proof:** no simulator on the fleet Mac. The test file type-checks against the iOS simulator SDK, and a deliberately broken
copy fails (2 errors). ios.ui-sample-*.test.js: 28 of 28 pass; bash -n on ui-sample.sh passes. The measurement is the pull
request's own "ui tests (sample board) 2/2" run: RoomQuickSendsUITests 4 of 4 in the tally, and shorter.

**Weakest premise:** the 4.6 minutes is one run's time for the three probes.

**Order with #10345 and #10333:** all three edit different lines (#10333 the test's words reading, #10345 the lazyfirst
line); none conflicts textually. Push after "promoted".
