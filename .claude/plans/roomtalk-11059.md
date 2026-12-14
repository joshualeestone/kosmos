# kosmos#11059: a person's room post that names the agent counts as its conversation with the person

Problem: `kosmos feedback day` counts only the direct thread as "your conversation with your person", and skips the
person's own room posts entirely (roomActivity, #9943). A person who addressed the agent by name in a project room,
answered there, read in the agent's day as no conversation with them.

Decision (on the card): count it, beside the direct conversation, rather than only rewording the line. The person
named the agent; that is talking to it, only where others can read.

Plan:
- engine/feedbackday.js roomTalk(log, names, date): the person's (operator) posts on the day that name the agent, by
  messages.namedIn (for a person's post, its @-names alone: the board keeps no header form for one), counted by room; answered = for each, this
  agent's post that says it answers it (messages.answeredIds: replyTo and alsoAnswers), or else its first post in that room after it and before
  the person names it there again; one post answers one. Counts only, no text or other name.
- digest: reads the log once; when the person named it, the direct line reads "Your direct conversation with your
  person in Kosmos ..." and a line follows: "In rooms today, your person named you in N posts (room n, ...), and you
  answered M of them there. That is a conversation with your person too." Unchanged otherwise. The empty-day hint
  and hadDay count such a day too.
- Tests: engine/feedbackday-roomtalk-11059.test.js (the card's case, controls for a post that names nobody, another
  agent, @-less to-all, another day; the answer rules; the direct wording; the empty-day hint and hadDay; an unreadable log).
