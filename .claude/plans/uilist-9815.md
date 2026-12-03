# uilist-9815: every iPhone UI test class runs on CI or says why not

Card: kosmos#9815 (Baron, from Mona's note on #9762), widened by Splinter's comment 7388192093. Assigned to PigeonPete
by Splinter 2026-12-03 12:40.

## What

- `ios.ui-classes-on-ci-9815.test.js`: the CI classes come from `ui-sample.sh`'s printed lists (plain and `--uikit`),
  the lists `.github/workflows/ios.yml` runs. The test classes come from Swift declarations under `ios/KosmosUITests`
  (subfolders too): every XCTestCase descendant except a shared base named in BASES (DuoPanesCase). Each must be in a
  CI list or on `ios/tools/ui-not-on-ci.txt` with a reason, never both; list lines for missing classes, lines with no
  reason, classes listed twice and CI names with no class all fail. A third test (armProblems) reads the `ui` and
  `uikit` jobs in ios.yml: both halves, the arm's run line, no if:, continue-on-error or exclude: on the job or its run
  step, needs only uibuild, and uibuild has no if:.
- `ios/tools/ui-not-on-ci.txt`: fourteen classes. Five with the reason already written in their file or runner, nine
  never run on CI (seven "not yet sized", BoardCheckTests and TOTPTests "not yet run").
- `ui-sample.sh`: a two-line comment above `classes=` pointing at the rule. `SignInUITests.swift`: TOTPTests's comment
  no longer says it runs in every `xcodebuild test`. No behaviour change.

## Decided

- The CI side is read from the runner's printed lists, not from a name search: a search counted three classes as
  covered that run nowhere (one named only in comments, one only in an ios.yml comment, one only in ui-signin.sh, which
  no workflow calls).
- None of the seven unsized classes joins a CI half here: both halves are near their time limits (#9582, #8453) and none
  of the seven has a CI timing; no simulator may run while Josh is active, so they cannot be timed today.

## Rejected

- Adding all seven to a half now: 25 never-run tests into jobs with almost no headroom, in build week.
- A name search of ios/tools and the workflows as the guard: it passes on a comment.

## Weakest premise

- Treating "never run" as a risk: some of the seven may be quick and green, so this delays their coverage until timed.

## Tests

- The rule is a pure function; the control hands it a made-up class, a class dropped from the CI list, a misspelt CI
  name, a line with no reason, a line for a removed class, a class on both lists and a class listed twice, and checks
  each gives exactly its complaint. Parser controls: CRLF, indented comments, continuation lines.
- Declaration control on a temp folder: a class in a subfolder with attributes, a subclass with its base on the next
  line, a "/*" in a string before a class, a named shared base, a generic class with a module-qualified base, and a
  quoted later declaration that must not take a real class out.
- On the real files: removing BoardHandoffUITests's or TOTPTests's line turns the guard red with its name; commenting
  out the uikit job's run line, or an `if: false` on that job or on its run step, turns the workflow test red; each
  restored, green.
- All seven `ios.*ui*` test files: 34 of 34 pass.

## Review 1 (sonnet): 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 2 NITs
- **W FIXED:** test classes came from file names, so SignInUITests.swift's BoardCheckTests and TOTPTests (in no CI list)
  were unseen. Classes now come from declarations: every XCTestCase descendant no other class inherits from
  (DuoPanesCase,
  a shared base, is left out; its subclasses DuoPanesUITests and DuoFoldUITests count). Both added to the list; removing
  TOTPTests's line turns the guard red.
- **W FIXED:** a CI name with no class behind it (a misspelling in classes=) was not reported; it is now, with a
  control.
- **W FIXED:** nothing here checked that ios.yml runs both arms in both halves; a third test asserts the two shard calls
  and the two matrices together (each job's matrix shape stays with ios.ui-sample-shard-8453 / -9582).
- **C FIXED:** "opt-in" was given as a reason for ProjectInfoUITests, but CI sets TEST_RUNNER_KOSMOS_UI_PLUS; the line
  says so.
- **C, no change:** the pointer comment's place in ui-sample.sh (reviewer: leave as is).
- **NITs FIXED:** an indented comment, CRLF endings and a class listed twice are handled, with a control.
- **NIT, no change:** the dropped-class control uses an arbitrary CI class; any one shows the rule.

## Review 2 (opus): 0 BLOCKERs, 4 WARNINGs, 2 CONVENTIONs, 4 NITs
- **W FIXED:** top folder only; now recursive (the target is a synchronised folder), with a subfolder control.
- **W FIXED:** the declaration pattern missed attributes, access words and a base on the next line; widened, controlled.
- **W FIXED:** the workflow checks could pass on a comment or on the wrong arm; now per job with comments removed, and
  measured red with the real uikit run line commented out.
- **W FIXED:** TOTPTests's "not yet sized" was a weak reason (maths only); it now says not yet run, first candidate, and
  the Swift comment claiming it runs in every xcodebuild test is corrected. BoardCheckTests likewise.
- **NIT FIXED:** the header says named, not exercised. **NIT FIXED:** block comments are dropped before matching.
  **NIT, no change:** a base class from another module is not seen (none today; all bases are XCTestCase or local).
- **NIT FIXED:** NewMessagesUITests's reason notes the UIKit arm may now take it. **NIT FIXED:** plan top refreshed.
- **C FIXED:** the list file wraps at 120. **C FIXED:** the header no longer overstates the scan.

## Review 3 (sonnet, whole branch): 0 BLOCKERs, 4 WARNINGs, 2 CONVENTIONs, 3 NITs
- **W FIXED:** a test class with a subclass dropped out of the check; shared bases are now named (DuoPanesCase), every
  other XCTestCase descendant counts, and a new base shows red. Controlled in the temp-folder test.
- **W FIXED:** the block-comment strip could swallow real code after a "/*" in a string; removed (a quoted declaration
  can only turn the guard red). Controlled with a "/*" string before a class.
- **W FIXED:** a job-level if: or a matrix exclude: would stop an arm unseen; asserted absent, measured red with
  `if: false` on the real uikit job.
- **W FIXED:** a trailing shell comment could flip runsArm; trailing comments are cut first, with a control.
- **C FIXED:** the test file wraps at 120. **C, no change:** ui-sample.sh's header (reviewer: acceptable).
- **NITs FIXED:** PhotoTray's reason reworded with its source; DotsRefresh's names its ios.yml source.
- **NIT, no change:** any non-empty reason passes, by design (Weakest premise); the "not yet sized" lines are the ones
  to move when timed.

## Review 4 (opus, whole branch): 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- **W FIXED:** one base per name let a later quoted declaration replace a real class's base and hide it; every base is
  kept now, with a control.
- **W FIXED:** the list file's header stated the old rule; it now names BASES.
- **NITs FIXED:** plan What/Tests; NewMessages wording; generic classes and module-qualified bases are read; an if: on
  the run step is refused (measured red with `if: false` on the real uikit step).

## Review 5 (sonnet, whole branch): 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 5 NITs
- **C FIXED:** plan lines over 120 rewrapped.
- **NIT FIXED:** the run-step check also catches `- if:` as the first key, and refuses continue-on-error.
- **NIT FIXED:** TOTPTests's Swift comment points at ui-not-on-ci.txt instead of a claim that goes stale.
- **NIT FIXED:** two control comments merged; the header says the shard tests prove the halves equal the whole.
- **NIT, no change:** "named is not exercised" is already in the list header.

## Review 6 (opus, whole branch): 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
- **W FIXED:** a job-level continue-on-error was not refused; it is now.
- **W FIXED:** nothing checked uibuild, which both arms need; uibuild may not have an if:, and each arm needs only it.
- **NIT FIXED:** the workflow rules are one function (armProblems), and a new control edits the real ios.yml in memory
  once per rule (job if:, job continue-on-error, uibuild if:, extra needs, step if:, step continue-on-error, - if:
  as first key, one half dropped, commented-out run line, wrong arm, trailing comment) and checks each complaint.
- **NIT FIXED:** `package` is read as an access word; TOTPTests's comment reworded.
- **NIT, no change:** attributes with ")" in their arguments, or a declaration after "}" on one line: none today.
- **C, no change:** "Review N:" comments; the repo's test files use them widely (reviewer: a judgement call).

## Review 7 (sonnet, whole branch): 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
- **W FIXED:** the trailing-comment control was aimed at the uikit line, where it could not fail; it now notes
  "--uikit" on the plain arm's run line. Measured: with runsArm's comment strip removed (a mutant copy), the control
  test goes red; restored, green.
- **NIT FIXED:** an if: on the ui job is controlled too, so the job lookup is not uikit-only.

## Review 8 (opus, whole branch, final): 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (converged)
- **NIT FIXED:** this plan's broken wrap in What.
- **NIT, no change:** `needs:` must read exactly `uibuild`; a harmless rewrite (`[uibuild]`) would go red, the safe
  direction, and is fixed in a line if it happens.
- **NIT, no change:** the guard trusts that ui-sample.sh does not filter $classes between the print and the
  -only-testing build; true today (reviewers 6 and 8 checked), and the shard tests read the same print.
