# runsplit-12108: binaryClean's runs views must not overflow on one long run (kosmos#12108)

## Finished looks like
A file holding a NUL and one printable run longer than 4 MiB is refused by an explicit length cap, at the same
length on every Node version, without running mask() on it; a run of up to 4 MiB is checked as before. On main such
a run was refused by a regex stack overflow (RangeError) at a length that depends on V8 and on the run's shape.
Proven by tests that fail under the {8,} form, with the cap removed, with the cap off by one, and with the joined
view uncapped.

## Change
- runsOf, and the joined view's runs (from #12107, stacked), match runs as {8} then * instead of {8,}. V8 overflows
  its regex stack on {8,} over one run of 8 MiB or more (measured: 4 MiB fine, 8 MiB RangeError; {8} then * fine on
  a 64 MiB run). The match has to survive the long run for the cap to see it.
- Both views go through kept(): if any run is longer than MAX_RUN (4 MiB) the view is null and binaryClean returns
  false before mask() runs. The joined view is capped too, because it can assemble a run longer than any raw one.
- Rejected, round 1: split on non-printables plus a length filter. It builds every short piece of a random file: a
  64 MiB random JPEG peaked at 1.6 GB and 1.5 s, against 0.57 GB and 0.2 s with match (0.62 GB and 0.25 s with
  {8} then *).
- Rejected, round 6: no cap (rounds 1 to 5 of this branch). Without it a long run reaches mask(), whose cost grows
  with the run: measured under the data-export worker's 1 GB cap with a secret held, a single base64-like run ran out
  of memory at 8 MiB and a "word " run at 16 MiB; on the board's own thread (about 4 GB default heap, where the backup
  snapshot scans), one 64 MiB line with a secret held ran out of memory. Main never reached that, because it threw
  first. Turning a refused file into a crash of the board is worse than refusing it.
- engine/secretmask.js: not changed. Three of its regexes (FRAGMENT_RUN, unspaced, wordLike) also throw on one run of
  several MiB; rewriting them made mask() finish at a cost of GBs (reverted in round 3). With the cap, no run longer
  than 4 MiB reaches them from here. Filed as kosmos#12112, with the existing many-lines case below.

## Measured at the cap (4 MiB, NUL first, a secret held, 1 GB old-space cap)
| shape | result |
|---|---|
| base64-like | completes (key-shaped, refused), 3.8 s, 1.33 GB peak |
| "word " | completes (stored), 4.6 s, 0.80 GB |
| "a a a " | completes (stored), 6.3 s, 0.95 GB |
| "AAAA" | completes (stored), 2.4 s, 0.74 GB |
| base64-like, 64 MiB | refused by the cap in 0.36 s, 0.52 GB |

## What it gives up
A single printable run between 4 MiB and the length at which main's regex overflowed (between 4 and 8 MiB,
depending on shape; a base64-like run overflowed at 6 MiB) was checked on main and is now refused. Those files
cost main up to 1.4 GB under the worker cap, and are the same shapes that crash the board just above the range.

## Not changed here: the many-lines case (kosmos#12112)
Main already runs mask() over the whole printable text of a binary file made of many short lines, up to the 64 MiB
file limit: 64 MiB of text in 81-byte lines with a NUL took 17 s and 3.7 GB on the board heap with no secret held,
and ran out of memory with one held. The cap here is per run, so it does not bound that; the fix belongs to mask()'s
total work and is recorded on kosmos#12112.

## Dropped from the card
Item 2 (the #5535 split-key test cannot fail) was wrong as a claim about the TEST: its sk-ant- arm passes without the
joined view, but its password arm fails without it (measured), so the test guards the view. Nothing to change.

## Stacked on
binjoin-12105 (PR #12107, same function). Rebase onto main once it merges.

## Tests
engine/backupscan-runsplit-12108.test.js (about 2 s): one 9 MiB run is refused by binaryClean (false, not a throw);
a clean run of exactly 4 MiB is stored and one byte longer refused; 3 MiB + lone byte + 3 MiB is refused (joined
view) while the same with a two-byte gap is stored (control); and the minimum run length, one case per helper: a key
in 8-character pieces separated by two-byte gaps in a WAV file (plain runs view only; 7-character pieces stored as the
control), and 4 + lone byte + 4 pieces (joined view only; 3 + lone byte + 4 stored as the control).
Mutants, each measured to fail only its own test: runsOf back to {8,}; no cap; >= instead of >; joined view
uncapped; joined view at {7}.

## Weakest premise
That 4 MiB is a safe run length for every shape on the board and in the worker. It is measured for four shapes
under the 1 GB worker cap with a secret held, the worst (base64-like) at 1.33 GB peak RSS, which is over the
nominal 1 GB old-space cap but completed; a shape more costly per byte than base64 could still exhaust the worker at
4 MiB. A lower cap would refuse more files that main checked.
