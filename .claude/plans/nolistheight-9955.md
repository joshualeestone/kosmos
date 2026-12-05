# nolistheight-9955: the blank-list checks do not count a list the keyboard leaves no height (kosmos#9955)

## Finished looks like
A chat or room whose list the keyboard squeezes under 1 pt (landscape with the keyboard up: Josh's 12-04 17:28 capture
read "list 814x0, keyboard 309") raises neither the "no message on screen" diagnostic nor the blank-list ring
(#8053); once the list has height again, the chat's check runs again. A list with no height and the keyboard DOWN is
still checked, since a collapse there is a fault.

## Decision
One pair of rules in BoardLogic, Board.squeezedByKeyboard(listHeight:keyboardUp:) and Board.squeezeEnded(before:after:),
read wherever the app acts on a list with no row on screen: the chat's two diagnostic arms and their delayed re-checks,
the keyboard-settled look's three rebuild arms, diagCapture's later-blank arm, both blank rings, roomBlankLook, and both
blank counts (ChatOpenCount). "Keyboard up" is Board.keyboardCover, the end frame's height on screen, in the chat and the
room alike. A squeeze ending, by any route, looks again.
Rejected: keying on height alone (would silence a genuine collapse); a landscape layout change (see the card: about
100 pt is left by the keyboard on a 15 Pro Max, so a cap buys a sliver of one bubble).
Weakest premise: that the list's height (diagViewport, threadHeight) and the keyboard value are current at each check.
Each height is written by the list's own GeometryReader on every size change; the keyboard by will-show and will-hide.
The checks read Board.squeezeHeld: the squeeze, or one that ended under 1.5 s ago on a list not yet laid out again
(a check scheduled before it ends skips that moment; the look after the squeeze, last at 1.8 s, checks it). A list's
first size report (onAppear) goes through the same start/end handling.
Known edges: a chat created with the keyboard already up reads no keyboard (checked as before); a chat kept alive off
screen can hold a keyboard raised elsewhere until will-hide clears it, which errs toward skipping a check only if its
list also has no height. The call sites are SwiftUI views with no unit test; the logic tests pin the rules.

## Steps
1. BoardLogic.squeezedByKeyboard with logic tests and controls (no keyboard: still checked; any height: checked).
2. ChatView: both arms return with one trace line when squeezed; their re-checks require not squeezed; the ring skips
   it; a squeeze ending (Board.squeezeEnded: the list growing, or the keyboard going down, which usually comes first)
   looks again 0.6 s later if no row is on screen. The keyboard value is cleared on will-hide whether or not the chat is
   on screen, so a stale value never reads as a squeeze.
3. RoomView: roomKeyboardUp from will-show (Board.keyboardCover above 0, as the chat) / will-hide; the ring skips a
   squeezed list, and so does the keyboard hold's blank look (roomBlankLook: no rebuild, no #9644 report).
4. ChatView's keyboard-settled look spends no rebuild on a squeezed list, at its look and in both delayed arms, and so
   does diagCapture's later-blank arm; the look after the squeeze checks it. Both lists' will-show handlers record
   the keyboard (uikit and lazy).
   The keyboard value is recorded on will-show whether or not the chat is on screen, so a keyboard that rises while the
   chat exists but is not yet on screen counts. A chat created with the keyboard already up never hears will-show and
   reads 0 (checked as before: the false alarm, not a missed blank).
5. The room looks again (roomBlankLook, 0.6 s, a room with no post drawn) when a squeeze ends, by the keyboard going
   down or the list growing back (roomSqueezeEnded, from will-hide and the list's GeometryReader), as the chat does.

The two chat readers of diagViewport belong to the uikit and the lazy list, and only one is mounted (ChatView: the
conversation body picks one).
6. The board's count of blanks per build (ChatOpenCount): see step 7. "Keyboard up" is Board.keyboardCover: a will-show end frame on screen (below the
   screen, a hardware keyboard with the software one hidden, covers nothing), as AttachMenu reads it.
7. The look after a squeeze waits for the list's height: at 0.6 s, if the list still has none, it looks again, up to
   three looks (1.8 s); past that a list with no height and no keyboard is treated as the fault it is.
   ChatOpenCount owns the whole judgement: it hears the squeeze start (squeezeStarted); a blank that began during it, or
   up to 1 s before it is reported (squeezeSlack: rows can leave in the layout pass first), is not counted if closed
   during the squeeze, and restarts its clock when it ends. A blank already running when the keyboard rose keeps its
   clock either way. The squeeze survives reset, so a showing that opens squeezed is judged the same.
   Out of scope: settledPutBack's past-the-end arm writes an offset on a squeezed list (no rebuild, no count).
   Verified by: the logic tests (the rules, with controls) and a compile; the call sites are SwiftUI views with no unit
   test here, and the simulator is not run on this Mac. The iPhone UI jobs in CI run the chat and room with the keyboard.
8. A squeeze also ends on a will-show whose frame covers nothing (a hardware keyboard taking over), in the chat and the
   room. The room's look after a squeeze needs an active app (one that left gives the look up; the ring still shows a real blank) and uses its own 1 s wait before a rebuild. The chat's
   "keyboard N" in the diagnostic and the shift report's keyboard flag now read the cover (0 for a frame below the
   screen), not the raw frame height.
