# roomdraft-9964: a drag in a project room takes the keyboard down and keeps the words (#9964)

Done when: the new test has passed on CI's simulator, on the app's current room list. Then #9964 closes: its own finish
line is "on a phone or the simulator".

The behaviour is already in the app (PR #9983, TestFlight since build 86). What was missing is the check. The existing
testRoomJoshSequenceStaysLoadedAndTakesTyping drags with an EMPTY box and passed on main on 12-10 (runs 48557720548 and
48577376119); nothing covered the card's other two halves.

Change (tests only, no app code):
- RoomListUITests.testRoomDragLowersTheKeyboardAndKeepsTheDraft: types words and an @, drags the @ list of members (the
  keyboard must stay), deletes the @, drags the posts (the keyboard must go, the words must stay), types on.
- ui-sample.sh: RoomListUITests:10.

Rejected: adding these steps to the existing test. It is already the longest in the class, and a failure there would not
say which card broke.

Difference from the card: it asked for the keyboard to follow the finger ("interactively"). Since build 86 the room takes
it down as the drag starts (ChatList.keyboardDismiss .onDrag, decided in #9983). The test checks that it goes, not how.

The members' list is dragged in the sample project of 15 (KOSMOS_SAMPLE_CROWD, "retail"), where it must scroll, and the
test fails if it did not. Review 2: with the usual three members that step could not fail.

Weakest premise: that the box's middle, where a tap lands, is past the end of its words. If not, "more" lands inside them
and the last assertion says the words were lost.

Checked: the Swift type-checks against the simulator SDK. The test has not run: no simulator on this Mac while it is in
use. CI's uikit job is its first run.

Shipped with the design shots (plan cishots-7348.md, PR #10684), so both take one turn in the UI line. PR #10690 edits another
test in the same file, not these lines.
