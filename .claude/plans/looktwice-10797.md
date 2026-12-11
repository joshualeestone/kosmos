# kosmos#10797, part 1: Kosmos looks again before it presses Enter

## What was wrong
`typingGate` looks for an open question before the text is typed. Then comes the paste and a gap of up to 2 s, then the
Enter. A question that opened in between took that Enter as its answer, and the line was reported as placed.

## What this does
- One place for every provider: `questionOpen` (the three readers `menuHeldVerdict` already asked) is asked again in
  `finishSubmitSteps`, right before the Enter, and again if the box can no longer be read during the
  looks at a folded paste.
- Open: no Enter. The sender gets UNCONFIRMED with `unsubmitted` and a sentence saying it was not sent.
- Claude Code: the line is remembered as any line left unsent (#6436), so the existing retries send it once its box is
  back and shows the whole of it. They already refuse while a menu is up.
- Codex, Gemini, Antigravity: their box cannot be read, so nothing is promised. The sender is told that Kosmos does not send
  it later.
- A question can also swallow the text. So every sender is told it may be lost and to ask before sending it again, and
  `kosmos msg` says "Not told" instead of telling them to wait for an answer.
- Antigravity's question is known from its own report only, so the report is read again; only one made since the send
  began counts (not seen on a real screen).
- An agent that never took a turn is also asked for a numbered startup menu, as before typing.
- The person's one-key answer (`answer === 'key'`) goes into a question that is meant to be open and is not asked.

- Claude Code's usage-limit menu on an agent whose card says limited was there before the text, and the person's message may
  answer it: its Enter is pressed as before. With a second marked row on the screen it is not.
- A kept room post whose line was typed but got no Enter is not counted as told; it is told once the question has closed.

## Cost
Claude Code whose input box holds text: no extra read. Otherwise at most one screen read per send, two
for an agent that never took a turn.

## Left, for part 2
- The look makes the window much smaller; it does not remove it. A question that opens at the very moment of typing or sending
  can still be answered. Seen once.
- What happens to a text that was already typed when the question opened. The sender is told to ask before sending it again.
- The handoff reminder (engine/autohandoff-sweep.js) repeats whatever was not confirmed. That is its rule for every such line,
  on purpose: twice is better than never.
- Grok's question has no reader on this branch (kosmos#10791). Once it has one, it is asked here too.

## Seen on the real programs
- Gemini 0.61.0, by a colleague, on 090f705a38: the question opened between text and Enter 5 times; no Enter, the question
  untouched, the sender told. Without this change, same timing: answered 3 of 3.
- Claude Code 2.1.345: a prompt that opens while the box holds text waits for it, so the Enter sends the message and answers
  nothing (7 of 7). So a box that holds text is not asked about. The refusal is for a prompt that does hide the box.

## Weakest premise
That other Claude Code versions hold a prompt back in the same way, or else hide the box. If one drew its prompt, took the
keys itself, and still showed our text in the box, the Enter would be pressed. None of the recorded question screens shows
a readable box; three recorded sign-in screens do.
