# uilist-9815: every iPhone UI test class runs on CI or says why not

Card: kosmos#9815 (Baron, from Mona's note on #9762), widened by Splinter's comment 7388192093. Assigned to PigeonPete
by Splinter 2026-12-03 12:40.

## What

- `ios.ui-classes-on-ci-9815.test.js`: the CI classes come from `ui-sample.sh`'s printed lists (plain and `--uikit`),
  the lists `.github/workflows/ios.yml` runs. Each `*UITests.swift` in `ios/KosmosUITests` must be in one of them, or on
  `ios/tools/ui-not-on-ci.txt` with a reason, never both. Lines for missing classes and lines with no reason fail too.
- `ios/tools/ui-not-on-ci.txt`: twelve classes. Five with the reason already written in their file or runner, seven
  never run on CI and marked "not yet sized".
- `ui-sample.sh`: a two-line comment above `classes=` pointing at the rule. No behaviour change.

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

- The rule is a pure function; the control hands it a made-up class, a class dropped from the CI list, a line with no
  reason, a line for a removed class and a class on both lists, and checks each gives exactly its one complaint.
- On the real files: removing BoardHandoffUITests's line turns the guard red with its name; restored, green.
- All seven `ios.*ui*` test files: 32 of 32 pass.

## Review 1 (sonnet): 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 2 NITs
- **W FIXED:** test classes came from file names, so SignInUITests.swift's BoardCheckTests and TOTPTests (in no CI list)
  were unseen. Classes now come from declarations: every XCTestCase descendant no other class inherits from (DuoPanesCase,
  a shared base, is left out; its subclasses DuoPanesUITests and DuoFoldUITests count). Both added to the list; removing
  TOTPTests's line turns the guard red.
- **W FIXED:** a CI name with no class behind it (a misspelling in classes=) was not reported; it is now, with a control.
- **W FIXED:** nothing here checked that ios.yml runs both arms in both halves; a third test asserts the two shard calls
  and the two matrices together (each job's matrix shape stays with ios.ui-sample-shard-8453 / -9582).
- **C FIXED:** "opt-in" was given as a reason for ProjectInfoUITests, but CI sets TEST_RUNNER_KOSMOS_UI_PLUS; the line says so.
- **C, no change:** the pointer comment's place in ui-sample.sh (reviewer: leave as is).
- **NITs FIXED:** an indented comment, CRLF endings and a class listed twice are handled, with a control.
- **NIT, no change:** the dropped-class control uses an arbitrary CI class; any one shows the rule.
