# kosmos#10800: iPhone chat title bar, one "..." menu (Josh's option 2)

Finished looks like: on an iPhone, an agent's chat shows its name only (a small gold star before it when starred) and one
"..." button whose standard menu has Star/Unstar (only once the stars are known), Search this chat, and Profile and AI
settings. Tapping the name still opens the profile. VoiceOver hears the name with its status (and "Starred"). A state the
title no longer says, and that the chat says nowhere else, is a line where the chat's banner is. The project room's bar
has the same menu (Search this room, Project info); what sits under the room's name is unchanged. Every target is at
least 44 points. Seen on CI Macs (UI tests and screenshots in light and dark), then on Josh's iPhone.

## Done
- ChatView: toolbar is the principal title (name only, gold star, VoiceOver label/value on the title button) plus one
  Menu (menuOrder fixed). Title width cap contentWidth - 150 (one 44 pt button each side).
- Board.chatStateLine: needs-you words, a question or permission with no card, restart/reconnect/crash loop (keyed on
  state); nothing for working, idle, quiet Waiting, or another quiet Mac word. Shown in bannerText after the star note.
- RoomView: search and info into one Menu ("room-more").
- UI tests: BarMenu helper; every test that pressed these buttons opens the menu first; new TitleMenuUITests (5) on the
  CI list (ui-sample.sh). Logic tests: chatStateLine cases (main) and the menu's source shape (room).

## Decided
- Menu item VoiceOver labels: the system draws the menu, so per-item custom labels are not relied on; the item titles are
  what is read, and the "..." button says whose menu it is ("More for Dana").
- Search item reads "Search this chat" (the drawing Josh approved); the field keeps "Search this conversation".
- Weakest premise: the 150 pt title cap is reasoned from the bar's geometry, not measured; the CI screenshots on the
  smallest iPhone check it.
