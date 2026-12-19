# iosgiphy-11478: /giphy in the iPhone's composers (kosmos#11478)

The iPhone half of #11478. Android is the Mortals team's, inside #8046.

## Done when
In an agent chat or a project room on the iPhone, sending `/giphy <words>` posts nothing and opens a preview above the box,
as on the computer (kosmos#10648):
- "Only you can see this", one GIF, "Powered by GIPHY", and Send, Shuffle, Cancel;
- the search, the picture and the copy into the conversation go through the board's routes from #10648
  (`/api/gifs/search`, `/api/gifs/image`, `/api/<agent|project>/<name>/gif`), so the phone never contacts GIPHY;
- the same lines as the computer for no words, too many words, nothing found, no more, a refusal, and a failed send.

## Decisions
- The logic (reading the command, the requests, the answers, the lines) is in ComposerLogic.swift, tested in the
  composer logic suite against engine/gifs.js and web/index.html, so the phone's limits and words cannot drift silently.
- Send copies the GIF through the board, then sends the message through the phone's own send path with that file, as the
  computer does, so the GIF arrives as a file every phone and computer already shows.
- A GIF moves in the preview (a UIImageView); with Reduce Motion it shows its first frame.
- Weakest premise: the preview's look is mine, not yet Mona Lisa's. A design shot (light and dark) goes to her before merge.
- An older computer without the routes: the search reads as no answer, and the preview says it could not search.

## From the design shot (hosted run, 12-18)

The first pictures of the preview showed two faults, both fixed here:

- **"This conversation did not draw properly" over an open preview.** With the keyboard up, the preview leaves the chat list a strip too short for any message. The chat's blank check (kosmos#7420) then saw no row on screen and reported a blank. Its keyboard exemption (kosmos#9955) only covers a list under 1 pt tall, and this strip is taller. The check now stands down while a preview is open, in its first look and in its confirmed one, and looks again one second after the preview closes, so a real blank is still caught.
  - Rejected: raising the shared squeeze threshold above 1 pt. That rule is #9955's for every chat; this squeeze has a clear start and end of its own.
  - The room has the same preview, but its blank report has been off since build 85 (`RoomView.build84("report")`), so nothing shows there. A room blank under an open preview can only add a trace line.
- **Send unreadable in dark mode.** `.borderedProminent` fills with `Palette.primary`, which is light in dark mode, and the label stayed white. It now uses `Palette.card`, as every other prominent button in the app does.

The composer suite pins both, and the design-shot test now fails if the blank line shows under the preview.

## Mona Lisa's design review (12-18, m16734)

The look is approved, light and dark. Her two changes, as the computer's preview on a phone (#10648), are done here:

- **Send, Shuffle and Cancel are 44 pt tall** (they measured about 34). Each label is at least 30 pt, inside the bordered styles' 7 pt above and below. Shuffle and Cancel sit side by side, so a missed tap does the wrong thing.
- **The picture is at most 96 pt tall while the keyboard is up, or on a screen 700 pt tall or less** (`Giphy.pictureHeight`), as the computer's `.gif-preview-pic`; 180 otherwise. The conversation passes in whether the bottom of the screen is taken: its box has focus, or its photo tray or emoji panel is open (`composerFocused` or `typing`, `trayOpen`, `emojiOpen`). A preview opened with the keyboard already up would never hear it appear. Round 11 rejected the lists' own keyboard flags: the room's `roomKeyboardUp` is set only by the old list, so it is always false in a normal room, and the chat's `diagKeyboard` is not set before the first message. A hardware keyboard leaves the box focused with no on-screen keyboard, so the picture is smaller than it needs to be there; the computer's page cannot tell that case either.
- **The design-shot test measures both:** each button at least 44 pt tall, and the picture at most 96 pt with the keyboard up.
- **At the largest text sizes the buttons stack** (`ViewThatFits`) instead of cutting a label.

She asked for a picture on the smallest iPhone the app supports (iOS 16: the iPhone SE, 667 pt tall), with the keyboard up. CI draws its design shots on the smallest current phone (the 16e), so that picture comes from a one-off hosted run on a scratch branch, not from this PR's CI.

Not in this PR: the computer's preview now shows GIPHY's logo and a line naming who made the GIF, as GIPHY's terms ask. A card covers both for the iPhone.
