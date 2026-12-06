# readstatus-10150: an agent can tell whether its person opened its last message

Card: kosmos#10150.

## Finished means
Every agent's working rules (all three platforms) name `kosmos reply --status` in the hour rule, where an agent decides
whether to send a third unanswered message; the rules are v65 so running agents are told to read them again; the
largest brief stays under #8735's ceiling.

## Why
An agent sent its person two messages and could not tell whether either was read, so it held back a third on a guess.
`kosmos reply --status` (#9810, already shipped) answers this for a direct message: "Sent: ... They opened the conversation after it, at
..." or "They have not opened the conversation since". It was named only in the owed-reply reminder, which fires when
the person is owed an answer, never for an agent that has said more than it heard.

## The card's two questions
- What counts as read: opening the conversation at or after the agent's last message, which is what #9810 already says
  ("opened" is all Kosmos knows of reading). Same rule the card proposes.
- Whether the person can turn it off: not built. The board already records the person opening a conversation (dm-seen);
  this reads that back to the agent. A switch would hide from the agent a fact the board holds, and nobody asked for it.

## Change
- engine/defaults.js: one sentence after the hour rule; the sentence elaborating "never ask for data" (a person will
  not read their own logs) cut to pay for it; DOCTRINE_VERSION 65 with its log entry.
- engine/doctrine-past.js regenerated (tools/doctrine-past.js).
- engine/defaults.test.js: v65 fingerprints; a test that the paragraph names the command on every platform and both
  CLIs still take it.

## Weakest premise
That an agent about to send a third message reads the hour rule at that moment. The reply verb's usage lists --status
too.

## Not done
It answers for the agent's last message only, not each one; opened after the last implies the earlier ones were on
screen too.
