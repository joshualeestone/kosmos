# pullrefresh-8046: pull past the newest message to read the chat now (#8046 audit, slice I)

Side branch into android-shell-8046, off 92c49856f6; rebased 2026-12-09 onto 0c9f39bdfb (see Decisions). Audit comment 7470672658, item 10 ("pull to refresh (476-485)");
Liu m9040. Touches the list's container and the poller's caller, not MessageRow.

## What the iPhone does (measured from the source, ios/Kosmos)
- ChatView.swift 476-485, DotsRefresh.swift EndPullDriver, PullRefreshLogic.swift: pulling the chat UP past its newest
  message (its end, at the bottom) shows the dots and runs one `read()`. Counted only while the end marker shows and
  nobody is searching (`endVisible && !searchMode`).
- PullRefreshLogic: a read starts only when a finger lets go at least 72 pt past the end; a fling that bounces past it,
  or a pull brought back under 72 pt before letting go, starts nothing. A light tap when the pull first reaches 72.
  The dots fade in with the pull (pulled / 72), stay at least 0.6 s after letting go, and go after 20 s at the most
  even if the read is still out. While a read from a pull runs, another pull starts nothing (`refreshing`), and none
  starts until the list is back at its end (`settling`).
- In flight: the pull's read is one more `read()`; a read of the 5 s loop already in the air is not waited for. Reads
  are numbered, and an answer older than one already shown is dropped.
- When it fails: nothing of its own. A read with no answer counts toward "not answering" as any read does; a refusal
  is said as the Mac's own words. No toast, no line about the pull.
- The reader's place: EndPullDriver writes no inset and no offset; the list bounces back by itself. A pull never moves
  what is on screen; a read that brings new rows follows only as any read would (the reader is at the end).
- VoiceOver: the chat's pull offers nothing (no accessibilityAction on it; the board's other lists' dotsRefresh has
  "Refresh", the chat does not). The 5 s loop reads anyway.
- The chat closing cancels the pull's read (`cancelRead`), and its answer says nothing.
- The working line goes while the dots can be seen (`dotsUp`, alpha 0.25 and over), so the two never overlap.

## Done when
1. On the chat, with the newest line on screen and no search open, dragging up past the end at least 72 dp and letting
   go runs one read (ChatPoller.readOnce) and shows the dots (SweepDots) under the newest message, fading in with the
   pull, for at least 0.6 s and at most 20 s; a light haptic when the pull first passes 72 dp. A fling, a pull let go
   short of 72 dp, a pull with the end not shown, or one while searching, reads nothing.
2. A pull while a pull's read is still out (or before the list has settled) starts nothing; the loop's own read in
   the air does not stop a pull. The pull's read fails the way any read does (failures toward "not answering", a
   refusal in the Mac's words); nothing else is said.
3. A pull never moves the reader's place: the list's scroll position is not written (the stretch is drawn, not
   scrolled), and the newest line stays where it was once let go.
4. The pure steps (threshold, armed tap, release, fling, refreshing, settling, the dots' alpha, how long they stay)
   are in a tested Kotlin port of PullRefreshLogic; Gradle green through queued-heavy.

## Decisions
- **A NestedScrollConnection on the list's Box**, fed by the LazyColumn's leftover drag past its end (post-scroll,
  UserInput only), not material3's PullToRefreshBox: that one pulls DOWN from the top and draws its own spinner, and
  the chat's newest message is at the bottom. Rejected: PullToRefreshBox under a reversed list (the list is not
  reversed, and reversing it moves every anchor the follow-down and earlier pages rely on).
- **The pull is consumed, and drawn as a translation of the list's layer**, not a scroll: the leftover drag is taken
  by the connection (so the system's stretch does not also draw), and the list is lifted by graphicsLayer, which
  changes no LazyListState. Let go, it eases back. This is how "never moves the reader's place" holds: nothing that
  saves or restores the place is written.
- **TalkBack: no action, as the iPhone's chat; the dots are heard as "Refreshing"** (the iPhone's SweepDots label). The loop reads every 5 s whatever the reader does, so a pull only
  makes a read sooner; nothing is out of reach. Rejected: a custom action on the list (a container that is not a
  TalkBack stop offers no actions), on every message (one more action on each stop, for a read due in 5 s anyway),
  on the title (an action that has nothing to do with the element). Would change my mind: Josh or Liu wanting one,
  then the top bar's name gets "Refresh".
- **The read runs in the poller's scope; the screen only waits on it** (for the dots). The chat closing or rotating, or a
  typed search word (which makes a new list), ends the wait, not the read. An open search row with nothing typed
  does not make a new list; it turns the pull off through `loaded` (pullable). Rejected: the screen's scope, as the iPhone's
  cancelRead: a read cut after it showed a new message and before its /seen leaves that message unread on the board,
  since the loop's next read no longer counts it as new. A pull's read is marked seen as the loop's are, for the same
  reason.
- **A pull that stops counting mid-drag** (a search opens, a new line takes the end off screen) reads nothing on
  release (ChatPull.dropped).
- **A lift of half the finger's drag** (pullDrag 0.5), so 72 dp of lift takes about 144 dp of finger: the iPhone's
  72 pt is the scroll view's offset past its end, which UIKit's rubber band moves at well under the finger's rate.
  Measured on the device: a 200 px drag reads nothing, a 600 px one reads (the AVD's density to be named in the evidence).
- The working line is hidden while the dots can be seen (alpha 0.25 and over), as the iPhone's dotsUp.

- **After the rebase onto 0c9f39bdfb (pendread, tables, waypill, tablelinks, fileslabel merged), 2026-12-09.**
  Conflicts were only both-sides-added (imports, Conversation's parameters and its call), kept both. The merge then
  did not compile: the shell already imports Offset, so this branch's second import was dropped. Sonya's way-through
  guard reads Conversation's call as ending in `onOpenBoard = onOpenBoard) }`, so onPull is passed before it rather
  than editing her test. Otherwise the change is the reviewed one, line for line (interdiff checked). No new review
  loop: the first loop used Splinter's 8 rounds, and the rebase moved no code of this branch beyond those two
  mechanical fixes, which the compiler and the full suite check. The pull handler reads only vertical deltas, so a
  table's sideways scroll (slice H) cannot start a pull. Would change my mind: a reviewer finding an interaction with
  the merged slices that the suite cannot see.

## Weakest part
That the LazyColumn hands the drag past its end to a parent's onPostScroll before Android's stretch overscroll takes it,
so the connection can consume it. Read from Compose foundation 1.7 (the overscroll effect wraps the whole scroll and
gets what the nested parents leave), then SEEN on the AVD (android/evidence/pullrefresh-8046, mid-pull): the list is
lifted, not stretched. RESOLVED.
Known and accepted: while a pull's read is out, or with the search row open, the connection takes nothing, so a drag
past the end shows the system's stretch there, as the iPhone's list still bounces then. Rejected: turning the chat's
overscroll off (LocalOverscrollConfiguration), which would take the stretch from every other drag too.
Not checked on a device: the haptic tick on arming (a tick shows in no screenshot or log here). It is Compose's
HapticFeedbackType.TextHandleMove, its lightest, for the iPhone's light impact; not ChatHaptics, whose feels are a
send's, a decision's and a failure's.
