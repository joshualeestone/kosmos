---
pre_challenge: true
method: challenge-loop
branch: acceptios-10724
diff_hash: 53d1d3ad87b8d8526b9fdcba37a4b9a6097cb60dc0fd1d3c6838ef7f1f96a99c
validation: "ios/LogicTests/run-taskpage.sh on a frozen copy of HEAD: PASS 1347/1347. Controls: canAcceptBuild without the repeat test FAILs exactly the 2 when-it-shows checks; the beforeAccept line removed FAILs exactly the 2 check-words checks. server.ios-routes-6838.test.js 5/5. iPhone UI test runs on CI's hosted Macs."
subdir_audit: "ios/Kosmos (TaskPageLogic, TaskPageModel, TaskPageView), ios/LogicTests/taskpage, ios/KosmosUITests/TaskPageActionsUITests, server.ios-routes-6838.test.js"
timestamp: 2026-12-14T04:05:27Z
iterations: 1
converged: true
---

# Challenge loop: acceptios-10724 (kosmos#10724)

## Iteration 1 (Sonnet, blind)
[BLOCKER] none. [WARNING] none.
1. [NIT] The accept's words stayed when the task was built again. **Fixed:** a read that offers Accept the build again clears them (model checks with a control).
2. [NIT] A UI test comment sat above the wrong test. **Fixed.**
3. [NIT] The sample accept does not check task 4 is still built and repeating. **Kept:** unreachable from the UI (the button is hidden then); sample data only.
4. [NIT] No spoken hint on the button. **Fixed:** "Takes the built mark off and keeps the task repeating."
5. [NIT] Early returns on a changed page leave the flags set. **Kept:** the same as Mark as done's press, by design (the page is then about nothing).

## Weakest premise
`repeats` reads a stored rule as an object (`t["repeat"] is [String: Any]`), where the board reads any truthy value. The engine stores only objects (taskrepeat), so they agree on every real task; a non-object value would show the button on the board and not here.

## What round 1 checked against the board and engine
- `canAcceptBuild` against the board's `!parentClosed && t.repeat && t.builtAt` (tk-accept), and the request against server.js's accept route (screen only, `{accept: true}`).
- The close note against the board's endsRuns lines, including the case with nobody on the task.
- `beforeAccept` against engine/tasks.js `beforeAcceptOf` and the board's tkCheckResults, and that it wins over the replaced-file words (tkReplacedWords).
- The press guards and flags against Mark as done's press, and that `busy` covers it.
- The sample accept against `acceptBuilt` plus `withoutBuilt` (mark fields off, buildAcceptedAt set, results kept), and the activity row's words.
- That the UI test can fail: its absence check is preceded by a presence check of the same query.

## After the loop: CI
The hosted iPhone run failed testAcceptTheBuildKeepsItRepeating on its last assertion only (the activity row), twice. The activity sits below the Accept block in a LazyVStack and sample task 4's history is long, so the row did not exist until scrolled to. The test now swipes up to it, as testAMessageIsSent does. Test-only; the app is unchanged. Verified on CI's hosted Macs (no simulator on the build Mac).
The next run passed every test but failed the per-class count ("TaskPageActionsUITests=12/11"): ios/tools/ui-sample.sh pins each class's number and this branch adds the twelfth. The count and its comment now say 12; the ios.ui* tests pass (61).
