# pipesignal-10731: the signal cases of test-staging-agent-online-check say why when they fail

Card: kosmos#10731. CI run 48657910402: "PIPE part way" exited 1 after its full run (125 s) where it should exit 2;
TERM and HUP, sent the same way the same minute, worked. The re-run passed.

## Finished looks like
The card's second branch: the failure prints enough to explain itself next time.

## What was tried
- Reproduce: 15 runs of the PIPE case alone on this Mac, all exit 2. This Mac has bash 3.2 and no /proc; CI is Linux
  bash 5, and no bash 5 is installed here. Mortals (Linux) needs Splinter and Liu Kang first, so it was not used.
- Read the check: its signal trap is set at line 107, long before the first agent exists, and the only place that
  turns signals off (`trap '' ...`, inside cleanup) runs only from the EXIT and signal traps, never part way. So the
  obvious "cleanup ignored it" explanation does not hold.

## Change (test only)
In tools/test-staging-agent-online-check.sh, for the TERM case and the HUP/PIPE loop:
- `sigdiag`, just BEFORE the kill: whether the check ignores, blocks or catches the signal (Linux /proc
  SigIgn/SigBlk/SigCgt, decoded for that signal; "no /proc here" on a Mac), and its command and children.
- `sigafter`, just AFTER the kill and before the wait: it polls up to 4 s for the check to end (a passing check usually
  needs up to about 1 s, since bash runs the trap only after its current `sleep "$POLL_INT"`, then its cleanup); then
  `sigpend` reads the state (exited, or running with its children and whether the signal is pending:
  SigPnd/ShdPnd). Still running then,
  it reads again 3 s later.
- The check's output goes to a file (it was /dev/null), and kill's own status and error are kept.
- `sigreport`, on a failure only: the card number, how long the first agent took, kill's answer, both readings, and the
  check's last 40 lines. A pass prints exactly what it did before.

Timing, stated because the failure is a race: the reading before the kill adds a few forks between "first agent
exists, 1 s later" and the signal, and the poll after it ends within 0.1 s of the check ending (one still running at 4 s gets the extra 3 s reading). Neither changes a
case's exit code; both shift when the signal lands by milliseconds.

## Weakest premise
That the next failure happens where these lines are read. They print in the shard log only, so whoever reads the
next red shell shard has to bring them to this card.

## Verify
- Signal cases alone: pass as before (TERM, HUP, PIPE).
- Perturbed (kill -0 instead of the signal): all three fail and print the new lines, with both after-readings.
- Mask arithmetic: PIPE (13) read correctly from 16-digit masks, set and unset.
- The whole test file passes.
