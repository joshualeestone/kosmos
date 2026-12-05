# iosmin-9932 (kosmos#9932): the iPhone app's minimum iOS is close to what CI draws it on

**Finished looks like:** the app's deployment target is iOS 26.0, so no App Store build is offered to a phone on iOS 16 to 25, none of which any CI run has drawn the app on.

**Measured:** IPHONEOS_DEPLOYMENT_TARGET = 16.0 (two lines, project Debug and Release; no target overrides it). The GitHub macOS runner's `xcrun simctl list runtimes` in run 47386232364 lists iOS 26.2, 26.4 and 26.5, and every UI test ran on one of them.

**Change:** both lines to 26.0; ios/README.md and one comment in web/index.html that stated the old floor.
Then (CI, 12-04): at the 26.0 target Xcode 26.6 could not type-check ContentView's body chain in reasonable time
(ContentView.swift:569 of the merged tree, run 47443724502); Xcode 27 can. Two .onAppear bodies moved into methods
(wireFreshSignIn, wireOwnComputers), called from the same places, so behaviour is unchanged. Measured here with
-warn-long-expression-type-checking=300: before, one ContentView expression took 372 ms; after, none reached 300 ms.
Only CI's Xcode 26.6 can confirm it.

**Why 26.0 and not 26.2:** 26.0 and 26.1 are not drawn by CI either. 26.0 is the major-version floor; a point release inside one major version is a much smaller risk than ten major versions, and a phone on 26.0 or 26.1 is offered the 26.x update by the system. Choosing 26.2 would shut out phones over a point release for little gain.

**Rejected:** an older-iOS CI job (a multi-GB runtime download every run; never on the fleet Mac); a middle value such as 17 or 18 (still untested).

**Kept on purpose:** the 29 `#available(iOS ...)` checks (ios/, by `git grep`) become always true, so their fallback branches cannot run in a shipped build, and some comments describe an "iOS 16 path". Left as they are so the minimum can be lowered again in one line. Swift reports always-true checks as warnings; the repo does not treat warnings as errors.

**Also kept, and louder:** at 26.0 every one-parameter `.onChange(of:) { x in }` (deprecated since iOS 17, about 200 in
ios/Kosmos) warns, and copy that names older versions stays ("Settings > Passwords before iOS 18", "needs iOS 17.4 or
later"), now unreachable or moot. Warnings are not errors here; the copy goes with the code if the floor stays.

**Margin on Xcode 26.6:** moving two closures out was not enough: CI's 26.6 still timed out on body's chain (run
47452958801, ContentView.swift:639). So body is now three computed views (bodyFirst, bodyMiddle, bodyLast), each
holding its part of the chain in the original order, and the New Agent sheet's content is its own method. Measured
here (Xcode 27, -warn-long-expression-type-checking=100): no part of the chain reaches 100 ms; the New Agent call
alone takes about 200 ms, as it did inline. Done means CI's 26.6 ui build and simulator build are green.

**Weakest premise:** that excluding phones which cannot run iOS 26 (iPhone XS and XR) costs nothing now. Nothing is on the App Store yet (#7352).

**Validation:** CI's ios workflow (logic tests, simulator build, both UI jobs) on GitHub's runner. Nothing iOS runs on this Mac. Train 2 (#9930) does not touch the project file.
