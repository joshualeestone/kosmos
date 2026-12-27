# sideshots-11889: iPhone design shots on its side are the screen, or the test says why

## Why
kosmos#11889. PR #11885's two side pictures (`design-shot-10937-signin-code-side-light` and `-dark`, run 52033636839, iOS 26.5) came out broken. Each was 2532 by 1170 with an EXIF orientation tag. Applying the tag made it portrait-shaped for a landscape window, and 26 of 48 rows were solid black, with Sign in and most of the pad cut off. XCTest's `app.screenshot()` filled a portrait-shaped frame into a landscape canvas. Nothing turned it red: `keep(..., side: false)` skipped the brightness check on side shots, and no check looked at shape.

## Change (ios/KosmosUITests/DesignShotsUITests.swift, and the class tally in ios/tools/ui-sample.sh)
- **`notTheScreen(image, window, band)`:** says why a picture is not the screen. Its shape, as a viewer shows it, must match the app window's, and every picture keep() takes is checked for that (a few shots attach directly and are not). With `band`, more than a fifth of its rows or columns must not be solid black (max channel 3 or less on a 48 by 48 nearest-pixel sample).
- **`keep(..., turned: true)`:** for a screen on its side, tries `app.screenshot()` and then `XCUIScreen.main.screenshot()`, and keeps the first that is the screen. Each one that is not is attached as `<name>-<theme>-not-the-screen-<app|screen>` (not a design-shot name, so the exporter leaves it out). If neither is the screen, the test fails, naming both reasons. A UI-NOTE line says which capture was kept.
- **`brightness()`:** judges the picture as shown, through `upright()`, so the side shots are now judged light or dark as well. Upright pictures are unchanged (orientation `.up` returns the raw image).
- **`testTheSignInCodeStep`:** passes `turned: side` instead of `side: !side`.
- **What is judged:** both the image XCTest returns and the PNG bytes it exports, decoded again, since the broken pictures were broken in the exported file. Whether that decode applies the orientation tag is not shown here (a test cannot make XCTest's own PNG); the band check also reads columns, which catches a band in untagged pixels, and the control arms that column check.
- **Behaviour change for existing shots:** the shape check now runs on every picture keep() takes, upright ones included. A first red upright shot after this merges is the check working, not a flake.
- **`testNotTheScreenCanSayNo`:** a control on pictures made in the test, with no app launched. A black band, a portrait picture for a landscape window, and an orientation tag that turns it portrait must each be refused; a clean picture and a window with no size must pass. Without it, a green run could not tell "every picture is the screen" from "the check never fires". `ui-sample.sh`: DesignShotsUITests 21 to 22.

## Decided and rejected
- The band check runs only on turned shots: the photo viewer shots (11267-viewer-*) have real black around a photo.
- Rejected: re-tagging or rotating the broken picture. Its pixels are cut off, so nothing can recover the missing half.
- Rejected: dropping the side pictures. #10986 is about the side, and a person's look on a phone should have a picture to compare against.
- Weakest premise: that `XCUIScreen.main.screenshot()` is right on its side on iOS 26.5. Unproven until a hosted run; if neither capture is the screen, the test now fails by name instead of keeping a broken picture, and the next step is a rotation of a correct-shape capture or no side picture.

## Checks
- Type-checked: every file in ios/KosmosUITests together, against the iPhoneSimulator 27.0 SDK's XCTest (`swiftc -typecheck`, compile only, no simulator), rc 0. Control: the same command on a file with a type error exits 1.
- Node tests naming the file or the design-shot export: 88 of 88.
- Repo validation.
- Hosted: the uikit list (sample board) 1/3 job (1/2 before kosmos#11896), its UI-NOTE "kept the ... screenshot" lines, and the two side pictures in its design-shots artifact.
- Pixel thresholds measured with Pillow on run 52033636839's six pictures: broken side 26 of 48 rows black, upright light and dark 0; the dark theme's darkest sample is 15.
