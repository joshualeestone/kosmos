# byteruns-mask: long runs of byte numbers are masked as well

## What changes
- `engine/byteruns.js`: what counts as a long run of byte numbers. At least 16 whole numbers from 0 to 255, with a comma
  and at most one space between them, at least half of them 32 or more.
- The diagnostics file and the feedback report mask such a run. A community post that holds one is refused.

## Decisions
- Switched on in those three places only. `secretmask.js` and `diagredact.js` do not change, because they also decide
  about a person's own files, where rows of numbers are ordinary.
- Half of the numbers must be 32 or more, so a list of small counts stays readable.
- Weakest point: a list of 16 or more plain values between 32 and 255 (percentages, say) is masked too. In a log that
  costs one list.

## Tests
`engine/byteruns.test.js`: a made-up key as numbers in each of the three places; ordinary lines (ports, times, counts,
sizes, versions, addresses) read the same; the shortest run; a very long line is read quickly.
