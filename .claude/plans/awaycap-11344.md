# awaycap-11344: the hook's 1 s cap is timed where it acts (kosmos#11344)

## Done when
- A busy Mac that starts the shell slowly does not turn `cli.away-8548.test.js` or `cli.file-notices-7989.test.js` red, and a
  cap that is lost, or a second ask after it, still does.

## Decided
- The stub board times how long the CLI held its request open. That is what the cap controls; starting bash is not in it.
- Both files: the sibling had the same line.
- The port with nothing listening has no board to time it, so the run may be tried three times. A lost cap slows all three.
- Rejected: a higher limit (it only moves the red) and the run's time-scale (it read 1.00x on the run that failed).
- Weakest premise: that three slow starts in a row do not happen on the refused port's test. It has not been seen red.

## Proven, each then put back
- Cap 5 s: both red (5,147 and 5,151 ms held). A second ask: both red. A start slowed by 2.5 s: green, and main's own test red.
