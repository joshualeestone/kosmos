# #9608 part 1: the agent page title truncates instead of wrapping

Josh, 2026-12-01 09:53 (card #9608): at about 730 px the agent page's "Direct Message to <agent>" title wrapped to two
lines beside the search. He asked that it truncate. This is part 1 of #9608, its own small PR so it can ride 0.8.41;
part 2 (the navy KOSMOS+ header goes, the icon rail stays at every desktop width) follows on its own branch.

## Change
- web/index.html `#d-talk-label`: `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`. The flex item already
  has `min-width: 0` (`.d-talk-caprow > #d-talk-label`), so it can shrink and the ellipsis shows.
- The setter (paintTalk's label line) also sets the label's `title` to its text, so the whole title shows on hover. A
  screen reader reads the element's text, which is whole; the ellipsis is only drawn.

## Not changed
- Layouts that hide the title (the compact header that already names the agent) keep hiding it.
- Part 2 of #9608.

## Tests
- web.titletrunc-9608.test.js: the rule has the three declarations, no later #d-talk-label rule wraps it again, and
  the setter sets the title.
- docs/browser-checks/render-titletrunc-9608.js: at 790, 730, 611 and 480, light and dark: a long name is one line high,
  cut at 730, the whole title is the text and the hover title; CONTROL a short name fits uncut.
- The browser-check README and SITE_COUNTS list the new check; the 102 tests that read docs/browser-checks pass.
