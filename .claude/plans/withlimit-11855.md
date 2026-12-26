# withlimit-11855: with_limit's watcher can outlive a quick command

Card: kosmos#11855.

## Finding

`with_limit` (ios/tools/ui-sample.sh) ran a watcher that trapped TERM around `sleep "$s" & z=$!; wait "$z"`. When the
command answered at once, the main shell's `kill "$w"` could land just before the watcher's `wait` began. /bin/bash 3.2
then ran the trap only once the sleep ended, so `wait "$w"` waited out the whole limit (60 s by default). Measured on
this Mac: 4 of 1500 runs of `with_limit 6 true` took the full 6 s. That is the one-in-many 30 s harness kill the card saw.

## Change

The watcher sleeps one second at a time in a loop and sets no trap: `kill "$w"` ends it at once, and the one-second
sleep it was in ends by itself (its output goes to /dev/null, so it holds no pipe). The countdown reads the limit as base 10, so a value with a leading zero is not taken as octal. Measured: 0 of 3000 runs slow; a
`sleep 30` under a 2 s limit still ends after 2 s with status 143; a command's own status (3) is kept.

## Rejected

- Keeping the trap and adding a `kill -0` check before `wait`: it narrows the window, it does not close it.
- `perl -e 'alarm N; exec @ARGV'`: it runs a program on PATH, never a shell function, so the tests' fake xcrun would be bypassed (the reason with_limit exists).

## Tests

`ios.ui-sample-relaunch-10478.test.js`, new test `#11855`. It lifts with_limit out of the script and checks:
- the function's code (comments left out) sets no trap;
- 400 runs of a quick command under a 5 s limit, none taking 3 s or more;
- a slow command stops at a 2 s limit (after 1 to 4 s by the shell's whole-second clock) with status 128 or more;
- a command's own status is kept;
- a limit written `08` stops a slow command after about 8 s (the countdown reads the limit as base 10).

Against main's script the test fails. The whole file passed 3 times in a row (19 tests each).

Focused sweep: 44 files (every test reading ui-sample, plus meta, guard, lint, audit, shell and 3628 tests).
