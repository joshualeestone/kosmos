# chatdrop-8055: an open chat keeps its page in every connection state (kosmos#8055)

## Why
Josh, 2026-12-03 4:31 pm: back in the iPhone app, his open chat closed to the agents list one second after the return.
The note read "the screen closed it 1 s after the app came back, probably not a press on back". He reported the same on
11-05 and 11-17. The 11-17 fix kept the page under an open chat only through four brief states.

## What the code did
A chat is a link over the Agents tab's page. Swapping that page for the connection screen closes the link (measured
11-17, WarmReturnChatUITests). The page was still swapped ON PURPOSE in every state except starting, connecting,
computer not answering and live: Kosmos+ not answering, a sign-in the Keychain did not give back, a wait for Allow, a
refusal, no computer. One bad first second after a return in any of those closed the chat.

## What is NOT known
Which state Josh's phone was in at 4:31. The app wrote it only to the phone's own log. This fix does not depend on it:
no state closes the chat any more. The note now names the state, so the next report says which.

## The change
- `Board.keepsPageUnderOpen(open:passing:twoPanes:)`: in one column the page stays under an open chat or task whatever
  the phase. In two panes (an unfolded Duo) the list has a pane of its own, so swapping it closes nothing: there it is
  kept through the brief phases only, as before, and the connection screen shows beside the chat. Agents, Today and
  Tasks all ask it.
- `Board.agentsPage(...)`: what the Agents tab draws, as one function, so a logic test walks every phase.
- Under an open chat a phase that needs the person draws the list marked "Not updating." (not "Checking for updates.",
  which was untrue there); the connection screen shows when the person goes back.
- A chat is closed by an account or computer change in code (the existing forgotten path), by the page swap on a
  Deny, by the sign-in screen, and by a refusal that outlasts its tries (below).
- The closed-chat note ends with the connection's state at the close ("the connection was: Kosmos+ not answering"). A
  close found later names no state: nobody recorded the one it happened in.
- `KOSMOS_SAMPLE_RETURN_FLIP=down` and `=nosession`, sample hooks for the two UI tests.

## The sign-in screen (review 1's blocker, a path that arrives with build 83)
Build 83's native sign-in (#9762) replaces the whole app with the sign-in screen as soon as the board says "signed out".
The board says that both when Kosmos+ refuses the session (certain) and when it simply found NO session to read, which
also happens when the Keychain cannot be read for a moment. The second swapped the tabs away, and any open chat with
them; when the session was readable again the tabs came back on the agents list.
- `BoardClient.signedOutNoSession` says which of the two it was.
- `Board.signedOutStep`: refused, or signed out by the person: the sign-in screen at once, as before. No session read:
  read again after 1 s and 2 s; readable again, the board starts again and nothing on screen moved; still gone, the
  sign-in screen (about 3 s late). Away from the front it waits for the return.
- Review 2: one chain of re-reads at a time (each new episode makes an older chain stand down); the board is started
  again at most twice per episode, so a session this check reads while the board's own run misses it cannot loop; away
  from the front nothing is decided, a readable session included; "in front" is read from UIKit at that moment.
- Review 3: the restart cap is per stay in front (zeroed on each return and when the board goes live); the check
  also runs when the app becomes active, so a wait at launch never ends with nothing pending; Today keeps its page as
  one column on every phone; a chat held in a state where the computer is not the reason says the state and the way
  back (reworded in review 5, see Decisions).
- Review 4: after starting the board again, one more look a second later, so a start that reads no session again
  without a visible phase change is still decided; a stale run never rewrites the no-session flag.
- Kept after review 4: at the restart cap with a readable session the sign-in screen comes up, and the next return
  takes it down and tries again (once per return, not a loop). Tasks with no list read draws its loading state under
  a held page.
- Open after review 3: no test toggles the Tasks tab on a return (Josh's 4:31 pm note named the return as the last
  change, which counts against it for that drop, not for every drop).
- Not covered by a test: the scheduling itself (the delays, the episode number). The decision table is; the UI test
  covers the one-second case end to end.
- Josh's 4:31 pm drop was on build 81, which has none of this (Splinter, by ancestry), so this is not what he saw. In 81
  the same unreadable read ended in the Agents page being swapped, which the page keeping above now covers.
- Not measured: how often a session is unreadable on a return. It is stored readable after the first unlock, so it
  should take a passing system error.

## Tests
- Logic: all 14 phases, one column, chat open, list read or empty: a list. No chat open: the connection screen (the
  control). Two panes: the connection screen for the phases that need the person, the list through the brief ones.
  `signedOutStep` in each arm. The words under a held list.
- UI (WarmReturnChatUITests, 5): a plain return; through a reconnect with no agents; through Kosmos+ not answering;
  through a second with no session to read; a chat opened during the first connect. See the pull request for which ran.

## Decisions
- Rejected: adding more phases to the brief list one by one. That is how the Keychain case stayed "not covered".
- CAUSE OF THE 12-03 DROP NOT FOUND. The fix-off control (12-03 19:12, the branch with keepsPageUnderOpen and
  signedOutStep switched off, the same five return tests on one simulator, iOS 27.0): the no-session return FAILED, as
  it should (the sign-in screen replaced the app), so that half is proven both ways. The return through "Kosmos+ not
  answering" PASSED with the fix off, and its screenshot shows the chat open: a one-second swap to the connection
  screen with the list read did not close the chat there. So keeping the page in the states that need the person is
  not shown to be what closed Josh's chat on build 81. It stays in the branch because it is his ruling (12-03 4:34 pm:
  "an open chat keeps its page in every state"), not because it is a measured fix. His phone's note for 4:31 pm says
  the screen itself closed the chat 1 s after the return, with the return as the last change (so not an account
  change, a rebuilt tab, the Tasks tab, the sign-in screen or the lock); build 81 did not record the connection's
  state, and the board holds no record of it either: not covered by any record we hold.
- Weakest premise: that a page swap is the only thing that closes the link one second after a return. If something else
  does (the tab view rebuilt, the two-pane layout flipping), this does not fix it; the note's state word will show
  "live" for such a close, which is how we would know.
- What the chat shows while a state that needs the person waits under it (review 5): once its own reads fail, a line
  in that state's own words (BoardClient.Phase.heldChatLine), with "Go back to see how" or "do it" where going back
  shows the screen that fixes it, and "Kosmos keeps trying." in the five states waiting can cure (Kosmos+ not
  answering, no computer found, the computer not taking sign-ins, and the two refusals). In those the open chat starts the board again
  by itself after 15, 30, 60 and then every 120 s, in front only, because Try again is on the screen the chat covers.
  These words have had no copy pass from Josh.
- A chat still closes on Deny (the computer's owner turned this phone away). Josh's ruling keeps the page in every
  state but "a real account or computer change", and Deny is that change; main closed the chat there too.
- The two refusals ("the computer refused", "Kosmos+ refused") are held and tried again, because the app's own screens
  say they can pass ("Try again in a moment"; a computer just restarted refuses until it knows its account again).
  Splinter's ruling (12-03 18:59): a phone that was really removed must not keep a conversation on screen because the
  removal looked like a passing refusal. Two parts:
  (a) Can a removal be told apart? Kitty read the relay (12-03 19:02): at Kosmos+ a removed phone gets a 401, the same
  as any sign-out, never a passing refusal; at the computer's gate it gets the same 403 as a passing refusal, with the
  reason only in the gate's log. So it CAN be told apart, by asking Kosmos+. The chat's try is Try again's own call
  (`retry()`), which asks Kosmos+ for the computer afresh: a removed phone meets the 401 there, is signed out, and the
  sign-in screen closes the chat, 15 s after the refusal. A passing refusal gets its answer and the chat stays. Read
  from the code on both sides, not run on a device. Not known: what Kosmos+ answers for a deleted or suspended
  account; if that is a 403, part (b) is what closes the chat.
  (b) Either way, a refusal gets 5 tries (15, 30, 60, 120, 120 s), then the page under the chat is released
  (`heldGaveUp`), which closes the chat and takes the conversation off the screen, as a Deny does. Not covered: in two
  panes and in a chat opened from a project room, where no page is held, the chat is not closed by this.
- What stops the tries under a held chat, all of it: the chat closing or leaving the screen (the loop is the chat's
  own task); the state clearing; the app not being in front (locked, backgrounded, behind a system sheet: nothing is
  started, it looks again every 2 s); and a limit, 20 tries (about 37 minutes) in the states plainly outside this
  phone and 5 for a refusal (15, 30, 60, 120, 120 s, about 6 minutes, then the chat closes). After the limit the line says "Go back to try again." instead of "Kosmos keeps trying."
  The count starts over only when the board is live again. So a phone left unlocked on a dead chat overnight stops
  asking after about 37 minutes.
- Review 8: a refusal's give-up releases the page only while the phase is a refusal, and the person's own Try again
  starts the count over. While one of the chat's own tries is in flight the line reads "Not updating. Trying again."
- Accepted, review 8: each try is Try again's own call, which signs in to the computer afresh. On a computer that has
  not allowed this phone that can raise an Allow prompt on it, as the button would; the tries stop there, because a
  wait for Allow is not a state they run in. Not measured on a device.
- Not covered by a test: the client's own counters (the count, the give-up, the reset on live and on Try again). The
  step they follow is a pure function with checks (Board.heldStep).
- A computer that says why it is not taking sign-ins is not tried again: its reason is shown in the chat, as its own
  screen shows it.
- The retry's pace is one counter on the board client, so two chats alive at once do not double it.
- Not covered by a UI test: the board starting again once the session reads (the simulator has no stored session, so
  the sample recovers by its own start), and the sign-in screen coming up when the session never returns. Both are in
  the logic table only.

## Not done here
- Sending the cause and state to the computer without a tap (Splinter 12-03): a follow-up; the send can fail in exactly
  these states, so it needs a retry design.
