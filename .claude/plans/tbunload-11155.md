# tbunload-11155: a throwaway board waits for launchd before calling a job stuck

Addresses #11155.

**Finished looks like:** stopping a throwaway board that has real agents says nothing about stuck jobs when launchd lets them go a moment later, marks the folder as swept, and still reports a job that really does stay loaded.

## The fault
`launchctl bootout` returns before launchd has finished letting go of a job. `tools/lib/throwaway-board.sh` looked once, straight away, so it called every real agent's job "still loaded after bootout" and left the folder unmarked.

## Decisions
- **All bootouts first, then one shared wait** of about 25 seconds (`TB_UNLOAD_S`), looking every half second. Waiting for each job in turn would add up with every agent.
- **Only exit 113 from `launchctl print` means gone.** Any other failure means the look itself failed, so the job is kept as "not known to be gone".
- **A job already waited for is not waited for a second time** in the same stop.
- **One wait per group, not per sweep.** A job found only through a dead folder's own hash gets that folder's own wait. With several such folders and jobs that never unload, the next run starts about 25 seconds later for each. Rare, and it errs on the safe side.
- **Rejected:** a fixed sleep after each bootout. It is too long for the usual case and too short for a slow one.

**Weakest part:** 25 seconds is a judgement. Real stops took 2 to 3 seconds here. A job that takes longer is reported as stuck and left for the next run's sweep, which is the safe side.

## Live runs with real agents (final version, before the rebase onto main)
| Version | Agents | Stops | Wrongly called stuck |
|---|---|---|---|
| without the fix | 1 | 3 | 3 |
| without the fix | 5 | 1 | all 5 jobs |
| final | 1 | 3 | 0 |
| final | 5 | 2 | 0 |

In every stop with the final version no job was left loaded and the folder was marked. The Mac's list of Kosmos jobs was the same before and after.

## Live runs again on main's code (after the rebase, 2026-12-15, head 2b206cdaf5, load about 2)
| Version | Agents | Stops | Wrongly called stuck | Folder marked |
|---|---|---|---|---|
| this branch | 1 | 3 | 0 | 3 of 3 |
| this branch | 5 | 2 | 0 | 2 of 2 |
| main without it | 5 | 1 | all 5 jobs | no |

Each stop took 2 to 3 seconds. The Mac's list of Kosmos jobs was the same before and after.
