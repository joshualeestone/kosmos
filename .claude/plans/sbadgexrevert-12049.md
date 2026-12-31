# sbadgexrevert-12049: revert #12050's drawn X (kosmos#12049)

## Why
#12050 (merged 12-31 12:05) drew the board App Store badge's X as an inline `<svg>` in a grid cell. With it on the page,
render-reactpin-11480 fails in CI's Linux WebKit. The newest conversation row and its reaction end up under the composer
(below 27, gap 29), and a row growing above a reader moves them ([36,65]). Proven both ways on PR #12054's head:
- main plus a no-op `#panel-detail` rule (to make the PR selector pick the check) failed, run 53034076462;
- the same with #12050's page hunk reversed passed all four WebKit arms, run 53037622432.

Splinter, 12-31 15:40: revert it as its own PR for the pool, so the 0.8.85 cut does not carry it. The X comes back in
#12054 (two CSS bars, no svg) once CI passes reactpin's WebKit arms there.

## What finished looks like
web/index.html, web.storebadge-10934.test.js and docs/browser-checks/render-storebadge-10934.js are byte-identical to
their state before 43a55f46cd (checked by hash). #12050's plan and proof files stay, as history.

This PR's own CI will probably not run render-reactpin-11480: the selector picks it only for a diff touching its
selectors, and this one does not. So reactpin's pass is not claimed from this PR's run. It rests on run 53037622432
(main with this same page hunk reversed passed all four WebKit arms) plus the byte identity above: this PR's page is
the page that passed, less that run's one added rule, which matched no element.

## Change
The reverse of `git diff 43a55f46cd~1 656475b36c` for those three files. Nothing else.

## Cost, stated
The X goes back to the `&times;` glyph, which Josh called off-centre (the reason for #12050) until #12054 lands.
