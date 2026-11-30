# Plan: regbg (kosmos#9444)

A computer whose PowerShell always starts slower than 8 s never got its registry environment: the read was killed at the 8 s an open waits.

1. The open waits at most 8 s (unchanged); the read runs on to a 60 s cap, one at a time, and fills the cache. Done.
2. Review 1 fixes: an open waits on a read once (a sign-in awaits twice; a hung PowerShell cost every open its wait); a read that never settles is dropped at the cap; test seams bump a generation so an abandoned read writes nothing; a lost race says the read is still running. Done.
3. engine/childenv.bgread-9444.test.js: six arms on every platform through a fake read; mutations measured. Done.
4. Full validation, proof, PR, merge, close #9444.
