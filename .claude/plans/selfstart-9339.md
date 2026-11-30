# selfstart-9339: a stopped agent is promised a self-start only when Kosmos saw its job

Card: kosmos#9339.

## Finished looks like
On /api/status, a stopped agent with no session gets "it starts itself when this computer is on..." only when
create.jobPresence says 'yes'. When it says 'unknown' (an unreadable launch file, a Task Scheduler query that failed),
the sentence says Kosmos could not tell whether it is set to start itself, and still says where to look. 'no' is
unchanged (the bare diagnosis). Pinned by server.selfstart-unknown-9339 for a job that is not switched off; a job
that is unknown and switched off still gets the switched-off sentence first, as before (not pinned).

## Change
server.js, the offline row: it reads `create.jobPresence(k.name)` once (`rowJob`), and every job question in the row
reads that answer: `unseen`, the switched-off check, `neverRecorded` and `jobSwitchedOff` use `rowJob !== 'no'` /
`=== 'no'` (exactly what jobMissing meant), and the #671 branch now tests `rowJob === 'yes'` instead of
`!create.jobMissing(k.name)` (jobMissing is true only for a proven 'no', so 'unknown' took the promise), and a new branch
gives 'unknown' its own sentence. The switched-off branch above it is left alone: it needs a measured switch-off, which
is its own fact.

## Measured
- server.selfstart-unknown-9339 (new): the board child's create.jobPresence and create.jobMissing answer, in agreement,
  each of 'unknown', 'yes', 'no'.
  Against main's server.js only the 'unknown' arm goes red (the defect: it is promised a self-start); 'yes' and 'no'
  pass there and with the fix, so they hold the sentence's other two states steady.
- server.offline-nextmove, server.socket-split, engine/linux-parity-5445, engine/machine.linux-8384 (the other tests of
  this sentence), engine/windows-tests-1777, fixture-discipline, engine.reachable: 186 pass. After every row field moved to
  rowJob: all 38 test files that read neverRecorded, jobSwitchedOff, stateConfidence or this sentence, plus the two that
  override create.jobMissing or jobPresence elsewhere: 1249 pass, 1 skipped (a Windows-only arm), 0 fail.

## Rejected
- Widening to engine/remove.js: its restart refusal also states the self-start sentence, but only after jobFor found
  the agent's job (restartSteps refuses earlier, "was not started by Kosmos", without one), so it is not this defect.
  An earlier note here said it had no job check; that was wrong, corrected on the card.

## Weakest premise
That 'unknown' is rare enough that a new sentence is better than the old promise. If a platform answers 'unknown' for
most agents in practice, this sentence would appear widely; nothing measured here says how often it occurs.
