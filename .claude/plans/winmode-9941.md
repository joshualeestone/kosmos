# winmode-9941: a test that asserted a Unix file mode failed on every Windows developer machine

**Posture:** production

## Finished looks like
1. The suite is green on a Windows developer machine: `engine/musefront.failing-9817.test.js` passes there.
2. That test runs in Windows CI.

## The test
`engine/musefront.failing-9817.test.js`, "kosmos#9817: the refusal is kept for its session only, read back bounded, and forgotten", asserted `mode & 0o777 === 0o600` on the kept refusal file. Windows has no Unix mode bits (Node reports 0o666 there), so it failed every time (measured on the Windows box: actual 438, expected 384). Windows CI never ran the file.

## Change (decided)
- The mode is asserted where it exists (`process.platform !== 'win32'`); every other arm of the test runs on Windows unchanged.
- Selected by its own text: since #9286 a file whose text speaks about Windows is selected by that text, and this change's `win32` check is such a signal. Measured with the selector's own selectFiles: this branch's text is selected, origin/main's is not.
Rejected: skipping the whole test on Windows (it would drop the record, read-back and link arms that do run there). An ALSO line was first rejected as redundant, then taken in review round 1 (below) so the file stays selected if its Windows text is ever removed.
Weakest part: the junction arms are measured only on this box, which has Developer Mode on; no Windows machine without it was available.

## Tests
On the Windows box (no-schtasks preload): the file 19/19 (on origin/main: 18 pass, 1 fail); engine/windows-tests-1777, engine.reachable, separator guard, coupling audit, fixture-discipline, no-name-refs: all green, 94/94 together.

## Review round 1 (blind)
- WARNING (fixed): the file's two link arms used a plain folder symlink, which on Windows needs admin rights or Developer Mode (this box has Developer Mode on, which is why they passed here). They now use a junction on Windows (the repo's convention), which needs neither; measured here that Node's lstat reads a junction as a link, and the test's "never written through a link" arms pass with it. Unmeasured: a Windows machine without Developer Mode (none here).
- NIT (taken): the file is now also named in tools/windows-tests.js ALSO, so it stays selected even if a later edit removes its Windows text (the time-table guard only catches a drop after the next rebuild).
Tests after the fix: the file 19/19, policy tests green, 94/94 together.
