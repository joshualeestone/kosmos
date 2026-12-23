# duopanes-11770: run DuoPanesUITests on a hosted Mac (kosmos#11770, item 3 of #9002)

## Why
Item 3 of #9002 asks that a fold or unfold keeps your place: the same chat, scroll position and typed draft.
`ios/KosmosUITests/DuoPanesUITests.swift` already asserts exactly that (9 tests, on the regular-size stand-in
KOSMOS_SAMPLE_REGULAR, held sideways), but no CI job has ever run it: `ios/tools/ui-not-on-ci.txt` listed it as
"not yet sized". A device report on 12-22 (#9002 comment 7931117436) showed the chat list stepping 107 to 57 to 23 pt
after a background and return. Measure before changing: run the existing checks first.

## Change
- `.github/workflows/ios-duo.yml`: the phone arm (an ordinary iPhone, held sideways, Xcode 27.2) gets a step of its own
  after DuoTabsUITests: `-only-testing:KosmosUITests/DuoPanesUITests`, TEST_RUNNER_KOSMOS_UI_PLUS=1, its own pass
  count (want=9; a skip or an empty filter also exits 0), its own result bundle and a 25-minute step limit. The
  simulator id is handed on through GITHUB_ENV. It runs even after a DuoTabsUITests red (`!cancelled()`), so each
  class is its own measurement. The workflow's paths gain DuoPanesUITests.swift and UIKitListArm.swift.
- No design shots from this step: export-design-shots.sh keeps only names that start with design-shot-, and
  DuoPanesCase.shot() (shared with DuoFoldUITests) names them plainly. The step's log is the measurement.
- `ios.ui-classes-on-ci-9815.test.js` gains a check, with controls, that ios-duo.yml runs DuoTabsUITests and
  DuoPanesUITests in steps with no continue-on-error, and that the DuoPanes want= equals the class's test count.
- Two stale comments now say the class runs in ios-duo.yml (DuoFoldUITests' header, and the long-bubble test's).
- That long-bubble test timed out 3 of 3 on iOS 26.5 on 11-26; it now runs on iOS 27.2. If it times out again the
  step is red for that reason, which the step log shows.
- `ios/tools/ui-not-on-ci.txt`: the class moves from "never run, not yet sized" to a stated reason beside
  DuoTabsUITests (it runs in ios-duo.yml, not in ui-sample.sh), so ios.ui-classes-on-ci-9815.test.js still passes.

## Rejected
- Adding it to a ui-sample.sh half: both halves are near their time limit.
- The Duo arms: the hosted Duo simulator does not rotate, and these tests need a sideways phone.
- Guessing a fix in TwoPanes.swift before the checks have run.

## Weakest premise
The stand-in (forced regular size classes on an iPhone) is not the device. A green run says the fold path keeps the
chat, draft and place on the stand-in; it cannot show the 12-22 device symptom, which followed a background and
return on a real Duo. A red run is the useful outcome for item 3.

## Validation
Nothing here builds on this Mac. The node guard ios.ui-classes-on-ci-9815.test.js and the workflow YAML parse are the
local checks; the run itself is on a hosted Mac (needs ui-ready, Baron's label: tell him with the head).
