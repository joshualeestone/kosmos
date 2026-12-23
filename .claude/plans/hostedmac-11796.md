# hostedmac-11796: two macOS suite tests honest on a GitHub-hosted Mac

Card: kosmos#11796 (Baron's ask, 2026-12-23).

## Problem
With KOSMOS_CI_RUNNER off, `suite (node macOS)` runs on a GitHub-hosted Mac and fails 2 of 3002 on every PR:
machinecost-7978 "REAL: ... parentless shell by its folder" (askEnv(shell) is not hidden there) and
macrestart-8988 "#8988 MODE" (its CONTROL arm reads no error there). Seen on #11790 and #11782.

## Change
- Skip each of the two when `RUNNER_ENVIRONMENT=github-hosted`, with the reason in the skip text.
- #8988 RACE skips on the same condition: it has no control and reads only an absence with the instrument MODE's CONTROL shows is blind there (review round 1).
- Unset (our own computers) and `self-hosted` (the fleet runners) still run them; the same key as tools/queued-heavy.sh (#10262).

## Rejected
- Skipping only the askEnv(shell) assertion in machinecost-7978 (review 2): the checks before it passed on the hosted Mac,
  but the control after it never ran there, and this PR's CI runs on self-hosted Macs, so a narrower gate would ship
  untested on the machine it is for. The whole-test skip is known to be clean there; its cost is written in the comment.
- Measuring the hosted Mac's behaviour and asserting it: no hosted Mac to measure on from here, and asserting an unmeasured
  value would be a guess wearing a test's clothes.
- Skipping when CI is set: would also skip the self-hosted runners, the machines these tests are about.

## Proof
Three arms on this computer (unset / github-hosted / self-hosted): 3 pass / 3 skipped with reasons / 3 pass.
