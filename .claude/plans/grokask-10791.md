# grokask-10791: a message waits while Grok asks the person something

Card: kosmos#10791. Built on looktwice-10797, and that on askhold-10792 (Gemini and Antigravity); same places, same way of keeping a post.

## What was wrong
Grok can put a question to the person with every tool approved, and files no report of it: the card said nothing. Whatever
Kosmos typed then could be recorded as the person's answer. Measured on the real Grok 1.0.41 (the one Kosmos installs) and
1.0.106, sealed (empty home folder, every switch off, no way out to the internet, made-up key, scripted replies on this
computer). The two take typed text differently, so both are recorded and tested.

## What changes
- `status.grokAskReading` reads the question card, only as the last thing on the screen. The card says what is asked.
- Everybody but the person's own conversation with the agent waits (held, or refused with `menuOpen` so a room post is kept).
- The person's words are the free answer, whole. Kosmos opens that field with its own key first, and types nothing unless it
  is open and empty; that works on both versions. Only behind Kosmos's heading, and without
  Kosmos's own notes behind them.
- Kosmos looks again before the Enter (kosmos#10797). The person's words get it only where text is seen standing
  in the free answer of the question they went into. Otherwise they hear that the answer may be lost.
- The person's number goes as one key with no Enter, so it answers one question only.
- Several choices, several questions in one card, or the keys moved to the conversation (Escape): nothing is typed; the
  person answers in the Terminal.

## Seen
With this branch's own sender against both real versions, after review 1 (which found that the look before the Enter held the
person's own words back): the person's words arrived whole, a room's "2" was refused, and with
two questions waiting each number answered its own. An automatic line was held while the question was open.

## Left, stated
- Kosmos's notes are kept off an answer when the board already shows the question. In the moments before that they can ride along.
- A member's place in a project takes the number, not words: there Kosmos puts no heading in front.
- Try again on an answer that was not typed is refused while the question is open, and says to write it as a new message.
- If the question closes just as Kosmos presses that one key, the letter can be left in Grok's prompt.
- Grok gives a question up after a while by itself (30 minutes by its own guide); then the hold is gone with the card.
- Its other cards (a server's form, its feedback form) are not read; not seen.
- A question that draws between the look and the paste still gets the paste: as its free answer, waiting for an Enter that
  Kosmos does not press. While such text stands there Kosmos types nothing more, the person's words included; they send or
  clear it in the Terminal.
- It is read only with its row of keys as the last row. With a notice under that row it would not be seen; not seen to happen.

## Checks
`engine/chat.providerask-10792.test.js`, from real captures in `test-support/grok-screens`.
