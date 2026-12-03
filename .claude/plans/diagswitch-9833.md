# diagswitch-9833: "Show diagnostic messages", off by default (kosmos#9833)

## Why
Josh, 2026-12-03 4:34 pm, after the closed-chat line showed on his phone (kosmos#8055): a setting in the app's Settings to
display diagnostic messages, off by default, kept once set (through app updates), fine for anyone to turn on, so the
diagnostics stay in the live app for him to watch.

## What finished looks like
On a phone that never set the switch the closed-chat note never appears. With the switch on, the closed-chat note appears when a chat
closes by itself, as a small card under the word "Diagnostic". The value survives quitting (tested by a restart) and an app update (not tested:
it rests on the value living in the phone's defaults, which an update keeps).

## What is behind the switch
The closed-chat note on the Agents tab. The chat's "Send what happened" banner is not behind it (the named exception
below).

## Decisions
- The switch decides only what is SHOWN. The device log line and what "Send what happened" sends are unchanged.
- Stored in the phone's defaults under its own key (`kosmos.showDiagnostics`); no account or computer change removes it.
- The switch is enforced in one place, `noteClosed`: off means no note is kept at all (review 7; the drawing has no
  second condition, so the UI tests exercise that guard).
- Off means the note is never made visible. Turned on later, a note already passed over does not come back; a
  close FOUND later (recorded while the tab was away) follows the switch as it is when found (review 8); turned off, a showing note goes.
- The section sits after the board's own settings and before About and Delete account (Delete account stays last).
- Rejected: a hidden gesture or a Debug-only switch (Josh wants it in the live app); a note that shows once and offers to
  turn itself off (the raw line again, to everybody).
- Weakest premise: that the closed-chat note is the only diagnostic line. Found by reading BoardLogic, ChatView, RoomView
  and AgentsView for text shown to the person; a line built elsewhere would still show.

## A named exception: the chat's "Send what happened" banner stays outside the switch
The chat's banner ("This conversation went blank and was rebuilt", with Send what happened) explains the app's own
behaviour too, and review 1 asked for it behind the switch. It stays outside by the card's own rule: the card names
"Send what happened" itself among the things not behind the switch, so that a report from a person who never turned the
switch on is as useful as before. Hiding the banner would hide the only way to send that report. Splinter ruled the same (12-03 16:46, on the card): it tells a
person about something they just watched happen and gives the one action that helps. What would change it: Josh saying
that banner is noise to him too, or a build where it shows without a real blank.

## Tests
- Logic: the default constant both views start from; the switch's key is none of those an account or computer change removes.
- UI, three: off shows no note (and the sample close really was reported); on shows it under its word, and Dismiss
  removes it; a phone that never set the switch shows none, reads off in Settings, shows a note once turned on there,
  keeps that when the app starts again, and none once turned off again. None has run yet: they need a simulator.

## Files
- `ios/Kosmos/BoardLogic.swift`: the key, the default, the words.
- `ios/Kosmos/SettingsView.swift`: the Diagnostics section and its switch.
- `ios/Kosmos/AgentsView.swift`: the note is kept and shown only while on, drawn as a card; a Debug hook reports a
  sample close for the tests.
- `ios/Kosmos/KosmosApp.swift`: a Debug hook that forgets the stored value at launch.
- `ios/KosmosUITests/DiagnosticSwitchUITests.swift`: the three tests above.
- `ios/LogicTests/main.swift`: the default, its own key, the words.
- `ios/tools/ui-sample.sh`: the new class and its count.

## Not done here
- The connection state in the note and sent to the computer (Splinter 12-03 16:35): with the fix for the drop, on #8055.
- Update survival measured on a simulator (install over itself, read the value back): needs a quiet window.
