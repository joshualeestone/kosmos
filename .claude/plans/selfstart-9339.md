# selfstart-9339: a stopped agent is promised a self-start only when Kosmos saw its job

Card: kosmos#9339.

## Finished looks like
On /api/status, a stopped agent with no session gets "it starts itself when this computer is on..." only when
create.jobPresence says 'yes'. When it says 'unknown' (an unreadable launch file, a Task Scheduler query that failed),
the sentence says Kosmos could not tell whether it is set to start itself, and still says where to look. 'no' is
unchanged (the bare diagnosis). Pinned by server.selfstart-unknown-9339 on every platform.

## Change
server.js, the offline `because`: the #671 branch now tests `create.jobPresence(k.name) === 'yes'` instead of
`!create.jobMissing(k.name)` (jobMissing is true only for a proven 'no', so 'unknown' took the promise), and a new branch
gives 'unknown' its own sentence. The switched-off branch above it is left alone: it needs a measured switch-off, which
is its own fact.

## Measured
- server.selfstart-unknown-9339 (new): the board child's create.jobPresence answers each of 'unknown', 'yes', 'no'.
  Against main's server.js the 'unknown' arm goes red (the defect); with the fix all three pass. The 'yes' arm is also
  red on main, for a reason of the test's own: main never asks create.jobPresence, so the stand-in answer is not read.
- server.offline-nextmove, server.socket-split, engine/linux-parity-5445, engine/machine.linux-8384 (the other tests of
  this sentence), engine/windows-tests-1777, fixture-discipline, engine.reachable: 186 pass.

## Rejected
- Calling jobPresence once and reusing it: the call sits inside a nested ternary in an object literal. Kept as two
  calls to leave the ladder's shape as it was. The second runs only when the first was not 'yes'; on Windows that may
  be a second Task Scheduler query for that row (not measured).
- Widening to engine/remove.js: its restart refusal states the self-start sentence for any dead agent, with no job check
  at all. Related, a different path, and a decision about that refusal's copy; noted on the card, not changed here.

## Weakest premise
That 'unknown' is rare enough that a new sentence is better than the old promise. If a platform answers 'unknown' for
most agents in practice, this sentence would appear widely; nothing measured here says how often it occurs.
