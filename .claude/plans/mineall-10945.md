# mineall-10945: `kosmos task list --mine --all` reads as `--mine`

Card: kosmos#10945, split from the 12-12 evening feedback umbrella #10942 (item 4). Owner: April.

## Change
- `install/kosmos` and `tools/windows/kosmos-cli.js`: `--mine --all ...` is taken out as `--all --mine ...` already
  is (#7992), with its own form name for refusals. Before, `--mine` was taken out and `--all` then read as the filter
  after it, so the refusal was "After --mine: nothing ...".
- `cli.task-list-mine-7992.test.js`: `--mine --all` lists the same rows as `--mine` on both CLIs;
  `--mine --all --built` equals `--mine --built`; `--mine --all --all` is still refused.

## Rejected
- Accepting `--all` anywhere after `--mine` (`--mine --built --all`): a word order nobody reported, and the existing
  rule is that what follows is read as --all's words.
- Changing how PowerShell shows a native command's error output (the report's "shell error record"): not ours.

## Weakest premise
The report's exact words are paraphrased in #10942; it is read here as `--mine --all`, the order the measured refusal
matches on this Mac's installed CLI.

## Checks
- cli.task-list-mine-7992.test.js: 13 of 13.
- Mutant: with main's two CLIs, the Windows and the Mac test both fail (2 of 13).
