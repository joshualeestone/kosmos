# maskrun-12112: secretmask does bounded work on any input

Card: kosmos#12112 (filed by Angel while building #12108). Taken 2027-01-01 04:45 CST on Splinter's ask.
Split agreed with Angel (m20006): this branch changes only engine/secretmask.js and its tests; engine/backupscan.js is
hers on runsplit-12108. Renet's #12113 also touches only backupscan.js.

## Problem
- Three regexes overflowed V8's regex stack on one long run, so mask() threw and the file was refused as "could not be
  checked": FRAGMENT_RUN `{12,}`, unspaced `(?:\S ){8,}`, and wordLike's consonant run `{4,}`.
- mask()'s memory grows with the text: several full-length copies, each with a position map as long as it. Under the
  data-export worker's 1 GB old-space cap with a value held, main ran out of memory at 16 MiB of ordinary short lines,
  and the backup snapshot's scan also runs on the board's own thread, where the card measured the board crash.

## Change
1. The three regexes written as `{N}` then `*`: the same strings, no overflow (measured none up to 64 MiB; the old
   forms threw at 8, 8 and 16 MiB at the top of the stack). Two were inline literals and are now named constants
   (CONSONANT_RUN, SPACED_RUN) so a test can reach them.
2. `MASK_TEXT_MAX` = 8 MiB of UTF-16 units. maskFresh refuses a longer text before any search: UNCHECKED, counted as
   `split_search_limit`, the kind every caller already refuses on. One check covers mask() and maskUncached().
3. Exports: `MASK_TEXT_MAX`, and `_testRegexes` (the repo's `_test` seam convention).
4. engine/backupsnapshot-statentries-10544.test.js: its `rep.txt` fixture was big twice, 8.6 MB, under a raised
   maxText of 16 MiB. Now big and its first half (about 6.5 MB), so it still repeats bytes and fits the cap.

## Decided
- **A refusal, not chunking.** The comment at backupscan.js maskText records that a line-by-line pass loses the
  multi-line search for a held value, and an overlapping-window pass was slow and failed on the same inputs. A refusal
  is fail closed and costs nothing to run.
- **8 MiB, one value, whether or not a value is held.** The snapshot already refuses any text-looking file over
  MAX_TEXT (4 MiB) before scanning, so no text file the backup stores today reaches the cap. What reaches it is a file
  that does not look like text (a NUL, control bytes), scanned as whole views. That includes the card's crash, and
  also a binary whose printable runs add up to more than 8 MiB, which main stored (review round 1, below).
- **The existing kind, not a new one.** handoffscan counts split_search_limit; backupscan refuses on UNCHECKED. A new
  kind would need each caller taught it.
- **Both halves.** Measured on main just under the cap with a value held: the long key-character run and the consonant
  run still throw. So the cap alone is not enough, and the rewrites alone leave the memory unbounded.

**Rejected:** per-held caps (8 MiB held, larger otherwise): the held set changes between runs, and the backup never
hands a text file over 4 MiB anyway. Reducing memory per character (typed arrays for the maps): halves it at best, and
is still linear with no bound.

**Weakest premise:** the headroom just under the cap. 7.99 MiB of one letter-space line with a value held peaks near
1.19 GB RSS and finishes under the 1 GB old-space cap. A caller that holds much more of its own heap at the same time
has less room. What would change my mind: a worker run out of memory on a file under 8 MiB.

**Cost:** secretmask.js is in the scan rules hash (kosmos#10544), so every board re-scans every file once after this.

**Cost, accepted (review round 1):** binaryClean masks each view of a binary in one call, so a binary of 8 to 64 MB
whose printable runs add up to more than 8 MiB is now left out as "could not be checked". Main stored one of 9 MiB of
runs (measured: 2.0 s with none held, 12.2 s at 868 MB with a value held). Main ran out of memory from about 16 MiB of
runs with a value held, and a board always holds at least its own token, so the band actually lost is roughly 8 to 16
MiB of runs. Counted on this Mac: of 556 binaries of 8 to 64 MB in the Kosmos folders and workers' folders, 3 had more
than 8 MiB of runs: two uncompressed tars with 47 MiB (main ran out of memory on those) and one library with 11.2 MiB
(the band). Rejected here: masking binaryClean's views in batches of whole runs. It is backupscan.js, which is Angel's
file, and it is its own change with its own question (a held value split across two batches). Told Angel, for a
follow-up. Pinned by a test, so a change to either side shows.

## Proof
- New engine/secretmask-bounded-12112.test.js, 16 tests: the cap refuses one unit over with and without a value held
  (mask and maskUncached), a control at exactly the cap is searched and still masks a held value; a binary with 9 MiB
  of printable runs is left out as not checked, and a control with 7 MiB is stored; each regex matches a
  32 MiB run whole; a control shows each old form throws on that same run; each new form finds what the old one found
  on short texts.
- Mutants, each applied and checked before its run: no cap reddens the two refusal tests; a cap of 64 MiB reddens
  those two and the 9 MiB binary test; each regex put back to `{N,}` reddens exactly its own 32 MiB test.
- engine.reachable.test.js: `_testRegexes` is excused by file as a test seam, as computerprint's `_test*` are.
- The 20 test files of secretmask, backupscan, backupsnapshot, backupoffice, backuppdf, handoffscan, diagredact,
  sourcehash and knownsecrets: 557 tests; the one red was the fixture above, which passes after the change.
- mask() under a 1 GB old-space cap (four shapes, with and without a value held): at 7.99 MiB every case finishes (worst
  3.7 s, 1.19 GB RSS); over the cap and at 64 MiB every case is refused in under 0.1 s at 41 to 107 MB. On main the same
  grid threw or ran out of memory from 8 MiB.

- The whole file scan (scanFile), 1 GB cap, value held: the card's crash file (64 MiB of short lines, a NUL first) is
  refused in 0.3 s at 675 MB; control, main's secretmask.js in the same tree: out of memory, the process dies. Just
  under the cap, 7.99 MiB of lines with a NUL and 7.99 MiB of letter-space text finish and are stored (8.1 s at 1.4 GB
  RSS, 11.2 s at 1.25 GB). One printable run of 7.99 MiB or more with a NUL is refused as "could not be checked" by
  backupscan's runsOf, which is #12108's half, not this one.

## Not covered
- A text over 8 MiB that is not a file: a diagnostics string that long now comes back as the placeholder. None is
  produced today (they are log tails and settings).
- Angel's #12108 (runsOf in backupscan.js) is separate and lands on its own.
