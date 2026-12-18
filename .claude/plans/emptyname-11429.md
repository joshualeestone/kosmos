# emptyname-11429: the test helper refuses an empty file name

Card: #11429.

## Problem
`node --test ""` searches the whole disk from `/` and then runs every test file it finds. The guard on agents' commands is
fixed in claude-setup. In this repo, `tools/run-tests.sh ""` passed the empty name on to node beside the suite's files.

## Change
`tools/run-tests.sh` refuses any empty argument, before the queue, the temp root or any test, with or without `--only`.
An empty option value is refused too, only because every empty argument is: nothing here parses options.

## Looked at and left
- `--only` already refused an empty or missing file.
- `tools/prove-it-fails.sh` and `tools/lib/cut-rerun-guard.sh` already refuse an empty or missing name.
- No argument at all still means the whole suite: that is the helper's purpose.

## Weakest part
A new script that calls `node --test "$x"` by itself is not covered here; the guard on agents' commands does not read scripts.
Only an argument that is exactly empty is refused. One made of spaces still reaches node in a full-suite run. Reasoned, not
measured (and not to be tried): node takes it as a file name, not the whole disk. The refusal also comes after the part check and the clean-up of
an old failures report, which touch no test.

## Done when
- `tools.run-tests-only-4929.test.js` passes. Its new test never starts node: it reads the refusal first and puts a
  stand-in `node` on the PATH that only notes a call.
