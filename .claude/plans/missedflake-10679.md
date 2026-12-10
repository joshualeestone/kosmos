# missedflake-10679: kosmos#10679, the report-hook-missed-9539 control flake

## Finished means

- The control cannot read another CLI call's pieces as a time the hook sent, and starts where no mark can exist.
- A check shows each guard can fail.

## Cause, measured

Not the mark carried over (the card's reasoned guess). The stand-in CLI wrote each record in three printfs. The hook's
working report runs in the background while the hook runs `file-notices --hook` itself, and their pieces met in one
log line. Reproduced by widening the gap between the stand-in's writes (sleep 0.3): the control fails 3 of 3 with
`...|prompt|MISSED=|file-notices|--hook|...`, the same shape as CI's `...|prompt|MISSED=|`.

## Change (tests only)

- report-hook-missed-9539: the stand-in builds its record and writes it once; prompt() refuses a line holding two
  records; the control removes the whole throttle folder and asserts no mark before its prompt.
- The same split-write stand-in in five siblings (lost-9422, turnend-7977, stopfailure-8877, toolfail-6071,
  keepcopy-5153) now writes once, with the same record bytes, as filenotices-7989 and away-8548 already did.

## Validation

- 9539 five runs, 7 of 7 each.
- Controls: the old split writes with a 0.3 s gap trip "two CLI calls wrote into one log line"; the new single write
  with a 0.3 s delay passes; a mark left before the control trips "the control starts with a mark in place".
- All 13 report-hook-* files and the tree guards: 419 of 419.

#### Iteration 1

Fresh reviewer (sonnet). No blockers, no SHOULD-FIX. Converged.

- [NIT] One printf is one write only for short records (the reviewer measured tears from about 1500 to 3000 bytes up).
  FIXED: the comment says so. These records are a few words; the hook cuts stdin bodies to 300 and 200 characters.
- [NIT] The 9539 stand-in's loop logged `MISSED=|` for a zero-argument call where the old code logged `MISSED=||`.
  FIXED: it uses `$(printf "%s|" "$@")` like the siblings, so the bytes match the old ones in every case.
- [NIT] A late background call from the test before could add a line after the log is cleared. Kept: it is a separate
  line, and prompt() picks the report|working line.
- engine/defaults.test.js's stub writes in pieces but runs sequentially under spawnSync: left alone.
- Checked and fine (reviewer): no sibling asserts on a log shape the change alters (they filter by record prefix,
  and STDIN= parsing is unchanged); a trailing-newline argument keeps its newline because the `|` after it stops
  $(...) from stripping it; the one-record assertion cannot fire falsely, since MISSED= comes only from the stub's own
  prefix; the control's start check is right (the hook recreates the folder); awayretry-9605 already logs in one
  printf and allowed-5495 writes through a .tmp and mv.

Validation after the fixes: 9539 three runs, 7 of 7 each.
