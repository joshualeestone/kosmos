---
pre_challenge: true
method: challenge-loop
branch: acceptios-10724
diff_hash: 5da3bc3b2a6cea73fefcac213e520c1e9e26b9215f42e4c3f323db3aff012878
validation: "ios/LogicTests/run-taskpage.sh on a frozen copy of HEAD: PASS 1347/1347. Controls: canAcceptBuild without the repeat test FAILs exactly the 2 when-it-shows checks; the beforeAccept line removed FAILs exactly the 2 check-words checks. server.ios-routes-6838.test.js 5/5. iPhone UI test runs on CI's hosted Macs."
subdir_audit: "ios/Kosmos (TaskPageLogic, TaskPageModel, TaskPageView), ios/LogicTests/taskpage, ios/KosmosUITests/TaskPageActionsUITests, server.ios-routes-6838.test.js"
timestamp: 2026-12-13T22:11:09Z
iterations: 1
converged: true
---

# Challenge loop: acceptios-10724 (kosmos#10724)

## Round 1 (Sonnet, blind)
No BLOCKER, no WARNING. Five NITs:
1. The accept's words stayed when the task was built again. **Fixed:** a read that offers Accept the build again clears them (model checks with a control).
2. A UI test comment sat above the wrong test. **Fixed.**
3. The sample accept does not check task 4 is still built and repeating. **Kept:** unreachable from the UI (the button is hidden then); sample data only.
4. No spoken hint on the button. **Fixed:** "Takes the built mark off and keeps the task repeating."
5. Early returns on a changed page leave the flags set. **Kept:** the same as Mark as done's press, by design (the page is then about nothing).

## Weakest premise
`repeats` reads a stored rule as an object (`t["repeat"] is [String: Any]`), where the board reads any truthy value. The engine stores only objects (taskrepeat), so they agree on every real task; a non-object value would show the button on the board and not here.
