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
2. When the first date is a full date (8 or more digits: year, month, day), marks may equal words if there are at most
   2 of each. Without a full date, marks must stay fewer than words, as before.

## Rejected
- Counting PCH or 500mi as words: a 3-capital acronym and a number-with-unit are exactly the shapes key chunks take.
- Raising the marks cap for every run: the date is the human signal; without it the loosening has no basis.
- Leaving it refused and closing the card: the title is ordinary and the cost of a false alarm is a file missing from
  the backup.

## Weakest premise
That a full date is rare in a key. A run of two key-like marks, two words and a valid date (Xq-7kZ-Big-Opportunities-
2026-06-29) now passes under plain. It still needs two real words, a valid calendar date, at most one heavy mark and
at most 8 digits; every named key rule still runs first, and callers that do not ask for plain are unchanged.

## Tests
engine/secretmask-plaindate-10787.test.js: the title in four spellings is plain (CONTROL: the old rule fires);
year-only, year-month, three marks and month 13 stay refused; keys with a dash date beside them still fire.
Mutants: dropping the equal-marks rule, or its full-date condition, each fails one test.
