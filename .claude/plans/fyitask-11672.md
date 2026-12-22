# fyitask-11672: the colleague instruction names the FYI task line

Card: kosmos#11672, the follow-up named in the review of PR #11669 (#11665, `kosmos task message --no-reply`).
Stacked on tasknoreply-11665; the PR opens after #11669 merges, rebased onto main.

## Built

A few words in the colleague instruction's direct-message sentence (`engine/messages.js` blockBody): a message its
sender marked "FYI, no reply requested" (or a task line ending so) carries no command and expects no answer, though you
can still answer it with msg --in-reply-to or in the task. The rest of the sentence and the paragraph are unchanged.

`engine/fyitask-11672.test.js` pins those words, keeps the sentence's start, its last sentence and the `msg --no-reply`
example as its control, and ties the quoted words to the ending the route really writes (server.js) and to the flag
both CLIs' usage lines show.

## Decided

- **A parenthesis in the existing sentence, not a paragraph of its own (changed after CI, 12-21).** The first version
  was a four-line paragraph after the `msg --no-reply` example, with the `kosmos task message` command. It added about
  400 characters to every agent's brief and put pm at 42,774 against the 42,500 ceiling in
  `engine/create.brief-size-8735.test.js` (red on Linux and Windows). This version adds about 45: pm about 42,435.
- **Rejected: keeping the paragraph and cutting something else.** The ceiling's own notes say what is left in the brief
  is Josh's working rules and safety text; trading one of those for this clause is not a call a follow-up card makes.
- **"or in the task"** names the other way to answer, because a task line has no message for `msg --in-reply-to`.
  The full `kosmos task message` command is not repeated: every task line that expects an answer carries it.
- **Every agent's instruction block changes** (healed through tellAgent's splice, kosmos#10451), as #11665's
  projects.js line did. No new rule: it describes a line agents already receive once #11669 is served.

## Weakest premise

That "or in the task" is enough without the command. An agent that has never answered in a task would look the
command up (`kosmos task --how`); one that guesses wrongly reaches the sender by direct message instead, which still
arrives. And the room left under the ceiling is about 65 characters, less than the margin its notes ask for.
