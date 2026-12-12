# kosmos#9864 (last part): delete the old (lazy) chat list

## Finished looks like
- ios/Kosmos/ChatView.swift has no lazy list: no `conversationLazy`, no `uikitListChosen` / `uikitList` switch, no
  KOSMOS_SAMPLE_UIKITLIST, and no code that runs only for the lazy list (the work behind `lazyListShowing`, the
  lazy-only blank repairs and keyboard settles, state read only there).
- The UI-test side has one list: UIKitListArm and TEST_RUNNER_KOSMOS_UIKITLIST go, ui-sample.sh stops passing it.
- Logic tests that pinned the switch are rewritten to pin its absence; run.sh and run-room.sh pass; the app and
  UI-test targets typecheck.
- Both hosted iPhone UI arms pass on the PR (the condition #10751 set for this deletion).
- A phone sees no change: every phone has drawn the new list since build 84 (#9857).

## Steps
1. Remove the switch and the lazy view; every `if uikitList` keeps its true branch. Typecheck.
2. Remove what only the lazy list used (search each private name for remaining callers; Swift does not warn on an
   unused private). Typecheck after each group.
3. UI-test side: UIKitListArm, the env in ui-sample.sh, test comments naming either arm.
4. Logic-test pins. Run run.sh, run-room.sh.
5. Review loop, proof, PR "Addresses #9864"; hosted UI arms on the PR.

## Weakest premise
That nothing in the shared state machinery (endSeen, atBottom, positionId, rowTops) is read by the UIKit path in a
way that depends on the lazy list having written it. Each removal of a write is checked against its reads.
