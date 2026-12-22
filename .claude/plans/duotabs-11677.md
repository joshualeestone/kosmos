# duotabs-11677: the tabs in the unfolded iPhone Duo's trailing strip

Card: kosmos#11677 (split from #9002). Josh 2026-12-21 18:02 CST, build 93 on his Duo, unfolded: put Agents, Projects,
Tasks and Settings in the strip down the trailing edge with the clock and battery; the standard iPhone stays as it is.

## What was measured before planning

- The tabs are SwiftUI's own `TabView` (ios/Kosmos/ContentView.swift, `TabView(selection:)` with `.tabItem`), not a
  custom bar. Apple's Duo guidance says bars owned by system containers move to the side column by themselves.
- Build 93 was archived by the ios-archive workflow (run 50660149047, 2026-12-20) with **Xcode 27.0 (27A266a)**, pinned in
  .github/workflows/ios-archive.yml. Write-ups of Apple's Duo guidance say the side placement and the full-width window
  need the **iOS 27.1 SDK**: a binary linked against 27.0 runs in a narrower window with the system keeping the strip.
  Josh's picture matches that: the app's window ends in rounded corners at the strip's edge, and the strip holds only
  the clock, signal and battery.
- The same hosted image (xcode-27-arm64 20261216.0451) already carries Xcode 27.1 (its default), 27.2 and a 27.3 release
  candidate, and an **iPhone Duo** simulator on the iOS 27.1 and 27.2 runtimes. The fleet Mac has Xcode 27.0 only, and no
  simulator may boot here while Josh uses Kosmos.

## Steps

As planned on 12-21; the Outcome section below says which were moved, dropped or settled.

1. **Archive against a Duo-aware SDK.** ios-archive.yml selects Xcode 27.2, the newest released Xcode on the image (27.3
   is a release candidate). A step after the archive reads `DTSDKName` from the archived app's Info.plist and fails unless
   it is iphoneos27.1 or later, so a later image change cannot quietly drop back.
2. **A Duo check on CI's hosted Mac.** A new job on the xcode-27 image (Xcode 27.2, the iPhone Duo simulator, iOS 27.2)
   runs a new `DuoTabsUITests` against the real Duo simulator rather than the `KOSMOS_SAMPLE_REGULAR` stand-in:
   - inner display, landscape: each tab button lies right of both panes (its minX at or past the chat pane's maxX),
     and none overlaps the agent list's last visible row or the message box;
   - inner display, portrait: whatever bar the system draws, none of it covers the message box, and the list's last
     row can scroll clear of it;
   - the selected tab, the open chat and its draft survive a fold and an unfold, if the simulator's poses can be
     driven from a test (to be measured; if not, the stand-in DuoFoldUITests keep covering it).
   It also saves design shots at the unfolded size (landscape and portrait, light and dark) into the design-shots
   artifact, for Mona Lisa's review.
3. **Josh, 2026-12-22 04:57 CST, from his Duo: the strip is wanted in the single-pane view too.** Native apps on his
   unfolded Duo put the tab bar as a vertical pill in the trailing strip under the status, with no bottom tab bar, in
   single pane as well as two. Measured first (DuoTabsUITests.testUnfoldedUprightListTabs, now testUnfoldedListTabsInTheTrailingStrip: the agent list upright, no chat
   open, every element named after a tab with its kind and frame). The earlier upright check had a chat open, where the
   app hides the bar, so it never saw the tabs; it did show 27.2 moving the chat's own toolbar buttons into the strip by
   itself. If the 27.2 build puts the tabs in the strip by itself, nothing is built. If not, the app hides the system bar
   on the unfolded Duo and draws the four tabs as a vertical pill in the trailing safe-area strip, in both layouts.
4. **(was 3) Only if the 27.2 build still floats the bar in landscape**, bisect the per-page `.toolbar(..., for: .tabBar)`
   calls in ios/Kosmos/TwoPanes.swift (`ListAndOpen`, `hidesTabBarInOneColumn`) and `tabBarMinimizeBehavior` in
   ContentView.swift, and change the one that holds the bar out of the column. No code change before that is measured.
5. **Standard iPhones unchanged.** The existing UI suites and design shots on the standard iPhones run as before. The SDK
   move touches every iPhone, so their design shots are compared before and after.
6. **Delivery.** After merge: an ios-archive run from the merge commit, then ios/tools/archive.sh --from-archive signs and
   uploads on the fleet Mac. The release owner cuts it; this card asks for it on the card and in the room.

## Files

.github/workflows/ios-archive.yml, a new Duo job (in ios.yml or a workflow of its own), ios/KosmosUITests/DuoTabsUITests.swift,
ios/tools/ui-sample.sh and ui-not-on-ci.txt if the new class needs listing. ContentView.swift and TwoPanes.swift only in
step 3. Angel's Duo chat-shrink fix owns ChatView.swift, ChatList.swift and its Board helper; neither of us edits the
other's files, and moving the bar changes the bottom inset under the chat, so Angel hears before that lands.

As it landed: .github/workflows/ios-duo.yml (new), ios/KosmosUITests/DuoTabsUITests.swift (new), ios/tools/ui-not-on-ci.txt
(one entry). No app code, no ios-archive.yml, no ui-sample.sh.

## Weakest premises

- The SDK finding rests on secondary write-ups of Apple's guidance; Apple's own pages did not render for the research
  pass. The Duo simulator run in step 2 is what settles it, before any merge.
- The fleet Mac's Xcode 27.0 must export and sign an archive built by 27.2 (step 6; the archive itself is #11695). If it refuses, signing has to move
  to a Mac with 27.2, which is a question for the release owner, not a reason to stay on 27.0.

## Outcome, 2026-12-22 (what the runs showed, and what this branch now carries)

- **Step 1 moved to its own branch:** PR #11695 (archivesdk-11677) pins the archive to Xcode 27.2 with the SDK check.
  This branch does not touch ios-archive.yml.
- **Sideways is not checkable on the hosted simulator.** It reports orientation 3 after the turn, but neither its window
  nor its screen rotates (runs 50974495910, 50990105918). The sideways tests and the fold test are dropped; only Josh's
  Duo can show those.
- **Step 3 settled with no code.** Built with 27.2 and upright on the agent list, the system draws the four tabs as one
  column of buttons in the trailing strip (x 396 of a 466-point window, y 444 to 652) with no tab bar, and the list's
  rows end at x 382 (runs 51040309667, 51069178334). Built with 27.0, a bottom tab bar across a 386-point letterboxed
  window. Splinter compared it with Josh's native examples: their tab pill also sits at the bottom of the strip, with the
  page's own buttons in the pill under the status, so the 27.2 layout matches. Step 3's fallback and 4 are not needed.
- **What this branch carries:** the ios-duo workflow (advisory; pull requests that touch it, the test, or the files that place the tabs) and DuoTabsUITests with
  two checks, run on the app built by each Xcode: the list's tabs stand in one column right of the rows with no bottom
  tab bar (asserted for 27.2; the 27.0 arm must show the opposite, a bottom tab bar with the tabs side by side), and with a chat open the message box lies in the window and is hittable.
- **Dropped in review:** the standard iPhone's UIKit half under 27.2. It cost a 90-minute hosted-Mac job on every iOS
  pull request with no end date, and it needed #11712's runtime fix. Comparing the standard iPhone's shots across the
  SDK move belongs with #11695, if anywhere. The trigger is also narrowed to the files that decide where the tabs stand.
- **Not done here:** the 55-point band under the message box is Angel's card (#11707). Josh's look at the first 27.2
  TestFlight build is the real check, and it waits on the device (the card is parked needs-device).
- **Cost, after review:** the job runs only on a pull request of this repo's own code that carries ui-ready, the same gate
  as ios.yml's UI jobs (kosmos#9889). ContentView.swift changes on most iPhone pull requests, so without the gate nearly
  every one would have started two hosted-Mac jobs (about 27 minutes per push, run 51077615664).
- **Which commit each run measured.** 51040309667 and 51069178334 ran earlier versions of the test (the frames they cite
  are the layout, not this test's verdict). The test as it lands ran on the probe branch duotabs-11677-probe (this
  branch's commit plus a push trigger, never merged): run 51083128961 on the commit before the last showed the bottom
  check passing on 27.0 and caught a tab lookup that found no tab on 27.2; run 51086710684 on 6a56afc007, after that
  fix, passed both arms (27.2: four tabs at x 396, rows ending at x 382, no tab bar; 27.0: a bottom tab bar, tabs spread
  242 points across).
