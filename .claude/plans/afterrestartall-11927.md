# afterrestartall-11927: kosmos after-restart reads its own agents' Windows switches in one answer

On a real Windows restart (12-28), `kosmos after-restart` said "Kosmos has not read yet whether each is switched on" and exited 4, run after run. The machine's Kosmos folder held about 125 agent tasks, about 114 of them switched-off leftovers. `win32job.switchedOffNames` reads at most 4 task definitions per call (each is a blocking schtasks spawn on the board's 5-second poll), in folder order. So about 30 calls passed before it reached the live agents. Measured by the reporter: names match, the XML parses, and the switch reads enabled.

## What this changes
- engine/win32job.js: `switchedOffNames(opts)`. With `opts.all`, the tasks named in `opts.names` (every task when no names are given) are read in this call, outside the cap. Such a switch that could not be read is asked again at once, not a minute later. The rest keep the cap of 4.
- engine/create.js: `disabledJobsResult(runner, platform, opts)` passes `opts.all` and `opts.names` on win32 only. The Mac and Linux arms read whole already.
- engine/afterrestart.js: passes `{ all: true, names: <agents with a job> }`.

## Decided
- Only after-restart's own agents, not the whole folder. On the reported machine a whole-folder read is about 125 blocking schtasks calls inside the route's 45 s limit, while the named read is one per live agent plus the usual 4.
- The poll is unchanged: it still reads 4 per call and remembers what it read.
- Rejected: raising SWITCH_READS_PER_CALL. That would make every 5-second poll slower for everyone, and it still would not answer in one call for a large folder.

## Tests
- engine/create.win32-switchedoff-8417.test.js: an all-read takes every switch, with the poll's 4 as the CONTROL; an all-read asks again at once for an unread switch, which stays named while it fails; 20 old tasks before 3 live ones, where the poll leaves the live ones unread (CONTROL) and the named all-read reads exactly those 3 (an all-read makes no capped reads, from review round 2).
- engine/afterrestart-11825.test.js: the caller asks with all: true and only the agents that have a job.
- A mutant (the uncapped branch off) fails 3 tests.

## Not done
- A walk on the reporter's machine after release. The leftover tasks are kept there as the repro.
