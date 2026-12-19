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
