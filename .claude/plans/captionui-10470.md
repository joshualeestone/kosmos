# captionui-10470: the iPhone caption, measured in the app (kosmos#10470)

Card asks: "On an iPhone, a caption written on an attached photo appears beside that file in what the agent
receives, measured in the app." The code merged in PR #10652 (iPhone) and the photomark-10471 branch (the Mac's
note). Logic tests cover the request builders and the server note; nothing in CI ever drew the sheet's caption
field, and AttachedPreviewUITests ran on no CI job at all (ios/tools/ui-not-on-ci.txt: "not yet sized").

## What this changes
- AttachedPreviewUITests gains testACaptionTypedOnAWaitingPictureIsKeptWithIt: opens the sample chat's waiting
  photo, types a caption, closes the sheet, opens it again, and expects the field to read the caption back (the
  sheet starts from the file's stored caption, ChatFiles.swift onAppear). Control: the field does not hold it
  before typing.
- The class joins ui-sample.sh's plain arm, in 1/2 (lazyfirst), and leaves ui-not-on-ci.txt. 1/2 is the lighter
  half (about 41 vs 45 minutes, kosmos#10582). Its first CI run sizes it, as line 216's precedent does.

## Decided
- Type a return rather than tap a keyboard key: a hosted simulator may have a hardware keyboard and draw none.
- Close with app.swipeDown, the pattern the other UI tests use, up to three tries while the field exists.
- Not covered here: the request on the wire (logic tests) and the agent's note (server.attachment-marks-10471).
  The card still needs a person on a real phone for "what the agent receives"; this narrows that to one look.

## Weakest premise
That testTapAWaitingPictureThenRemoveIt, never run on CI, passes there. If it is red on the first run, that is
a finding about the sheet, not about this test.
