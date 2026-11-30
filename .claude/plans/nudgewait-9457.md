# #9457: the nudge tests' limit is the server's deadline, not 2 s over its wait

Card: https://github.com/joshualeestone/kosmos/issues/9457. TEST-ONLY, server.community-nudge-5211.test.js.

- The server waits 8 s for a nudge by design (8,016 to 8,040 ms alone here) and the two "never answers" tests allowed 10 s;
  main's CI took 13,063 ms at load 6.84 on 10 cores. The fake nudge takes 60 s, so that answer did not wait for it.
- Both are held to 26 s, the server's own deadline (the test's title names the CLIs' 30 s). The 8 s, the 26 s and the line
  that bounds the wait are pinned from source, so the wider limit does not let the wait grow unseen.
- Not known: what took the extra 5 s on that run. Rejected: a load-scaled limit (the contract is the CLIs' clock).

## Review round 1 (01:13 CST 11-30): 0 BLOCKER, 0 MAJOR (converged)
MINOR fixed: the timer line is pinned too (a 20 s literal there passed). NITs: both tests assert the nudge was asked for; wording.
