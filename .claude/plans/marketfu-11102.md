# marketfu-11102: marketplace follow-up to #11093

Card: kosmos#11102 (claimed:pigeonpete). Built on #11093's head (PR #11103) and rebased onto main once that merges.

## What goes in

1. **Verbs after "the person" (card item 2).** `marketYouVerb(w)` replaces the `MARKET_YOU_VERB` list. It lists the irregular verbs (is, was, has, does, goes) and the common words ending in "s" that follow "the person" without being its verb ("its", "as", "his", "yes", "news" and a few more, as in "gives the person its draft"). Every other word takes the third-person rule: "-ies" becomes "-y" in words longer than four letters ("carries", but "dies" is "die"); "-ches", "-shes", "-sses", "-xes" and "-zzes" lose "-es"; and any other word ending in "s" (but not "ss", "us" or "is") loses the "s". A team published later with a verb nobody listed then reads right with no code change. The rewrite also steps over an adverb between "the person" and the verb ("the person always reviews" is "you always review"). The adverb list has no "then" or "first", which can start the agent's own next clause ("sends it to the person then files it").
   - Weakest premise: "the person" can be the object, and the word after it is then not its verb. The common ones are listed and tested. An unlisted word ending in "s" after an object "the person" would lose its "s", and a verb ending in "-oes" or "-ses" that is not "goes" or "does" reads with a stray "e" ("echoe"). None of these is in the catalogue today (checked over all 37 workflow teams). A subject-only rule was considered and rejected, because it would miss relative clauses ("each posting the person saves").
2. **Pure-function test (round 10 NIT).** `web.market-flow-11102.test.js` pulls `marketYouVerb` and `marketFlowSplit` out of the page, the way `web.open-sentence-1199.test.js` does, and runs them. It covers the verb forms, the word boundary ("the personal budget"), sentence-start capitals, and cutting.
3. **Escape the You lane's caption (round 10 WARNING).** It is built from `personSteps[].does`, which the engine limits to nine verbs today, but the page should not depend on a check in another file.
4. **Art for home-paperwork and sales-lead-generation (card item 3).** These are Mona Lisa's six WebP files (hero, tile, icon), all `{ dark: true, icon: true }`. The table-to-files server test checks the pair.
5. **Back at the root of the store (round 10 NIT).** On Discover with no list open, the page Back reads "Choose another kind", as on main, because that is where it goes.
6. **The Money shelf counts what it shows (round 9 NIT).** The title is the number of rows shown ("Nine for Money" today), so a smaller catalogue or the workflow filter cannot leave it promising nine.
7. **Room at the lane's right end (Mona Lisa, shots).** The grid gets inner padding on the right, so the widest lane's last box no longer sits on the border.
8. **Art ETag (card item 4).** The tag is a hash of the picture's bytes, not its size and time, and `If-None-Match` is read as a list with weak tags accepted, the way the page-bundle route already reads it.
9. **Shot fixtures.** `fixtures/market-11093` accounts-payable.json and month-end-close.json carry the published catalogue's personSteps and focus lines (b296eb378a), so the shots show the real lanes.

## Left out, on purpose

- **The lane's ResizeObserver after Add (card item 4).** Disconnecting it when the section hides would stop the wires redrawing if the person comes back to the same page without a repaint. It is harmless as it is (it redraws nothing visible), so I left it.
- **Hero dots by width (round 3 and 9 NIT).** I built the "each cover's own position" version, and its check's mutant (the old code put back) still passed. The covers snap (`scroll-snap-type: x mandatory`), and the old target drifts by about 15px per cover against snap points about 376px apart on a phone, so it lands on the right cover for any shelf under a dozen covers. That is a change no check can tell from the code it replaces, so it is not in.
- **"e.g." ending a step early (round 9 NIT).** No published line has one, and a list of abbreviations is its own guess. A line with one would show "e.g…" and be visible in review.
- **Unstyled class names `.mkd-tileshot` and `.mkf-signs` (round 10 NIT).** These are markers that checks and later styling can use, and they cost nothing.
