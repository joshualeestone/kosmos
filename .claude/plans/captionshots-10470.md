# captionshots-10470: pictures of the iPhone caption for the person's look (kosmos#10470)

Splinter, 12-26: give the phone-look cards the treatment Angel gave #10724 and #10514 (a UI test on the hosted
simulator, pictures on the card, needs-device kept for the person). #10470's UI test merged in #11867
(AttachedPreviewUITests, plain arm); its screenshots are not exported, because only the UIKit arm's 1/2 job
exports design shots, and only those named "design-shot-" (DesignShotsUITests, ui-sample.sh UI_SAMPLE_SHOTS).

## What this changes
- DesignShotsUITests.testACaptionOnAWaitingPhoto, light and dark: the chat with the photo waiting
  (10470-photo-waiting, checked for its side, which proves the run is in the theme its name says), then the photo opened large
  with a caption typed (10470-caption-typed), then the sheet closed and opened again with the caption read back
  (10470-caption-kept). It asserts the field holds the words before each picture, so neither picture is of the
  wrong screen.
- ui-sample.sh: DesignShotsUITests goes up by one (22 after the rebase below), with the card named in its comment.

## Decided
- side: false for the two sheet pictures: the sample photo is light and fills most of the sheet, so the top half's
  brightness is the photo's, not the theme's. Precedent in the same file: the 11267 viewer shots. The chat picture
  before them keeps the side check.
- Duplicates the open/type/close/reopen steps of AttachedPreviewUITests rather than sharing a helper: the two
  classes run on different arms and DesignShotsUITests keeps its steps inside each method.

## Known overlap
#11868 and #11885 moved the same count line first (to 21); see the rebase below.

## Weakest premise
That the sheet's caption field is drawn the same on the UIKit arm as on the plain arm, where the test passed.
The composer and its sheet are not part of the chat list, so it should be; the run shows it.

## Rebase (12-26, Baron's turn order)
Squashed to one commit on its merge-base and rebased onto main 14ea7faa2e, after #11868 (two design shots) and #11885
(the sign-in code step) merged. Two conflicts, both from those additions: the new method goes after #11885's at the end
of DesignShotsUITests, and the count line in ui-sample.sh becomes 22 (main's 21 plus this one), with every card's comment
line kept. The reviewed test itself is unchanged.
