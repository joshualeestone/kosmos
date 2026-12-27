# gifshots-11478: a simulator walk for the inline GIF (kosmos#11478)

Splinter, 12-26: give the phone-look cards a UI test on CI's hosted simulator with pictures on the card, needs-device
kept for the person. #11478's remaining look (12-24): "a GIF seen playing inline on an iPhone or iPad in build 97".
The existing design shot (testGiphyPreviewAboveTheBox) shows the /giphy preview before sending, not a sent GIF, and no
sample chat holds a sent GIF.

## What this changes
- BoardClient.swift (sample board only, KOSMOS_SAMPLE_GIF=1): a message the person sent with a GIF
  (giphy-high-five.gif, image/gif, kind image, with a preview path, and the text messageText writes) as Dana's newest.
  `sampleGIF` draws it with ImageIO: five 240 x 180 frames, a white square stepping across pink, 0.23 s each, looping (1.15 s, which an evenly spaced
  sampler is unlikely to alias).
  `sampleThumbnail` gives its first frame as the still, and `loadThumbnail`'s sample branch keeps the GIF whole and its
  shape, the same two calls the download branch makes, so FileCard draws it with the code a real GIF goes through.
- DesignShotsUITests.testASentGIFPlaysInline, light and dark: the card is asserted taller and wider than 150 pt and wholly on screen (a file row is
  64 pt, so the control is the file-row drawing), its picture is asserted to show at least three different images across up
  to twelve screenshots of the card (motion: the swap from the still to the first decoded frame can differ once by itself), then `11478-gif-inline` is kept. ui-sample.sh: DesignShotsUITests 18 to 19.

## Decided
- Motion measured by comparing cropped screenshot bytes, test-side, rather than adding an accessibility value to the
  app that says "moving": the bytes are what a person sees, and the app gains nothing only a test reads.
- The sample's frames differ only inside the picture; the crop leaves out the bottom 60 pt of the card (the name
  row is about 54 pt, so a few points of the GIF go too; the square sits in its middle), so the comparison sees only the GIF.

## Known overlap
#11868 and #11882 move the same count line; whichever merges later sets it to the sum.

## Weakest premise
That the decode finishes inside the second the test waits; the motion check takes up to twelve shots of the card, likely several seconds on a hosted simulator. If a hosted
simulator decodes slower, the check fails red rather than passing falsely.

## Rebase (12-27, Baron's turn order)
Squashed to one commit on its merge-base and rebased onto main 102917fc4e, after #11868, #11885 and #11882 merged. Two
conflicts, both from their design shots: the GIF test and its stillness helper go at the end of DesignShotsUITests, and
the count line becomes 23 (main's 22 plus this one), with every card's comment line kept.

## A second commit: #11882's flaky caption typing (Baron, 12-27 00:45)
#11882 merged with DesignShotsUITests.testACaptionOnAWaitingPhoto flaky on a fresh simulator: its first try kept only
"S" of "Second proof page" (run 52056479048). Baron asked for the fix here, as its own commit, so one UI run tests both.
Both caption tests (that one and AttachedPreviewUITests') wait for the keyboard and then type one key at a time, waiting
after each for the field to read everything so far (ComposerSendUITests.typeSteadily's pattern), then Return.
