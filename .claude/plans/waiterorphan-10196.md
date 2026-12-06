# kosmos#10196: a queue waiter must not outlive its cancelled CI job and take the machine

## Finished looks like
- A relay CI step that queues through `queued-heavy.sh` is cancelled while it waits. Its waiter leaves the queue
  within one poll, runs nothing, and takes no claim. The next cut claims the machine.
- Someone who types a label to `--withdraw` that misses by a word is shown the labels that are live.
- Nothing changes for an agent's own waiter whose starter goes away on purpose.

## What happened (the card), and one correction to it
A relay CI job on Mortals was cancelled at 60 minutes while its waiter queued behind a cut. The runner stopped the
step's shell; the waiter lived on under pid 1, took the claim when the cut ended, and blocked the next cut.
The card says the run had no label file. Read on Mortals afterwards: `qh-label.74608` exists, label
"relay CI 47605585562: deploy shell tests", state `bg`. `--withdraw` matches a label exactly, and the claim line
quoted on the card stops at "deploy shell". So the likelier fault is a near-miss label with no hint, not a lost file.

## The change (tools/queued-heavy.sh), as it stands after eight review rounds
1. Caller watch. The script notes its parent (pid and start time) at its very top. When the watch is on, six looks
   ask whether that parent is gone: on every poll of the library's wait (riding the wait's sleep, which runs in the
   script's own shell), before each of the three sleeps the script takes on its own (a capped wait that gave up
   early, a pass past the cap behind a cut, a side-lane run that lost its take), before the take's lock, and once
   more after the wait loop. An orphan prints one line and leaves by a plain `exit 129`; the EXIT trap removes its
   label, its queue place, a take lock and a claim just won, and a beside slot is released by hand.
   - ON when `GITHUB_ACTIONS=true`, or `QUEUED_HEAVY_NEEDS_CALLER=1`. OFF otherwise and with `=0`.
   - "Gone" is proven by any one of four: the pid answers "No such process"; it is a zombie; its start time is no
     longer the one noted; this process now has another parent. A read that fails says nothing and the run waits
     on. A parent of pid 1 is not watched.
2. `--withdraw` with no match lists every run proven live there (pid, state, the label in quotes), or says none
   could be confirmed.

## Decisions
- Not on for everyone. Agents start waiters whose starter is meant to go (a detached validation, a tool call that
  returns). Rejected: watching the caller always, which would drop those runs' places silently.
- Only the wait. Once the command runs, stopping it is the caller's or `--withdraw`'s job, as before. The short
  stretch between the last look and the command's start is not watched either.
- Not "a run with no label never claims" (the card's second proposal). The label was there; and refusing a run that
  could not write a label would strand an honest run for a fault not shown to have happened.
- A plain exit from the script's own shell. Rejected, in order: an `exit` from the wait's check (round 0: the library
  runs the check in a command substitution, so only the subshell ended; the test showed the waiter living on), and
  a TERM to itself (round 1: defeated by a TERM the starter had ignored).
- With the watch off nothing a command can see changes. The script does one more process read at its start.

## After review round 1
- `_qh_clear` passes the orphan's "not clear" on, so a free box is never read as its own where the TERM does nothing.
- The withdraw's list shows only a run proven to be a queued-heavy with the label's start time, without control characters.
- A zombie caller, and a pid this user may not signal whose start time changed, read as gone.
- The kept descriptor is 99, not 9. `QH_IN_TAKE` is unset at the start.
- Tests: a box freed as the caller dies; the take's look and the look after the wait, each alone (test seam
  `QH_TEST_CALLER_BLIND`); a reused caller pid (test seam `QH_TEST_CALLER_START`). `test-prepush-wait-6756.sh` stands
  in the new function it lifts `_qh_clear` without.

## After review round 2 (this replaces how the orphan leaves, above)
- The orphan leaves by a plain `exit 129` from the script's own shell. The per-poll look rides the wait's SLEEP
  (`KOSMOS_WAIT_SLEEP`, which the library runs in the calling shell), not its check (run in a command substitution).
  No signal to itself, no kept descriptor, no change to `_qh_clear`. The wrapped sleep is unset before the
  command starts. Rejected: the self-TERM of round 1, which a TERM ignored by the starter defeats.
- It watches the direct parent only; said in the script. The relay's `deploy/ci-queued.sh` execs the script from the
  step's shell, the case this is for. A CI step that starts it through a wrapper that ends at once must set
  `QUEUED_HEAVY_NEEDS_CALLER=0`.
- `QH_TEST_CALLER_BLIND` is a list of looks (poll, take, after); any other value blinds nothing. The take arm blinds
  the other two looks, so it fails if the take's look is gone. New arm: an orphan that ignores TERM.

## After review round 3
- The card's own run was capped (900 s) behind a cut. Past the cap the script waits in its own loop, which the
  per-poll look never reached: the orphan could not take or run, but kept its place for the rest of the cut. The
  look now runs on every pass there, before the capped wait's own sleep, and before the side lane's sleep. Tested.
- The caller is noted at the very top of the script (pid and start time), before the lock wait and the checkout.
  "Gone" also means: this process now has another parent than the one noted.
- The withdraw list prints a label whole, less C0 control characters and DEL only.
- The new knobs and the note are unset before the command starts.

## After review round 4
- Each look has its own name in the test seam (poll, cap, cut, side, take, after). The cut arm blinds poll and cap; a
  new arm shows the capped wait's own sleep alone.
- An orphan leaving releases a beside slot it took. The inherited-turn path unsets the new knobs too.
- Left, said here: the side lane's look (`side`) has no arm of its own. It is reached only after a lost take in the
  side lane; the take's look and the last look stand behind it, and both are tested alone.
- Follow-up for the relay (frozen tonight): `deploy/ci-queued.sh` can set `QUEUED_HEAVY_NEEDS_CALLER=1` itself, so
  the watch there does not rest on `GITHUB_ACTIONS` reaching the step.

## After review round 5
- Each of the four proofs of a gone caller is tested alone (test seam `QH_TEST_GONE_BLIND`), with a control where
  all four are blind and the waiter stays.
- The wrapped sleep never wraps itself. Round 1's note about `test-prepush-wait-6756.sh` no longer applies: round 2
  took the look out of `_qh_clear`, and this branch does not touch that file.

## After review round 6
- The wrapped sleep is not exported, and is named in both unset lists.
- Limits, said in the script: with a library older than `KOSMOS_WAIT_SLEEP` the orphan keeps its place until the box
  frees (the take's look ends it); a run handed to a Linux subreaper before it started is never judged gone.
- Test fixes: the zombie arm never kills with an empty pid; the reused arm no longer waits 30 s for a place the
  waiter has already left.

## After review round 7
- One more sleep of the script's own gets the look (past the cap, no cut, a beside slot that cannot be made).
- The withdraw list quotes each label, and its empty answer says "could be confirmed".
- Test cleanup signals a pid only while its command line is still this test's.
- Left: no arm for the withdraw list's filters (a reused pid left out, control characters removed), and none for
  the side lane's look.

## After review round 8 (the last; the whole branch, nothing treated as settled)
- No path found that lets an orphan claim, run, or keep a place, label, lock or slot; none that drops an honest
  waiter. Two warnings, both fixed with no change to the script's logic: this plan's top sections still described
  round 1's design (rewritten above), and the "box just freed" arm could be ended by an ordinary poll (it now blinds
  the poll's look, so only the take's or the last look can be what stops it).
- Left: a label holding a double quote reads ambiguously in the withdraw list.

## Reaching the machines
The copy agents and relay CI run is `~/.cache/claude-handoffs/queued-heavy.sh` on each Mac, installed by hand
(write beside, then mv; never edit in place). Mortals' copy (Nov 27) is already older than main's. This change does
nothing there until it is installed, which is Baron's step on Mortals.

## Known, and left
- Whether GitHub's runner exports `GITHUB_ACTIONS=true` to the step on Mortals' self-hosted runner: it is a default
  variable for every step, but I have not read it from a run there.
- Why the orphan's label file outlived the TERM that ended it.
- (Closed in round 3: a caller pid reused within the same start second is caught by the new-parent proof.)
