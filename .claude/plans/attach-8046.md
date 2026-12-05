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
  - any file extension in the accept, an empty accept, or a malformed token (including a wildcard type over an exact
    subtype, which as a filter would likely match nothing; iter 2) opens the document picker unfiltered.
    What a phone reports as the type of a `.md` or `.numbers` file varies, and a filter that hides the right file is a
    dead end, while a wrong file picked can be noticed and picked again. A desktop browser treats accept the same way,
    as a default filter the person can widen, so the board already meets files outside its list there. Nothing on the
    board refuses such a file by type (the instructions import shows its text first); corrected in iter 3. Chat attach
    (no accept) therefore opens the document picker, whose photo roots still reach the person's pictures.
- Weakest part: the board's picture inputs (several exact image types) let a person choose an image type the input does
  not list. One the board can draw is re-encoded to PNG when cropped and a GIF is kept as it is (the save takes
  GIF); one it cannot draw (HEIC) reaches the save unconverted (iter 5, 7). On the create-agent form the person learns it in other
  words and later: the preview shows the generated mark, and after creation the board says the picture did not load
  (iter 15). A GIF skips the crop, so one over the save's 5MB cap (engine/store.js) is refused at save;
  a desktop browser offers the same GIF to these inputs, so this is the board's behaviour, not this piece's (iter 16). The page does not check the type; the save does (store.saveAvatar sniffs the bytes and takes
  only PNG, JPEG, WebP or GIF, with a sentence saying so), so the person learns only on saving (iter 1). Rejected: the
  document picker filtered to the exact list, which takes a person choosing a photo away from their photos. What would
  change it: a picture save that does not refuse an unlisted type, or evidence people hit the refusal often. Not built,
  named for the card: a check after the pick (the file's reported type against the accept list) that refuses HEIC at
  once; it needs a message in the app, which is a product call (iter 6).
- `FileChooserLogic.OneAnswer` answers each page callback exactly once: the result, null on a cancel, null when a newer
  chooser replaces an unanswered one. A picker that cannot open is answered null by `show`, which always returns true
  (iter 6). Rejected: returning false and leaving the chooser to the WebView's default handling, which is reasoned,
  not measured, and after which a second answer would be refused.
- `FileChooserLogic.show` catches any RuntimeException from opening a picker, not only ActivityNotFoundException:
  whatever the failure, the WebView must not be left waiting. The wiring logs the reason first (iter 1).
- Setting a WebChromeClient also turns on the WebView's native JS dialogs (alert, confirm, prompt), which a null client
  silently cancels. The board calls none today; a later `confirm()` would now show a native dialog on Android (iter 1).
- Known limit: an activity recreated while a picker is open (a rotation, or more often Android ending the app under
  memory pressure while the picker is in front) rebuilds the WebView and its page, so the pick and anything half-typed
  are dropped and the person picks again; carrying it across would need the page's state carried too (iter 2).
- That the WebView settles the page's chooser itself when onShowFileChooser returns false is reasoned from its
  documented contract, not measured (iter 2).
- `FileChooserLogic.pickerFor` takes the WebView's own values (accept array, mode), so the mode mapping is tested; the
  modes are declared locally and pinned to android.webkit's constants (iter 4).
- Leaving the composition answers a still-open chooser with null (DisposableEffect), so a WebView that outlives it is
  never left waiting (iter 4). A late answer that throws there is logged (OneAnswer's refusal hook) and goes no further; the dispose
  path is reasoned, not tested, and is named among the wiring's untested parts (iter 12). The four contracts are
  remembered once per composition (iter 12).
- OneAnswer.answer drops a refusal from a callback whose WebView is gone, so neither a new chooser nor a dispose
  can be broken by an earlier page's callback; tested with a callback that throws (iter 14).
- A folder or save chooser opens the single-file picker; the board has none (iter 6).
- The wiring file is `shell/BoardChromeClient.kt`, named for what it installs (iter 6).
- The document picker asks only for openable files (CATEGORY_OPENABLE), which androidx's OpenDocument does not add (read
  from its 1.9.2 bytecode), so a virtual file such as a Google Doc in Drive is not offered to the page as a file it
  cannot read; Chromium's own chooser does the same. Pinned by the Robolectric OpenableDocumentTest, with the stock
  contract as its control (iter 7). The photo pickers get it too: on a phone with no photo picker (below API 30, or 30 to 32 without
  the SDK extension, with no fallback picker) androidx falls
  back to the same plain ACTION_OPEN_DOCUMENT (read from its bytecode). One function adds the category to that intent
  only (iter 8). The fallback branch is driven in a test by setting Build.VERSION.SDK_INT to 29, with the stock
  contract as its control showing the branch is reached (iter 13). Its control: with OpenablePhoto's wrap removed, only that test
  fails (5 run, 1 failed); restored.
- An exact image or video type the photo picker does not index (an SVG) goes to the document picker filtered to the
  accept's types, since an empty photo picker is a dead end (PHOTO_TYPES, iter 9). The list is reasoned, not
  measured, and kept to types the picker plainly holds; a type left off only costs the filtered document picker (iter 10).
  Challenge-loop round numbers live here, not in source comments (iter 10).
- Common spellings Android never reports (image/jpg, image/pjpeg, image/x-png, video/mov) are mapped to the reported
  type first, so a filter on one is not an empty picker (ALIASES, iter 11).
- The avatar input's list leaves out GIF but opens the photo picker for all images, so a GIF can be chosen there; the
  board keeps it uncropped and the save takes GIF, so it works (iter 11). Rejected: sending every exact list
  there, which would take the board's own picture inputs away from the person's photos.
- No camera. The iPhone tray offers one; on Android it needs a camera permission and a FileProvider, so it is left
  as a follow-up named on the card, not widened into this piece.
- MainActivity change kept to three lines (an import, one remembered value in BoardHost, one assignment in the WebView
  factory), because Liu Kang's agents-8046 work also edits that file.

## Validation

- `FileChooserLogicTest`: the board's own inputs as Chromium splits them, each rule with a neighbour that must land on
  the other picker, the one-answer contract, `show`'s true/false contract with an opener that throws, and which
  launcher and media type each picker reaches (`Launchers`, with recording functions); a guard that reads the board's
  file inputs (accept and multiple, `type=file` quoted either way or bare) from web/index.html and fails if they change (iter 3, 4); its control (one
  accept changed) fails only that test. It reads `multiple` only as an attribute name, not inside a value (iter 7).
- `./gradlew :app:testDebugUnitTest` through the heavy queue (compiles the wiring too).
- A device check that each picker opens and returns files to the page is not run here: no emulator boot without
  Sub-Zero and Raiden, who have it tonight. Recorded as cannot-verify with that owner.

## Status

- [x] logic, tests, wiring
- [x] gradle unit tests green on each head (latest figure in the PR body)
- [ ] challenge-loop, PR into android-shell-8046, green head to Baron Draxum
