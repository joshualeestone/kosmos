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
