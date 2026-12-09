# kosmos#10619: Mac notifications reach "not allowed" with no question ever shown

## Finished when
A message notice never asks macOS while Kosmos's window is not on screen in front (the question is owed and asked
when it is), and macOS's answer to the question is kept in macOS's own log on a person's Mac, in fixed words.

## Measured before building (12-09, card #10619)
- Josh's laptop has reported "denied" on every board report since 12-08 04:42Z, never "ask"; his System Settings shows
  Kosmos registered with Allow notifications off.
- The release app's permission line went through logLine, which writes only the test harness's file, so no Mac ever
  kept it.

## Design
1. `pageSaidNotice`, `.notDetermined` arm: `guard self.noticeQuestionSeen` (active, window key, not minimised) before
   `askNoticePermissionOnce(from: "a message")`. Otherwise the notice is dropped and the question is owed
   (`noticeAskOwed`), asked by `askOwedNoticePermission` when Kosmos becomes active, its window becomes key, or the
   switch is turned on.
2. `askNoticePermissionOnce`: keep the error, and write the answer through `logToSystem` (the #5481 route): fixed
   words, the asker from a fixed pair, and an error's filtered domain and number only.
3. Not changed: the Settings button already brings Kosmos forward before asking, and the "denied" line with its
   Open System Settings button already exists (Mona Lisa's #10618 moves that box into a Notifications section).

## Rejected
- Writing logLine to a real folder: its other callers carry the board URL with its token (#1946).
- Never asking from a message (Settings only): a new person would never be asked unless they find Settings.
- Bringing Kosmos forward to ask on a message: it would take focus from whatever the person is doing.

## Weakest premise
That closing or ignoring macOS's corner question records "Allow notifications: off". Not measured. It also does not
explain the fleet Mac, where Kosmos reads "denied" yet is not in macOS's notification list at all.

## Tests
native-app.noprompt-10619.test.js (guard before the ask, Settings still activates first, the log line's values);
native-app.applog-5481.test.js caller count 11 -> 12 with the new line pinned.

## Review round 1 decisions
- A person who always has the open conversation in front was never asked: a notice for it is not posted, and every
  other notice came while Kosmos was behind. Now a notice dropped from behind owes the question (noticeAskOwed), and
  applicationDidBecomeActive asks it when Kosmos next comes to the front, if macOS has still not asked.
- The comment no longer states how macOS shows its question as fact (round 1: unmeasured).
- Tests pin the in-front check on the main thread, the owed ask's order, and require tmpscope first (#9104).

## Review round 2 decisions
- NSApp.isActive is true with the window minimised, so the ask uses noticeQuestionSeen: active, window key and not
  minimised, the same test the notice path already uses for `front`. The owed question is asked on becoming active and
  on the window becoming key (a restored minimised window), and the owed ask re-checks the flag on the main thread.
- applicationDidBecomeActive is marked @objc: it sits in an extension, and the runtime must find it.
- Not measured, and owed to a person on a real Mac: that the owed question appears once Kosmos comes forward. The fleet
  Mac cannot test it (a macOS question on Josh's own screen there).

## Review round 3 decisions
- native-app.connectrestart-10116.test.js pinned windowDidBecomeKey's one-statement body; it now accepts the owed ask
  after the reset (swept with /usr/bin/grep: dock-badge-3996 and macnotice-9827 pin askNoticePermissionOnce and still
  match).
- Switching the Mac notices on asks a question owed while they were off (the person is in Settings, so in front).
- Design item 1 and "Finished when" now describe the owed question, not round 0's first approach.
