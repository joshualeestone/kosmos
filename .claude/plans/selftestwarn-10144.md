# selftestwarn-10144: the app says when a self-test ran from the board's own bundle

Card: kosmos#10144. Mechanism: kosmos#10082 (Raiden).

## Finished looks like
- A self-test run from the board's own `app/Kosmos.app` prints one line on stderr: the copy is now marked, the next
  automatic update will be refused until the install line is pasted in Terminal, and the path to use next time.
- Run any other way (the plain file `app/bin/kosmos-app`, the Applications copy, a scratch copy, no self-test flag)
  it prints nothing.
- The rule is in the repo's CLAUDE.md.

## Measured (this Mac, macOS 27.0.1, 0.8.48, scratch copies)
- `bin/kosmos-app --kosmos-app-selftest`: no com.apple.macl on the bundle or the file.
- Control: `Kosmos.app/Contents/MacOS/Kosmos --kosmos-app-selftest`: com.apple.macl on the bundle. Same output.
- The branch's app, compiled to scratch: the eight rows as pinned; from inside an `app/Kosmos.app` folder with a
  self-test flag it prints the line on stderr; the plain file prints nothing on stderr.

## Decisions
- Warn, not refuse: macOS writes the mark as the program starts, before any of its code runs.
- stderr, because the build diffs each self-test's stdout.
- "The board's own copy" is a bundle path ending `/app/Kosmos.app`. Rejected: comparing with the Kosmos home, which
  the app would have to resolve before a self-test may exit.
- Not here: the installer setting a marked bundle aside, its refusal words, the hourly retry (kosmos#10082).

## Weakest premise
That the plain file is never marked: one flag, one run, one macOS version.

## Steps
1. The function, its call, and its rows in native-app/main.swift (done).
2. The rows run and diffed in tools/build-kosmos-bundle.sh (done).
3. native-app.ownbundle-warn-10144.test.js and the CLAUDE.md rule (done).
4. Review loop, validation, pull request.
