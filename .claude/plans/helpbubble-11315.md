# helpbubble-11315: a question mark in the corner, and out of the way on a phone (kosmos#11315)

## Done when
- The help bubble shows "?" and no picture. The guide's picture is still in the chat it opens and beside its switch in Settings.
- On a phone's width the bubble is gone while the page goes down and back on the first scroll up, at the top, and whenever a
  reply is waiting. On a computer it never moves for a scroll.
- Both are held by the bubble's own browser check (B33), with a control at a computer's width.

## Decisions
- No new setting. The Kosmos Guide switch already removes the whole bubble, and the picture has no second use in the corner.
- A typed "?", not a drawn icon: none in the app means help, and the chat glyph is the Messages count's on the same screen.
- "Away" is a class, not `hidden`: `hidden` is how the page says the assistant is off, and everything that reads it would
  take a scroll for that.
- Only the person's own scroll (a finger or a wheel) sends it away. The page scrolls itself to a new line and over the
  keyboard, and a screen reader scrolls as it reads; none of those may take the help button from somebody.
- A phone on its side is wider than 40rem and keeps the bubble, as a computer does.
- The dodging in asbLift is unchanged. It is what puts the bubble over a list's text on a phone, and on the way down the
  bubble is now gone; a person who scrolls up can still meet it there, over the edge of a line.

## Weakest premise
The photo in the corner is a design Josh approved (#3034, #4230). He has the pictures (2026-12-16 18:01 CST); the question mark
waits for his answer, the phone half does not. If he keeps the photo, only the phone half ships.

## Not here
- The iPhone and Android apps' own screens. They show the board's pages, where this applies.

## Review round 1 (sonnet, blind)
No fault in the question mark. Fixed, each with a B33 check: the bubble stayed away after the chat was opened and closed, and
lost the keyboard with it; the page's own scrolls hid it; the X could stay without it. It now finds its place again as it
comes back.

## Review round 2 (opus, blind)
No blocker. Fixed, each with a B33 check: switched on far down a page it did not show; springing back from the end of the page
brought it back over the list; on a computer a scroll moved it without its "Need help?". Three comments still said the picture
is in the bubble. Left: TalkBack's two-finger scroll may count as a finger, untested; one scroll up brings the button back.
