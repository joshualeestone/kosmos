---
pre_challenge: true
method: challenge-loop
branch: roomuikit-9644
diff_hash: 538892810e313f12f0d52383199bc0e9e9ba158ecdab7eed020ee2a9f4fcbd5a
validation: passed (validation-log hash faf293924c83, 2026-12-04 21:18 CST; iOS logic tests 3075/3075; room and sweep pins pass)
subdir_audit: passed
timestamp: 2026-12-05T03:18:45Z
iterations: 13
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 13
**Converged:** Yes (iteration 13 found NITs only, all deduplicated or accepted)
**Reviewers:** fresh blind agents, Sonnet and Opus alternating (1 S, 2 O, 3 S, 4 O, 5 S, 6 O, 7 S, 8 O, 9 S, 10 O, 11 S, 12 O, 13 S)
**Findings by iteration (actionable):**
- 1: [BLOCKER] 1 fixed; [WARNING] 4 (3 fixed, 1 deferred); [CONVENTION] 2 (1 fixed, 1 accepted)
- 2: [BLOCKER] 2 fixed; [WARNING] 5 (4 fixed, 1 deferred); [CONVENTION] 2 (1 fixed, 1 deferred)
- 3: [WARNING] 3 (2 fixed, 1 deferred); [CONVENTION] 2 (1 fixed, 1 rejected)
- 4: [WARNING] 2 (1 fixed, 1 deferred); [CONVENTION] 2 (1 fixed, 1 deferred)
- 5: [WARNING] 3 fixed
- 6: [WARNING] 4 fixed
- 7: [WARNING] 2 (1 fixed, 1 deferred); [CONVENTION] 1 accepted
- 8: [WARNING] 1 fixed
- 9: [WARNING] 4 (3 fixed, 1 accepted as deferred)
- 10: [WARNING] 2 fixed; [CONVENTION] 1 fixed
- 11: [WARNING] 2 fixed
- 12: [WARNING] 1 fixed
- 13: none (NITs only)
**Asked (awaiting user):** 0

The per-finding ledger (what each was, what was done, and why for every deferral) is the plan's (.claude/plans/roomuikit-9644.md) "Review ledger, slice 1",
copied below.

### Review ledger, slice 1
- R1 BLOCKER fixed: after a cold open the list's one "at the end" came before the posts, so settledAtBottom never set and the top never asked for earlier pages. Now settled on the first read, on reopen, and a settle with the top showing asks.
- R1 WARNING fixed: the archive's and search's entry/exit handlers lived inside the old list, which is built with the change already made; they now sit on the choice (roomList).
- R1 WARNING fixed: the top no longer retries over the "could not load earlier messages" line; that is the person's button.
- R1 CONVENTION fixed: the far-up check also asserts posts are still drawn, so a blank cannot pass it.
- R1 WARNING deferred (slice 2): no room blank report on the new list (the chat's diagCheckUIKit has no room twin yet). The board's open count (roomDrawn, openCount) still runs. Rejected for slice 1: porting the lazy list's roomBlankLook, whose rebuild is the blank Josh sees.
- R1 WARNING deferred: VoiceOver focus after a reply jump in a hosted cell is unproven (ChatView never set it there). At worst no focus move; the jump and flash work regardless.
- R1 CONVENTION accepted: the older room checks keep checking the old list (sample runs default to it), the list behind the Settings switch.
- R2 BLOCKER fixed: two checks looked for a Post button by the text box's label; now `composer-send`.
- R2 BLOCKER fixed: the sample room drops a post at once; KOSMOS_SAMPLE_ROOM_KEEPPOST=1 (Debug) keeps it on its way, so the checks see where it is drawn. The swap to the computer's row is not staged (Mona's KOSMOS_SAMPLE_ROOM_SLOW is the stage for late arrivals).
- R2 WARNING fixed: the box is found by its label (the placeholder goes once it holds words).
- R2 WARNING fixed: opening the magnifier alone no longer swaps to the old list; only a search that filters does.
- R2 WARNING fixed: the earlier-pages failure line uses ChatList's "earlier-failed", drawn in place over a reader at the top.
- R2 WARNING fixed: each swap between lists bumps the epoch and clears roomDrawn, so a stale look or cell never counts for the other list.
- R2 NIT fixed: "room-failed" is after the newest for ChatList's focus code.
- R2 C1 fixed: conflict markers from the plan cherry-pick removed (the newer text kept).
- R2 C2 deferred: no check stages earlier pages or the reply jump on the room (the sample room has no older cursor). Slice 2 adds a paged sample; until then this logic is reviewed, not run.
- R3 WARNING fixed: a page that changes nothing tells the list nothing; a reader still at the top is asked once more a second later (the chat's backstop), never more than once.
- R3 WARNING fixed: closing the magnifier asks for earlier pages if the reader was left at the top.
- R3 WARNING deferred (same as R2 C2): paging, the reply jump and the pending-to-row swap have no running check yet; shipped on by default because the old list is the one blanking (Splinter 19:18), with the Settings switch as the way back.
- R3 CONVENTION fixed: test 3's comment no longer claims a sample answer.
- R3 CONVENTION rejected: "review N" in comments is this repo's practice for tying a line to its reason.
- R3 NIT accepted: each swap builds the new list twice (onChange bumps the epoch after the build); harmless, the callbacks carry the same values.
- R4 WARNING fixed: putting away a search that had already been cleared left the room unsettled (no rebuild to settle it), so earlier pages stopped; the choice's handler now settles at once at the end, else a second later, as the old list did.
- R4 WARNING deferred (slice 2): the room open count does not say which list drew a showing (the chat has its own route per list). Needs an engine change; until then a build's room count is read as the new list's, since the switch is on by default.
- R4 CONVENTION deferred: no sample escape to test the Settings switch reaching the room (the chat's KOSMOS_SAMPLE_UIKITLIST_SWITCH); slice 2.
- R4 CONVENTION fixed: a comment says the room switch is deliberately not in the chat switch's launch note.
- R4 NIT accepted: the reply jump is not animated on the new list (centred, laid out, centred again once; an animation would read estimated heights). The flash still marks the post.
- R4 NIT accepted: a jump while a finger is on the list does not move it (as a finger on the chat list is never moved).
- R5 WARNING fixed: the choice's search handler no longer runs while the archive is open (it was clearing the old list's own flag), and loadOlderUIKit asks only while the UIKit list shows.
- R5 WARNING fixed: a landing hold as the chat's slice 16: a top reading queued before a page landed does not ask again; released when the list reads its top after the landing, or by the one-second backstop.
- R5 WARNING fixed: the settle trigger no longer retries over the "could not load" line.
- R5 NIT accepted: the flash and focus run when the jump could not move (as the old list for a post not loaded).
- R5 NIT open to CI: the post checks rely on BubbleText exposing its words (a failure there is loud, not a false pass).
- Mona 20:11 (m9832): her slow-first-read stage (KOSMOS_SAMPLE_ROOM_SLOW=3) did NOT reproduce the blank on the old list, with or without her self-repair. So there is no reproducing stage to prove the move against; slice 1's proof is RoomListUITests on the new list (positive behaviour), not a before/after on a staged blank.
- R6 WARNING fixed: the room cells no longer add the old list's 12 pt sides on top of ChatList's 16 (link cards overflowed on 375 and 390 pt phones).
- R6 WARNING fixed: room cells carry .id(item.id) as the chat's rows, so a reused cell is a new row (appear, thumbnails, state).
- R6 WARNING fixed: the landing hold ends a second after each landing (keyed to that landing), the backstop's own ask included, so a landing that changes no ids never holds the top.
- R6 WARNING fixed: the "could not load" line and the archive boundary are hidden under the magnifier, as the old list did.
- R6 NIT accepted: the new list's top inset is ChatList's 12 pt (the old list's 8).
- R7 WARNING fixed: rowsPart (the old list's note of which rows it last drew) is set again on every swap, so a filtered search then the archive then back does not double the archive's scroll to its end.
- R7 WARNING deferred (same as R2 C2): earlier pages on the room list have no running check; correct while RoomStore stays on the main actor (it is @MainActor), which is what makes the landing count and the rows one update.
- R7 CONVENTION accepted: @State roomUIKit's initial read runs on each init (one UserDefaults read; @State keeps the first).
- R7 NIT fixed: the far-up check waits for a drawn post instead of reading once.
- R7 NITs accepted: goToCount used on a refused jump (as R4/R5); heldByFocus cleared by the next at-end; a post in the same transaction as a swap; idempotent handlers on both sides.
- R8 WARNING fixed: flashed, adding, addFailed and fileStates were read only inside hosted cells, built outside the room's body, so SwiftUI might not redraw on a change (the reply flash never clearing). threadUIKit's body now reads them, and ChatList's apply reconfigures the visible cells on every update. The chat's conversationUIKit reads fileStates the same way: a follow-up card, not this slice.
- R8 NIT accepted: the line cells have no 3 pt vertical padding (visual, up to 6 pt tighter than the old list's spacing).
- R8 NIT accepted: the one-second settle after a search is put away does not check `visible` (harmless, settles off screen).
- R9 WARNING fixed: the choice's archive handler stands down under a filtering search (the old list is already up and places the reader itself), so one change no longer runs two handlers in an undefined order.
- R9 WARNING fixed: a top reading during a page's load (a new post's apply) no longer releases the landing hold.
- R9 WARNING fixed: before the room's first read the new list shows the loading dots, never an empty screen.
- R9 WARNING accepted (as R2 C2): the checks keep the post on its way; the swap to the computer's row is not staged.
- R9 CONVENTION/NITs accepted: as R4, R5 and R7 (refused jumps, layout inside the update, two builds per swap).
- R10 WARNING fixed: a cold open no longer asks for an earlier page at once (the settle ask read a top reading from when the list held only the dots); topRead asks once the rows land. A swap clears olderShowing, so the new list reads its own top.
- R10 WARNING fixed: opening the archive from the new list unsettles the room before the swap (and settles it back if the archive did not open), so the archive's fresh top never asks for a page before its opening scroll.
- R10 NITs fixed: the backstop does not release the hold during a load; the search-put-away ask checks the hold; a duplicated comment.
- R10 C1 fixed: the plan's pin note says 5.
- R11 WARNING fixed: a short room whose top already shows is asked again when the room settles, 0.3 s later so the list's reading of its rows (not the dots-only reading of a cold open) decides.
- R11 WARNING fixed: no earlier page is asked while the room is not on screen.
- R11 note for slice 2: ChatList's hosted cells carry only the message-actions and pane-width environment, so \.roomArchived reads false there; true only in the archive, which is still the old list. Carry it when the archive moves.
- R12 WARNING fixed: the archive opened from the new list is a freshly built old list whose own archive handler never runs; its first appearance now makes that handler's two end moves (iOS 16 to 25 needed them: one scrollTo can land short).
- R12 NITs accepted: a failed archive open from the boundary row stays unsettled (nothing to load there today); an ask refused while off screen is not repeated on return until the reader moves.

## Restamp
The plan file was renamed from roomlist-9644.md to roomuikit-9644.md (the branch's name, which the PR gate looks for); no code changed.
