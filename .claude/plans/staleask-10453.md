# staleask-10453: the person's new post in a room asks the agent whether it answers its open question

Card: kosmos#10453 (from feedback; Splinter 2026-12-07 23:40 CST).

## What was wrong

An agent's reported "needs you" question stayed set after the person answered it with a new post in the project
room. The direct conversation already asks the agent once per question whether the person's message answers it
(#5943). A room post carried nothing, so nothing prompted the agent to clear the marker.

## What changes

- `engine/messages.js` `standingQuestionAsks`: for each member the person's room post is going to, an open reported
  question becomes one sentence typed after the post (the trailer, where the for-you hold clause already rides).
  Kosmos never clears the question.
- `engine/chat.js` `dmStandingQuestionNote` gets room words ("this post", and "leave it open: nothing more is
  needed", since a room post may be for somebody else).
- Once per question, by the mark the direct conversation already keeps (`dmQuestionTold`: the agent and when it
  asked, and again after six hours). Marked only when the line was typed to that member now.

## Calls made

1. **"Replies to the question" in a room means a reply to the agent's own post.** A question has no id of its own;
   a reply to the asker's post is the person answering it directly, so nothing is added (as today). A reply to
   another member's post is a new post as far as this agent's question goes.
2. **A question that names no project is asked about in any room the agent is in.** Rejected: asking only when the
   question names this room. Agents often report without `--project`, and then the stale marker this card is about
   would stay. Cost: one sentence in a room that may be unrelated, once per question.
3. **One shared mark with the direct conversation**, not a second one, so a question is asked about once wherever
   the person writes first.
4. **No second typed message.** A post held for a busy member loses the trailer (as the hold clause does); that
   member is asked at the person's next post.

## Tests

`engine/messages.roomquestion-10453.test.js`, through the real room path with a stub typer. The card's three arms:
a reply to the agent's post (nothing), a new post in the room (asked, the other member not, question not cleared),
a post in another room (nothing, with the same words in the right room as the control). Also: once per question and
again for a new question; a roomless question; a line that never reached the agent; an agent's post; already asked in
the direct conversation; the reports never asked about. 16 mutants, each red.

## Not verified

Not seen with a real agent session: the test stops at the line handed to the typer.

## Weakest premise

The card's own: that this is not noise. It is bounded to one sentence per question per six hours, but the six-hour
repeat is #5943's choice for a conversation, carried over to rooms without a measurement of its own.
