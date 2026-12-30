# shippedcredswin-11988: the shipped-credentials sweep test on Windows

Card: kosmos#11988 (nightly windows-rest red on main at dd8f265578, run 52727767865).

## Cause
`engine/shippedcreds-11964.test.js`, test "every file the build copies from the repo is swept": the shipped
file list is made with `path.relative(ROOT, f)`, which on Windows gives `bin\agent-supervisor.sh`. The build's
cp sources and the `covered` check use forward slashes, so every source read as missing (the log's `actual`
list: web, bin/..., install/...). A test bug, not a Windows product bug: the build script itself runs on a Mac.

## Fix
Turn each relative path into forward-slash form (`split(path.sep).join('/')`) before comparing. One line.

## Checked
- macOS: the file's 3 tests pass (path.sep is `/`, so the change is a no-op there).
- Windows: proven by the next windows-rest run (nightly, or a dispatch on this branch if it allows one).
- The other two tests in the file passed on Windows already (one failure in the log).

## Weakest premise
That no other test in the file fails on Windows once this one passes. The log shows exactly one failing test
in it, on both tries.
