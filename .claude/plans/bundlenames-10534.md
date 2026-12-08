# bundlenames-10534: the cheap half of the release's bundle check, at merge time and at cut start

Card: kosmos#10534 (from the 0.8.53 cut's abort on 2026-12-08). Asked for by Splinter, 16:10 CST.

## What happened

The 0.8.53 cut ran its suite and page layer for about two hours, built, and was then refused at step 4b:
`missing from the bundle (the tree and the app need it): app/bin/kosmos-kc`. `engine/keychainwall.js` named
`bin/kosmos-kc` and no line of `tools/build-kosmos-bundle.sh` made it. That had been readable from two files
since the pull request that added the engine line merged.

## What this branch does

- `tools/check-bundle-names.sh [tree]`: compares the files the tree and the engine demand
  (`release_bundle_expected_files`, the same function step 4b uses) with what the build script writes, with no
  build. Exit 0 all made, 1 some not (each named), 2 the question could not be asked.
- `tools/bundle-build-writes.js <build script>`: reads the build script as shell commands and prints what it
  writes under `"$STAGE/"`: single files, the web folder, the engine loop, the service key set.
- `tools/release.sh` step 1g-ii: runs the check before anything is bumped or built; any answer but 0 refuses.
- `tools/test-bundle-names-10534.sh`, in `test:shell`, so every pull request runs it (Linux shell shards and the
  macOS shell job).
- `tools/lib/release-freeze.sh`: the require walk's scratch file is made outside the tree, so a cut killed at
  step 1g-ii leaves the checkout clean (asked for by the release script's owner).
- `tools.release-gate.test.js`: the fixtures carry the check, and an arm with its control shows a cut refused at
  step 1g-ii.

## Decisions

- **Read the build script's text, not run its staging half.** The card offered both. Running the staging part
  would mean restructuring a 1,300 line release script so its copy lines can run without the compile and sign
  steps. Rejected for this card: larger, and a change to the script every release depends on.
- **Read commands, not patterns.** The first version matched patterns over lines. Review round 1 and 2 showed it
  leaked both ways (a `chmod` line counted as making the file; a real copy followed by `2>/dev/null` did not).
  Rounds 3 and 4 showed that reading line by line also leaks (a here-document or a string that spans lines). The
  reader now scans the whole script once.
- **Anything not recognised is not written.** The check then refuses, which is the loud side. A refusal says how
  to see what the reader read, and names the whole-set shape it looked for.
- **The engine loop is matched exactly as it stands.** A filter widened to skip one more file would otherwise
  still read as "copies every engine file".
- **Step 1g-ii reads the release checkout, not the frozen tree.** The frozen tree is made after the bump; step 1
  has already refused a dirty or diverged checkout. One difference is left and stated in the step's comment: a
  file git ignores.

## Weakest premise

That a static read of a shell script stays right as the script changes. The reader knows a short list of shapes;
a new way of writing a file (a loop over names, `install`, `rsync`) reads as not made and turns pull requests
red until the reader is taught it. That is a cost the next person editing the build pays, in exchange for
finding a missing file at merge time. What would change my mind: two false reds on real build edits. Then the
staging half of the build should become runnable on its own and this reader should go.

## What it cannot see

Stated in both headers: whether a command runs; a later command that removes what an earlier one wrote; a file
the build makes wrongly; and files the demanded set leaves out on purpose (the connector and the native app,
checked by checksum at 4b, and `app/bin/kosmos-kc`, demanded only once the build script names it). Step 4b still
judges the real bundle.

## Proof it can fail

- On the commit the failed cut was made from (7100db37d1) the check is red for exactly `app/bin/kosmos-kc`
  (measured by me, by the release script's owner, and by review round 5).
- On main (07918c3fbb and later) it is green: 518 files.
- Release-gate arm: a cut whose engine names a bin file no build makes is refused at step 1g-ii, before the bump;
  its control passes. Mutant: with the step's refusal disabled the arm goes red (mine), and with the step deleted
  two tests fail (the release script's owner).
- The shell test has arms in both directions: lines that name a file without writing it, lines that do write it,
  text that spans lines, and lines after which the next copy must still be read.

## Review

Blind rounds, one reviewer at a time, models alternated (Sonnet, Opus). Findings and fixes are in the commit
messages `review 1` to `review 5`; the proof file has the tally. The release script's owner also reviewed the
head after round 1 and asked for two changes, both made.
