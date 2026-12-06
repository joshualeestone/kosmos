# agentactionsci-8955: run the agent restart/remove UI test in CI (kosmos#8955)

## Finding
#8955's done-when is a simulator check (KosmosUITests) with a screenshot per screen. PR #8969 wrote
`ios/KosmosUITests/AgentActionsUITests.swift` (testRestartAndRemoveAskFirstOnThePhone). It is opt-in
(TEST_RUNNER_KOSMOS_UI_PLUS=1), and CI's `ios/tools/ui-sample.sh` sets that variable but runs only the classes in its
`classes=` lists, and AgentActionsUITests is in none. Measured: the logs of main's iOS run 47533002473 and #8969's own
run 45341038927 never name it. So the done-when has never been checked by anything.

## Change
One line in ui-sample.sh, on its own line as the other single-class additions are:
`classes="$classes AgentActionsUITests:1"`. It is named in lazyfirst, so it runs in the lazy arm's 1/2 half, which held 14 classes to 2/2's 25 before it (review 1; by count, not measured minutes). The UIKit
arm keeps its own list and does not take it (measured: UI_SAMPLE_PRINT_CLASSES=1 --uikit prints it 0 times); the test
opens a chat only to reach AI Settings, so the chat list it draws does not matter.

## Tests
- ios.ui-sample-shard-9582.test.js (the lazy arm) confirms the halves are still the whole list, each class once; 8453
  (the UIKit arm) is unchanged and still passes.
- The test now swipes until the footer below Remove is drawn before reading it (review 1: the list builds only rows
  on screen, so a read right after Remove came into view could miss it on a slow runner), then swipes back until
  Remove can be tapped (review 2: the extra swipes may carry it under the navigation bar).
- The sample board draws Remove: `applySample()` sets `removal = .can` (AgentInfoView.swift:818) and `load()` returns
  before `loadRemoval` (:719), so no Mac call can change it.
- The real proof is this PR's iOS CI: the test runs on a simulator for the first time. A pass proves the behaviour
  (both dialogs ask first in the board's words, the footer names only the board's own work). It keeps no screenshots:
  ui-sample.sh copies the result bundle out only on a failure, and ios.yml uploads it only then (review 3). The card's
  screenshot per screen is therefore not met by this PR; it stays on the card as what is left, rather than widening
  CI's uploads for every run.

## Weakest premise
That the test still passes, three weeks after it was written, with nobody having run it. If it fails, that is a real
finding for #8955, and the fix goes on this branch.
