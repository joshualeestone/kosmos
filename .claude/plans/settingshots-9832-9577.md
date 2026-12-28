# settingshots-9832-9577: design shots for two needs-device iPhone cards

Splinter, 2026-12-27 10:30 CST: each of my needs-device iPhone cards without hosted-simulator pictures gets the #11895
treatment (UI test plus light and dark pictures, needs-device kept), lined up in Baron's iPhone order.

## Finished looks like

The "uikit list (sample board) 1/3" job (the only part that exports design shots since #11896) exports four more pictures, each asserted to be the screen it names:
design-shot-9832-text-size-light/-dark (Settings' Text size row with its preview at the default size) and
design-shot-9577-updates-held-light/-dark (the native Updates screen with a held manual offer). Each card then gets a
post with its pictures and the line that a simulator is not a phone; needs-device stays.

## Changes

- ios/KosmosUITests/DesignShotsUITests.swift: testTheTextSizeRow and testTheHeldUpdateOffer, the same launch, assert
  and keep pattern as the existing Settings shot (testCommunityHeldAfterARestore). Both cards' behaviour tests already
  exist and pass on hosted runs (TextSizeUITests, UpdatesUITests.testAHeldOfferSaysWhyAndOffersNoInstall); these keep the screens, with the one sample change below.
- ios/tools/ui-sample.sh: DesignShotsUITests:30 to :32 (main reached 30 with #11905 and #11926), and one line in its shot list.
- ios/Kosmos/UpdatesView.swift (Debug sample only): KOSMOS_SAMPLE_UPDATE=held now also picks the held automatic-updates sample, because a real held board does not own its install, so its automatic updates are held too; without it the picture showed "automatic updates on" beside "this board leaves the install alone". No test asserted the old switch (UpdatesUITests checks the line, version and button only).

## Decisions

- The text size shot is at the default size only, and it never presses the stepper: the step is stored on the
  simulator, and the design-shot class runs every shot on one simulator, so a step would change every later shot's
  text. It asserts the row reads "100% (default)" and fails rather than photographing another size.
- No new sample switch: both screens are reached with switches TextSizeUITests and UpdatesUITests already use
  (KOSMOS_SAMPLE_TAB, KOSMOS_SAMPLE_SCROLL, KOSMOS_SAMPLE_UPDATE).
- #10800 needed no new shot: today's design shots already show its one menu (design-shot-11485-muted-menu) and the
  closed bar; that was posted on the card. #11220 got no shot (a still of a resting chat shows nothing of a pull).

## Weakest premise

That part 1/3 has room for two more methods (about 1 to 2 minutes). Measured 2026-12-28 on two recent green ios.yml runs:
roommissed-10858 (30 DesignShots methods) took 49 minutes for the whole 1/3 job and duodark-11770 (28) took 51,
setup included, against a 75-minute limit. Runner speed varies more than two methods add.
No hosted run of these two shots yet.
