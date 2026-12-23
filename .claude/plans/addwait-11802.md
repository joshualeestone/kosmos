# addwait-11802: after Add this computer, the add panel keeps checking, so a paid address is taken by itself

## What happened (measured 12-23, Josh adding a second computer on 0.8.73)
- Its sign-in started 17:18 CST. The app's add panel found no free address and offered Add this computer, which opens the
  Kosmos+ website.
- The coordinator log (read by Kitty) shows one add-computer call at 23:22:10 UTC, and the checkout completed at 23:25:18
  (about three minutes, a 100% discount). The website loaded again at 23:25:41 and 23:26:05: two more presses of the app's
  button, which still said Add this computer.
- The app read the addresses again only at 23:26:18, 60 s after the payment: the panel's slow pace. The fast 10 s pace
  lasts two minutes from when the panel shows, and the checkout outlasted it. The window focus that should re-read at
  once never reached the page (the Mac app's web view sent none). The read took the paid address and registered at
  23:26:19; the two-minute wait for the other computer's Allow after that is #4640's waiting state, which worked.

## Change (web/index.html)
- `PLUS_SI_BUY_AT`: when Add this computer (or Finish on the website) was last pressed in this sign-in. A press also
  restarts the panel's 20-minute auto window.
- `plusSiBoughtAutoCheck`: the fast pace also holds for ten minutes after a press (`PLUS_SI_AUTO_AFTER_BUY_MS`).
- A `visibilitychange` to visible re-reads like a window focus.
- Sign-out clears `PLUS_SI_BUY_AT` with the rest of the sign-in's state.
- A list with free addresses clears it, beside the panel's own clock, so a later add panel starts its pace afresh.

## Tests (docs/browser-checks/render-plus-bought-4756.js)
- `paid-by-visible`: the window shown again, no focus: re-read and the paid address taken.
- `paid-after-press`: five minutes after the panel showed, the tick does not read with no press (CONTROL) or after a press
  eleven minutes ago (CONTROL), and does read after a press, taking the paid address.
- Against main's page the four new assertions fail and the controls pass.

## Decided
- **Not in 0.8.74** (freeze 12-23 about 19:00): the cause was pinned at 18:00 and nothing half-reviewed goes into a cut.
- Rejected: reading before opening the website on a second press. A read before opening needs an `await` before
  `window.open`, which browsers block as a pop-up, and the Mac app routes the link natively.
- Rejected: a new app-activation event from the Mac app to the page. It would be right, but it is a native release; the
  page fix covers every shell.
- Load: at most one address read every 10 s for ten minutes after a press, the same pace the panel already uses for its
  first two minutes.

## Weakest premise
That the two late website loads were presses of the app's button and not a reload on the website. The access log has no
referrer. Either way the fix holds: the panel now reads within 10 s of a payment.

## Not here
- The website asked for a second email code, because the app's sign-in is not carried to the website. That is relay's
  sign-in hand-off, a separate card if wanted.
- Kitty saw 403 own_lineage on badge, devices/ack and notify after the register. Those are the same Allow wait, refused
  until the other computer allows: expected, not stale credentials.
