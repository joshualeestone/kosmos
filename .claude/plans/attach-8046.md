# attach-8046: a board file input works inside the Android app

Card: #8046 (slice 3, the attach piece). Owner of the card: Liu Kang. Built by Johnny Cage. Base: `android-shell-8046`
(the long-lived Android branch, b95dee5067), not main, by Liu Kang's assignment. The PR targets that branch.

## Problem

The Android shell sets no WebChromeClient (a grep of `android/` for WebChromeClient, onShowFileChooser and FileChooser
returns nothing; the same grep for WebViewClient hits 6 files). Without onShowFileChooser the WebView does nothing when
a board `<input type=file>` is tapped: attach in a chat or a project, a picture of you, an agent's picture, the
instructions import, the org chart.

## What finished looks like

1. A tap on any board file input opens a system picker, and what is chosen reaches the page.
2. Which picker opens follows the input's `accept` and `multiple`, decided in a pure object with JVM unit tests.
3. A cancel, a replaced chooser, or a picker that cannot open never leaves the WebView waiting: the next tap works.

## Decisions

- `FileChooserLogic.picker`:
  - an accept made only of image and video media types opens the photo picker (images, videos, or both);
  - one exact type narrows it (SingleMimeType); several exact image types open it for all images, because the photo
    picker takes one type or a whole kind, never a list;
  - anything else opens the document picker filtered to the accept's media types;
  - any file extension in the accept, an empty accept, or a malformed token opens the document picker unfiltered.
    What a phone reports as the type of a `.md` or `.numbers` file varies, and a filter that hides the right file is a
    dead end, while a wrong file picked is refused by the board.
- Weakest part: the board's picture inputs (several exact image types) let a person choose an image type the input does
  not list, such as HEIC. Rejected: the document picker filtered to the exact list, which takes a person choosing a
  photo away from their photos. What would change it: a board input that cannot refuse an unlisted type itself.
- `FileChooserLogic.OneAnswer` answers each page callback exactly once: the result, null on a cancel, null when a newer
  chooser replaces an unanswered one; a picker that cannot open is abandoned uncalled because onShowFileChooser then
  returns false (the WebView's own contract).
- No camera. The iPhone tray offers one; on Android it needs a camera permission and a FileProvider, so it is left
  as a follow-up named on the card, not widened into this piece.
- MainActivity change kept to three lines (an import, one remembered value in BoardHost, one assignment in the WebView
  factory), because Liu Kang's agents-8046 work also edits that file.

## Validation

- `FileChooserLogicTest`: the board's own five inputs as they reach the shell, each rule with a neighbour that must land
  on the other picker, and the one-answer contract.
- `./gradlew :app:testDebugUnitTest` through the heavy queue (compiles the wiring too).
- A device check that each picker opens and returns files to the page is not run here: no emulator boot without
  Sub-Zero and Raiden, who have it tonight. Recorded as cannot-verify with that owner.

## Status

- [x] logic, tests, wiring
- [ ] gradle unit tests green
- [ ] challenge-loop, PR into android-shell-8046, green head to Baron Draxum
