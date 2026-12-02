# winimports-9689: the #8142 test on Windows (kosmos#9689)

The nightly Windows run of the unselected test files (windows-rest.yml) went red on engine/outsideimports-8142.test.js
at main 40d8b114d5: the absolute-import arm and the Windows card arm found nothing.

## Finished means
Both arms write the absolute import as Claude Code reads it on Windows, a test pins that a backslash path is not an
import, and the next nightly Windows run is green on the file (that run closes the card).

## Cause (read, plus Node's win32 path module; not run on Windows)
The test wrote `@${path.join(...)}`, which on Windows is `@C:\Users\...\abs.md`. The import grammar
(engine/startimports.js, copied from Claude Code's one JS bundle, #5774) ends a path at a backslash, so the line names
`C:`, which resolves to the agent's own folder: not a file, nothing left out. Claude Code itself would not load that
line either, so the engine is right and the test was wrong. `C:/Users/.../abs.md` is read as a path:
path.win32.resolve gives the real file.

## Change
Test only: a `slashed` helper for the two absolute imports, and a new test that `@C:\Users\someone\abs.md` imports
nothing, with a forward-slash control that is reported.

Then, from the PR's own Windows shard (run 46864921952, which ran this file): the absolute arm passed, and the card
arm found the import but named it `~/AppData/Local/Temp/...`. status.importsLeftOutOf passes no home, so the card uses
os.homedir(), and a Windows runner's temp folder is inside it. That naming is right; the card arm's expectation now
is built by string prefix (not by the card's own rule), so a file under the home folder is expected as `~/...`.

## Rejected
Teaching startimports to read backslash paths: it would report as left out a line Claude Code never treats as an
import (a false entry on the card).

## Weakest premise
That Claude Code's bundle on Windows uses the same import pattern as on the Mac. It is one bundle, but nobody has
watched `@C:\...` on Windows, nor `@C:/...` load (that half is read from the grammar and path.win32.resolve). If it does load, startimports' grammar is wrong for Windows, and that needs its own card.
