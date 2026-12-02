# snavhit-9695: name the element WebKit hits in render-snav-head-4979's phone arm

Card: kosmos#9695. Branch: snavhit-9695 (from origin/main).

## The problem

The phone arm of `docs/browser-checks/render-snav-head-4979.js` asks `document.elementFromPoint` at the active
pill's centre and expects the pill. On the hosted `macos-26-arm64` runner's WebKit it gets something else,
intermittently (`activeTakesClick: false`), while the geometry fields are right. Locally (headless WebKit and
Chromium) it passes: April measured 157/0 on four trees. A red today says only `false`, so nobody can tell an
overlap on the page from a quirk of the hosted image.

## The call

Step 1 of the card only: the result object also carries
- `hit`: the element hit and its ancestors, child first, joined with ` < `, each as `tag#id.class`: six names
  at most, stopping at the first ancestor with an id; or `null` when nothing hit-testable is at
  the point (outside the viewport, for one);
- `active`: the pill it should have hit;
- `at`: the point asked, `[x, y]`; `viewport`: `[innerWidth, innerHeight]`; `scrollY`; `pill`: the pill's box,
  `[left, top, width, height]`;
- `pillInStack` and `stackTop`: whether the pill is anywhere in `elementsFromPoint` at that point, and the top
  three names there;
- `vv`: the visual viewport, `[offsetLeft, offsetTop, width, height, scale]` (null where the browser has none).

How to read a red: the pill in the stack under something else points at an overlay (step 2: fix the page or
find the covering element); the pill missing from the stack points at the point itself (a visual-viewport
offset, which `vv` and `at` show, or the pill not taking hits at all).

`chk` already prints the whole result on a red, so the next hosted red names the element. The pass condition
is the same expression as before; the new fields are only added to the result.

Rejected:
- **Skipping the arm on hosted WebKit**, because that hides a possible real overlap before we know which it is.
- **Retrying the click**, because a retry would turn an intermittent real defect green.
- **Using Playwright's `page.click` with trial**, because it would change what the arm measures.

## Step 2, decided on the hosted red (job 143521378582)

The hosted WebKit red named the hit: `div#boot-cover < body < html`, with the pill in place and in the stack
(`pillInStack` true, `stackTop` led by `div#boot-cover`). `#boot-cover` is the opaque loading cover the page
shows by design until `revealBoot()` hides it (after `/api/first-run`, or a 3s fallback). On the slow hosted
runner the nav was visible underneath before the cover lifted, and the arm measured then. Nobody can click
through the loading cover, so the page is right and the check measured too early.

The call: every page load in the check (all eight) waits, up to 20s, until `#boot-cover` is hidden or gone,
the same condition `revealBoot` sets.
- A cover that never clears is its own red: "the boot cover never cleared (#boot-cover still up after 20s)".
- Every run logs a `COVER` line from the page's own poll: "cleared at <ms>ms after navigation (checked from
  <ms>ms)", or "already gone when first checked at <ms>ms" when the poll began after the clear (then the clear
  was at or before that time). A runner with multi-second covers then shows whether real slow computers get a
  cover that eats taps. Only a timeout is worded "never cleared"; any other error in the wait is named as such.
- Each COVER line and each never-cleared red names its arm (engine, size, and layout where the arm has one).
  If the times cannot be read, the line says so rather than being left out.
- A clear past 3.5s after navigation is marked SLOW on its COVER line, with the page's domInteractive time,
  but does not fail. The page's 3s fallback starts only once its script runs, so SLOW alone does not say the
  fallback was late; the domInteractive time shows roughly when that timer was set.
- SLOW is marked only when the poll saw the cover up and then gone, so its time is a measured clear. When the
  poll itself began after 3.5s and found the cover already gone, the line says the poll began late, so it cannot say whether the clear was slow. The
  trade-off, stated so a green is not read as "the cover is fast": a hard bound near 3s would re-red the slow
  hosted runner this card is about; only a cover that never clears in 20s fails. The SLOW lines are the data
  for whether real slow computers need a page fix.
- The README row for the check says so.
- The pass conditions are unchanged.
- Measured with a Playwright probe of the helper: a cover that never lifts gives the named red; one hidden at
  300ms logs "cleared at 348ms"; a page with no cover logs "already gone when first checked". Locally, at b527e0476b, the check passed 158 of 158, with covers clearing in 163 to 528 ms.

Rejected: retrying the click, and skipping the arm on WebKit (both rejected in step 1, for the same reasons);
waiting a fixed time, because a slower runner would red again and a faster one would waste it.

## Tests

- The check itself is the test. A local run of `render-snav-head-4979` (KOSMOS_BC_CI_ALLOWLIST, through the
  queue) must still pass: the new fields are read-only.
- **Weakest premise:** the hosted miss repeats often enough to be caught. It failed on 2 of the last 3 #9683
  runs, so a few CI runs should show it.

## Not covered

- Whether real slow computers show the cover long enough to eat taps: the COVER lines on hosted runs will say.
- The first-run overlay (`.fr-back`) can appear after the cover lifts; that was already outside this arm.
