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
