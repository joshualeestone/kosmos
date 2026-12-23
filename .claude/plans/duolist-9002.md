# duolist-9002: the Duo sideways, the agent list fills its pane (kosmos#9002)

Asked by Splinter 12-23 02:29 from Josh's Duo picture (02:25 CST) and Josh's narrowing (02:27): unfolded and sideways, the
Agents list's card stops about 70% across its pane; upright it fills. Change only the sideways two-pane case; upright is the
control and must not move. Duo only; the standard iPhone stays.

## Finished looks like
- Sideways, two panes: the list's rows reach within a margin (30 pt) of their pane's right edge, the camera on either side.
- Upright Duo unchanged. CORRECTED (Splinter 02:56, from Josh's 02:27 picture): on the device upright is TWO panes with the
  tab bar along the bottom (the simulator's 466 pt one-column upright is not representative). So the fix keys on sideways
  (or on the strip), never on two panes alone, and upright on Josh's device stays the control.
- Josh sees it on the device (the card stays needs-device until then).

## Steps
1. A check first, alone: DuoFoldUITests.testSidewaysTheListFillsItsPane, on the size-class stand-in on CI's iPhone, both
   ways round (one turn: an iPhone sideways has a safe area on both sides, so the other way is the same). Its first run, before any fix, says whether the stand-in reproduces the band (the camera's safe area beside
   the chat standing in for the Duo's strip). Its UI-NOTE line logs the pane and row frames either way.
2. The fix, chosen from what step 1 measures. Working theory: the trailing safe area (the Duo's strip, about 84 pt) reaches
   the LEFT pane's inset-grouped list; 280 - 84 - 16 is about 180, near 70% of the pane.
3. ui-sample.sh: DuoFoldUITests 2 -> 3 checks.

## Not in this
- The upright layout, the standard iPhone, the tab strip (#11677).
- Booting a simulator on the fleet Mac (never): every UI run is on hosted Macs, by Baron's ui-ready label.

## The fix (03:20, from the device picture, widths only)
- Measured: the card AND the bar's sort/+ capsule both stop short (card about 84 pt extra, the strip's width), so the inset
  sits on the left pane's navigation controller: the strip's inset handed down to a pane that does not touch its edge.
- SpuriousInsetGuard (TwoPanes.swift), in the left pane only: cancels, with a negative additionalSafeAreaInsets on that
  navigation controller, an inset on a side where the pane does not touch the window's edge. Acts only when such an inset
  exists, so upright (bottom bar), iPhones and iPads cannot change. It keeps and changes only its own share; each pass adds
  the inset still handed (over half a point) on a non-touching side, holds at 0, stops at a quarter of the window, clears
  its cancel after a window size change, and gives its share back when it goes away.
- CI cannot make the strip. DEBUG KOSMOS_SAMPLE_STRIP=84 hands an inset down from the pane's PARENT controller (so the
  cancel needs the same negative inset as the device); KOSMOS_SAMPLE_STRIP_NOFIX=1 is the control (must narrow the list).
- Weakest premise: the device's inset arrives as a safe-area inset on that navigation controller. Only the device shows it.

## The fix, rebuilt (06:55, from run 51320370895)
- The first fix's premise was wrong, shown by its own CONTROL: the logged chain put the stand-in's 84 pt on the tab's
  full-width hosting controller, and the list pane's navigation controller read right 0 (UIKit hands insets down only to a
  view touching that edge). Re-read, the picture agrees: card about 84 pt short, bar buttons only about 22 more than usual.
- New reading: the strip reaches every list in the tab as a trailing scroll-content margin (moves rows, not bars).
- Fix: ListPaneMargins, the list pane only: contentMargins(.trailing, 0, for: .scrollContent), the margin a list has when
  nothing sets one (iOS 17+). The guard is removed.
- Stand-in: SampleStrip sets that margin (84) around both panes, as the tab would; the control leaves the reset off.
- Test pins "no change without a strip": arm 1 gap 16.3 on CI's iPhone (8 to 30 allowed), arm 3 must equal arm 1 within 1 pt,
  arm 2 (control) more than 60.
- Weakest premise: the device's strip arrives as that margin. Only the device can show it.

## Turned into a measurement (07:10, Splinter 06:53 yes)
- Round 8 sank the margin rebuild (a 0 margin replaces the list's own 16 pt inset). Three readings wrong: measure on the device.
- PR #11767 now carries no layout change at all. TwoPanes.swift, DuoFoldUITests.swift and ui-sample.sh are back to main.
- LayoutProbe.swift: one report per launch, only on a phone with a sideways window and the list beside something (the Duo
  unfolded sideways; every other iPhone is one column sideways, an iPad is not a phone). Numbers only: frames, insets,
  margins, and a fixed word per controller kind. Sent on the chat diagnostic's road, list "layout", own heading.
- engine/chatdiags.js accepts list "layout" with its own heading only; server.chatdiags-9634.test.js covers both crossings.
- Finished looks like: merged, in the next TestFlight build after 96 and in a board release; one report from Josh's Duo
  read from GET /api/phone/chat-diags; the fix then written against those numbers on a fresh PR.
- Weakest premise: that the strip shows in UIKit's values at all. If none move, it is SwiftUI's own list layout.
- CI cannot exercise the send (no two-pane phone on CI); it proves it compiles and that nothing else changed.
