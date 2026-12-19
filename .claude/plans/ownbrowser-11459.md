# ownbrowser-11459: section 8 of the page check in its own browser

Addresses #11459. Liu Kang's ruling (m11099, 2026-12-18): open it once #11502 merged, since both touch the same check; #11502 merged 2026-12-19 04:36 UTC, and this branch starts from that main (`21a6bde875`).

**Finished looks like:** `docs/browser-checks/render-connect-linux-stuck-5449.js` runs section 8 (the `ctx9` loop: 2 sizes x 6 events x guard on and off, 24 contexts) in a browser of its own, launched before the loop and closed after it; the check runs to the end on this Mac twice (the run on 18 Dec 22:01 CST plus one more on this branch), and CI's `browser-checks-macos` is green on this PR.

## The change
Credit: the fix is Angel's, bisected and measured on 18 Dec (#11459, the comments of 06:15 and 06:19 UTC). Their bisect: the stall is in WebKit only (not Chromium), in one browser instance, and set off by section 8's volume; either half of section 8 alone stays under the line; a stalled browser starts no new load at all (not a `data:` page either). With section 8 in its own browser the whole check ran to the end, 312 PASS (at #11425's head `f09dba411f`, before #11424 added 26 cases; the 338 below is the same check at #11502's head).

The edit is three lines (launch `b8`, open `ctx9` in it, close it) plus two comments: one at section 8 saying why, and the 8a comment corrected (it said the timeouts came after "the many contexts the cases above leave open", but section 8 closes every context it opens; it is the volume, not leaked contexts).

## Measured before this branch (#11502's head `caf529e154`, this Mac, heavy queue, containers counted every 10 s)
| Run (CST, 18 Dec) | Containers | Result |
|---|---|---|
| 21:50, as it was | 0 in 49 samples | 311 PASS, WebKit `page.goto` timeout at 8c's first load |
| 22:01, with this change (local) | 0 in 50 samples | 338 of 338 PASS, no timeout |

## Weakest part
The cause is not known: which WebKit resource runs out, and why the line moved on 17 Dec. This change keeps section 8's volume from reaching the sections after it; a later section that grows past the same line would stall the same way, and the check would say so the same way (a `page.goto` timeout). What would change my mind: a timeout inside section 8 itself, or after it, with this change in.

## Checks
The change is to a check, so the check itself is the test: it must still pass in full on Linux CI (`browser-checks`) and Mac CI (`browser-checks-macos`), and on this Mac.
