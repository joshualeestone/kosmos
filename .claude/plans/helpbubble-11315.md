# helpbubble-11315: the help bubble, out of the way on a phone (kosmos#11315)

## Done when
- On a phone's width the bubble is gone while the page goes down and back on the first scroll up, at the top, and whenever a
  reply is waiting. On a computer it never moves for a scroll.
- It is held by the bubble's own browser check (B33), with a control at a computer's width.

## Decisions
- Split, 2026-12-16 21:25 CST. This branch began as two changes. The other, a "?" in place of the guide's photo, is on
  `helpicon-11315` (d8e1443c5) and waits for Josh: the photo is a design he approved (#3034, #4230), and he has the pictures.
  Nothing about the photo changes here.
- No new setting. The Kosmos Guide switch already removes the whole bubble.
- "Away" is a class, not `hidden`: `hidden` is how the page says the assistant is off, and everything that reads it would
  take a scroll for that.
- Only the person's own scroll (a finger or a wheel) sends it away. The page scrolls itself to a new line and over the
  keyboard, and a screen reader scrolls as it reads; none of those may take the help button from somebody.
- A phone on its side is wider than 40rem and keeps the bubble, as a computer does.
- The dodging in asbLift is unchanged. It is what puts the bubble over a list's text on a phone, and on the way down the
  bubble is now gone; a person who scrolls up can still meet it there, over the edge of a line.

## Weakest premise
That a button which leaves on the way down is still found. It comes back on the first scroll up, as a phone's own bars do.

## Not here
- The iPhone and Android apps' own screens. They show the board's pages, where this applies.

## Review round 1 (sonnet, blind)
Rounds 1 and 2 read both halves, before the split. Fixed, each with a B33 check: the bubble stayed away after the chat was opened and closed, and
lost the keyboard with it; the page's own scrolls hid it; the X could stay without it. It now finds its place again as it
comes back.

## Review round 2 (opus, blind)
No blocker. Fixed, each with a B33 check: switched on far down a page it did not show; springing back from the end of the page
brought it back over the list; on a computer a scroll moved it without its "Need help?". Left: TalkBack's two-finger scroll may count as a finger, untested; one scroll up brings the button back.

## Review round 3 (sonnet, blind, on this half alone)
No blocker. Fixed: no check held the bubble being switched off WHILE it is away; now one does, and it fails without the line.
Left, on purpose:
- Somebody who has tabbed to the bubble in a narrow window and then turns a wheel loses the focus ring with it. Holding it there
  for focus would pin it on an iPhone after every closed chat, where the focus is put back on it.
- It is the window's width, not the device: a computer window narrower than 40rem acts as a phone, as the rest of the page does.
- Only a waiting reply brings it back by itself. A sign-in that ended while it is away is seen on the first scroll up.
