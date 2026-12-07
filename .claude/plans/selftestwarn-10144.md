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
- The branch's app, compiled to scratch: the rows as pinned (eleven since round 2, re-run each round); from inside an `app/Kosmos.app` folder with a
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

## Review round 1 (2026-12-05): 5 WARNING, 1 CONVENTION, 4 NIT
- The build's own run of the sealed bundle printed the warning into /dev/null: FIXED. That run is kept on purpose
  (nothing else proves the sealed executable starts; the mark is an extended attribute the tarball does not carry),
  and its stderr is now required to hold the line. It is the one real run of the warning.
- The path rule (any `/app/Kosmos.app`, capitals): FIXED. Compared without regard to capitals; a row for a copy in any
  app folder (it warns, and the line now says "if this is the installed Kosmos"); the row for other capitals.
  Not changed: a symlinked path stays quiet.
- The plain-file check failed the build on any stderr byte: FIXED, it matches the warning's own first words.
- Self-test flags only: FIXED, any `--kosmos-app-` flag warns; the rule and the line say "self-tests and other checks".
- The node test pinned the function's text: FIXED, it compares the app's row names with the build's table as lists
  and no longer pins the function body.
- CLAUDE.md item below the closing heading: FIXED. "Marks nothing" as settled: FIXED, "measured once".
- "macOS has now marked that copy" as fact: FIXED, the line says macOS marks a copy run this way.

## Not shown
The bundle build itself was not run with this change (it signs and notarizes). Shown instead on this Mac: the
branch's app compiled to scratch, run from inside an `app/Kosmos.app` folder, prints a line that passes the build's
two greps (rc 0); the plain file prints none (grep rc 1). The first cut's build is the first real run of that step.

## Review round 2 (sonnet): 2 WARNING, 3 NIT
- Stderr noise for callers of other flags: tracing it found that the APP ITSELF starts this binary from its own bundle
  with --kosmos-app-axcheck, -scan, -axprompt and -fileaccessprompt (spawnAxHatchUnderTmux). So round 1's "any flag"
  was wrong and is undone: only a self-test flag warns, a row and a test pin that the app's own flags stay quiet.
- This also bears on the mechanism: the app runs its bundle binary from tmux on every install, and installs still
  update. So "any direct run marks the bundle" is too broad; what was measured is a run from an agent's shell.
  Written on the card for kosmos#10082's owner. The rule (never from a shell) stands on the measurement.
- The build's sealed-copy step not run for real: DEFERRED, same as "Not shown".
- The plain-file check's first words are now pinned by the node test: FIXED.

## Review round 3 (opus): 2 WARNING, 4 NIT
- The mechanism stated too broadly in the comment, the rule and the line: FIXED, each now says what was measured
  (a run from a shell) and that the app's own runs do not do it.
- The build's sealed-copy step not run for real: duplicate of round 2, DEFERRED ("Not shown").
- NITs not changed: the wiring test searches only CommandLine.arguments; its exit(0) control is weak; a self-test
  flag written with =value would not warn (none exists). The plan's row count: FIXED.

## Review round 4 (the session default): 4 WARNING, 7 NIT
- The Applications copy pinned as quiet though the installer writes it too (install/setup.sh): FIXED. Any bundle named
  Kosmos.app warns on a self-test flag; away from the install's own copy the line names the plain file by where
  Kosmos keeps it. Rows for the Applications copy, a scratch copy and a bundle of another name.
- The build script's comment stated the mark as settled: FIXED.
- The build's sealed-copy step not run for real: duplicate, DEFERRED ("Not shown").
- No pull request check ties a row's verdict to the function (nothing on a pull request compiles the app): DEFERRED.
  The same holds for every self-test table in this build; the rows were run here on the branch's compiled app each
  round and equal the build's table.
- The rule's heading carries no hedge: DEFERRED, its text says "measured once".
- NITs not changed: the wiring test's reach, hatches passed through a variable, a flag with =value, line length.

## Review round 5 (sonnet): 2 WARNING, 3 NIT
- Nothing pinned that every self-test flag has the shape the warning looks for: FIXED, a test lists every flag the app
  answers and fails on one that is neither named ...selftest nor one of the four the app starts itself.
- The build's sealed-copy step not run for real: duplicate, DEFERRED ("Not shown").
- NITs: duplicates of rounds 3 and 4 (the wiring test pins positions; the rule's heading), and one that reads the
  capitals row as intended.

## Review round 6 (opus): 0 BLOCKER, 0 WARNING, 5 NIT. Converged.
- CLAUDE.md said "by then the copy is marked" as certain, and had two parentheticals back to back: FIXED after the
  round (words only).
- The rest are duplicates of deferred points (no pull request check runs the rows; a flag with =value) or cosmetic.
