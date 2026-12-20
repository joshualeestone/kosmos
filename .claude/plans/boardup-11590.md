# boardup-11590: a page check waits for its board by asking it, not by sleeping

Card: kosmos#11590.

## What was wrong
26 checks start their own board and then slept a fixed 1200 to 1500 ms. On a slow machine the board is not listening yet:
the first request is refused and the check goes red with no fault in the page. The card named two
(render-pjcreate-nav-3134, render-pjsettings); the other 24 had the same line.

## What changes
- `docs/browser-checks/lib-board-up.js`: `boardUp(srv, port)` asks `/api/status` until it answers 200. It fails, stopping
  the board first, when the board's process ends (said at once, even while an ask hangs) or 60 s pass. One ask has 10 s,
  then it is asked again (review 2).
- The 26 checks call it in place of the sleep. Nothing else in them changes.
- `browser-checks-board-up-11590.test.js`: the helper against small real servers, and a guard that refuses a new fixed
  sleep after a check starts server.js.

## Decided
- All 26, not the two named: the same line is the same false red.
- `/api/status`, as the sibling checks that already poll ask. Rejected: only opening the port, which says nothing about
  whose board answers.
- The port is still picked and released before the board takes it. If another process takes it in between, the board ends
  and the check says so, unless that process answers `/api/status` with 200 while the board is still starting (another
  check's board could). The old sleep had the same gap (review 1). Rejected: having the board pick its own port, a change
  to server.js for a rare race.
- Not changed: the checks that already poll (render-avatar-steady-8990 and others).

## Measured (2026-12-20, on the fleet Mac, three at a time)
- As it is: the 26 changed checks, twice each, 52 of 52 pass.
- With every board made 3 s slower to start: the old 26 all fail with ERR_CONNECTION_REFUSED, the new 26 all pass.

## Weakest point
The guard reads the source for one shape: a one-line wait of a second or more within 25 lines of the spawn. A sleep
written another way gets past it.
