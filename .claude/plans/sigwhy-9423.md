# #9423: a pwsh harness run killed at its 60 s limit is tried once more, and says so if it happens twice

Card: https://github.com/joshualeestone/kosmos/issues/9423 (one red on PR #9410's CI, on a file the PR does not touch).

## Measured (this Mac, 11-29 14:2x CST)
- The file alone: 13/13; the failing case takes about 1.3 s.
- Six copies at once: 13/13 in every copy; every case slows about sixfold (the slowest about 10.4 s). So a 60 s kill
  needs a runner far busier than that, or a one-off hang. It is not a wrong answer: the CI red took 60,025 ms, the
  harness was killed at spawnSync's limit, and the message showed only what it had written so far.

## Fix
run(): a harness run killed at the limit (ETIMEDOUT, or no status and a signal) is tried once more; two in a row fail
with "did not answer within 60 s, twice (last N ms)" and what it had written. A run that answers, right or wrong, is
asserted exactly as before. Control: with the limit cut to 50 ms in a scratch copy, every case fails with that new
message.

Rejected: a longer limit alone (a hang would still read as a wrong answer, and every red would cost more time);
retrying a wrong answer (that would hide a real defect).

## Weakest premise
That the CI red was load or a one-off hang, not a pwsh start that sometimes never returns. If one does, the retry turns
one red into a slower red with a truthful message, which is still better than today.

## Review (sonnet, 14:2x CST 11-29): no BLOCKER, 1 MAJOR, 2 MINOR.
- MAJOR a retry reused the killed run's lad folder and harness, and the harness changes node.exe's time or length before its last call, so a retry could start from a changed file and answer wrongly or pass falsely: each attempt now makes its own fresh lad, node.exe and harness.
- M fixed: only ETIMEDOUT is retried (a crash or a signal from elsewhere has no timeout, and the old "status null + signal" clause would have retried it and then mislabelled it); a first kill prints a warning, so a rare real hang stays visible even when the second try answers.
- M noted: the worst case is about 120 s per run(); the file sets no per-test timeout (node's default is none).
- Loop ends here.
- Measured: file 13/13; the 50 ms control fails with the timeout message, after the warning.
