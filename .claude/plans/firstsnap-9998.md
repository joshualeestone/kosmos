# firstsnap-9998: the board's first snapshot after an update's swap on Windows

Card #9998 (split from #9979). Agreed with Homer through Splinter 12-05 16:32: PigeonPete builds points 1 and 2 from the code
and the card's measurements; Homer does the real Update press, timed before and after. Point 3 (about 21 s in no command)
stays unexplained on the card.

## Measured (the card, board.log on the Windows box, 0.8.47's press): 46 s held
- 11 synchronous schtasks /Query, one per agent (create.jobPresence -> win32job.presence): 9.1 s (normally 0.25 s).
- one synchronous `claude agents --json` (win32roster's cold path): 15.0 s, its READ_TIMEOUT_MS; the boot read (1.2 s)
  was older than STALE_MS by the first snapshot.

## Decision
1. create.jobPresence on win32, for this Kosmos's own world and an unsandboxed board, answers from win32job.list(): one
   listing of the task folder, the same read and 2 s memo folderRows already keeps for the "switched off" sentence,
   forgotten on every change Kosmos makes. Case-blind, as a query by name is. A listing that cannot be read, another
   world, or a sandboxed board asks by name as before.
2. win32roster's cachedRun.warm(): a background read (the cache's own kick, one at a time) at once and every 10 s for
   the board's first 2 minutes; server.js calls it where it wires the Windows roster. 10 s + READ_TIMEOUT_MS (15 s) is
   under STALE_MS (30 s), pinned by a test, so in that window a snapshot always finds a list it may serve.

## Rejected
- Making presence() itself read the folder: other callers use its `enabled` (display) and its by-name answer for
  another world; only jobPresence's yes/no is needed per agent.
- Serving a list older than STALE_MS instead of reading: it would show an agent that stopped minutes ago.
- A warm loop for the board's whole life: twelve reads in two minutes cover a swap; a page that polls keeps it fresh after.

## Weakest premise
That one whole-folder /Query on a slow, just-swapped machine costs less than eleven by name. Likely (one process start
instead of eleven, and antivirus scans each new process), but only Homer's press can show it.

## Tests
engine/firstsnap-9998.test.js: one listing for eleven agents (no per-agent query), case-blind, the fallback and a failed
look staying unknown, another world by name; a warmed roster never takes the synchronous read with sparse snapshots and
reads as slow as the timeout, with a control without the warm-up, and the cadence pinned. Mutants: no listing, a
case-sensitive match, a warm-up that never repeats, every 20 s, no first read: each turns it red.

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
