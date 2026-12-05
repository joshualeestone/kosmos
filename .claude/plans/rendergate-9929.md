# rendergate-9929: the promote runs the board-renders check itself when no record exists

Addresses #9929. Decided by Splinter 2026-12-05 09:36 CST (Fleet Releases m10206).

## Why
0.8.48's promote (Mortals, 08:39 CST) ran the board-renders gate and it answered "could not confirm": nobody had
run `tools/board-render-auto.sh` for the tarball, though the cut runbook names the step. The gate warned and the
promote went on, so a real browser was never shown to run 0.8.48's board until it was run by hand at 09:36 (PASS).
A step a person has to remember was skipped with everyone paying attention.

## What changes
- `tools/promote-channel.sh`: when the board-renders gate answers 2 (no record), the promote runs
  `board-render-auto.sh --pointer <snapshot>` ONCE on the same staging snapshot, then asks the gate again. The
  contract after that is unchanged: 0 pass, 1 refuse (never forceable), 2 warn and promote. `KOSMOS_PROMOTE_RENDER_AUTO=0`
  skips the run; `KOSMOS_PROMOTE_RENDER_AUTO_CMD` is the test seam.
- Tests: `tools/test-staging-channel-2036.sh` gains five arms (the run happens once on the snapshot and the gate then
  passes; a run that records nothing leaves the warning; a FAIL record from the run refuses; the switch skips it; an
  existing record starts no run). The three other promote tests that stub the gate set `KOSMOS_PROMOTE_RENDER_AUTO=0`,
  so no test can start a real download.

## Not in this change (Splinter's order)
Making "could not confirm" a refusal. That comes after this has merged and one cut has shown the run working on
Mortals. If the run is flaky there, it stays a warning, and the failures are reported.

## Weakest premise
That `board-render-auto.sh` runs on Mortals as it does on this Mac: it needs the pinned Playwright in
`~/work/pw-runtime` (or `KOSMOS_PW_NODE_PATH`) and a free port 16978. If either is missing it records nothing (exit 2)
and the promote warns exactly as today, so it cannot make a promote worse; it only fails to make it better.
