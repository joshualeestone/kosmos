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
- `sigdiag <pid> <sig>` in the test: just before the kill, whether the check process ignores, blocks or catches the
  signal (Linux /proc SigIgn/SigBlk/SigCgt, decoded for that signal) and what it is running (its children).
- The TERM case and the HUP/PIPE loop keep the check's output in a file (it was /dev/null) and kill's own exit status
  and error. On a failure they print: how long the first agent took, kill's answer, the masks, and the check's last
  8 lines. A pass prints exactly what it did before.

## Weakest premise
That the next failure happens where these lines are read. They print in the shard log only, so whoever reads the
next red shell shard has to bring them to this card.

## Verify
- Signal cases alone: pass as before (TERM, HUP, PIPE).
- Perturbed (kill -0 instead of the signal): all three fail and print the new lines.
- Mask arithmetic: PIPE (13) read correctly from 16-digit masks, set and unset.
- The whole test file passes.
