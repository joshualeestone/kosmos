# wnguard-10252 (kosmos#10252, ask 2: the guard)

## Measured first
- 0.8.47 to 0.8.50 were each cut with `KOSMOS_CUT_NO_WHATS_NEW=1`, set by a cut wrapper. release.sh said so twice in
  each log (steps 1b-ii and 2b-ii), thousands of lines above the end, and nobody who approved a promote read it.
- On main (2e82b570f5) the opt-out takes no reason, and the cut's last lines say nothing about What's New unless it is a
  prod cut (a long parenthesis about the pool).

## In this branch
- `tools/lib/whats-new-optout.sh`, sourced by release.sh and release-step8-rerun.sh.
- release.sh refuses `KOSMOS_CUT_NO_WHATS_NEW=1` without `KOSMOS_CUT_NO_WHATS_NEW_WHY` (a reason of spaces is none),
  before it marks the cut or claims the machine.
- The last line of a cut (printed by its EXIT trap, after the wall-time lines, only when the cut finished) and of a
  step 8 rerun says whether what shipped shows the window, from the frozen tree's own
  list and check: the plain "What's New: X shows ...", or in capitals "THIS RELEASE SHIPS WITH NO WHAT'S NEW WINDOW"
  with the reason, or in capitals that it is not known when the check could not run. It does not read the switch.
- The reason is printed at step 1b-ii, so a cut that dies later still has it in its log; a rerun points there.
- Every test that runs release.sh with the opt-out gives a reason; docs/releasing.md says the rule.
- `tools/test-whats-new-optout-10252.sh` (50 checks, the EXIT trap run with stand-ins, real whats-new-check.js) and three arms in
  `tools/test-whats-new-early-7349.sh`.

## Rejected
- Removing the opt-out: a hotfix with nothing to announce is real.
- Reading the switch for the last line: a cut with the opt-out and a good list does show the window.
- Making the Windows build ask for a reason too: its opt-out is the same variable, but its build is another tool and
  another card; the Mac cut is where the four went out.

## Weakest premise
That somebody reads the last line. Splinter said on 12-06 he asks for it before every promote go; nothing in a tool
makes the promote refuse without it.

## What would change my mind
A fifth silent release: then the promote itself should refuse a build whose list is not for its version unless the
reason is passed to the promote as well.
