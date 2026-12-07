---
pre_challenge: true
method: challenge-loop
branch: firstsnap-9998
diff_hash: a855b60ad391eb27128b8586702e9ac480f635acb6a971c20b1fa8198640eaa2
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T22:48:34Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, one blind reviewer at a time (Sonnet, Opus, Sonnet; rounds 2 and 3 on the whole branch).
**Converged:** yes. Round 3 found no BLOCKER and no WARNING. Every finding, from the plan:

#### Iteration 1: Round 1 (Sonnet, blind)
- [WARNING, measured] A listing can come back ok and empty of tasks this account cannot see ("INFO: There are no scheduled
  tasks presently available at your access level"), where the query by name says access denied; jobPresence then said
  `no`, and installJob proceeds on `no`. Fixed: only a YES is taken from the listing; an agent it does not show is asked
  by name, as before. A snapshot's agents all have tasks, so none is asked. Test added; the old shape turns it red.
- [NIT] No test changes a task between two calls (the memo's forget is run() clearing FOLDER_MEMO, unchanged here). Accepted.
- [NIT] The case-blind fake scheduler. Accepted (the code matches exactly on lower-cased names).
- [NIT] warm()'s first read may overlap the boot read: two reads at start at most. Accepted.

#### Iteration 2: Round 2 (Opus, blind, whole branch)
- [BLOCKER, measured] world-guard-lift-1704.test.js: with the memo off (an injected runner), every jobPresence listed
  the folder AND asked by name. Fixed: win32job.listForPresence lists only while the memo is on; the test is green again.
- [WARNING, measured] A failed listing was retried for every agent (22 calls for 11 on a failing box, each up to the
  20 s timeout). Fixed: a failed listing is remembered for the memo window (LIST_FAIL, cleared with the other reads).
- [WARNING, measured] The case-blind test and the other-world test could not fail. Fixed: the first asserts no query by
  name for Ava; the second gives this world's ava and asks world qa, which must be `no`. Both mutants now red.
- [WARNING, measured] The snapshot is not down to one call: switchedOffNames still reads up to 4 task definitions by
  name (its own cap) on a fresh board, so a first snapshot made 5 calls (main: 16). NOT changed here: those reads are
  #8417's bounded catch-up, and Homer's press will say whether they matter. Written on the card as a stated limit.
- [NIT] Nothing tests the sandbox skip. Accepted: a sandbox's YES from its own filtered listing would still be true.
- [NIT] warm() adds up to about 12 background reads on an idle board in the first 2 minutes, one at a time; a loop
  stalled more than about 5 s (the card's unexplained time) can still let a snapshot go cold. Accepted, stated.
Mutants this round: case-sensitive, no world guard, no failure memo, listing with the memo off: each red.

#### Iteration 3: Round 3 (Sonnet, blind, whole branch)
- No BLOCKER, no WARNING. Converged. Checked: no temporal-dead-zone risk for LIST_FAIL (all reads are in function bodies;
  no load-time caller), every memo clear also clears LIST_FAIL, a world switch serves nothing across worlds, and eleven
  related test files elsewhere unchanged (memo off under an injected runner, so listForPresence is null there).
- [NIT] A slow failing listing still costs one slow try per snapshot more than 2 s apart. Accepted: far better than one
  per agent, and the window matches the reads' memo.
- [NIT] If warm()'s first background read fails, the next snapshot serves "could not read" instead of a 15 s
  synchronous retry. That is the cache's existing kick behaviour. Accepted: a page sees the honest state at once.
