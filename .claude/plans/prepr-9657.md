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
- tools.pre-pr-9486.test.js: five #9657 tests at first (eight after review 1, ten after review 3, eleven after review 4, thirteen after review 5) (folders, short names, name limit lists, require limit lists, real repo).
- Perturbed at 42e1171e0f: readersOf returning [] reddened 4 tests; dropping the LEFT TO CI note reddened 2.
- Review 1 (a0f2cff0a6): web/ readers keep the start-nothing rule, one deduplicated LEFT line per file, each test read
  once, a name ending a sentence counts. Perturbed there: no web filter, no cache, the old lookahead: each reddens 1.
- Cost measured (review 2), 2,514 test files: 50 changed files 0.61 s, 200 changed files 0.64 s, heap about 61 MB.
- Review 3 (9e2ca7ad7b): a name another tracked file shares also needs its folder named; rule 5 caps at
  MAX_READERS (120) in all, overflow named; web/ slow check matches rule 4. Perturbed: no folder rule, no total cap:
  each reddens 1. On #9645's branch: 65 -> 76 files, main.swift now chooses its room tests (no overflow).
- Review 4 (1c5b386938): a new file that shares a tracked file's name counts toward the shared-name rule. Perturbed:
  the old count reddens 1.
- Deferred (review 4): the order MAX_READERS is spent in. It follows the changed files in git's path order, which is
  deterministic, and every test over it is named as left to CI; a fair share per file would add rules for a rare case.
- Review 5: the folder must sit next to the file name ('native-app', 'main.swift' or native-app/main.swift), the form
  every repo test uses; tests chosen for a file by name or require() are not charged to MAX_READERS. Perturbed: each
  reddens 1. Two files whose PARENT folders share a name (a/x/main.swift, b/x/main.swift) cannot be told apart.
- Deferred: shortening the LEFT TO CI list. Splinter (12-01 17:50) requires every left test to be named; the lines
  print last, after the other notes.
- Measured on #9645's branch before review 3: 65 -> 75 files, main.swift over the limit and listed (superseded above).

## Weakest premise
A test that builds the path from pieces without the file name is still missed; and a name shared by several files is matched only with its folder name,
so a test that names the file but builds the folder from a variable is missed.
