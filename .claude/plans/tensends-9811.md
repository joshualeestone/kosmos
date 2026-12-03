# tensends-9811: the TenSends UI test reads an unreadable frame again (kosmos#9811)

## Why
`TenSendsUITests.testTenSendsInALongChatEachStaysOnScreen` failed on three unrelated PRs on 2026-12-03 (#9729, #9759,
#9763), always "the sent message left the screen as the send settled: (inf, inf, 0.0, 0.0)". That frame is XCTest's
null frame: nothing could be read for the message at that instant. It is not a position.

## What I read (not run: no simulator boots while Josh is at the computer)
- The sample send (`BoardClient`, KOSMOS_SAMPLE_SEND_SLOW=1): the post answers after 1 s, the Mac's own row reaches
  the thread 0.5 s later. The read right after the send comes before that row exists, so the swap is made by the
  chat's reading loop, which turns every 5 s: anywhere from about 1.5 s to 6.5 s after the tap (review 1 traced
  this; my first reading had it wrong). The two rows have different ids (a UUID, and "sample-" plus a UUID), so the
  list takes one row out and puts another in.
- The test sleeps 2 s after each send and then reads the frame ONCE, "with no grace". The swap can fall on that
  read on any Mac. That the row being put in has no frame for a moment is inferred, not seen.

## The change (the test only)
The settled read (`onScreenOnceDrawn`) takes one reading of the message (a snapshot: there or not, and its frame,
together) and takes it again, for 1 s and at least four readings, while that reading gives no frame: a null or empty frame, no matching
row at that instant, or XCTest failing to read the app. A frame that can be read and is off screen fails at once, as
before. Nothing to read for the whole 1 s fails: gone from the list, or a blank that stays, which is what build 78
showed and what this test exists for. A failed reading keeps XCTest's own error in its words.

## Found and not changed here
Because the swap comes up to 6.5 s after the tap, the settled read at 2 s often runs BEFORE the swap, so "still on
screen once the send has settled" is often not measured, and the swap can land during the next send's typing where
nothing checks the earlier message. Making the test wait for the pending row to go first would fix that; it needs a
simulator to get right, so it is on the card, not in this change.

## What finished looks like
The test no longer fails on a single unreadable frame, and still fails on a message that is off screen or blank.

## Rejected
- A longer sleep before the one read: it moves the instant, it does not remove the race.
- Retrying any failure for 3 s: a message that leaves the screen and comes back would pass, and that is the fault
  the test is for.

## Given up, knowingly
Review 1 wanted a message that is not in the list to fail at once (or one that jumps away and comes back would
pass). Review 4 pointed out that the swap may well show as "no matching row" for an instant, in which case failing
at once keeps the flake. Both cannot hold. I chose the 1 s for every reading that gives no frame: a message that
vanishes and is back on screen inside one second now passes. The single read before caught that only when it fell
on the instant. A message that leaves and stays away still fails.

## Weakest premise
That the null frame is the row swap, a moment, and not a blank lasting longer than 1 s. I could not
run it. If it is a real blank, this test now says so ("not on screen 2 s after the send: nothing could be read in 4
readings over 1 s or more") where it used to say "left the screen", and the card stays open for the list.
A second way to be wrong (review 5): the wait stops at the first frame it can read and judges that one. If a row
just put in reports a frame at a provisional place before its final layout, the test fails at once as off screen.
Every failure seen was the null frame, never a readable off-screen one, so this is a guess; if the flake comes back
with a readable frame, this is why.
The card closes only after the test has stayed green across the iPhone runs that follow, not on the merge.
