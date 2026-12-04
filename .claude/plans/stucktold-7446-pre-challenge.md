---
pre_challenge: true
method: challenge-loop
branch: stucktold-7446
diff_hash: 924186a287a200661d217158c3494027ca1599c97fc4b9437ddeb407f6f74ff9
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T23:12:50Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#7446. Five blind rounds, each over the whole branch against origin/main. Rounds 1, 3 and 4 each found a real gap; each is fixed with a test. Round 5 compared tell counts against main on several state sequences and found no defect: converged.

The branch: an on-disk told record (stuck-told/) bridges a board restart. A stuck-terminal push is skipped only when an EARLIER board process told this agent about this same terminal state, under 24 h ago, and the agent is still in it. Inside one board process nothing changes from main: the in-memory told set decides. A refused push leaves no record, so the next board tries again.

Measured cause (card comment 7426386507): every burst on 40aa54e6 was stuck-terminal pushes re-sent at each board start under a new event id, which the coordinator's (mac_id, event_id) dedup cannot catch: 278 pushes for 48 agent-computer pairs on 7 computers.

Validation: pre-PR selection on the final head 08a9e8a4db (code identical to adda113d17 plus the plan file), 556 tests, 555 pass, 0 fail, 1 skipped, EXIT=0 (log scratch-9884/prepr-7446-adda113d17.log, 17:07 CST). The first run (5aafe57277) failed only on no-name-refs-3071 (fixture names), fixed in 14a203ac2a.

#### Iteration 1: a new episode hidden during a long downtime. Fixed: the record is used only when its state is the same and toldAt is before this board's boot; test added.
#### Iteration 2: no new defect.
#### Iteration 3: the record quieted a second episode inside one process. Fixed: inside a process the in-memory set alone decides; test added.
#### Iteration 4: a carried-over record quieted a second episode after a restart. Fixed: a carried-over record is retired once this board sees its episode end (adda113d17); test added.
#### Iteration 5: tell counts compared against main on several state sequences; no defect. Every guard has a mutant that turns its test red.

Kept on purpose: after a restart, an 'unknown' read (screen not read) before the fresh anchor crosses the threshold, then rate_limited again, is not told. An unknown read says nothing about recovery, and the 24 h limit bounds it.
