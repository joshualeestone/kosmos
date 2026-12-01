---
pre_challenge: true
method: challenge-loop
branch: wintime-9562
diff_hash: f76e872246d0878a575bd68191ae84f0e222477b2122924b98f0c952ec5e96cd
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T05:49:36Z
iterations: 1
converged: true
---

# Pre-challenge: wintime-9562 (kosmos#9562)

#### Iteration 1 (blind review, general-purpose, read-only, ran both test files and bad tables)

No bugs. Requirements checked by running code, not only reading:
- exactly once across n shards for bad tables: a string, a negative, null, 1e308 twice (sum overflows), keys __proto__ and constructor, seconds as an array and as a prototype-less object. Every file ran once each time.
- determinism: the sort ends in a plain name comparison (no locale, no stability reliance); sums are added in one fixed order in every job; Number(x) || 0 treats bad values the same in every job.
- path separators: selectFiles builds names with '/', matching the table keys on Windows.
- the table is read from a path built on __dirname.
- the other caller, tools/windows-rest.js, has no files in the table: all ties, broken by count, which reproduces the old every-n-th split there.

[NIT] a name listed twice ran once per shard that got it (['a','a','b'] over 2 shards ran a four times). Not live (selectFiles cannot repeat a name). TAKEN: placement is by position now, and the exactly-once test holds a repeated name.
[NIT] a bad table value is handled but untested. TAKEN: the exactly-once test now runs a table with a string, a negative, null and NaN; negatives clamp to 0.
[NIT] shardFiles(files, shard, null) throws. LEFT: loadTimes always returns an object.
[NIT] the balance test turns red once more than 20% of the selection is new to the table, on whatever PR crosses that line. LEFT: its message says how to rebuild the table; that is the point at which it should be rebuilt.
[NIT] the line naming untimed files is in main(), which no test runs. LEFT: untimed() itself is tested.

Controls run: the old name split fails the balance and unknown-file tests (2 red); dropping one file per shard fails all three exactly-once tests. Both re-run after the review fix.
Converged at iteration 1: no finding above a NIT.

Validation: tools/pre-pr.sh ran on 9861cd25bd (23:49 CST): every file passed but one, test-support.tmpscope-first-9104 (the new test file did not require tmpscope first). Fixed in 3ea572fab7; that guard and both wintime test files re-run, 35 of 35.
