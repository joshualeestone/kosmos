# mobilenavreload-10870: render-mobilenav-4823's own reload in open() (kosmos#10870)

## Problem

The scheduled nightly full browser-check run has been red on 12-12, 12-13 and 12-14 on one check, render-mobilenav-4823,
"no page errors": WebKit "due to access control checks" cut-offs of the board's own /api/status, /api/tips and
/api/setup-guide on a light remote.test page. Each came "in open()" (before the arm was handed the page), 2.2 to 3.2s
after the page opened, with no Log out click. PR #11019 (teardown cut-offs) did not cover them: the 12-14 run reports 0
at teardown.

## Cause

open() loads the board, waits for network idle, sets a layout in localStorage and reloads the page. A board poll that
starts as the reload begins is cancelled by it, and WebKit reports each cancelled request as a page error, as the
check's own kosmos#10226 note describes for LO1's Log out reload.

## Change

- The same allowance LO1 has (LEAVING: this board's own address only, cut-off message only) now holds from just before
  open()'s reload until the new document commits, plus 250ms. The new document's startup is covered for those 250ms
  only: the wait for network idle comes after the window closes.
- Those cut-offs are counted apart, and no page may have more than 6 (the bound teardown's window already has): a
  reload can cancel only what the page had in flight, so many more would be something else.
- RELOADED_AT records when the reload committed, so a cut-off still reported in open() says whether it came before the
  reload or how long after it committed; a reload that started and never committed is named as such. "Before its
  reload" also covers the first load's wait for network idle, which no window covers. These are delivery times (when
  Playwright hands the error over), not when WebKit raised it. This Mac never reports these cut-offs, so the next red
  night is the only measurement.

## Decided

- Widen the existing window rather than drop the reload: the reload is what makes the saved grid layout take effect
  for the arms, and removing it changes what every arm sees.
- Measured on this Mac (review round 2 doubted the cause): every page navigates exactly twice in open() (the load and
  this reload; no self-reload), the WebKit reload starts about 1.1s after open, and on WebKit nothing is in flight
  when it starts. So on this Mac the reload cancels nothing. On the slower nightly runner it may; it may also not be
  the cause at all. This change is therefore an allowance for a cancellation that is known to happen (LO1) plus the
  diagnosis the next red night needs, not a claimed fix.
- Weakest premise: that the cut-offs come from the reload. The timing roughly fits (the reload starts about 1.1s after
  open on this Mac, and the nightly runner is slower), but a two-arm probe here (a slow fetch started, then the
  reload, with and without the window) passed both arms, because this Mac's WebKit does not report the cancellation.
  Reading the next red night: "before its reload" puts the cause outside the reload; a small N in "Nms after its
  reload committed" may still be the reload's own cut-offs delivered late; a large N, or one after the network-idle
  wait, points elsewhere.

## Not done

- No change to the board's polling, to other checks, or to the teardown window.
