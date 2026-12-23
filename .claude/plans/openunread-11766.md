# openunread-11766: the open chat's replies are not counted beside the list (kosmos#11766)

## Problem (Josh, 12-23 02:31 CST)
On the unfolded iPhone Duo (list left, an agent's chat right), a new message from the open agent raises a red count on
its own list row, until he taps the agent again.

## Cause (read from the code, not measured on a device)
1. ChatView re-marks the chat seen on every list read with `.onReceive(client.$agents) { _ in markDmSeen() }`, and
   markDmSeen read `client.agents`. `@Published` sends before the property changes, so the closure saw the read BEFORE
   the one that brought the reply: the first read with the reply never moved the Mac's read cursor. The next read (5 s
   later) did, and the read after that (another 5 s) showed 0. So the count showed for one to two polls.
2. Even with that fixed, the read that brings the reply also shows it in the list: the cursor moves only after it.
3. On one column the list is under the chat, so neither is seen. Beside the chat both are.

## Change
- ChatView: markDmSeen takes the published list (`markDmSeen(in: $0)`), so the cursor moves on the read that brings the
  reply.
- BoardClient.chatsShown: each chat on screen by its own id (a @State UUID per ChatView), added in its onAppear and
  removed in its onDisappear; chatOnScreen is the newest one's session. By id, so the order SwiftUI runs one chat's
  onDisappear and the next one's onAppear in (an agent switch beside the list, or the same agent's chat in two tabs)
  never takes away the chat that is showing (review 1).
- The info page pushed over the chat hides it, as `visible` already did (the cursor does not move then either), so the
  count comes back while that page is up and goes again on return.
- Board.noticeCount(_:open:) and agentsTabBadge(open:): the open agent's replies are not counted; its needs-you still is.
  The old one-argument noticeCount stays (the logic tests map over it).
- AgentRow (Agents and Today) and the Agents tab badge pass chatOnScreen.

## Not changed
- The Mac's counts, the app icon's number and the widget (they come from the Mac, whose cursor the chat moves).
- TwoPanes / ListAndOpen (Angel's #9002 area).
- A needs-you on the open agent still counts 1: the card asks about new messages, and a question waiting is a state the
  chat's own acknowledgement (openAckDue) settles on the Mac.

## Tests
- Logic: the open agent's replies are left out, its needs-you kept, other rows unchanged, nil and an unknown name change
  nothing, and the tab badge is the rows as shown.
- UI (DuoFoldUITests, run by ui-sample.sh on the hosted Macs, count 2 to 4): with the Duo stand-in, Dana open beside the
  list shows no count on her row while Cleo's shows 3; opening Cleo, Dana's row counts 1 again and Cleo's shows 1 (her
  needs-you only). The sample has no Mac, so Dana's unread reply stays in every list read: only the phone leaving it out
  can pass. Control: one column, after Back, Dana's row counts 1 as before.

## Weakest premise
That the Duo stand-in (regular size classes on a phone simulator) behaves like the real Duo for onAppear/onDisappear of
the right pane. ios-duo.yml runs only DuoTabsUITests on the real Duo simulator; these run on the stand-in.
