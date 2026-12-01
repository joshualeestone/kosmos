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
- In the new look the lead's 3rem floor also widens a lead whose words are narrower (a one- or two-letter project name
  and its slash), leaving a little space before the title. Accepted as rare (review 5).
- The hover title is the whole heading even when it fits; some screen readers may then read it twice. Accepted: the
  name is the same words, and setting it only when cut needs a resize-aware read (review 3).
- Layouts that hide the title (the compact header that already names the agent) keep hiding it.
- Part 2 of #9608.

## Tests
- web.titletrunc-9608.test.js: the rule has the three declarations, no later #d-talk-label rule wraps it again, and
  the setter sets the title.
- docs/browser-checks/render-titletrunc-9608.js: at 790, 730, 700 and 660 (above the phone width: at 40rem and below
  the page hides this title, so a narrower width cannot test it), classic and new look, light and dark: the title is
  shown, a long name (about 90 characters) is one line high and cut at every width, the whole title is the text and the hover title; CONTROL a short
  name fits uncut. Run once with the three declarations removed, it must go red (the result is recorded below).
- docs/browser-checks/render-newlook-4470.js: re-run, since its long-name arms read #d-talk-label's geometry in the
  new look, where the label now shares the row with the crumb lead instead of wrapping.
- The browser-check README and SITE_COUNTS list the new check; the 102 tests that read docs/browser-checks pass.

## Measured (2026-12-01, this Mac, Chromium, headless)
- render-titletrunc-9608.js on 5c54c01601: ALL PASS (classic and new look, light and dark, 790/730/700/660).
- The same check with the three declarations removed (index.html restored from a copy after): exit 1, red on "a long
  title is one line" (height 79.2 against a 26.4 line), "cut with an ellipsis" (normal / clip) and "actually cut".
- Its first new-look run found the short-title cut (row 646 px at 790: Back 40, lead 110, title 221, search 247); fixed
  by the shrink order above the phone width (search, then lead, then title).
- render-newlook-4470.js and render-agentdm-3414.js: exit 0 on 5c54c01601.
- Review 3: the floors are search 5.5rem and lead 3rem (6rem left the title 3 px short at 440 px), so a short title
  fits in a row of about 440 px (the reviewer's estimate, not measured, for a wide window
  beside the My Agents column, opened from a project); the check pins the new look's row to 440 px at 790 and requires a
  short title whole and a long one cut. The short-name control applies at every width again, 660 included.
- On 5d77e5700b (an earlier cap with sizes written in, since replaced by shrink factors; review 4): render-titletrunc-9608.js ALL PASS, the 440 px row arm
  included (shrink factors alone had left the title 1 to 3 px short there); render-newlook-4470.js and
  render-agentdm-3414.js exit 0.
- Review 4: the cap wrote in Back's size, the gaps and the floors, so it was wrong with a read-aloud button in the row and
  with Back and the lead hidden (beside My Agents, opened from All agents). Replaced by shrink factors far apart (search
  1e8, lead 1e6, title 1): the title's share before the others reach their floors is far under the 1/64 px a layout can
  show. The check pins the new look's row to 440 px with read-aloud on and with the My Agents layout, and requires a short
  title whole in both and a long one cut.
- On d6718bd9df (shrink factors, no sizes written in): render-titletrunc-9608.js ALL PASS, with the 440 px row in the
  plain, read-aloud and My Agents layouts and the 500 px read-aloud row; render-newlook-4470.js and
  render-agentdm-3414.js exit 0. Measured there: with read-aloud on, a 440 px row is truly too short for a 221 px title
  (it got 180 px, only after the search and the lead were at their floors).
