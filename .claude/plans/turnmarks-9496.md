# kosmos#9496, the Gemini and Grok slice: read their turns from the marks their bridges send

Branch turnmarks-9496, on top of codexanswer-9496 (pull request #10179).

## What finished looks like

`kosmos agent check` says "answered" or "no answer" for a Gemini or Grok agent on a Mac or Linux, where it said
"cannot tell", and never says "answered" for one that is hung, refused by its provider or interrupted.
`kosmos msg --status` can say whether such an agent read a message.

## The calls

- **Marks, not a session-file reader.** Both bridges already report a turn's start and end. They now say so on the
  report (`turn`), the record keeps it on an automatic working or idle only, and the history reads it. Rejected: a
  reader per provider like the Codex one. Codex has no hook at a turn's end; these two do, and a Gemini session file
  has no row that says a turn ended.
- **Grok: an end only for a Stop with reason `end_turn`.** Measured on 1.0.77: a Stop with reason `shutdown` fires
  when a session is left. An interrupted turn, a failed one and an unknown reason carry no mark.
- **Gemini: an end only when the model came back.** Measured on 0.61.0 with a made-up key: AfterAgent fires for a
  refused turn, with the words `[no response text]` and no session file. Words are an end; no words is an end only
  when the session file's last message row is a recent model reply.
- **The check asks for one word.** It said "nothing to reply". An empty reply is an error to gemini-cli (read in its
  code) and made grok retry (seen once), so the wording could keep a healthy agent from ending its turn.
- **Windows is left as it was.** The per-turn supervisor marks the end there.
- **Decided by the runner.** A Gemini or Grok agent whose hooks do not reach the board is now a missing answer with
  its reason (exit 1), as a Claude agent with a broken hook is. It was "cannot tell" (exit 4).

## Weakest premise

That a healthy Gemini turn writes its reply row before AfterAgent runs, and what a healthy Gemini turn sends at all:
no Gemini key that may be used for this was at hand, so only refused turns were measured on a live Gemini. The
words-first rule does not depend on the file for a turn with words.

## Known and left

- A Gemini turn whose later model call fails, or that is interrupted, after the model said something still carries
  words, and so an end mark.
- A Grok Stop with reason `end_turn` and words, right after a StopFailure, would be marked. Whether grok sends that is not known:
  with a made-up key an interactive grok 1.0.77 went to its browser sign-in screen and took no prompt.
- A refused or interrupted turn leaves a start with no end, so the next words are off by one turn ("has not finished"
  for a turn that is over), in the check and in `kosmos msg --status` ("is still in it"). No exit code is wrong by it.
- After a Grok failed turn (a block), the next good turn's start is refused by the record, so a check sent while the
  block stood reads "cannot tell" (exit 1) though the agent answered. The same as before this change, and as Claude.
- A Gemini turn that was refused leaves no block (Grok's and Claude's do). If ANOTHER message then starts and ends a
  turn before the check is read, the check's own refused message reads "answered". The agent did finish a turn by
  then; it did not answer that message.
- A message typed into a running Grok turn is taken in after that turn ends; the check reads "finished the turn it
  was in" as answered for every provider.

## What would change this

A healthy Gemini agent seen reading "has not finished its turn"; a grok that renames the reason; either provider
seen marked "answered" while refused.

## Measured

- Grok 1.0.77, real key, a scratch home, hooks pointed at a logger: three turns and an exit (the card has the table).
- Gemini 0.61.0, made-up key, the same way: two refused turns.
- 19 mutations of the new lines each turn a test red (one by hanging on a pipe, which is what its guard prevents).

## Review

#### Iteration 1

One blind reviewer, the whole change. No blocker, no major. Taken: the check's wording (finding 4), the pipe guard
(7), the comments that overstated (3a, 5, 6, 8), the assertion that could not fail for its stated reason (9), this
file (10), and tests for a reply row larger than what is read and for the real silent-reply shape. Left, with the
reason above: findings 1, 2 and 3b.

#### Iteration 2

A second blind reviewer, the whole branch. No blocker; one major on a premise not measured (a Gemini turn refused
within 15 seconds of a good one could inherit its reply row). Taken: the reply row must answer the prompt this
AfterAgent names (finding 1); a Grok end needs words (2); a torn last line is "did not come back" (3); the comment on
a missing mark's wording (5); a stale test title. Left, written above under "Known and left": finding 4.

#### Iteration 3

A third blind reviewer, the whole branch. No blocker, no major. Taken: a reply row that calls a tool is not a turn's
end; an empty person's row is no prompt; a test for a session file longer than what is read. Left, written above: a
refused Gemini turn followed by a good one, and the words of a row after an interrupted turn.

#### Iteration 4

A fourth blind reviewer, the whole branch, nothing marked settled. No blocker, no major, no change to the code's
behaviour asked for. Taken: two comments, one plan sentence, a test path moved inside the test's own folder.
Converged.
