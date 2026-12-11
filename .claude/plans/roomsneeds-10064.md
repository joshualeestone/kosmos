# roomsneeds-10064: the room's needs-you notice (kosmos#10064 piece 3a of 4)

Card: kosmos#10064 (claimed:scorpion). Stacked on roomspending-10064 (#10295, piece 2); rebased onto
android-shell-8046 once that merges, and opened as its own PR only then (one PR at a time).

## Finished looks like

A room whose members the Mac counts as needing the person on THIS project shows a notice under its header: "Cleo
needs you on this project." with the reason ("Waiting for your answer.") and two buttons, Answer or Open (to that
agent's chat) and Dismiss. Several members: "3 agents need you on this project." with Show / Hide over one row per
member. Dismiss tells the Mac, reads the list again so the row goes, and says "Dismissed. It comes back if something
changes." aloud; a dismiss that did not go leaves "Kosmos could not dismiss that. Try again in a moment." under the
notice and its button reads Try again, until the rows change or the room opens again. RoomsLogicTest and
RoomsPollerTest pin each rule; Gradle green through the queue.

## The split of piece 3 (decided, reversible)

The card's item 3 is two lines with different sources:
- 3a, this: the needs-you notice. Its source is the projects list the room already reads (each member's
  needsYouHere, needsYouKey, because, stateHeld), so it stays in the rooms files.
- 3b, next: the "is working…" line. Its source is the Agents list (each agent's state and stateProject), plus who
  spoke in the room since that status was read, so it changes AgentsLogic, which Sub-Zero shares.
Rejected: one PR for both. 3b needs Sub-Zero's agreement on AgentsLogic and 3a does not; together, 3a would wait on
it. What would change my mind: Liu Kang asking for one PR.

## Parity source

ios/Kosmos/BoardRoom.swift: ProjectMember.needsYouHere/needsYouKey/because/stateHeld, needsWhy, NeedsRow,
NeedsNotice, needsNotice (held question, the key built when absent, utf16Prefix 300), needsDismissRequest,
needsDismissSaid. ios/Kosmos/ProjectsView.swift: RoomStore.needsNotice, dismissNeeds (the list read again, twice at
most; the sentence only once a read lands), needsFailed, clearNeedsFailed. ios/Kosmos/RoomView.swift needsLine,
needsRow, dismiss.

## Design

- RoomsLogic: Project.members stays the name map; a new `needs: List<NeedsMember>` on Project carries each member's
  needsYouHere, needsYouKey, because and stateHeld from the same parse. `needsWhy`, `NeedsRow`, `NeedsNotice`,
  `needsNotice(members, names)`, `needsDismissRequest(mac, project, agent, reason, cookie)` (POST
  api/project/<id>/needs-dismiss with {agent, reason}, through Board.macRequest), `needsDismissSaid(status)`, and the
  two sentences. A JavaScript-style UTF-16 prefix of 300 for the built key.
- RoomsPoller: `needsFailed: StateFlow<Map<String, Rooms.NeedsFailed>>` (project to session, sentence and attempt);
  a line goes once a list read no longer has its agent needing the person there (Rooms.failuresStillShown), as the
  iPhone's notice clears it when it appears;
  `dismissNeeds(mac, project, row): String?` sends, then reads the list again (twice at most) and returns the
  sentence only once a read landed; null on another computer meanwhile. `clearNeedsFailed(project)`. Every list
  read, the loop's and a dismiss's, is numbered, and an older one landing after a newer one is dropped (the iPhone's
  listApplied), so a read that left before the dismiss never brings the row back. A dismiss's read counts as landed
  only when it was applied, so "Dismissed" is never said while a newer, failed read still shows the row.
- RoomsScreen: the notice under the header (one row under its head; several behind Show / Hide); the row's action
  opens that agent's chat (a new `onOpenAgent(session)`), or the project's board page when the Agents list does not
  have the agent; Dismiss waits while its dismiss is in the air; the failure line under the notice. The dismissed
  sentence is a polite live region under the header (as the app's other spoken lines), kept by the room, not the
  notice, so it is still said when the last row went; it shows for four seconds, numbered, so a second dismiss in
  that time is said again. A dismiss that did not go is drawn and said once, by the failure line in the notice (a
  live region too). A retry of the failed row clears its line when it starts, so failing again is a fresh change,
  drawn and said again; dismissing another row leaves that line until its answer. Both spoken lines stay composed
  (empty, they take no room) and change their words, the change Compose announces for a live region; a node that
  appears from nothing is not reliably said (review 5). The same sentence twice goes blank for a frame first, and so does the failure line when
  another row fails. Each failure is numbered (Rooms.NeedsFailed), so a retry that fails again without waiting (no
  session) is still a new value, said again. The rows changing clears the failure line only when the failed row
  itself changed or went (the iPhone clears it on any change, but says the failure on its own; here the line is what
  says it, so an unrelated list read must not wipe it unheard). Another row's dismiss that went still clears the
  project's line, as on the iPhone; it answers a round trip later, after the failure was said. Dismiss is dimmed while its dismiss is out, as
  Post is while it cannot send. A computer change also forgets the old computer's dismisses. The host numbers each room visit,
  and a dismiss answered in another visit says nothing and leaves no failure line (the iPhone's visible guard).
- RoomsHost and MainActivity: `onOpenAgent(session): Boolean`. MainActivity (agreed with Sub-Zero, m8476) returns
  false for an agent the Agents list does not have (the iPhone's store.agent(session) == nil), while that list has no Mac (tabState.listMac null: its chatOpened would change nothing) or a board page
  is over the Agents tab (tabState.boardOver: the chat is set but not drawn until it closes; Sub-Zero, m8478), and
  otherwise
  does `selected = AppTabs.Tab.AGENTS; poller.rowTapped(session)?.let { applyEffect(it) }; true`, as AgentsHost's own
  row tap. On false the room opens the project's page on the board (onOpenBoard), the iPhone's fallback for an agent
  it cannot open, so a tap is never silent. Rejected: waiting for the list (a tap that does nothing visible). The new
  argument goes last in the RoomsHost call, clear of Sub-Zero's #10290 lines (BoardApp's BoardHost call, BoardHost's
  signature, the AgentsHost call).

## Not ported (each named in the PR)

The chat opens on the Agents tab, not over the room as on the iPhone: Back from it goes to the Agents list, with the
room still open under the Projects tab. The dismissed sentence is drawn for a moment as well as said (the iPhone
only says it).

The rule for when Answer opens the chat lives in MainActivity's lambda, read but not unit-tested: its inputs are the
Agents tab's state, in AgentsLogic (Sub-Zero's), and moving it there is his call; offered for 3b.

A dismiss the Mac accepted whose two list reads did not land says nothing and leaves the row until the next list
read (which drops it, as the Mac already has): the iPhone's dismissNeeds does the same, and a third sentence for
"sent, not confirmed" is a wording call for both apps, not this port's.

Also untested, as Compose wiring: the host's visit guard and the notice's clearing rules. Spoken label while the
button reads Try again: "Try again, dismiss Cleo" (the iPhone keeps "Dismiss Cleo"), so the spoken and the shown
agree. The Agents list behind Answer is the Agents tab's last read, which can be minutes old while Projects is up: an
agent removed since then still opens its chat, one added since falls back to the board page (3b's own status read
does not change this; the lambda keeps the tab's list, agreed with Sub-Zero). A dismiss answered in an older visit
clears the project's failure line, the iPhone's visible guard. TalkBack's reading of the lines is not device-checked:
no emulator TalkBack run here.

Which dismisses are out is kept by the poller, per project and row, so a room rebuilt on the way back from another
tab still shows that row's Dismiss waiting, and a second tap sends nothing. The host's visit moves whenever the room
stops or starts being shown (another room, another tab, a board page over it), the iPhone's visible guard. The
failure lines are cleared there too, so a room rebuilt on the way back never draws or says an old one for a frame.
`shown` turns false only when the room really goes (another tab, a board page, the Mac's session ending:
Rooms.listShown); a list read that misses keeps the list, so a dismiss's own read cannot move the visit.

The board fallback for Answer while an Agents page is over the tabs (tabState.boardOver) is not reachable today: only
the tab bar moves the app to Projects, and its press closes that page first (poller.closeBoard); pushOpened off the
Agents tab does not set it. The check stays in the lambda as a guard.

The status card's names in the rows (the iPhone prefers them over the route's): the rooms host has no Agents list,
so the route's names are used, as the room's senders already are.

The iPhone's accessibility-size fold for one row and its VoiceOver focus moves after a dismiss; the "opens on your
computer's board" note under a row with no agent (kosmos#8957) unless the board fallback lands in this piece.

## Tests

- RoomsLogicTest: the parse of the four member fields; needsNotice (one, several, held question, unknown reason to
  other, the built key and its 300-unit cut, the status card's name preferred); the dismiss request (method, path,
  body, headers, a bad id or session refused); needsDismissSaid for 2xx and the rest.
- RoomsPollerTest: a dismiss that went reads the list again and returns the sentence once it lands; one that did
  not sets needsFailed for that row; a computer change meanwhile returns null and sets nothing.

## Not in this piece

The working line (3b); the tab bar and the mid-load Projects press (piece 4).
