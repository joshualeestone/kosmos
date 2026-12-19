# giphy-10648b: GIPHY's terms in the /giphy preview (kosmos#10648, for 0.8.59)

## Finished looks like
- With no GIPHY key filed, `/giphy` says "GIF search is not available on Kosmos+ yet" (not "try again in a minute").
- The GIF preview shows GIPHY's own logo mark beside "Powered by GIPHY": the light-ground mark on a light page, the
  dark-ground mark on a dark page and on Kosmos+'s navy (both themes).
- Where GIPHY names the GIF's creator, the preview shows "by <name>" and the sent room message carries it:
  "GIF: high five (by name, Powered by GIPHY)". With no creator, both are as today.

## Done
- (a) engine/gifs.js refusalSentence: 503 + code gifs_not_configured -> the "not there yet" sentence; any other 503
  (or no code) still says try again. Test with both controls.
- (b) web/index.html: GIPHY's approved small static marks (attribution pack, about 1.5 KB each) inline as data:
  images; words kept as visually hidden text; theme swap (system dark rule + generated forced-dark twin) and a
  body.plus-active rule.
- (c) board side of the creator credit: userOf() accepts a plain GIPHY username only (letter or digit first, then
  letters, digits, _ and -, no "__", at most 50); search passes it, the preview shows it as text, Send carries it
  and the server re-checks it.

## Not in this PR (the card stays open)
- The coordinator (kosmos-relay coordinator/src/gifs.rs) does not send the creator yet: it must map GIPHY's
  `username` to `user`. Until that ships, (c) shows nothing. Relay line closed until the 0.8.58 ENDED.
- The logo on a GIF already sent in the room (the message text carries the words credit).
- The production key itself (application draft waits for Josh's yes; not before 0.8.59 is served and seen).

## Verified
- server.gifs-10648.test.js + web.theme.test.js: 35/35; each new test fails on the code before it.
- Browser checks render-composer-giphy-10648, render-plus-blue-1615, render-plus-gutter-4542: all passed (queued run
  12-11 07:38). Both browser-check gates rc 0.
- Design shots: ~/work/design-shots/kosmos-10648 (three screens, light and dark, desktop and iPhone 15).
