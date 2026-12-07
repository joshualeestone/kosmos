# roomsworking-10064: the room's "is working..." line (kosmos#10064 piece 3b of 4)

Card: kosmos#10064 (claimed:scorpion). Stacked on roomsneeds-10064 (#10303, piece 3a); rebased onto
android-shell-8046 once that merges, and opened as its own PR only then (one PR at a time).

## Finished looks like

An open room shows, above its held notice, "Dana is working...", "Dana and Eli are working..." or "Dana, Eli, and Gus
are working..." (names bold, small sweep dots before them, TalkBack hears the words as one line) for the room's
members whose status card says working on THIS project. A member whose post reached the room after the status was
read is left out until the next status read. No line until this visit's first status read lands, and none after
three status reads in a row miss. RoomsLogicTest and RoomsPollerTest pin each rule; Gradle green through the queue.

## Parity source

ios/Kosmos/BoardRoom.swift: workingNames, newSpeakers, stampSpeakers, spokeSince, workingVerb, workingLine,
workingLineParts, parseRoom's page.unread (ok false). ios/Kosmos/ProjectsView.swift: RoomStore.spokeAt, spokeBaseline,
the stampSpeakers call in loadRoom, spokeSince. ios/Kosmos/RoomView.swift: statusCurrent, workingNow, workingLine.

## The status source (decided with Sub-Zero, m8481 and m8482)

The iPhone draws from client.agents, kept current under every tab. Android's Agents list is read only while the Agents
tab is up, so from a room it can be minutes old or never read. So the room reads api/status itself
(RoomsPoller.runStatus, every Agents.pollEveryMs while the room can be on screen, beside runRoom), parsed with
Agents.parseAgents. Rejected: Agents.polls reading under Projects (AgentsLogic knock-ons: pictures, the hand-back, an
ended session closing a board page over Projects; Sub-Zero's code). What would change my mind: Sub-Zero or Liu Kang
wanting one status poll shared by both tabs. Weakest part: one more request to the Mac every 5 s while a room is
open. Second weakest: each room's known row ids and stamps grow for the app's life on one computer (cleared on a
computer change), bounded by what the person has opened and scrolled through. Not capped, because a cap could let an
old post look new again and hide its agent; a cap to the newest N ids per room would be the fix if memory ever shows.

## Design

- AgentsLogic (agreed with Sub-Zero, m8481): `Agent.stateProject: String?` parsed as the iPhone does (empty to null);
  taken off the header's not-ported list (stateProjectName stays there).
- RoomsLogic: Page.partial and RoomState.partial (ok false); workingNames, newSpeakers, stampSpeakers, spokeSince,
  workingVerb, workingLineParts, workingLine; RoomStatus (agents, readAt, readThisRun, failures), statusAfterRead,
  statusCurrent (read in this visit and fewer than Agents.failuresBeforeNotAnswering misses, the iPhone's live and
  fresh; an ended session or no session is not current at once).
- RoomsPoller: status and spokeAt flows; runStatus (each run starts and ends not current, only the newest run may end
  it, and its read time is when it was asked); the room loop stamps who spoke on every read that showed the room,
  against the room's known row ids, before the rows are shown; the known row ids (earlier pages included) and the
  baselined rooms only grow; open and close make the status not current at once; a computer change forgets the status,
  the stamps, the known ids and the baselines.
- RoomsHost: runStatus beside runRoom on the same keys; the line computed from the status, the stamps and the
  project's member order (Project.members).
- RoomsScreen: `working` parts drawn above the held notice: SweepDots at 12 dp (no label, so hidden from TalkBack),
  then the words with names bold, merged into one TalkBack line.

## Not ported

The board's wave dots (LayerWaveDots): Android has only the sweep loader, the app's one dots view, so the line uses it
small. The iPhone's line sits in the room's own list on the UIKit path (WorkingStrip); here it is one line above the
held notice, as its SwiftUI path.

Who spoke: the poller keeps, per room and across visits, every row id the room has shown (newest-page reads, partial
ones included, and earlier pages), and a new agent post is one not among them; a room counts them only after one whole
read (ROOM_SPOKE_SEEDED). The iPhone compares with the rows shown instead; a growing set means a short partial page, an
earlier page or a re-read never makes an old post look new (the board's per-speaker time check has the same aim), and
a reply landing between a visit's status ask and its first room read is still stamped.

## Tests

- RoomsLogicTest: stateProject parsed; workingNames (member order, this project only, unattributed nowhere, spoke
  since left out); the line's three shapes and bold parts; newSpeakers and stampSpeakers (first read, the person's
  post, partial reads and the baseline); spokeSince strictness; statusAfterRead and statusCurrent (two misses kept, a
  third not, nothing read this visit).
- RoomsPollerTest: runStatus reads api/status and is current once a read lands; a new visit waits for its own read;
  a run ends not current, and a cancelled run that ends late leaves the newer run current; opening a room draws no
  line before its own status read; the room loop stamps a new agent post after a baseline; known ids survive a visit;
  a short partial page and an earlier page are never news; a computer change forgets the status, the baseline and the
  known ids.

## Not in this piece

The tab bar and the mid-load Projects press (piece 4).
