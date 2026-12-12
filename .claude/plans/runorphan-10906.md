# kosmos#10906: a queued-heavy turn whose caller goes while its command runs must not hold the machine

## Finished looks like
- A relay CI run is cancelled on GitHub while its queued-heavy turn's command runs on Mortals. Within one watcher
  poll (5 s) the turn stops its command's process group (with the usual grace), releases the machine claim and its
  label, and says why. The next run takes the machine without anyone ending it by hand.
- Nothing changes for an agent's own run (the watch is off unless GITHUB_ACTIONS=true or QUEUED_HEAVY_NEEDS_CALLER=1).

## What happened (the card, with Liu Kang's measurement)
Run 48937724690 was cancelled at 23:44. Its turn (pid 19994, queued-heavy.sh) had already taken the machine and was
running `deploy/ci-shell-tests.sh`. GitHub's cancel ended the Runner.Worker; queued-heavy.sh, its watcher, renewer and
the command's whole tree lived on under pid 1, holding the turn until Liu Kang withdrew it at 23:51.
kosmos#10196 (#10209) had made a WAITER leave when its caller goes, and decided "only the wait: once the command runs,
stopping it is the caller's or --withdraw's business". This is that remaining phase.

## The change (tools/queued-heavy.sh)
- The main turn's watcher (it already polls every 5 s while the command runs, for this script being killed) also asks
  the #10196 question, `_qh_caller_gone`, when the caller watch is on. A gone caller: it marks a temp file and sends
  ONE TERM to the script. The script is in `wait` with `trap 'exit 143' TERM`, so it exits through `_qh_end`, which
  already stops the command's group (TERM, grace, KILL), releases the claim and removes the label. `_qh_end` says
  why, from the mark. The watcher keeps looping, so a KILL of the script during that grace is still caught.
- The four proofs of "gone" are #10196's own; proof 4 (this script now has another parent) is Liu Kang's pid-1
  signal: no network needed.

## Decisions
- Through the script's own TERM, not a stop done in the watcher: one stop path, the one every other signal takes,
  so the grace, the release and the label removal cannot drift from it.
- Not asking GitHub whether the run is still live (the card's proposal). The local proof needs no network and no
  token on Mortals, and cannot be wrong about which run; the claim names a run, but a cancelled run's job tree is the
  thing holding the box, and it is this script's own caller that went.
- Side turns are not covered: they are capped at SIDE_MIN minutes already, and the relay CI runs in the main lane.
- Exit code stays 143 (the TERM): the caller that would read it is gone.

## Weakest premise
That the relay step execs queued-heavy.sh from the step's own shell, so its parent is the Runner.Worker. True of
deploy/ci-queued.sh today (`exec /bin/bash "$QH" ...`); a wrapper in between would hide the cancel, as #10196 says.

## Tests (tools/test-queued-heavy-4977.sh)
- A main turn on a free box, its command running and the claim held; the starter (own session) KILLED: the command
  and the script end, the line is said, no claim and no label remain.
- CONTROL: the run's look blinded (QH_TEST_CALLER_BLIND=run): the orphaned turn runs on past two polls.
- The watch off (QUEUED_HEAVY_NEEDS_CALLER=0): runs on, as before.
