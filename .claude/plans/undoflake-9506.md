# undoflake-9506: the Gemini undo test counts its own timeout, not every step's (kosmos#9506)

Seen 2026-11-30 on PR #9503 (run 46508134647, the old CI mini, out of memory, #9494): install.uninstall-gemini-8362.test.js
bounds each uninstall step at 1 s and counted "did not finish in 1s" anywhere. The Claude-hooks step also passed its 1 s, so the
count was 2 with nothing wrong.

## Change
One assertion counts "putting back the Gemini settings Kosmos filled in did not finish in 1s", the sentence this test is about.

## Measured here
- The file: 13 pass, 0 fail.
- setup.sh never marking the stop (`_gw_stopped`): this test red.
- The Claude sentence said as well: the new test green, the old test red (the CI failure).

## Weakest premise
The test also asserts the whole uninstall takes under 6 s; on a slow enough Mac that could go red too. Not seen; not changed.
