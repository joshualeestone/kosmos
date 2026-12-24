---
pre_challenge: true
method: challenge-loop
branch: badgesetting-9745
diff_hash: e0ffc54717f602b3f24a43fd733fcce130716c05329f68043043611e6367c37c
validation: passed
subdir_audit: passed
timestamp: 2026-12-24T10:31:13Z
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

#### After CI (12-05): the #6512 guard (Kosmos.exe no older than KosmosLauncher.cs) went red on Windows shard 1 because review 1 corrected a comment in KosmosLauncher.cs. Reverted that file to main; the comment's stale sentence waits for the next exe rebuild, and tools/windows/README.md states the new count.

### Rebased 2026-12-10 onto current main
Two conflicts, both resolved by keeping both sides:
- engine/status.js waitingTotal: main added kosmos#10146's missedForYou; this branch drops projectsUnread. Now needsYou + messages + heldForYou + missedForYou.
- ios/Kosmos/BoardClient.swift sample: main's Board.sampleHeld line, this branch's waiting 6 (the two sample lines differed only in that count, checked).
engine/missedtell-10146.test.js updated for the combined count (7 -> 5, control 4 -> 2). On the new base: the 18 test files naming the icon count green, iOS LogicTests 3151/3151, settings 87/87.

### Rebased 2026-12-23 onto main b7e7a4e942 (Renet Tilley, at Baron's request; Ice Cream Kitty owns the branch)
Two conflicts, both comment or sample text from this branch against code main added, resolved by keeping both sides:
- ios/Kosmos/BoardLogic.swift noticeCount: main's kosmos#11766 `open:` parameter and its comment, with this branch's comment wording (rows add up to the Mac's number less held tasks).
- ios/Kosmos/BoardClient.swift sample: main's sampleMissed(sampleHeld(...)) tasks line, this branch's waiting 6 (the two sample lines differed only in that count, checked by the resolution script).
range-diff: every commit's own changes are unchanged; the differences are main's context lines and an Agent trailer the commit hook adds on rebase. On the new base: all 34 iOS LogicTests runners green, the 15 test files naming the icon count 344 pass / 0 fail.


### Rebased 2026-12-24 onto main 303483ec47 (Ice Cream Kitty)
One conflict, sample text from this branch against code main added, resolved by keeping both sides:
- ios/Kosmos/BoardClient.swift sample: main's kosmos#11800 sampleLongNames(rawSample) and sampleWithDanaAsSet(sampleAgentsJSON) lines, this branch's comment and waiting 6 (the two rawSample lines differed only in that count, checked with a control that an unrelated substitution does not make them equal).
On the new base: iOS LogicTests run.sh 3502/3502 and run-settings.sh 87/87; the 6 engine files naming the count (holdforperson-7788, missedtell-10146, orgrollup-projusage-6842, status.projects-unread-3216, status.waiting-3996, server.test.js) 442 pass / 0 fail / 1 skipped. The other 32 LogicTests runners are left to CI.
