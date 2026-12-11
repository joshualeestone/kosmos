# askhold-10792: a message waits while Gemini or Antigravity asks the person something

Cards: kosmos#10792 (Gemini), kosmos#10793 (Antigravity). Grok is #10791 and not in here.

## What was wrong
Both programs can put a question to the person themselves, also when every tool is approved. Kosmos typed messages into
the open question. Measured on the real gemini-cli 0.61.0 (sealed folder, made-up key, scripted replies):

| Typed | What the agent was told the person answered |
|---|---|
| "The tests are green, have a look" | "o" |
| "2 files are ready for you" | "Blue", the second option |
| "2" | "Blue" |
| Escape | nothing: the turn is cancelled, and no hook fires |

Also measured there: with two questions in one turn ("1 of 2") one number answered both, and a number sent while the person
was writing the free answer ("Te") became "Te2". So neither takes a number from Kosmos.

## What changes
- `status.geminiAskReading` reads Gemini's question off the screen: only as the last thing on it, with its footer.
- The card says what is asked; the page already shows a question it finds and how to answer by number.
- `chat.providerAskRefusal`, beside Claude's menu in the two places that rule lives: automatic senders hold (`heldBy: 'menu'`,
  rooms keep the post), everything else is refused with `menuOpen`, so a person's room post is kept and told afterwards by
  kosmos#10782's own code. No second way of keeping.
- The person's number, in a conversation of their own with the agent (its page, or its place in a project), goes as that number alone, one key and no Enter (`mayAnswer`). Before, Kosmos's usual words
  went in front of it and the question took a letter of those.
- When it lets go. Gemini: when the question is off the screen. Its report alone would hold for ever after Escape, so
  `status.geminiAskEnded` also ends that report on the card once the prompt is back.
  Antigravity: when its report ends, the agent restarts, or its prompt is back on the screen.

## Seen, and only read
- Gemini: seen, with this branch's own sender against the real program at 80 columns: words refused and nothing typed, a room
  post of "2" refused, an automatic line held, the person's "2" answered "Blue", the next message typed. The form with
  several answers: everything waits, and the person answers in the Terminal.
- Gemini 0.73.0: its recorded screens have the same forms; not run.
- Antigravity: READ in its hook's contract (PreToolUse and PostToolUse of `ask_question`), not seen. agy is not run on this
  Mac. A person who uses it can show it later.

## Left, stated
- Each look is one more screen read for a Gemini agent, in every state: its card can still read idle when a question draws.
- A question that draws between the look and the paste still gets the paste (one read right before, as for every other rule).
- Somebody who turned Gemini's `collapseDrawerDuringApproval` off has the prompt under the question. It is then taken for a
  question only while Gemini's own report says one is open; before the board's next look, a message can still get in.
- With Gemini's full-screen mode (`useAlternateBuffer`) its scroll bar may stand beside the box; not seen, not handled.
- A draft in Gemini's prompt hides the words its prompt is known by; the card then keeps "needs you" until the turn ends.
  Messages are not held by that: they go by the question, not by the card.

## Checks
`engine/chat.providerask-10792.test.js`, from real captures in `test-support/gemini-screens`. Each rule was broken on purpose
and a test failed: the framing, `mayAnswer`, the highest number, several answers, several questions, the automatic hold, the
ended report.
