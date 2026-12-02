# allowlook-9670: the Mac's Allow request, in the shared look (kosmos#9670 slice 4)

Card: #9670 item 5 ("One look for this step on every surface ... the board's own, as #9608 does for the bar; no navy").
Josh 2026-12-01 20:04: "the looks should be consistent." Shared look spec: card comment 7332824265. Seam with Angel
(7332522593): the sheet's behaviour and what it sends are hers (#9667, merged as #9674); the look is mine.

## Finished means
On the Mac, the Allow request sheet (`.askreq`, Settings > Kosmos+) and the board notice (`.askcard`) sit on the
board's own card colours, not the navy card; the Kosmos+ blue edge and the blue Allow stay; the iPhone app's request
reads "Allow only if your iPhone shows this code."; in the iPhone app the html.kapptabs rules still win, except the
notice's close button focus ring, which now takes the page's ink.
Every browser check the page diff selects passes, and a unit test fails with the iPhone line removed.

## Changes
1. web/index.html, `.askreq` block and the notice: colours move to `--k-sunk`, `--k-ink`, `--k-ink-2`, `--k-rule`,
   `--k-surface`. Kept: `#3a68d8` edge, `#2f57c4` Allow. Focus rings take `--k-ink` (Kosmos+ blue measured 2.2:1 on the
   Kosmos+ page and 2.7:1 on the dark board, under the 3:1 a focus ring needs; challenge-loop iteration 1).
2. web/index.html, the sheet's `say` line: a request whose name is exactly "iPhone" with a code gets the matched line.
   Exact match only: a device names itself. The app sends UIDevice.current.name, which is "iPhone" on iOS 16 and later
   without the user-assigned-name entitlement; a simulator or that entitlement falls back to the general line.
3. web.allow-card.test.js: runs the page's own `say` statement; controls for near-miss names, no code, cloud.
4. docs/browser-checks/render-connect-sheet-4637.js: the contrast helper blends translucent fills over the first
   opaque ground when the host has no gradient; the phone arm asserts the new line.

## Rejected
- Keeping the navy card (the look Josh called out; #9608 removed the navy bar beside it).
- Matching "iPhone" loosely (any name containing it): the asking device chooses its name, so only the app's exact
  name gets the iPhone sentence.

## Weakest premise
On the Mac, Settings > Kosmos+ is itself a navy page, so there the board-coloured sheet still reads navy. Changing
that page is outside this card.
