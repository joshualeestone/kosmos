# sigloss-10731: a part-way signal the check loses is sent once more, and said

kosmos#10731. Moved to Ice Cream Kitty from Angel by Splinter, 2026-12-16 20:12 CST.

## What was found

`tools/test-staging-agent-online-check.sh` starts the check, waits for its first agent, sends TERM, HUP or PIPE, and
expects exit 2 with the agent removed. Twice on CI (PIPE 12-10, HUP 12-14) the signal had no effect: kill returned 0,
nothing was pending afterwards, the trap never ran, and the check ran its full window.

Reproduced on hosted ubuntu-24.04 with a throwaway tag workflow (runs 49957433705 and 49960968307, 2000 trials an arm,
SIGPIPE reset to default first because the runner starts steps with it ignored):

| loop the signal lands in | bash 5.2.21 | bash 5.3.0 |
|---|---|---|
| builtins only (control) | 0 lost (HUP, PIPE) | |
| `sleep 0.1` | 0 lost | |
| tight `v="$(/bin/true)"` | HUP 12 lost + 8 died rc 1; PIPE 9 lost + 12 died rc 1 | 0 |
| `$(...)` then `sleep 0.1` | 0 lost | 0 lost |

"Died rc 1" is the trap's own text failing to parse (`unexpected EOF while looking for matching ')'`): the trap ran
while bash was inside the command substitution. The check polls through command substitutions every second.

## The call

Change the test, not the check. `sigsend` sends the signal; if 4 s later the check is still running, still catches that
signal, and the fake board has recorded no removal since the send (removing its agents is the first thing cleanup
does, so a check whose trap ran and is only slow is left alone), it sends it again, at most twice more, and the passing
case prints a note naming each reading. Whether cleanup's `trap ''` clears the caught bit was not measured; nothing
relies on it. The case passes only on exit 2 with its agent removed, so a broken trap
still fails. Without /proc (the Mac) nothing can tell, so nothing is resent there.

A control case runs a copy of the check whose trap swallows the first signal: it must exit 2, agent removed, with the
resend seen, inside 30 s of the signal (the check's own window is 60 s, so the pass cannot come from its timeout).
Linux only; it says SKIP elsewhere.

## Rejected

- Rewriting the check's poll to avoid `$(...)`: dozens of substitutions, and api_get, for a bash bug; a person who
  presses Ctrl-C again is not stuck.
- Requiring bash 5.3 on CI: ubuntu-latest ships 5.2, and the cut runs the same test.
- Resending unconditionally after a delay: a check slow to finish its cleanup would get a second signal and a false note.

## Not covered

The "died rc 1" outcome (the trap fails to parse) ends the check with no cleanup. The test reads that as a failure
(rc 1, agent left), which is honest; a resend cannot help a process that has exited. Its rate in the check is of the
same order as the loss, below one in many hundred signals.

## Weakest premise

That the two CI reds are this race. They match it on every reading we have (kill rc 0, nothing pending, no child at the
kill, trap never ran), and 5.3 removes it in the same loop.

## Checks

- Mac: the whole test, 179 PASS, 0 FAIL; the control SKIPs (no /proc).
- Linux: the test as is (control passes, with the note) and a copy with the second send removed (control fails), on a
  hosted ubuntu-24.04 runner.
