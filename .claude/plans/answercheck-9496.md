# answercheck-9496: `kosmos agent check` (kosmos#9496)

**Done means:** after a crash or a restart, one command asks every other running agent, waits a bounded time, prints who
answered and how long each took, who did not and what Kosmos can see of why, and exits non-zero unless all answered. Mac,
Linux and Windows, same words.

**Decided**
- `kosmos agent check [--wait <seconds>]` (beside `agent list`; `kosmos agents` is the terminal-session list). 120 s, 10 to 600.
- The ping is an ordinary FYI from the asker (messages.sendAsync), so every refusal, hold and limit of a send applies, and
  it shows in the record as what it is. The answer is read, not typed: a turn that STARTED after the message and FINISHED
  (engine/msgstatus.js). Asking for a reply would put one message per agent into the asker's own session.
- A turn already running is not an answer: after a crash a hung turn is what one is looking for.
- "Cannot tell" (no report hook, or a question of its own standing) is listed under did-not-answer, with that reason.
- Ids are random. A count restarts with the board, and the same words within minutes fold into the first message, so a
  check just after a restart would have read the old message's answer as this one's (my own test caught it).
- One check a minute on a board: each one costs every agent a turn. Kept in memory, half an hour.
- An agent only, named as on /api/msg/status. A page is refused.

**Rejected:** a `kosmos pong` command (an agent whose commands ask permission would be left at a prompt); a probe that
does not cost a turn (a live pane or process is not an answer, which is the point of the card).

**Not covered:** agents that are not running (the last line points at `kosmos agent list`); agents on other computers; the
person's own page.

**Weakest premise:** that a finished turn means the provider answered. A turn that dies on a provider error is recorded as
blocked, which this reads as "cannot tell", not as an answer.
