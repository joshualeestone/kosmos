# iosmin-9932 (kosmos#9932): the iPhone app's minimum iOS matches what CI draws it on

**Finished looks like:** the app's deployment target is iOS 26.0, so no App Store build is offered to a phone on an iOS version no CI run has ever drawn the app on.

**Measured:** IPHONEOS_DEPLOYMENT_TARGET = 16.0 (two lines, project Debug and Release). The GitHub macOS runner's `xcrun simctl list runtimes` in run 47386232364 lists iOS 26.2, 26.4 and 26.5 only, and every UI test ran on one of them.

**Change:** both lines to 26.0; ios/README.md's "the app targets iOS 16" to 26.

**Rejected:** an older-iOS CI job (a multi-GB runtime download every run; never on the fleet Mac); a middle value such as 17 or 18 (still untested).

**Weakest premise:** that excluding phones which cannot run iOS 26 (iPhone XS and XR) costs nothing now. Nothing is on the App Store yet (#7352), so it is one line to lower again.

**Effects to expect:** the 30 `#available(iOS ...)` checks become always true. Swift reports those as warnings; the repo does not treat warnings as errors. Train 2 (#9930) does not touch the project file.

**Validation:** CI's ios workflow (logic tests, simulator build, both UI jobs) on GitHub's runner. Nothing iOS runs on this Mac.
