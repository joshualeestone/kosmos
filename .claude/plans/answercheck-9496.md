# answercheck-9496: `kosmos agent check` (kosmos#9496)

**Done means:** after a crash or a restart, one command asks every other running agent, waits a bounded time, prints who
answered and how long each took, who did not and what Kosmos can see of why, and exits non-zero unless all answered. Mac,
Linux and Windows, same words.

**Decided**
- `kosmos agent check [--wait <seconds>]` (beside `agent list`; `kosmos agents` is the terminal-session list). 90 s (a command's own limit in Claude Code is 120 s), 10 to 600.
- The ping is an ordinary FYI from the asker (messages.sendAsync), so every refusal, hold and limit of a send applies, and
  it shows in the record as what it is. The answer is read, not typed: a turn that ENDED after the message
  (engine/msgstatus.js), whether or not it was already running. Asking for a reply would put one message per agent into the asker's own session.
- A turn not finished is not an answer: after a crash a hung turn is what one is looking for, and it never ends.
- A message back is not an answer (review 1): one kept before the crash can be typed, or drained, just now.
- A ping is never kept for later (`neverHold`): checks over an outage would pile up as prompts, each costing a turn.
- Asked: agents with a pane Kosmos can type into. One still starting is not asked; run it again in a minute.
- "Cannot tell" (no report hook, or a question of its own standing) is listed under did-not-answer, with that reason.
- Ids are random. A count restarts with the board, and the same words within minutes fold into the first message, so a
  check just after a restart would have read the old message's answer as this one's (my own test caught it).
- One check a minute and eight an hour on a board: each costs every agent a turn, and a pair's hourly limit must not go
  on checks. Kept in memory, half an hour.
- An agent only, named as on /api/msg/status. A page is refused.

**Rejected:** a `kosmos pong` command (an agent whose commands ask permission would be left at a prompt); a probe that
does not cost a turn (a live pane or process is not an answer, which is the point of the card).

**Agents that are not running** are named on the last line and do not change the exit code (many are stopped on purpose).

**Not covered:** whether one of those should be running; agents on other computers; the
person's own page.

**Weakest premise:** that a finished turn means the provider answered. A turn that dies on a provider error is recorded as
blocked, which this reads as "cannot tell", not as an answer.

**Left (review 2 nits):** a turn that ends in the moment between the send's time and the typing counts; a board too old to have the route answers with its own refusal.

**Review 3:** kept, on purpose: a turn already running that ended after the message counts, marked "finished the turn it was in". msgstatus will not call that read; this asks only whether the agent still finishes turns. What would change it: an agent seen wedged right after one.

**Review 4 (2 WARNINGs, 5 NITs), taken:** a re-check is allowed after a minute (8 an hour); agents not running are named; "No answer"; the help says it is for an agent. Left: a send given up after a minute may still be typed.

**Review 5 (3 WARNINGs, 6 NITs): converged.** Taken: the not-asked line says why an agent may be on it and no longer says to start it. Left, on purpose: an agent whose program sends no turn reports reads "cannot tell" with that reason and fails the check; the turn it was in counts (review 3).
