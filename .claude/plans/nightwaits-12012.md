# nightwaits-12012: two nightly browser checks wait for the state instead of a fixed time (kosmos#12012)

## Finished looks like
The scheduled browser-checks-full run on main no longer fails render-swarm-ui-3564 S9 or render-onekosmos-4815's
"at boot, Kosmos+ not answering" step on a slow runner, because both read the state they assert after waiting for
it, not at a fixed moment. #12012 closes only on a green scheduled night.

## Finding (run 53004505013, 12-31, head ec41e51dbb)
- render-swarm-ui-3564 S9: the PUT was sent correctly (`{"method":"PUT",...,"body":{"on":false}}`) but Off was not
  yet pressed. web/index.html's click handler sets aria-pressed only after `await fetch` and `await r.json()`; the
  check's route handler records the request when it ARRIVES and then reads aria-pressed once, at most 100 ms later.
  Failed, and failed again on the retry.
- render-onekosmos-4815 [webkit dark]: with Kosmos+ "down" at boot, the check switches the answer to four computers
  at 120 ms and reads the switcher once at 800 ms later. The page's retries back off (200, 600, 1400 ms after the first
  failed read), so on a slow WebKit run the recovering read had not happened yet. 167/168 passed; failed twice.
- Neither the page code nor the checks changed recently (no commit since 12-28 touches the switcher's read or these
  checks); the check #12013 fixed now passes.

## Change
- render-swarm-ui-3564.js S9: wait (up to 5 s, the check's own `waitFor`) for Off's aria-pressed to be true, and
  report it in the detail.
- render-onekosmos-4815.js: after switching to four, `waitForFunction` (up to 5 s) for the switcher shown with
  studio-laptop, then the same `look` and the same assertion. 5 s is well past the third retry at 1400 ms.

## Out of scope
- The page behaviour: marking Off after the server confirms is right.
- The backoff count block after it (its own boot, its own timing).

## Weakest premise
That both were slow-runner timing and not a product change: supported by no recent change to the page's code paths and by the
same checks passing on earlier nights, but not proven. If a 5 s wait still fails on the next scheduled night, the
state never arrives and it is a page bug.

## Verify
- Both checks through tools/browser-checks.sh with KOSMOS_BC_CI_ALLOWLIST, both engines, through the heavy queue.
- Control: the waits must still be able to fail. For S9, the assertion also needs the PUT; for onekosmos the
  assertion is unchanged and evaluated after the bounded wait.
- Both browser-check gates.
