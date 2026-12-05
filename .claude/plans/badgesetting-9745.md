# badgesetting-9745: the icon number counts what waits on the person; the phone says when iOS hides it

Card: kosmos#9745 (Josh 12-05 07:20, build 84: "I lost my notifications bubble with the counter on my app icon").

## What was measured (12-05, read-only)
- The board pushed the number every few seconds (board.log "phonenotify: sent the icon number 3444 on its own").
- The coordinator logged "apns delivered" for every push to his phone's device, including after build 84 re-registered at 06:59 CST.
- Build 84 changed no badge code.
- So iOS is not drawing a number it is sent: Badges off for Kosmos, or a permission without badge.
- The number itself was 3,447, of which 3,444 were unread project room posts.

## Decided
Splinter, 12-05 07:31; Josh may overrule. The icon counts needs-you + direct messages + held for you. Room posts stay in the app.

## Change
1. Board: `engine/status.js` `waitingTotal` drops `counts.projectsUnread`. That one number feeds `counts.waiting`, the Mac Dock, the Windows taskbar and each phone push (`phonenotice.badgeOf`). `counts.projectsUnread` is still served for the Projects badge.
2. Phone:
   - `PushBridge.badgesOff(permission:badgeDisabled:)`, a pure rule: true only when permission is allowed and iOS `badgeSetting` is `.disabled`.
   - `PushNotificationManager.badgesOff` is read in `refreshPermission`, which already runs at launch and on the Agents tab (and its return to the front).
   - Settings re-reads it on each visit and on each return to the front (review 1), and shows, in its own section, one line, "The number on the Kosmos icon is off in iOS Settings.", with "Open iOS Settings" (`openNotificationSettingsURLString`, iOS 16+, the app's lowest).

## Tests
- `engine/status.waiting-3996.test.js`: room posts are not counted (3,444 + 1 + 2 gives 3). Control: putting the old sum back fails 3 tests.
- `server.test.js` #3996: the payload sum without projects.
- `ios/LogicTests/main.swift`: `badgesOff` for every permission.

## Not done
- The board does not hear whether a phone's badges are off. The phone line covers the person. A board report needs a new route, which is a second card if wanted.
- The Mac Dock showing no number on the fleet Mac is #10069.
