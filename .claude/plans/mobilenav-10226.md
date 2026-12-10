# mobilenav-10226: make render-mobilenav-4823 green again (kosmos#10226)

## Finished looks like
The nightly full browser-check run no longer lists render-mobilenav-4823 as red, with the check still able to fail on a real error.

## Cause (measured on the 12-10 nightly, run 48600324349)
1. S1 failed in every engine and theme: its SECTIONS list predates #10621's Notifications pill.
2. "no page errors" failed on WebKit only: LO1's Log out reloads the page, and WebKit reports the
   requests the reload cancels ("/remote.test:<port>/api/status ... due to access control checks").
   Same failure on 12-06, 12-08, 12-09 and 12-10.

## Change (test only, no product code)
- Add 'Notifications' to SECTIONS after 'Computer', matching the nav order the nightly printed.
- Copy kosmos#6725's cutOffByReload line verbatim, and ignore a page error only when it matches
  the board's own address AND LO1's reload is in flight (a per-page LEAVING set, opened just before
  the Log out click and closed 250ms after the new document is up, the shape 4872 uses; the count of
  ignored messages prints with the arm).
- render-leaving-rejection-6725 arm 3 pins the copy to its line, as it does for the two other users.

## Rejected
- Dropping the "no page errors" arm, or ignoring the message at any moment: would hide a real error.
- Retrying: the failure is deterministic per run on WebKit, not a timing flake.
