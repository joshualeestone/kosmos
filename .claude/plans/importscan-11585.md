# importscan-11585: show #11585's end state in a hosted UI run

Card: kosmos#11585 (claimed:monalisa, needs-device). Fix already on main: PR #11594 (e4e77b398b).

## Why
Splinter, 12-30 01:10 CST: for needs-device cards with an iPhone-simulator part, check whether a hosted-Mac
CI job can show it. For #11585 it can, but only with a sample mode that reaches the real search loop:
KOSMOS_SAMPLE_IMPORT=1 answers the scan at once and returns before Market.search.

## What
1. `ios/Kosmos/MarketView.swift`: Debug-only `KOSMOS_SAMPLE_IMPORT=scanning`. Market.search runs as in a
   real session, with its real waits; only the ask is answered, always `{"scanning":true,"importable":[]}`
   (the same payload the logic test `ios/LogicTests/market/main.swift` uses as `partialNone`).
2. `ios/KosmosUITests/MarketplaceUITests.swift`: `testAScanThatNeverFinishesEndsInTryAgain`, light and dark.
   Opens Import existing agent, checks the end sentence is not there yet, waits up to 75 s (the logic test
   bounds the asking at 24 to 40 s); checks Loading shows first and is gone at the end, asserts "Could not scan Documents, Downloads, or Desktop this time." and
   Try again, saves a design shot.
3. `ios/tools/ui-sample.sh`: MarketplaceUITests:2 -> 3, so the run fails if the new test did not run.

## Not done here, on purpose
- No simulator or xcodebuild on the fleet Mac (Josh is using Kosmos). The ui-ready label runs it on hosted
  Macs (ios.yml uibuild/ui).
- Red control: the PR opens as a DRAFT, so nothing merges it while the control is up. Once it is green, push
  one commit that makes the sample mode stop after the first answer (the pre-fix screen: found == [], still
  scanning, Loading), see the test go red, revert it, see green again, then mark the PR ready.
  A branch off the pre-fix commit was rejected: that code has no sample mode at all, so the control would
  be a different patch, not the same test on old code.
- needs-device stays: a simulator on a CI build of the source is not the served iPhone build.

## Weakest premise
That XCUITest sees the footnote Text and the borderless "Try again" inside one List row HStack as a
staticText and a button. Precedent: "Add to Kosmos" (borderless, in a row) is found as a button by
testATeamChosenAfterAnImportDropsTheFilesProvider. CI is the check.
