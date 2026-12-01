# besidelock-9362: the beside-runs lock holds on Ubuntu 26.04 (kosmos#9362)

**Done means:** the cause of the lost lines is named by a measurement and closed, with a test that fails without the fix.

**Cause (measured 2026-11-30 on hosted runners):** ubuntu-latest is Ubuntu 26.04, whose `mkdir` is uutils coreutils 0.10.0. 98 of 600 races
of eight mkdirs had more than one winner; GNU's on 24.04 and 22.04, 0 of 600; noclobber, `ln -s` and perl's mkdir, 0 on all
three. Traced in the twenty-writer arm under disk load: several writers held the lock at once, no break taken.

**Decided:** the dir is claimed by a noclobber file in it (`own`). Removed last by a release and a break, so a late claim can
only follow. The break lock already survives two takers (its tokens).

**Rejected:** `ln -s` as the lock (a dir with a pid, judged by its age, is what the break rules and older copies read); perl (a
second tool).

**Weakest premise:** that bash's noclobber create is exclusive wherever this runs (a network folder is not measured).

**Not here:** install/kosmos (the agent claim), queued-heavy.sh (two locks): kosmos#9553.

**Review 1 (opus): nothing above a NIT.** It ran main's lock under the stand-in (96 overlaps in 200) against this one (0). Taken: a dead pid
that is dead, the block's place, the older-copy note. Left: no test of pid-before-own or of own with no pid past 300 s.
