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
   merges. A merged date is never taken as the one commit id after
   tree/commit/blob (it would use up that allowance and leave the real commit id after it refused).
2. Beside a first date of exactly YYYYMMDD (a dash date merges to that), marks may equal words only as ONE acronym
   of 2 to 5 capitals (PCH) and ONE number with a unit from a fixed list (500mi; UNIT_MARK), and with nothing else
   free or counted: no site id, no commit id, no digit but the unit's. Otherwise marks must stay fewer than words.
   - Review round 1: allowing any mark let two random 12-letter mixed-case chunks pass (138 of 3000).
   - Review round 2: allowing any acronym or any number-plus-letters let every pair of consonant capitals and every
     7xq-3mz pair pass.
   - Review round 4: the equal case still took the free site id, commit id, timestamp and up to 8 counted digits.

## Rejected
- Counting PCH or 500mi as words: a 3-capital acronym and a number-with-unit are exactly the shapes key chunks take.
- Raising the marks cap for every run, every mark shape, or two of one shape: measured above.
- Leaving it refused and closing the card: the title is ordinary and the cost of a false alarm is a file missing from
  the backup.

## Weakest premise
That a run laid out exactly as acronym, number with a unit, two words and a full date is not a key. Measured with an LCG
seeded 777, 5000 runs of `<a>-<b>-Big-Opportunities-2026-06-29`, counting only runs the non-plain rule flags (passing on
main / passing on this branch, of the flagged):
- 12 mixed-case letters, twice: 5 / 5 of 5000
- 5 capitals, twice: 0 / 0 of 2279
- 1 to 4 digits plus 3 random lowercase letters, twice: 0 / 0 of 3470
- 4 capitals-or-digits, twice: 3 / 14 of 4529
- 4 letters-or-digits, twice: 174 / 175 of 4955
- 3 letters-or-digits, twice: 310 / 314 of 4921
- 5 capitals and a number with a listed unit: 0 / 5000 of 5000. This is the shape the change admits on purpose (the
  title's own): 5 capitals, up to 4 digits and one of UNIT_MARK's units, with nothing else free or counted. Order and
  separator do not matter (tests pin the cases, refused and admitted).
Named key rules run first; callers without plain are unchanged.

## Known limits
- Only the FIRST date decides: `2026-PCH-500mi-Big-Opportunities-2026-06-29` stays refused (a year comes first).
- A date with a time (`2026-06-29T1025`) is not merged, and a compact timestamp is not a bare date, so neither lets
  marks equal words.
- Two units (`50mi-64km`) or two acronyms beside two words stay refused, even when ordinary.
- Merging a dash date leaves fewer pieces, so a slug of two words and a dash date alone falls under the 4-piece floor.
- An 8-digit commit id that reads as a date (`commit/20231205`) is now a date, not the free commit id: rare, and it
  errs toward refusing.
- The date check is isDate's: month 01 to 12, day 01 to 31, so 2026-02-31 is accepted as a date.

## Tests
engine/secretmask-plaindate-10787.test.js:
- the title in four spellings is plain (CONTROL: the non-plain rule fires);
- year-only, year-month and a third mark stay refused;
- random marks stay refused: fixed cases (mixed-case chunks, a two-letter mark, an uppercase unit, 7xq-3mz, two
  acronyms, an acronym and a bare number-letters, two units, and the equal case with another number, a timestamp,
  a site id, a commit id or digits on the words) and 1000 seeded pairs of each of three shapes, counting
  only flagged runs and requiring at least 100 of them;
- the digit cap and the heavy-mark limit still hold beside a dash date (control at 8 digits);
- a merged date is not taken as the commit id (CONTROL: the non-plain rule fires);
- smoke: long random keys with a dash date still fire.
Mutants, each fails at least one test: no mark-shape limit, no one-acronym-one-unit limit, any letters as a unit, no
date merge (2), no full-date condition, a date taken as the commit id, and in the equal case: two units, a site id, a commit
id, extra digits, a timestamp as the date.
