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

Step 2 (fix the page or fix the check) waits for a red that carries these fields; it is the card's own second
item and is decided on the evidence.

## Tests

- The check itself is the test. A local run of `render-snav-head-4979` (KOSMOS_BC_CI_ALLOWLIST, through the
  queue) must still pass: the new fields are read-only.
- **Weakest premise:** the hosted miss repeats often enough to be caught. It failed on 2 of the last 3 #9683
  runs, so a few CI runs should show it.

## Not covered

- Which element is hit, and so step 2: only a hosted red can tell.
