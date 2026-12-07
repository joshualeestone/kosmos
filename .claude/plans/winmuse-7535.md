# winmuse-7535: the #7535 bridge test's control sends a path that is absolute where it runs

Card: kosmos#9689 (the nightly Windows run, Mona Lisa's). The red file is mine: `server.musewriter-7535.test.js`.

## Problem

The test's control arm sends a file change through the real bridge child and expects one keep to reach the board. It sent `/w/p/a.txt`. On Windows the bridge refuses a path that is not absolute there (no drive), so the control sent nothing and the test was red on both tries in windows-rest run 47752166870. The bridge is right; the test's input was wrong for the platform.

## Decision

The control sends a path built from `os.tmpdir()`, which is absolute on every platform the test runs on. One file, the control arm only. The three "sends nothing" arms and every assertion are unchanged.

## Rejected

- Skipping the control on Windows: the "sends nothing" arms would then prove nothing there.
- Loosening the bridge's check: it is the product's rule and it is correct.

## Tests

`node --test server.musewriter-7535.test.js` on macOS: 5 of 5.

## Not measured

Windows itself. No Windows run was made for this branch; the pull request's Windows job is the first.

## Weakest premise

That `os.tmpdir()` on the Windows runner gives a drive path the bridge accepts. Read from the bridge's check (`path.win32.isAbsolute`, and no leading slash or backslash), not run.
