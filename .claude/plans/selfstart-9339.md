# selfstart-9339: a stopped agent is promised a self-start only when Kosmos saw its job

Card: kosmos#9339.

## Finished looks like
On /api/status, a stopped agent with no session gets "it starts itself when this computer is on..." only when
create.jobPresence says 'yes'. When it says 'unknown' (an unreadable launch file, a Task Scheduler query that failed),
the sentence says Kosmos could not tell whether it is set to start itself, and still says where to look. 'no' is
unchanged (the bare diagnosis). Pinned by server.selfstart-unknown-9339 for a job that is not switched off; a job
that is unknown and switched off still gets the switched-off sentence first, as before (not pinned).

## Change
server.js, the offline `because`: the #671 branch now tests `create.jobPresence(k.name) === 'yes'` instead of
`!create.jobMissing(k.name)` (jobMissing is true only for a proven 'no', so 'unknown' took the promise), and a new branch
gives 'unknown' its own sentence. The switched-off branch above it is left alone: it needs a measured switch-off, which
is its own fact.

## Measured
- server.selfstart-unknown-9339 (new): the board child's create.jobPresence and create.jobMissing answer, in agreement,
  each of 'unknown', 'yes', 'no'.
  Against main's server.js only the 'unknown' arm goes red (the defect: it is promised a self-start); 'yes' and 'no'
  pass there and with the fix, so they hold the sentence's other two states steady.
- server.offline-nextmove, server.socket-split, engine/linux-parity-5445, engine/machine.linux-8384 (the other tests of
  this sentence), engine/windows-tests-1777, fixture-discipline, engine.reachable: 186 pass.

## Rejected
- Calling jobPresence once and reusing it: the call sits inside a nested ternary in an object literal. Kept as two
  calls to leave the ladder's shape as it was. The second runs only when the first was not 'yes'. On Windows
  (engine/win32job.js presence) a known answer is remembered for two seconds and an 'unknown' is asked again, so this
  is one more Task Scheduler query for an 'unknown' row, beside the several the same row already makes.
- Widening to engine/remove.js: its restart refusal states the self-start sentence for any dead agent, with no job check
  at all. Related, a different path, and a decision about that refusal's copy; noted on the card, not changed here.

## Weakest premise
That 'unknown' is rare enough that a new sentence is better than the old promise. If a platform answers 'unknown' for
most agents in practice, this sentence would appear widely; nothing measured here says how often it occurs.
