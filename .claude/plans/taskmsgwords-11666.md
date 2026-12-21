# taskmsgwords-11666: a task message's summary no longer reads as "not delivered"

**Card.** kosmos#11666 (from today's feedback on 0.8.70). After `kosmos task message` on a task with no other
assignee, the summary said "Nobody else is assigned to it, so no agent was told." A reviewer read that as "my
decision did not get there" when it was on the task, acted on it, and had to withdraw.

**Change (server.js `taskMessageSummary`, the one place both CLIs get the sentence from).**
- No assignee / nobody else assigned: "... so no agent was woken; your message stays on the task." (the screen's own
  words; "it" there could read as the task)
- When some agent was not told, or may not have been: the summary ends "Your message stays on the task either way."
  The screen adds its line only after a failed delivery; the CLI line is deliberately the wider of the two.
- Unchanged: "Told X." for a woken assignee (control), and every sentence of a built mark (kind 'built'), which
  records the built notice, not a message.
- Both CLIs already print "Message recorded on task N of P." before the summary (install/kosmos, the Windows CLI),
  so the summary does not repeat that.

**Tests.** New server.task-message-words-11666.test.js (the two sentences, the either-way line, and two controls:
"Told mara." alone, and a built mark unchanged). Mutant: the old sentences fail its two main tests and pass its
two controls. Updated the sentences pinned in server.task-message-summary-4540, server.agent-token-gate-4491 and
cli.task-message-to-7408.

**Not done here (decided, on the card).** Ask 2, an id a sender can check with `msg --status` for a task message, is
a separate design: task messages have no message-log row today. The word change removes the misreading the report
was about; the id is worth its own card if senders still need to check.
