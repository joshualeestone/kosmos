# tensends-9811: the TenSends UI test reads an unreadable frame again (kosmos#9811)

## Why
`TenSendsUITests.testTenSendsInALongChatEachStaysOnScreen` failed on three unrelated PRs on 2026-12-03 (#9729, #9759,
#9763), always "the sent message left the screen as the send settled: (inf, inf, 0.0, 0.0)". That frame is XCTest's
null frame: nothing could be read for the message at that instant. It is not a position.

## What I read (not run: no simulator boots while Josh is at the computer)
- The sample send (`BoardClient`, KOSMOS_SAMPLE_SEND_SLOW=1): the post answers after 1 s, the Mac's own row reaches
  the thread 0.5 s later, and the next read swaps it in for the pending row. The two rows have different ids, so the
  list takes one row out and puts another in.
- The test sleeps 2 s after each send and then reads the frame ONCE, "with no grace". On a loaded Mac the swap can
  fall on that read: the words are then in a row with no frame yet.

## The change (the test only)
The settled read (`onScreenOnceDrawn`) reads again, for at most 3 s, while there is no frame to read. A frame that
can be read and is off screen fails at once, as before. A message with no frame for the whole 3 s fails: a blank
that stays, which is what build 78 showed and what this test exists for.

## What finished looks like
The test no longer fails on a single unreadable frame, and still fails on a message that is off screen or blank.

## Rejected
- A longer sleep before the one read: it moves the instant, it does not remove the race.
- Retrying any failure for 3 s: a message that leaves the screen and comes back would pass, and that is the fault
  the test is for.

## Weakest premise
That the null frame is the row swap, a moment, and not a blank lasting longer than 3 s on a loaded Mac. I could not
run it. If it is a real blank, this test now says so in its own words ("no frame could be read for 3 s") in place
of the old misleading "left the screen", and the card stays open for the list.
The card closes only after the test has stayed green across the iPhone runs that follow, not on the merge.
