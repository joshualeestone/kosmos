# roomblank-9644: kosmos#9644 slice 1

The plan for the whole card (rooms on the new message list) is `.claude/plans/roomuikit-9644.md` (first named roomlist-9644.md). This branch is its
slice 1 only, as agreed with Angel (m8208): before any move, a project room counts its showings and blanks the way a
chat does, and offers a blank as a report the person sends to their own computer.

**Done when**
- A room's showing goes to the board's own room block (POST /api/phone/room-open), never a chat's.
- A showing's first rebuild shows "This room went blank and was rebuilt." with Send what happened; the check mark
  only on the computer's answer; sent as list room; numbers and event names only, never a post's words.
- Counts and reports go only to the computer they were made on.
- Board tests, room and main logic suites, build-for-testing, and RoomDiagSendUITests on CI pass.

Stacked on sendwhat-9634 (#9642); rebased onto main once that merges, then its own PR.

## Review loop (rounds 1 to 7 are in the commit messages, "#### Iteration N")

#### Iteration 8
**Reviewer model:** sonnet (final round, whole branch)
- 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs. Converged.
- [NIT] room wiring checked by source pins; the chat's tests are the same kind. Kept.
- [NIT] the UI test forces the banner; a real rebuild to banner rests on pins. Kept (a blank cannot be made on demand: 0 in 15).
- [NIT] a chat's first showing after the room's mark clears the ring, and the report then takes the whole ring. Kept: event names only.
- [NIT] no reset on a background with the room hidden. Safe: every route that hides it sends or carries the count.

Status: converged after 8 rounds (opus and sonnet alternating). Room 1250/1250, main 2944/2944, board 18/18, build-for-testing.
The proof is written after the rebase onto main (once #9642 merges), with validation on that tree.
