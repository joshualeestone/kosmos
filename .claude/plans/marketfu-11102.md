# marketfu-11102: marketplace follow-up to #11093

Card: kosmos#11102 (claimed:pigeonpete). Built on #11093's head (PR #11103) and rebased onto main once that merges.

## What goes in

1. **Verbs after "the person" (card item 2).** `marketYouVerb(w)` looks the word up in `MARKET_YOU_VERB` and leaves any word the list does not name as it is. It also steps over an adverb that comes before a subject's verb (always, sometimes, perhaps, usually, never), so "the person always reviews" reads "you always review".
   - Decided against a general "-s" rule. I built one first, and review rounds 1 and 2 measured it cutting nouns after an object "the person": "asks the person questions" read "asks you question", and "gives the person its draft" read "gives you it draft". With a list, a word it does not name is left as it is.
   - The card's other option, a check that every word after "the person" is listed, belongs where the catalogue is built, because Kosmos only downloads the catalogue. That build already refuses bad person steps, so I am proposing the check to its owner rather than copying the catalogue into this repo.
   - Weakest premise, in two parts. Several listed verbs are also plural nouns (names, books, checks, files, posts), so one of them after an object "the person" would still be cut; none is in the catalogue today. And the list's owner must add a verb when the catalogue gains one. Until the catalogue check exists, a new verb shows as "you <verb>s" on the page, which is visible in any review of the shots.
2. **Pure-function test (round 10 NIT).** `web.market-flow-11102.test.js` pulls `marketYouVerb` and `marketFlowSplit` out of the page, the way `web.open-sentence-1199.test.js` does, and runs them. It covers the listed verbs, unlisted words (nouns after an object "the person" keep their "s"), the word boundary ("the personal budget"), sentence-start capitals, and cutting.
3. **Escape the You lane's caption (round 10 WARNING).** It is built from `personSteps[].does`, which the engine limits to nine verbs today, but the page should not depend on a check in another file.
4. **Art for home-paperwork and sales-lead-generation (card item 3).** These are Mona Lisa's six WebP files (hero, tile, icon), all `{ dark: true, icon: true }`. The table-to-files server test checks the pair.
5. **Back at the root of the store (round 10 NIT).** On Discover with no list open, the page Back reads "Choose another kind", as on main, because that is where it goes.
6. **The Money shelf counts what it shows (round 9 NIT).** The title is the number of rows shown ("Nine for Money" today), so a smaller catalogue or the workflow filter cannot leave it promising nine.
7. **Room at the lane's right end (Mona Lisa, shots).** The grid ends in an empty track of zero width, so the column gap before it is the room after the last box, and the lane bands, which span every track, run through it to the border. Inner padding was tried first and rejected in review round 4: the bands stop at the padding, leaving a strip of a different colour at the end of every tinted lane. The browser check asserts both the room and that every band reaches the edge.
8. **Art ETag (card item 4).** The tag is a hash of the picture's bytes, not its size and time, and `If-None-Match` is read as a list with weak tags accepted, the way the page-bundle route already reads it.
9. **Shot fixtures.** `fixtures/market-11093` accounts-payable.json and month-end-close.json carry the published catalogue's personSteps and focus lines (b296eb378a), so the shots show the real lanes.

## Left out, on purpose

- **The lane's ResizeObserver after Add (card item 4).** Disconnecting it when the section hides would stop the wires redrawing if the person comes back to the same page without a repaint. It is harmless as it is (it redraws nothing visible), so I left it.
- **Hero dots by width (round 3 and 9 NIT).** I built the "each cover's own position" version, and its check's mutant (the old code put back) still passed. The covers snap (`scroll-snap-type: x mandatory`), and the old target drifts by about 15px per cover against snap points about 376px apart on a phone, so it lands on the right cover for any shelf under a dozen covers. That is a change no check can tell from the code it replaces, so it is not in.
- **"e.g." ending a step early (round 9 NIT).** No published line has one, and a list of abbreviations is its own guess. A line with one would show "e.g…" and be visible in review.
- **Unstyled class names `.mkd-tileshot` and `.mkf-signs` (round 10 NIT).** These are markers that checks and later styling can use, and they cost nothing.
