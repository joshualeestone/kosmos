# proofstep-11431: the proof test names the step that failed (kosmos#11431)

## Finished looks like
When `cli.proof-visible-6358.test.js` "the proof really reads the rule" goes red, its message names the step that stopped the proof, not only "96 !== 7".

## Change
Test only. After sourcing `install/kosmos`, the test replaces `_kosmos_proof_fail` (the one function every failed step reports through) with one that prints the same code and reason on stdout and returns the same code. The code stays the last line, so both existing assertions are unchanged; their messages now carry the reason. One new assertion checks the reason for the expected arm ("curl could not connect", code 7). If the function is renamed, the script prints a re-anchor message and 70, so the test goes red instead of losing the reason.

Rejected: setting `KOSMOS_PROOF_DEBUG=1`. It prints to /dev/tty when the process has one, so on a developer's Mac the reason would go to the terminal, not into the failure message.

## Checks
- The file on the Mac: 9/9, five times.
- Control: a stand-in node that fails `--key` makes the test red with "the proof stopped (96): the key id step failed". A first control aimed at `$1` passed, because the CLI passes the module path first; fixed to `$2`.

## Weakest part
Replacing a CLI function in a test: if `_kosmos_proof_fail` ever does more than report and return, the override hides that. Today it only prints under debug and returns its first argument.
