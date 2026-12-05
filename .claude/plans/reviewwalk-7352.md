# reviewwalk-7352: App Review's password sign-in, walked and timed on a fresh simulator

Card: kosmos#7352 (iPhone App Store submission prep).

## Finished looks like
A repeatable tool, `ios/tools/ui-review-signin.sh`, that walks the App Review account's way in on a fresh
simulator ("Sign in with password", email and password from the secrets map target kosmos-review-door,
the Review Mac's approver letting the phone in, then the Agents list) and prints the seconds from the
Sign in tap to each stage, with PASS or FAIL and a reason.

## Pieces
1. `ios/KosmosUITests/ReviewSignInUITests.swift`: the walk. Skips unless the tool gives it the account
   (TEST_RUNNER_ env, password as a 0600 file path, never the value in the environment).
2. `ios/tools/ui-review-signin.sh`: builds for a new simulator, runs only that test, prints TIMING, deletes
   the simulator (always) and its folder (unless --keep, which says the folder holds the password).
3. The tap's clock time is printed so a board-side record of the allow can be matched to the run.

## Measured
Walked on build 83's code (c16fc92bbe) twice on 12-03 (19:42 and 20:38 CST): PASS, Agents list at 39.8 s and
36.8 s. Those figures describe build 83. The branch was rebased onto main on 12-05 and the review loop changed how
the test stops; the next walk on a new build gives current figures.

## Not in scope
Not run in CI: it needs the live review account and the Review Mac's approver.
