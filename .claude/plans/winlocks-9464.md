# winlocks-9464: the feedback and worlds locks wait out Windows' pending delete (kosmos#9464)

**Done means:** on Windows, a feedback report or a Kosmos (world) write that meets the EPERM of a lock still being deleted goes through when the refusal passes within the bound, instead of failing at once with a raw EPERM. The refusal wait is Windows only.

**Why a helper and not filelock.js:** both locks keep rules of their own (feedback: 5 s wait, 30 s stale, throws; worlds: fail fast, 10 s stale, EWORLDLOCK). Delegating would change them. #9427 has the shared lock's own fix in flight, so this does not edit that file. The refusal set and the 500 ms bound are the same as on its branch (winlock-9427, not merged when this was written). Unlike it, a refusal that outlasts the bound is thrown as it is even when a held lock was seen earlier in the wait: a run would have to be 8 times (worlds) or 16 times (feedback) the longest measured, 31 ms.

**Bounds:** feedback 500 ms per unbroken run; worlds 250 ms (it runs on the board's thread and promises not to wait; the longest measured run was 31 ms). Past the bound the original error is thrown, so a folder that really refuses is still named.

**Also fixed, found on the way (worlds.js, every platform):** a lock that could not be stat'd was treated as stale and removed. Between the failed mkdir and the stat its holder may have released it and another board taken it, so this removed a live lock (the #5997 hole, in this copy). Only a lock measured stale is removed now.

**Rejected:** answering busy at once in worlds.js on any EPERM: a folder that really refuses would say "try again in a moment" for ever.

**Measured on the hosted Windows runner** (run 46429971873, 12 processes, 20 s a turn, the two arms alternating, three machines, two turns each):

| lock | arm | refused mkdirs | writes lost to them | other EPERM |
|---|---|---|---|---|
| feedback | main | 37 | 37 | 0 |
| feedback | this branch | 64 | 0 | 0 |
| worlds | main | 157 | 157 | 53 |
| worlds | this branch | 317 | 0 | 0 |

The 53 are EPERMs that were not the lock's mkdir. They fit two writers in the section at once (the removed live lock); that cause is inferred, not traced.

**Weakest premise:** the refusals were measured on the hosted Windows runner (Windows Server, as admin), and only for the shared lock before this branch.
