# A flaky test on Linux CI: a file dated before the rule set just before it (#11275)

`server.task-ran-file-10979.test.js` sets a repeat rule, writes a file at once, and expects the file to be dated at or after
the rule. Linux dates files from a clock that ticks every few milliseconds, so the file can be dated first.

- Change: that one test waits 50 ms before it writes the file. The other tests in the file do not ask whether the file was
  made inside the run.
- Rejected: an allowance in `engine/tasks.js`. It would call a file made just before the rule part of the run, and nobody
  makes a file within milliseconds of setting a rule.
- Weakest premise: the cause is read from the code and the one CI log, not reproduced on Linux. A file dated 1 ms before the
  rule gives the same failure on a Mac.
