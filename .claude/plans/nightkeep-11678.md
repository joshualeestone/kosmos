# nightkeep-11678: Android keeps the Kosmos+ and board pages through a light/dark switch

Card: kosmos#11678 (the light/dark half; the rotation half merged as #11685, e4eba8dedc). Assigned by Liu Kang
(m11322, m11324): measure the WebView first, post the result and the plan on the card, then build.

## What finished looks like

- After a light/dark switch on the emulator, the Kosmos+ address step and its typed words remain, and the page, the
  tab bar and the status bar's icons take the new mode, both ways.
- A test pins `uiMode` as handled in place on MainActivity (through the real manifest) and the bars set again from the
  new mode, and it fails without either half.
- PR says Addresses #11678, review loop with proof, CI green, handed to Baron.

## Measured first (posted on #11678)

On the emulator (Android 15, API 35, port 5590), main e4eba8dedc with `uiMode` added to the handled changes, signed in
with the device-check test account, on the Kosmos+ address page with a word typed (never saved):

- The web page changes its own look in place, both ways, without a reload; the typed word stays; the Compose tab bar
  follows. No crash.
- The status bar's icons keep the old mode: light to dark left dark icons on the dark bar (brightness 5 to 13 on 12),
  dark to light left white icons on the light bar (248 to 255 on 250); light at launch reads 99 to 248. The bar's colour
  followed the page there, because from Android 15 the app draws behind the bars.

## Seen after the fix (9c7d0e2300, debug build, emulator 5590, device-check test account)

Brightness read from the screenshots (status bar colour, the clock's range; navigation bar colour, its marks' range):

| Android | light | switched to dark | back to light | started dark | then light |
|---|---|---|---|---|---|
| 14 (API 34) | bar 248, clock 99..248 | bar 13, clock 13..255 | bar 248, clock 99..248 | bar 13, clock 13..255 | bar 248, clock 99..248 |
| 15 (API 35) | bar 248, clock 99..248 | bar 13, clock 13..255 | bar 248, clock 99..248 | bar 13, clock 13..255 | bar 248, clock 99..248 |

The navigation bar followed the same way on both. The address step and its typed word stayed through every switch.
On Android 14 the bar's own colour changed with the mode (248 to 13 and back), which is the colour branch. In the chat
fixture a long-press menu open during a switch stayed open and redrew dark, with the typed draft kept. No crash.

A switch made while the app was in the background (Home, switch, open again), on 0df9e10ecd, signed out, both
directions on Android 14 and 15: the app came back as the same activity (a hot start) and the bars were right (status
bar 248 to 13 and back, its icons with it). No crash.

## An open sheet's bars

The chat's two sheets (More reactions, a table's links) are windows of their own, and material3 1.3.0 sets their bars'
icons once, when the sheet's window is made (read from the library's ModalBottomSheetDialogWrapper constructor; its
updateParameters does not touch them). Measured on af3d17c564, signed out, the chat fixture's More sheet open through a
switch, Android 14 and 15: light to dark left dark icons on the near-black bar (clock 0 to 9 on 0 to 9), dark to light
left white icons on the light scrim (clock 169 to 255 on 169). Fixed by SheetBarsFollowTheMode inside both sheets: it
finds the sheet's own window (its layout is a DialogWindowProvider) and sets both bars' icons from the mode now, on
every composition, so the sheet stays open and is not made again.

Seen after the fix (577422b20b, signed out, the More sheet open through each switch):

| Android | light to dark | dark to light |
|---|---|---|
| 14 | clock 9..255 on bar 9 (white icons) | clock 67..169 on bar 169 (dark icons) |
| 15 | clock 0..255 on bar 0 (white icons) | clock 69..173 on bar 173 (dark icons) |

The sheet stayed open in every case. On Android 15 the navigation bar's handle is not drawn 4 seconds after a switch
to dark (0..0) and is back by 10 seconds (0..235), in two runs. Before the fix it read 0..235 at 4 seconds, so this
may be the system fading it in after the icons are set again; it ends right. One of three Android 15 runs counted 2
lines in the crash log, which was not kept; the next run kept it and it was empty, with no FATAL for the app. Not
explained. ChatSheetBarsTest holds the helper (a real sheet, switched each way) and both sheets to the call. Rejected: making the sheet again on a switch (keyed on
the mode), which replays its slide in; closing it on a switch, which loses what the person was doing.

## The wiring test starts MainActivity created only

The first form of the wiring test resumed MainActivity (`setup()`). On this branch's full suite that left 13 later
Compose tests (ChatTableLinks, GifPreviewKept, RoomBoxLine, RoomGoneRow, RoomOlderAutoLoad) unable to go idle, twice in
a row, while main at e4eba8dedc passed its whole suite uncached (1178, 0 failed). Created only, as OldHandoffNonceTest
does, the full suite passed twice in a row (1183, 0 failed), and the test still fails with the manifest's uiMode
removed (a new activity) or the NightBars call removed (the icons stay dark). What the resumed activity left running
was not traced; the created form needs no answer to it.

## Decisions

- **Handle `uiMode` in place** on MainActivity and on the four themed debug fixtures, and **set the bars again** on
  every configuration change (`NightBars.follow`): the light-icon flags for both bars, and below Android 15 the bar
  colours from `status_bar_color` / `navigation_bar_color`, which resolve from the new mode. It runs on a rotation too;
  setting the same values again is harmless, and it keeps no state to go stale.
- **Rejected:** reloading the page on a switch (that is what loses the step and the words); keeping the recreation and
  saving the page's address (the typed words would still go); a theme overlay re-applied with `setTheme` (it does not
  redraw an existing window's bars).
- Besides the four bar attributes, the light and dark themes differ only in their parent (Theme.Material.Light
  against Theme.Material), which sets isLightTheme (what the WebView's prefers-color-scheme follows at targetSdk 33 and
  up) and styles platform dialogs and the text-selection toolbar. That one follows with no code: on an in-place change
  Android rebases the activity's theme onto the new configuration, which is why the page changed its own look on the
  emulator. The window background is the same drawable and colour in both, so nothing else needs setting.
- Every comment, README sentence and evidence note that named a light/dark switch as the way the activity is made
  again now names a text-size change (still a recreation: fontScale is not handled), so the saved-state paths they
  describe are still reachable as written. Evidence scripts that switch to dark only for dark screenshots after a fresh
  launch are unaffected and left as they are.

## Weakest part

- The colour branch below Android 15 is checked by its inputs only in the unit tests (the colour each mode resolves
  to). Painting it is not observable under Robolectric at API 36: a colour set on the window reads back 0 there
  (measured, as a test's control). Running a test at API 34 would add another Android jar download to every CI run.
  The Android 14 emulator look covers it (the bar's own colour went 248 to 13 and back).
- Looked at on Android 14 and 15 only. Android 10 to 13 have the same system setting and take the same colour branch
  as 14, but were not seen. Below 10 there is no system light/dark setting.
- On Android 8.0 (API 26) the theme cannot ask for dark navigation icons (that attribute starts at 27), so at launch
  the icons are white on the light bar; after any configuration change NightBars sets the flag, which 26 does honour,
  so they turn dark. Android 7 keeps white icons on a light navigation bar, as before this change.
- A platform dialog open during the switch keeps the look it was made with until it is closed. The app makes none of
  its own (a grep for AlertDialog, Dialog and PopupWindow in src/main finds none; it shows toasts), but a page's own
  alert or confirm, which the WebView shows as a platform dialog, would. Compose menus and sheets redraw in the new
  mode.
