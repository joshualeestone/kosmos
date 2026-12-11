# grokask-10791: a message waits while Grok asks the person something

Card: kosmos#10791. Built on askhold-10792 (Gemini and Antigravity); same two places, same way of keeping a post.

## What was wrong
Grok can put a question to the person with every tool approved, and files no report of it: the card said nothing. Whatever
Kosmos typed then was recorded as the person's answer. Measured on the real Grok 1.0.106, sealed (empty home folder, every
switch off, no way out to the internet, made-up key, scripted replies on this computer):

| Typed | What the agent was told the person answered |
|---|---|
| "The tests are green, have a look" | that sentence, as the free answer |
| "2 files are ready for you" | "Blue"; the rest stayed in its prompt |
| "2" | "Blue" |
| the person's message with Kosmos's heading | the whole message, as the free answer |

## What changes
- `status.grokAskReading` reads the question card, only as the last thing on the screen. The card says what is asked.
- Everybody but the person's own conversation with the agent waits (held, or refused with `menuOpen` so a room post is kept).
- The person's words go through as they did: they are the free answer, whole. Only behind Kosmos's heading, because many a
  single letter at the start is a key on that card.
- The person's number goes as one key with no Enter. With two questions in one turn the Enter landed on the second.
- Several choices, several questions in one card, or the keys moved to the conversation (Escape): nothing is typed; the
  person answers in the Terminal.

## Seen
With this branch's own sender against the real program: the person's words arrived whole, a room's "2" was refused, and with
two questions waiting each number answered its own. An automatic line was held while the question was open.

## Left, stated
- Grok gives a question up after a while by itself (30 minutes by its own guide); then the hold is gone with the card.
- Its other cards (a server's form, its feedback form) are not read; not seen.
- A question that draws between the look and the paste still gets the paste.

## Checks
`engine/chat.providerask-10792.test.js`, from real captures in `test-support/grok-screens`.
