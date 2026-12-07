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
  day, day note) as one function each, with the exit code and text the CLI's inline node produced. It never talks to
  the board.
- `POST /api/feedback/run` (server.js), in the token-only route set: runs a verb for the agent the header token names.
- `install/kosmos`: each of the six inline node bodies calls `main`; the old body stays below it for an engine that
  has no such module. For a session that presents its token alone (the rule `agent_board_token` uses: the token-only
  switch and a plain hex token) the shell asks the board instead (`_fb_ask`), through `kosmos_curl`: the board proves
  it is the board before the token leaves the shell, the token is never on a command line, and the CLI's chosen route
  to the board is used. The sentences the shell composes are unchanged.
- A timeout on a save says it may have landed and to check before doing it again (the CLI's existing sentence).
- A verb that throws says so in one sentence (the kind of error, never its words); it used to print a stack trace.
- A failed save now prints why (`Nothing was saved: <reason>.`), from the error's code and never its message.

## What the new route lets a token-only caller do, and not do

- DO: write and add to ITS OWN report, and read its own report and its own day.
- NOT: `show --all` (every agent's report). A session outside the sandbox can read the reports folder and so has it;
  the sandbox hides that folder, and the route does not hand it back. Refused in words, with not a line of any report.
- NOT: write a report for any day but today (or yesterday, for a midnight between `--unchanged` and the save).
  A note may still be added to its OWN existing report of an earlier day (`note --date`, as for every agent): it
  adds to a section the caller wrote and creates none; a day with no report of the caller's is refused.
- NOT: act with no name. A token the board accepts but the feedback code cannot name is refused, never filed unnamed.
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
- Rejected (built first, removed after review round 1): asking the board from node with fetch. It sent the token to
  whatever listened on the port, with no proof, and went around the CLI's route to the board.
- When the board did not run the verb (unreached, refused, another Kosmos open, an older board) `_fb_ask` says the whole
  sentence and the caller adds nothing: one account, not two that can disagree.
- Known, left: a board older than this route refuses at its gate (403) with the gate's own words, not "update Kosmos".
- Known, left: the verbs run on the board's event loop, as its other file writes do; a request over 1 MB is cut off,
  not answered, and reads as "did not answer".
- Known, left (review round 5's notes, none a defect in what the route grants):
  - `show <day>` on a day only others wrote still ends with the hint to add `--all`, which the board refuses here; it
    and `--unchanged`'s "another agent's newest day" tell the caller THAT someone wrote, never what.
  - "Yesterday" is 24 hours back, so for one hour after a 23-hour day it is a day off; a write --unchanged that
    crossed that midnight is refused in words and can be run again.
  - Two agents whose names differ only by case share a section, on the board as everywhere else (feedback.js).
  - A note has no size cap across calls (each call at most 1 MB), on the board as everywhere else.
  - No test pins the "it may still have happened" wording on a timed-out save, or that one agent's day lacks
    another's day note.
- Weakest premise: I did not run the commands inside the real sandbox. The refusal is read from the agent's settings
  and the code, and reproduced as "a session whose data folder holds no token file" in the test.

## Tests

- `server.feedback-run-10272.test.js`: the route (own section, show, day, note, unchanged, a long day note), every
  refusal (no token, a token in the body, junk, unknown, ended, an agent not running, another site, a remote session),
  and the card end to end through the real CLI (refused alone as the control, served through the board; a listener
  that is not a board never sees the token).
- `engine/feedbackverbs-10272.test.js`: why a save failed, a read-only data folder, a verb that throws, the order text
  is said in, input of the wrong kind.
- `server.agent-token-sender-570.test.js`: the pinned token-only set, with the reason for the new entry.
- Existing CLI feedback tests (30 files, 396 tests) pass unchanged.
