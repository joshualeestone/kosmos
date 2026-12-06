# feedbackwho-10272: an agent in the token-only sandbox can write and read its own feedback report

Card: kosmos#10272 (filed by a colleague 2026-12-06 17:03 CST; claimed with take-card.sh).

## What was wrong (measured)

An agent could not save its daily report ("We could not save that report.", no reason) and `kosmos feedback day` said it
could not tell who was asking, while `kosmos whoami` named the agent.

- The agent's token was good: run outside its session with its own settings, the same code resolved it.
- The agent's session runs in the token-only sandbox (#4491). Its read-deny list holds the token folder.
- `feedback day`, `write`, `note` and `show` each started a local process that looked the token up in that folder and
  saved under Kosmos's data folder. The sandbox refuses the read, and a sandboxed session writes only in its own folder.
- `whoami` asks the board over HTTP with the agent's token, which the sandbox allows.

## What was built

- `engine/feedbackverbs.js`: the six verbs an agent runs about its own report (write, write --unchanged, note, show,
  day, day note) as one function each, returning the exit code and text the CLI's inline node produced.
  `main` runs a verb here, or asks the board when the session presents its token alone (the same rule
  `agent_board_token` uses: the token-only switch and a plain hex token).
- `POST /api/feedback/run` (server.js), in the token-only route set: runs a verb for the agent the header token names.
- `install/kosmos`: each of the six inline node bodies calls `main`; the old body stays below it for an engine that
  has no such module. The sentences the shell composes are unchanged.
- A failed save now prints why (`Nothing was saved: <reason>.`), from the error's code and never its message.

## What the new route lets a token-only caller do, and not do

- DO: what `kosmos feedback` already gives any agent on this computer: write and add to ITS OWN report, read its own
  report and its own day, and `show --all` (every agent's report for a day, as the CLI prints it).
- NOT: name another agent. The caller is taken from the header token alone (no body field, no pane); a missing, junk,
  unknown or ended token is refused. Not `pull`, `triage` or `list` (not verbs here). Not from another site or a
  remote session. Nothing is read from or written to any path the request names: a verb takes text, a day and flags.
- Cost accepted: a token holder can make the board save text (at most 1 MB a request) into the feedback folder, which
  any agent outside the sandbox can already do directly.

## Decisions

- A board route, not a looser sandbox. The sandbox is right to hide the token folder; the commands were wrong to need it.
- Who is asking is decided by the SAME functions in both places (`feedback.writer`, `feedbackday.recordWho`), given an
  environment that holds the token. No second rule for identity.
- The trigger is the token-only switch, not "the local attempt failed": a failure cannot tell a sandbox from an ended
  token, and the no-downgrade rule (a token that names nobody is nobody) must hold.
- Rejected: passing the agent's name from `whoami` in a variable to the local process. It would fix `day` only (the save
  still cannot write), and an identity taken from a variable is one anything can set.
- The Windows CLI is not changed: the sandbox is not used there (a Windows launch does not read the token-only list).
- Weakest premise: I did not run the commands inside the real sandbox. The refusal is read from the agent's settings
  and the code, and reproduced as "a session whose data folder holds no token file" in the test.

## Tests

- `server.feedback-run-10272.test.js`: the route (own section, show, day, note, unchanged), every refusal, another
  site, and the card end to end as a child process (refused alone as the control, served through the board).
- `engine/feedbackverbs-10272.test.js`: which sessions go through the board, what is sent, every way the board can
  fail to answer, why a save failed, a read-only data folder.
- `server.agent-token-sender-570.test.js`: the pinned token-only set, with the reason for the new entry.
- Existing CLI feedback tests (30 files, 396 tests) pass unchanged.
