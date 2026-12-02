# prepr-9657: test:pre-pr chooses the tests that name a changed file (kosmos#9657)

## Finished looks like
- A changed file in ANY folder (ios/, install/, bin/, ...) gets the tests whose text names it by its whole file name
  (8+ characters, with a dot), under the existing limit of 40.
- Over any limit (require() or name), every test left to CI is NAMED in pre-pr's notes, unless it was chosen another
  way (Splinter's condition, 12-01 17:50). Never dropped silently.
- Both 12-01 reds are chosen on the real repository: ios/Kosmos/KosmosApp.swift -> ios.fresh-install-9471.test.js;
  install/kosmos-report-hook.sh -> report-hook-shapeguard-9001.test.js.

## Done
- tools/pre-pr-tests.js: readersOf(); the loop applies it to every changed file; `over` collects limit overflows and
  the notes list them after everything is chosen.
- tools.pre-pr-9486.test.js: five #9657 tests (folders, short names, name limit lists, require limit lists, real repo).
- Perturbed: readersOf returning [] reds 4 tests; dropping the LEFT TO CI note reds 2.
- Measured on #9645's branch: 65 -> 75 files; main.swift (generic) over the limit, listed.

## Weakest premise
A test that builds the path from pieces without the file name is still missed; and a generic name (main.swift)
overflows the limit and goes to CI, listed.
