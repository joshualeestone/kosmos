# kosmos#11968: plant ENOTCONN onto tasklist's stdout in a test

## Why
`engine/tasklist.js` ends its verbs quietly when stdout fails because the reader left: EPIPE (#11942), and ENOTCONN on a Mac (#11937, merged with #11948). The ENOTCONN half was proven only by a race: the pipe test failed 1 run in 24 under load before the fix, and 0 in 48 after. A rare race can just not come up, so that run does not show the branch is wired.

## What
One new test file, `engine/tasklist.plantenotconn-11968.test.js`. No product code changes.
- It runs `node engine/tasklist.js compact built p` for real, with a `--require` preload that emits a planted stdout error on the next turn of the loop, after the main block has installed its handler and printed.
- The board answer is `{tasks: [], listState: "built"}`, which the verb accepts: rc 0 and nothing on stderr. So the planted error alone decides the exit. An rc 1 answer would let the EIO control pass on the verb's own exit code.
- ENOTCONN and EPIPE: exit 0 with no stack trace.
- Control: EIO, an unrelated code, must exit non-zero and report the error, so the handler cannot be swallowing every error.
- Every case asserts the `PLANTED <code>` marker, so the planted error really fired. Every case also asserts the verb's success line, so the verb reached its success path.

## Decisions
1. **A real child run, not a stub of the handler.** The handler sits inside `if (require.main === module)` and is not exported. A real run tests the handler that ships. Exporting it only for a test would change the module's surface for no user gain. Rejected: moving the handler into `engine/clipipe.js`, which is a behaviour change with its own review, not a test.
2. **Not a `cli.*` file**, so the #3628 guard does not scan it. It still checks that the exit status is a number before reading it.
3. **Weakest premise:** that `setImmediate` in a preload runs after the main block. It does, because the main block is synchronous. If it ever ran first, the marker would still print, but the success-line and exit-status checks would fail (measured in review 2 by firing it at preload time: Unhandled 'error' event, rc 1).

## Measured
- 3 of 3 pass.
- Perturbations of `tasklist.js`, each restored from the committed file:
  - drop ENOTCONN from the condition: only the ENOTCONN test goes red;
  - swallow every code: only the EIO control goes red.
- A drifted board answer (`listState: open`) turns all 3 red.
- Where it runs: Mac and Linux, through `tools/run-tests.sh`. The Windows runner (`tools/windows-tests.js` selectFiles) picks no tasklist test, so nothing here proves the behaviour on Windows. That is acceptable, because ENOTCONN on a closed reader is the Mac case (review 2).
- The first full validation, on e6c2e12b3d, failed 1 test: the #9104 guard (every suite test file requires `test-support/tmpscope` first). My file did not. Fixed, and the guard, the #3628 guard and this file then passed 11 of 11 run directly.
