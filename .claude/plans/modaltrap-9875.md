# kosmos#9875: render-acct-modal-trap-7202 WebKit red on "/127.0.0.1:<port>/api/remote/waiting due to access control checks."

**Done means:** a request that one of the check's own navigations cuts off no longer turns its WebKit arm red, and
every other page error still does.

**Cause, as far as it was measured:**
- Playwright 1.62.1's WebKit page turns every console error from source "javascript" into a `pageerror`
  (`_onConsoleMessage`, coreBundle.js). `splitErrorMessage` cuts the text at its first colon and drops two
  characters, so "Fetch API cannot load http://127.0.0.1:50925/..." prints as "/127.0.0.1:50925/...". That is the
  red's exact text.
- The board's own read of the route (`pollWaiting`) is inside a try/catch, so no page code raised it.
- render-leaving-rejection-6725.js measured the same: WebKit reports each request a navigation cancels in this form.
  This check navigates three times with `p.goto` and had no filter.
- Not reproduced on this Mac. Probes (scratch, through the queue) showed:
  - A caught fetch cut off by `location.href`, `p.goto` or `p.reload` gave 0 page errors in WebKit, 3 times each.
  - An uncaught one gave "TypeError: Load failed".
  - Network failures (reset, close, garbage) gave only "Failed to load resource" console errors, never page errors.

  So the exact trigger needs what a loaded hosted runner supplies.

**Built:** `docs/browser-checks/render-acct-modal-trap-7202.js` ignores that text only for the board's own address and
only from the start of each of its own `p.goto` until the new page commits plus 250 ms. This is the #6725 match and
the #4872 window. The ignored count is printed as INFO, so a CI log shows whether the filter is what kept it green.

**Rejected:**
- The broad `/due to access control checks/` filter that most checks use: it is wider than the evidence.
- A change to the page: its code catches the read.

**Weakest premise:** that the cut-off request's report lands within 250 ms of the commit. If a loaded runner delivers
it later, the arm stays red, which is the loud direction, and the INFO line plus the error's text will say so.
