# sheetrow-11700: the room sheet's design shot under the iOS 27.2 SDK

Card: kosmos#11700.

## What failed

On a standard iPhone, with the app built with Xcode 27.2, DesignShotsUITests.testARoomPostSheetWithPin failed with "the sheet has neither Delete nor Block". It failed three times in three runs under 27.2, and passed in three main-line runs under 27.0.

## Cause

The debug hook KOSMOS_SAMPLE_SHEET=1 opens the sheet on the first post whose row appears, as long as that post takes reactions. The order rows appear in is not fixed.

Under 27.2 the first post was an agent's. Probe run 51009465140 printed its rows: Reply, Pin to the top, Copy text. That is the correct sheet for an agent's post: Delete shows only on the person's own post, Block only on an outside post.

Under 27.0 the first post was the person's own; the 27.0 shot shows Delete message.

The sheet itself behaves the same under both SDKs. The direct-message sheet's shots are drawn identically under both.

## Change

1. **ios/Kosmos/ComposerExtras.swift (debug builds only):** KOSMOS_SAMPLE_SHEET=own waits for a post the person can delete. The values 1 and more behave as before.
2. **DesignShotsUITests.testARoomPostSheetWithPin:** uses own, and checks that Delete is there and can be tapped. The Block arm is gone, because on the person's own post Block can never appear. (Named own, not mine: KOSMOS_SAMPLE_MINE already means the person's own reaction.)
3. **ios/tools/ui-sample.sh:** the runtime pick reads whole identifiers and keeps only general runtimes. The xcode-27 image carries iOS-27-2-iPhone19-4, the Duo's runtime. The old pattern read it as "iOS-27-2-", which sorts after "iOS-27-2", so it took the Duo runtime whenever the image carried it, and then no simulator could be made (probe run 50991034322). Runs that escaped were on runners whose image lacked it.
   - New test: ios.ui-sample-device-runtime-11700.test.js, with a stand-in simctl listing the image's real runtimes. Against the old script, its two device-runtime arms fail.
4. **.github/workflows/ios-sheetprobe.yml** was temporary and is deleted before review.

## Decided

- Fix the test's fixture, not the sheet. The sheet is right for the post it opened on.
- Keep the ui-sample fix in this branch: it is what made the probe possible, and it is small and tested.

## Weakest premise

The 27.0 order is inferred from the 27.0 shots, not from a row print made under 27.0. Whether the person's own post is on screen at launch: the sample room has seven rows, two of them the person's own posts (m1 and m5), and either takes Pin and Delete; past that it is measured only by the runs passing.
