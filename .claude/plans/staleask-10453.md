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
2. **Only a project the report NAMED, and that the agent is on, counts as another room. Every other question is
   asked about in any room the agent is in.** Rejected: asking only when the
   question names this room. Agents often report without `--project`, and then the stale marker this card is about
   would stay. Cost: one sentence in a room that may be unrelated, once per question.
3. **One shared mark with the direct conversation**, not a second one, so a question is asked about once wherever
   the person writes first.
4. **No second typed message.** A member the post did not reach is not marked, so it is asked at the person's next
   post. (A person's post is never held for a busy member, so no trailer is lost that way.)

## Tests

`engine/messages.roomquestion-10453.test.js`, through the real room path with a stub typer. The card's three arms:
a reply to the agent's post (nothing), a new post in the room (asked, the other member not, question not cleared),
a post in another room (nothing, with the same words in the right room as the control). Also: once per question and
again for a new question; a roomless question; a line that never reached the agent; an agent's post; already asked in
the direct conversation; the reports never asked about. 22 mutants, each red.

## Not verified

Not seen with a real agent session: the test stops at the line handed to the typer.

## Weakest premise

The card's own: that this is not noise. It is bounded to one sentence per question per six hours, but the six-hour
repeat is #5943's choice for a conversation, carried over to rooms without a measurement of its own.

## Review round 1 (Opus), fixed

- WARNING: a project only CARRIED from an earlier report gated the ask, against the stated rule. Now only a named
  project gates (projectInferred is read, as clearLeftovers and the recommender do).
- WARNING: a named project that matches no room of the agent's (a project's name where the id belongs, or a project
  it left) silenced the ask everywhere. Now only a project the member is on gates.
- NIT fixed: a comment described a held post losing the trailer; a person's post is never held.
- NIT taken as tests: the 80-character cap in the room words, and the six-hour repeat.
- NIT not taken: an unconfirmed line is not marked (asked again, the cheap direction, as the conversation does);
  two of the person's posts in flight at once can both ask.
- My own tests caught one bug in the fix before review: a project read back describes members as cards, not names.

## Review round 2 (Sonnet, whole branch), fixed

- WARNING: a question that named a project ARCHIVED since was never asked about anywhere. An archived project no
  longer gates.
- WARNING (cost): membership was read through the described project. Now the raw record.
- NIT not taken: a question naming the parent project is not asked about in a sub-project's room (it is asked in its
  own); an unconfirmed line is not marked.
