# tensends-9811: the TenSends UI test reads an unreadable frame again (kosmos#9811)

## Why
`TenSendsUITests.testTenSendsInALongChatEachStaysOnScreen` failed on three unrelated PRs on 2026-12-03 (#9729, #9759,
#9763), always "the sent message left the screen as the send settled: (inf, inf, 0.0, 0.0)". That frame is XCTest's
null frame: nothing could be read for the message at that instant. It is not a position.

## What I read (not run: no simulator boots while Josh is at the computer)
- The sample send (`BoardClient`, KOSMOS_SAMPLE_SEND_SLOW=1): the post answers after 1 s, the Mac's own row reaches
  the thread 0.5 s later. The read right after the send comes before that row exists, so the swap is made by the
  chat's reading loop, which turns every 5 s: anywhere from about 1.5 s to 6 s after the tap (review 1 traced
  this; my first reading had it wrong). The two rows have different ids (a UUID, and "sample-" plus a UUID), so the
  list takes one row out and puts another in.
- The test sleeps 2 s after each send and then reads the frame ONCE, "with no grace". The swap can fall on that
  read on any Mac. That the row being put in has no frame for a moment is inferred, not seen.

## The change (the test only)
The settled read (`onScreenOnceDrawn`) reads again, for at most 1 s, while the message is in the list with no
frame to read. A frame that can be read and is off screen fails at once, as before, and so does a message that is
not in the list at all. A message with no frame for the whole 1 s fails: a blank that stays, which is what build 78
showed and what this test exists for.

## Found and not changed here
Because the swap comes up to 6 s after the tap, the settled read at 2 s often runs BEFORE the swap, so "still on
screen once the send has settled" is often not measured, and the swap can land during the next send's typing where
nothing checks the earlier message. Making the test wait for the pending row to go first would fix that; it needs a
simulator to get right, so it is on the card, not in this change.

## What finished looks like
The test no longer fails on a single unreadable frame, and still fails on a message that is off screen or blank.

## Rejected
- A longer sleep before the one read: it moves the instant, it does not remove the race.
- Retrying any failure for 3 s: a message that leaves the screen and comes back would pass, and that is the fault
  the test is for.

## Residual, named by review 2
A message not in the list fails at once (review 1: or a message that jumps away and comes back would pass). If the
swap ever shows as a moment with NO matching row, not a row with no frame, the flake returns as "gone". The four
failures seen were all null frames, and the list changes rows in one update, so I expect no such moment; not measured.

## Weakest premise
That the null frame is the row swap, a moment, and not a blank lasting longer than 1 s. I could not
run it. If it is a real blank, this test now says so in its own words ("no frame could be read for 1 s") in place
of the old misleading "left the screen", and the card stays open for the list.
The card closes only after the test has stayed green across the iPhone runs that follow, not on the merge.
