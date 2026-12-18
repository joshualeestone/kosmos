# proofstep-11431: the proof test names the step that failed (kosmos#11431)

## Finished looks like
When `cli.proof-visible-6358.test.js` "the proof really reads the rule" goes red, its message names the step that stopped the proof, not only "96 !== 7".

## Change
Test only. After sourcing `install/kosmos`, the test copies `_kosmos_proof_fail` (the one function every failed step reports through) to `_kosmos_proof_fail_real`, then wraps it: the wrapper prints the code and reason on stdout and calls the copy, so the code asserted is still the CLI's own return. The code stays the last line, so both existing assertions are unchanged and their messages now carry the reason. One new assertion checks the reason for the expected arm ("curl could not connect", code 7). If the function is renamed, the script prints a re-anchor message and 70. If bash itself dies, what it printed is added to the error.

Rejected: setting `KOSMOS_PROOF_DEBUG=1`. It prints to /dev/tty when the process has one, so on a developer's Mac the reason would go to the terminal, not into the failure message. Also rejected (review round 2): replacing the function outright, which would stop the test checking what the real one returns.

## Checks
- The file on the Mac: 9/9, five times.
- Control: a stand-in node that fails `--key` makes the test red with "the proof stopped (96): the key id step failed". A first try of this control (a temporary stand-in, not in the diff) matched `$1` and passed, because the CLI passes the module path first; the control's stand-in matches `$2`.
- Control: the real function changed to return 0 makes the test red; the function renamed makes it red with "re-anchor this test"; a step that gives no reason is reported with its code instead of crashing.

## Weakest part
The wrapper skips nothing of the real function, but the test now depends on `declare -f` output starting with the function's name, which bash has always printed. The debug branch is not covered here (the test removes KOSMOS_PROOF_DEBUG).
