# diagswitch-9833: "Show diagnostic messages", off by default (kosmos#9833)

## Why
Josh, 2026-12-03 4:34 pm, after the closed-chat line showed on his phone (kosmos#8055): a setting in the app's Settings to
display diagnostic messages, off by default, kept once set (through app updates), fine for anyone to turn on, so the
diagnostics stay in the live app for him to watch.

## What finished looks like
On a fresh install no diagnostic note appears anywhere. With the switch on, the closed-chat note appears when a chat
closes by itself, as a small card under the word "Diagnostic". The value survives quitting and an app update.

## What is behind the switch
The closed-chat note on the Agents tab, the only diagnostic the app shows today. "Send what happened" in a chat is an
action the person takes, so it is not behind it.

## Decisions
- The switch decides only what is SHOWN. The device log line and what "Send what happened" sends are unchanged.
- Stored in the phone's defaults under its own key (`kosmos.showDiagnostics`); no account or computer change removes it.
- Off means the note is never made visible. Turned on later, earlier events do not appear; turned off, a showing note goes.
- The section sits after the board's own settings and before About and Delete account (Delete account stays last).
- Rejected: a hidden gesture or a Debug-only switch (Josh wants it in the live app); a note that shows once and offers to
  turn itself off (the raw line again, to everybody).
- Weakest premise: that the closed-chat note is the only diagnostic line. Found by reading BoardLogic, ChatView, RoomView
  and AgentsView for text shown to the person; a line built elsewhere would still show.

## A named exception: the chat's "Send what happened" banner stays outside the switch
The chat's banner ("This conversation went blank and was rebuilt", with Send what happened) explains the app's own
behaviour too, and review 1 asked for it behind the switch. It stays outside by the card's own rule: the card names
"Send what happened itself" among the things not behind the switch, so that a report from a person who never turned the
switch on is as useful as before. Hiding the banner would hide the only way to send that report. Splinter ruled the same (12-03 16:46, on the card): it tells a
person about something they just watched happen and gives the one action that helps. What would change it: Josh saying
that banner is noise to him too, or a build where it shows without a real blank.

## Known gaps in the tests (review 1)
- No test taps the switch in Settings and then sees the note: the two views share one key constant and one default
  constant, which the logic test pins. The sample note is cleared when the Agents tab leaves the screen, so a tap test
  needs the note started another way. Owed.
- No arm launches a truly fresh install: the simulator keeps earlier values. The off arm gives the value explicitly.

## Files
- `ios/Kosmos/BoardLogic.swift`: the key, the read, the words.
- `ios/Kosmos/SettingsView.swift`: the Diagnostics section and its switch.
- `ios/Kosmos/AgentsView.swift`: the note shows only while on, drawn as a card; a Debug hook starts one for the test.
- `ios/KosmosUITests/DiagnosticSwitchUITests.swift`: off shows nothing; on shows the note (the control).
- `ios/LogicTests/main.swift`: the default, set and read back, its own key.
- `ios/tools/ui-sample.sh`: the new class and its count.

## Not done here
- The connection state in the note and sent to the computer (Splinter 12-03 16:35): with the fix for the drop, on #8055.
- Update survival measured on a simulator (install over itself, read the value back): needs a quiet window.
