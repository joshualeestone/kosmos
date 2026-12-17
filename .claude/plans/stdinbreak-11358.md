# stdinbreak-11358: the --stdin test expects the kept line break

kosmos#11358 (merged in #11370) keeps a line break inside a task message's words. cli.task-message-stdin-11294.test.js
still asserted the old flattening (`RICH.replace('\n', ' ')`), so main went red on it from that merge (Linux shard 1,
Windows shard 4; found by April).

## Call

Fix the test's expectation, not the code: keeping the break is what #11358 decided, and the code is right on both CLIs
(the Windows arm fails first only because it runs first in the loop). The trailing newline from stdin is still trimmed.

## Checked

- The fixed test: 9 of 9. CONTROL: the old test on the same code fails 1 of 9.
- Every other test file naming taskchat or task message (116 files, 2485 tests): 0 failures.
- A sweep of the tests for any other flattening expectation of a message's words: none.

## Weakest premise

That no browser check or page test outside *.test.js asserts the flattened words. The sweep covered docs/browser-checks
too and found none.
