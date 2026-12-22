# archivesdk-11677: the TestFlight archive with a Duo-aware SDK

Card: kosmos#11677. Split from duotabs-11677 at Splinter's request (19:40 CST 12-21): the release pipeline's Xcode pin
goes in its own small PR, through the release owner like any other.

## Change

1. .github/workflows/ios-archive.yml selects Xcode 27.2, not 27.0 (the hosted xcode-27 image carries 27.0, 27.1, 27.2
   and a 27.3 release candidate; 27.2 is the newest release).
2. After the archive, a step reads the archived app's DTSDKName and refuses anything older than iphoneos27.1, through
   ios/tools/archive-sdk-ok.sh, so a later image or edit cannot quietly drop back.
3. ios.archive-sdk-11677.test.js: the script's cases (27.1 and later pass; 27.0, a bare 27 and older refuse; names
   that are not iphoneos SDKs are unreadable) and the workflow's pin and step order. A mutation back to 27.0 reds it.
4. ios/README.md says which Xcode the hosted Mac uses and why.

## Why

Build 93 (Xcode 27.0) runs on the unfolded iPhone Duo in a narrower compatibility window with an empty strip where the
tab bar belongs. The proof run is duotabs-11677's ios-duo workflow: the same Duo simulator, the app built by 27.0 and
by 27.2. The PR body carries what that run shows, standard iPhones included.

## Weakest premise

Measured, not the weakest: the xcode-27 image's Xcode 27.2 carries an iOS 27.2 SDK. ios-duo run 50955702350 built the
app with it on that image and the app read `iphonesimulator27.2`; the device SDK ships with the same Xcode. A real
ios-archive run is the first thing to watch after merge, and the workflow's own check refuses an older SDK if not.

The fleet Mac's Xcode 27.0 exports and signs the 27.2 archive (ios/tools/archive.sh --from-archive). If it refuses,
signing moves to a Mac with 27.2; that is the release owner's call, not a reason to stay on 27.0. Nothing in this
branch can measure it (the test's stand-in xcodebuild never exports), so the first check after merge is one
`archive.sh --from-archive` (without --upload) on the first real ios-archive tar, with the result written on the card.
