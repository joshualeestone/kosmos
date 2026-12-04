# oneinfo-8956: a project's info as one screen, nothing said twice (kosmos#8956)

Finished looks like: the room's info button opens ONE scrolling page with no About, Settings and Files segments, in
Mona Lisa's order (card comments of 12-03 21:58 and 22:00): what it is for, with "Edit name and purpose" (a sheet holding
the Name and Description boxes with their footers, Cancel and Save); Files as a row to the room's own Files page;
Members, each row opening the chat and carrying its own Remove at the right, then Add a member, the result line and the
outside members row, in one card; open tasks; notifications; pause; archive last. Nothing appears twice.

## Why
Josh, 12-03 21:46: looked for adding and removing agents on About, where the list had no controls; they were on the
Settings tab. 21:48: "seems a bit duplicitous between about and settings". Splinter decided nothing repeats; Mona Lisa
called one screen, no tabs, and the details below.

## Built
- ProjectInfoView.swift: `page` (one List) replaces header + about + settings; `editSheet` holds the boxes; a save that
  lands closes it, a failed one stays open with its line; Cancel or a swipe down puts the boxes back to what is stored.
  `RemoveMemberRow` becomes `RemoveMemberButton` (quiet secondary ink, 44 points, the question as before). "Needs you"
  moves under the role line; "Paused" stays pinned above the list. The outside members are the Members card's last row; its footer is the old one.
- BoardRoom.swift: `ProjectPart` goes (nothing else read it); `projectEditTextTitle` is the one new phrase.
- LogicTests/room: the page's order by each section's first row, no segments, the name box and members once, Remove in
  quiet ink. Perturbed (Files moved below Members): fails.
- KosmosUITests/ProjectInfoUITests (opt-in, KOSMOS_UI_PLUS): the one page and Files as its own page with Back; the edit
  sheet opens with Save off and Cancel closes it; the members and archive test without the Settings tap.

## Not yet (needs the simulator and Mona)
- The UI tests above run on the simulator, with screenshots: the page at rest (top, middle, lower), the edit sheet, the
  Remove question. Mona Lisa's look before the pull request.
- On rebase after #9832 (text size): the edit sheet needs `.appTextSize()` (its sheets test will say so).
- The three device checks on the card (add, remove, archive on a real computer) are unchanged by this.

## Weakest premise
That a List row holding two plain buttons (the name side and Remove) sends each tap to the button under the finger on
iOS 16 to 27, with no tap on Remove also opening the chat. The UI test taps Remove and expects the question, not a chat.
