---
pre_challenge: true
method: challenge-loop
branch: badgesetting-9745
diff_hash: 546e2ff51a31da3b9b721f5374833412772f3fe723784d870040e7713116d58d
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T13:37:50Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9745: the icon number counts needs-you + DMs + held (Splinter 12-05 07:31; room unread stays in the app),
and the iPhone's Settings says when iOS has Badges off for Kosmos. Two blind rounds; round 2 found no bug.

#### Iteration 1: 2 SHOULD + 4 NIT, fixed in 9348c97796
- [SHOULD] the Settings line was not read again on return from iOS Settings: re-read on scenePhase active.
- [SHOULD] comments (Mac app, Windows launcher, BoardLogic) and the Windows README still named project messages: fixed.
- [NIT] the server #3996 test's title claimed a room exclusion its fixture cannot show: retitled, the unit test pins it.
- [NIT] the row sat under the computer's settings footer: its own section.
- [NIT] combined VoiceOver element over a button: the line and the button are two stops.
- [NIT] web Settings copy: accurate, kept.

#### Iteration 2: no bug
- [NIT] the iOS sample's waiting still added the projects' 3: fixed in f6c98dd5f0.
- [NIT] web Settings copy leaves out held tasks: so it did before this branch; kept (a web/index.html change runs every web test).

#### Validation
- engine/status.waiting-3996, holdforperson-7788, native-app.dock-badge-3996, tools.win-taskbar-badge-3996: 52 pass.
- iOS LogicTests run.sh: 3067/3067, the five #9745 checks among them. The app target itself is built by CI, not here
  (his board runs on this Mac).
- Control: the old sum back in waitingTotal fails 3 tests.
