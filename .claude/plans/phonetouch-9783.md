# phonetouch-9783: phone page checks open a phone (narrow AND touch)

Card: kosmos#9783 (Splinter, 2026-12-03 04:18). Owner: Ice Cream Kitty.

## Why
Since #9608 (railkeep-9608) the board's phone is narrow AND touch: `PNAV_PHONE_MQ` and the phone @media rules read
`(max-width: 40rem) and (hover: none)` / `(pointer: coarse)`, and the tap-target rules read `(hover: none)` or `(pointer: coarse)` alone.
Baron's sweep found 98 phone-width page opens with no touch and 59 whose width is a variable. An arm meant to test a
phone that opens with a mouse now tests a narrow desktop window and can still pass: lost coverage.

## Rule (the card's)
- PHONE (the arm, its comment or its assertion names a phone, or it is a phone screenshot): add touch, then run that
  check alone, before and after.
- NARROW-DESKTOP (a narrow mouse window on purpose: the contrast to a touch arm, a Mac app window, the desktop layout
  surviving narrow): leave it, with a `// NARROW_MOUSE (kosmos#9783): ...` comment saying why.
- WIDTH-IRRELEVANT: leave it.

## How
- `docs/browser-checks/lib-phone.js`: `PHONE = { hasTouch: true }` for a page or context that means a phone;
  `phoneAt(page, size)` for one arm of a Chromium page shared with desktop arms: it resizes FIRST, then turns touch on
  (CDP Emulation.setTouchEmulationEnabled), checks the phone query matches, and returns `off()`; the caller turns touch
  off before resizing back, so the page is never a touch tablet (TABLET_LAYOUT_MQ). `phoneAtIfChromium` for shared
  pages that also run WebKit: the WebKit pass stays a narrow mouse window and its result label says so.
- Loops opening a desktop and a phone: `...(width <= 640 ? PHONE : {})` (640 px = 40rem).
- Markers: `NARROW_MOUSE` (a narrow mouse window on purpose) and `WIDTH_ONLY` (a phone-width mouse arm whose rule reads
  width alone, beside a touch arm), both defined in lib-phone.js.
- render-update-toast's #5140 loop runs 320, 375 and 414 twice: as a narrow mouse window (the earlier review's case) and
  as a phone (touch), with its own shot `update-toast-375-empty-touch.png`.
- render-nomodel-8040's SHOTS block runs once, on the desktop pass, so its phone pass stays a phone.
- render-phone-taps-5218 and render-task-taps-5200 drop `isMobile` (hasTouch only): both compare `scrollWidth` with
  `innerWidth`, which `isMobile` makes unable to fail. The same class in about 20 other checks that already passed
  `isMobile` is the follow-up card kosmos#9787, not this branch.
- Measured 2026-12-03 before relying on it: `hasTouch` alone matches the phone query on Chromium and WebKit. No
  `isMobile`: on Chromium it widens `innerWidth` to the content (a 600 px element on a 390 page reads 608), so a
  `scrollWidth > innerWidth` sideways-scroll check could never fail. CDP touch switches the media queries at once,
  survives a reload, and turning it off restores the mouse.

## After Baron's #9784 and #9786 merged (rebased onto c9f6bbdf43)
- `render-newlook-4470.js` narrow arm and `render-streak-6160.js` (its `open()` touch pages and the remote 390 arm)
  had touch with `isMobile`; both move to `PHONE` (hasTouch only). newlook with hasTouch alone was measured green alone
  2026-12-03 06:04 CST (0 FAIL lines, "[light 390] no sideways scroll" included), at 9b147684d9.
- `render-dm-phone-718.js`: Baron's #9786, touch at phone width only, no isMobile; left as merged.
- newlook's other isMobile contexts (:583, :610) and streak's 1024 tablet (:312) are #9787's to read.

## Verification
Each changed check alone through `tools/browser-checks.sh` with `KOSMOS_BC_CI_ALLOWLIST`, via queued-heavy:
before on main d588108c33 (43 checks: 41 pass; streak-6160 and newlook-4470 red for lack of touch), after on
f51f65ec5c (41 changed checks: 41 pass, 0 FAIL lines). That run measured the FIRST version, PHONE = hasTouch + isMobile
and touch turned on before the resize; the review changed both, so the current branch is re-run and its result recorded
separately. Mortals validation after the 0.8.43 hold lifts.

## Weakest premise
The PHONE/NARROW verdicts come from each arm's own words; an arm silent on intent was judged by what it asserts.
