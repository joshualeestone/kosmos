# grokplugins-shared-9933: one copy of the Claude-plugin step for both launchers

**Posture:** production

Addresses kosmos#9933 (round 8's WARNING, filed on the card as comment 7484740008).

## Outcome (what is true when done)
- engine/grokplugins.js exports `namePluginsOff(workdir, homes, managed)` returning `{ lines, read, written }`, plus `NOT_NAMED` and `UNREAD`. The Mac CLI at the bottom of the file and the Windows turn step (engine/win32keyed.js) both call it, so the steps, their order and the log wording have one copy.
- The Mac CLI's behaviour is unchanged: silent and exit 0 when all is well; an unread settings file is a stderr line and exit 0; a list that cannot be written, no work folder, or a missing one is a stderr line and exit 1. One change: an unexpected throw is now a "the list could not be made (<code or message>)" line and exit 1, where it used to be a node stack trace and exit 1 (review 3: the cause is kept). The Windows line gains the cause the same way, including when grokplugins.js will not load (review 4). The CLI sets process.exitCode rather than calling process.exit, so its lines are flushed first. No test throws on purpose: the step has no seam to make claudePlugins or ensureDisabled throw, and adding one only for this was judged not worth it.
- win32keyed.js keeps two literal copies (NOT_NAMED, UNREAD) for lines it says BEFORE grokplugins.js loads (that module is loaded lazily so a load failure never stops a turn). A test pins both equal to grokplugins.js's.

## Tests
- New engine/win32keyed.grokplugins-shared-9933.test.js (7): the shared function's four outcomes; the Mac CLI's exit codes and stderr (spawned with process.execPath); the Mac CLI and the Windows step say the same lines for the same folders (with a control that the case produces a line); the Windows-only lines use grokplugins.js's words.
- Control: with one word of win32keyed.js's UNREAD changed, the new file fails (6 pass, 1 fail).
- Existing: win32keyed.grokplugins-9933 17/17, grokplugins.test 40 pass / 4 skipped (POSIX-only), win32keyed 27/27, grokrest-10222 3/3, signedout-5948 26/26. Policy tests green; once with an 8.3 TEMP.

## Not covered (decided)
- Round 8's NITs 1-4 (said-once memory across turns that did not read settings, a winPath test, case-only duplicate homes, per-process stat limit) are separate and left on the card.
- The live checks on a real Grok on Windows stay parked on Josh's xAI sign-in.
