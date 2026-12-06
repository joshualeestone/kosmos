# feedbackretry-10235: a carried-forward report item is not read as "still present" (kosmos#10235)

## The card
A daily feedback report on 0.8.50 listed the three items of #9803 as still present, copied from its previous report
without trying them again. None reproduces on 0.8.50 (measured on #9803 with a control), so the report reopened fixed
work, the third report in a row to do so.

## Change
- `engine/feedbacknudge.js` (the daily ask, the one copy of the report form): before listing again an item from its
  own earlier report, the reporter tries it on this version (`kosmos version`); if it did not, it puts the item under
  a heading `## Not retried on <version>`.
- `engine/feedback-triage.js`: `parseSections` reads items with the heading they sit under. Items under a heading
  that starts "Not retried" / "Not re-tried" / "Not tried again" go to a new `notRetried` list (with date and
  version), never to the candidates, and are not counted as items raised again. The digest lists them in their own
  section, "Carried from an earlier report, not retried", and the summary line counts them. `parseSections` replaces
  `parseItems` (its only caller was triage) and is exported in its place; tests flatten it to texts.
- The heading must say only "Not retried" (or "Not re-tried", "Not tried again"), with an optional version after
  "on" or in parentheses: "Not retried, still broken" stays an ordinary heading. The section holds only its bullet
  items; any other heading, a bare paragraph, or the "Added later (" line `kosmos feedback note` writes ends it, so a
  note added later the same day is an ordinary item again (review 1). A paragraph before the section's first bullet (an
  intro line) is an ordinary item and does not end the section (review 2).
- The heading accepts the version shapes a reporter copies: "Kosmos 0.8.50", `kosmos version`'s output
  ("0.8.50 (build 1a2b3c4d5e)"), a platform in parentheses, or the unfilled `<version>`; the ask gives an example
  with the number only (a `-dirty` build is read too). Only the section's own bullet items are carried, with their
  wrapped lines indented past the bullet: a sub-bullet, or a plain line not indented past it, is an ordinary item, and
  such a plain line ends the section, so nothing new hides inside a carried item (reviews 3 and 5). The cost: a
  carried bullet wrapped onto an UNINDENTED second line shows that line as an ordinary item and ends the section, so
  the carried bullets after it are read as ordinary items again (the behaviour before this change). A plain
  line after a sub-point of a carried item ends the section the same way (review 6).
- Kept on purpose (review 7): a sub-point under a carried item is an ordinary item, so detail a reporter adds under an
  old item ("still happens on 0.8.49") is ranked as a candidate. Listing it with its carried parent instead would let
  a new problem hide inside a carried item, the worse error.
- Not matched, deliberately: a heading worded otherwise ("Items not retried", "Carried over, not retried"). Its items
  stay candidates, as before this change, which is the safe direction.
- The #admin post (`adminSummary`) and docs/feedback-triage.md name the new section.

## Calls
- **A heading, not a per-item field.** The card suggests a "tried again: yes / no" field per item. The report is
  free prose an agent writes; one heading is what an agent reliably produces and what the parser already splits on.
  Rejected: a structured field per item, which needs a schema change in `kosmos feedback write`.
- **Listed, not dropped.** A carried item is still shown in the digest, so a reviewer sees it was carried, and the
  version it was carried on.

## Weakest premise
That reporters will follow the instruction. A report that copies an item without the heading is read as before.
The other direction: a report can put a new problem under the heading and so keep it out of the ranked candidates.
It is still listed in full in the digest (whose section says to read it) and counted in the #admin post; it is not
ranked or deduplicated against open cards (review 4). The
test pins only that the ask names the heading triage reads.

## Tests
`engine/feedback-notretried-10235.test.js`: a not-retried item is kept apart (control: the same item under another
heading is a candidate); the heading's spellings, and a later heading ends the section; the digest section; the ask
names the heading triage reads; a note added later with `feedback note`, and a closing paragraph, are ordinary items
again (fails with the section-ending checks removed); an intro line under the heading is ordinary and its bullets stay
carried (fails with that guard removed); a plain line or sub-point under a carried item is ordinary (fails with those
guards removed); the heading built from `kosmos version`'s output and the ask's own example are read; the #admin post
counts carried items.
