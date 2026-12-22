# plaindate-10787: a dated document title is plain under { plain: true } (kosmos#10787 slice 3)

## Problem
`PCH-500mi-Big-Opportunities-2026-06-29`, a document title from the card, still fires long_token under
`mask(text, { plain: true })`, so the backup leaves such a file out (or stores a changed copy).

Measured in engine/secretmask.js plainShape on main 13cdfaee99:
- the dash date splits at `-` into 2026 (a date), 06 and 29 (4 counted digits);
- PCH and 500mi are marks, Big and Opportunities are words: marks (2) >= words (2) is refused.
Without the date the run is not flagged at all (digits in one place only), so the date is what makes it a candidate.

## Call
1. Read the first YYYY-MM-DD between `-`, `_` or `/` (or at the run's ends) as one date, as the slash date already is.
   This gives back the 4 digits MM and DD used to count toward the 8-digit cap, for any run with such a date: a
   second, separate loosening, the same one the slash date and isPlainPath already make. Only the first dash date
   merges; a second one still counts its digits.
2. Beside a full first date (8 or more digits: year, month, day), marks may equal words when every mark is an acronym
   of 2 to 5 capitals (PCH) or a number with a lowercase unit (500mi). Without both, marks must stay fewer than words.
   (Review round 1: allowing any mark let two random 12-letter mixed-case chunks pass, 138 of 3000 samples.)

## Rejected
- Counting PCH or 500mi as words: a 3-capital acronym and a number-with-unit are exactly the shapes key chunks take.
- Raising the marks cap for every run, or for every mark shape: measured above.
- Leaving it refused and closing the card: the title is ordinary and the cost of a false alarm is a file missing from
  the backup.

## Weakest premise
That a full date is rare beside a key. Measured with one seed, 3000 runs of `<chunk>-<chunk>-Big-Opportunities-2026-06-29`
each, main against this branch: 12-letter mixed-case chunks 0 and 0; 10-letter 10 and 10; 4-character letters and
digits 150 and 160; 3-character 218 and 264. So the rise is confined to short chunks of roughly 18 to 24 bits each,
and the run still needs two real words and a date. Named key rules run first; callers without plain are unchanged.

## Known limits
- Only the FIRST date decides: `2026-PCH-500mi-Big-Opportunities-2026-06-29` stays refused (a year comes first).
- The date check is isDate's: month 01 to 12, day 01 to 31, so 2026-02-31 is accepted as a date.

## Tests
engine/secretmask-plaindate-10787.test.js: the title in four spellings is plain (CONTROL: the non-plain rule fires);
year-only, year-month and a third mark stay refused; random marks (a fixed mixed-case case, a two-letter mark, an
uppercase unit, and 3000 seeded mixed-case pairs) stay refused; the digit cap and the heavy-mark limit still hold
beside a dash date (with a control at 8 digits); keys with a dash date beside them still fire.
Mutants: no mark-shape limit fails 1 test, no date merge fails 2, no full-date condition fails 1.
