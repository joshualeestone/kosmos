# claimlock-9553: an agent's claim to start the board holds on Ubuntu 26.04 (kosmos#9553)

**Done means:** `install/kosmos`'s claim lock has one winner under a `mkdir` that answers success for a folder already there; main has
more (seen: 3 of 8).

**Decided:** the lock is a file made by noclobber, as the claim itself already is. An older CLI's lock (a folder) still blocks it,
and an old one of either kind is cleared.

**Rejected:** a file inside the folder, as #9362 (nothing here needs a folder: no pid is kept in it).

**Weakest premise:** that noclobber is exclusive in KOSMOS_HOME (measured on local disks only).

**Also here:** queued-heavy.sh's three locks (its test runs on CI's ubuntu-latest): perl makes the dir where mkdir is uutils'. The locks keep
their shape, so copies still agree.
**Not here:** site-autodeploy and tunnel-handshake-gate are macOS only (stat -f), where mkdir is the system call's own.

**Review 1 (sonnet): two WARNINGs, neither new.** The stale clear is look-then-remove, as it was with rmdir (now said in the comment);
an OLD CLI cannot clear a lock file left by a killed new one (its rmdir), and refuses until a new CLI does: a short mixed window.
Its doubt whether the first test fails without the fix: run against origin/main's install/kosmos, it does (3 of 8 went ahead).

**Review 2 (sonnet, the whole branch): 1 WARNING, 3 NITs.** The beside slot was a third bare mkdir the first grep missed: fixed, and the test refuses any. The
lib's two are #9362's. The perl test skips without perl.
