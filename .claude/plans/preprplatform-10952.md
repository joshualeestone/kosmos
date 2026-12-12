# preprplatform-10952: pre-pr runs the Mac-only test register guard

Card: kosmos#10952, split from the 12-12 evening feedback umbrella #10942 (item 8). Owner: April.

## Change
- `tools/pre-pr-guards.txt`: lists `tools.node-platform-10135.test.js`. It sweeps every test file (a file that
  returns early off a Mac, skips off a Mac, or asks whether it is on a Mac must be in `tools/node-macos-only.txt` or
  named in the guard), so any branch can redden it, and the list's own header says such a test is to be added.

## Rejected
- A new hint printed by pre-pr naming the register: the guard's own failure already says "list these in
  tools/node-macos-only.txt"; running it is what was missing.

## Weakest premise
The report's file was caught by this guard, read from its words ("asks which platform it runs on", "Mac-only test
register"); the other platform list (ALL_SKIP_OK in tools/windows-tests.js) is a Windows-run check, not runnable on a
Mac, so it is not part of this.

## Checks
- tools.node-platform-10135.test.js: 10 of 10, about 2 s on this Mac.
- tools.pre-pr-9486.test.js: 22 of 22.
- `node tools/pre-pr-tests.js` picks it on this branch; with main's guard list (control) it does not.
