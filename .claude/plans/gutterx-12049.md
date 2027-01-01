# gutterx-12049: render-dialog-gutter-4506's short-page pixel, clear of the store badges

## Why
The 0.8.86 cut went red on render-dialog-gutter-4506, and it bisected to #12054 (kosmos#12049 part 2: Google Play's
badge beside the App Store's at the bottom left). The check's short-page arm samples "below the page content" at
x 200, the window's foot - 20. Since #12054 that point is the Play badge, fixed at the bottom left.

## Decided: fix the check, do not change the page
Measured (Baron and Splinter asked for the exact measurement that decides it):
- The check's harness 404s /icons, so the Play img is a broken image there. Pixel (200,1180) at 1280x1200: closed
  [88,174,57], dialog open [37,62,33], the same in light and dark. The dim is rgb(17,20,24) at 0.72, so
  0.28*[88,174,57] + 0.72*[17,20,24] = [37,63,33]: the badge is under the wash and dimmed exactly once.
- With the real artwork served, the badge's black reads [0,0,0] closed and [12,14,17] open.
- .sbadge has z-index 6, and .rm-back dialogs have 50+.
So the page is right, and the arm compared a dimmed picture with the dimmed page.

Rejected: reverting #12054 (it would pull a correct feature to quiet a check that misread it), and hiding the badge
in the harness (that would also hide a real future bug where a badge is drawn over the wash).

## The change
In docs/browser-checks/render-dialog-gutter-4506.js the short-page arm reads "below" 40 px right of the #sbadge box
(its X included), never left of x 400, instead of at a fixed x 200. A new control asserts that point stays on the page,
left of the gutter. The harness 404s /icons, so there the badges draw as broken images with alt text, wider than the
real artwork: #sbadge ends at x 362 there, and the sample lands at x 402.

## Proof that the arm still bites
On origin/main: 50 pass, 2 fail (those pixels). With the sample after the badges (x 402 here): 54 pass, two of them the new control. Control: with the page's short-page fix removed
(the body min-height rule in web/index.html), the arm fails in light ([35,37,41] against [82,83,86], dimmed
twice). Dark stays green, as the check's own header says (its strip is 3 to 6 per channel).

## Weakest premise
The sample follows the badge box, so a wider badge cannot walk into it. But if the badges ever grow past about
1200 px, the new control fails. That is a loud failure, which is the one wanted.
