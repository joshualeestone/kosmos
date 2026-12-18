# byteruns-mask: long runs of byte numbers are masked like other long codes (#11436)

## What changes
- `engine/byteruns.js`: what counts as a long run of byte numbers. Whole numbers from 0 to 255 with a comma, and perhaps
  spaces or a line break, between them, with 16 in a row of which at least half are 32 or more.
- The diagnostics file and the feedback report mask such a run. A community post that holds one is refused.
- In the diagnostics file a run printed over several log lines is masked on each of them.
- `engine/feedguard-cases.json`, the list the community service shares, gets four cases for it. The service has its own
  copy of the check and of the list, and takes them later.

## Decisions
- Switched on in those three places only. `secretmask.js` and `diagredact.js` do not change, because they also decide
  about a person's own files, where rows of numbers are ordinary.
- Half of 16 numbers must be 32 or more, so a list of small counts stays readable. Any 16 in a row count, so zeros
  around the bytes do not hide them.
- In the diagnostics file the runs are masked before the other rules, which would otherwise take a labelled run's first
  number and leave the rest.
- Weakest point: a list of 16 or more plain values between 32 and 255 (percentages, say) is masked too. In a log or a
  report that costs one list. A community post is refused whole, and as with the other refusals its writer is not told
  which rule it was.
- Also accepted: when a log line ends in a comma after a run, a number at the very start of the next line is taken for
  part of it.
- Not covered: fewer than 16 numbers left together. That can happen at the point where a very long line is cut, at the
  start of the log's window, and where another process writes into the middle of a printed list. Nor numbers with
  something else between them (colour codes, the names in `{"0":109}`), more than 64 characters apart, or in hex. Nor
  lists with spaces only between the numbers (`[104 101 108]`, as Go and numpy print bytes), signed bytes from -128 to
  127 (Java's `Arrays.toString`, an `Int8Array`), or a line break written out twice over (`\\n`, JSON inside JSON).
  These stay out on purpose: the rule is kept narrow so ordinary lines are never masked, and space-only lists of numbers
  are common in logs.
- Once 16 numbers in a row qualify, the whole list they are in is masked, its small numbers around them included.

## Tests
`engine/byteruns.test.js`: a made-up key as numbers in each of the three places, on one line and as Node prints it over
several; a labelled run; zeros around it; a full stop after it; ordinary lines (ports, times, counts, sizes, versions,
addresses) read the same; the shortest run; a very long text.
