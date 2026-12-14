# remind-11037: an agent's own reminders (`kosmos remind`)

Card: kosmos#11037. The shape was decided on the card (issuecomment-7683262208) before the build.

## What it is

An agent asks Kosmos to type a line into its own session later, without making a task only to hold it `--until`.

```
kosmos remind in 20m "<text>"                   (m, h or d; at most 30 days)
kosmos remind 2026-12-14T15:00-06:00 "<text>"   (a time of day says its zone, as task hold --until)
kosmos remind list                              (a bare `kosmos remind` too)
kosmos remind cancel r12
```

`--stdin` reads the text from standard input. The same verbs, words and exit codes on the Mac CLI (install/kosmos) and on
Windows (tools/windows/kosmos-cli.js).

## Pieces

- `engine/reminders.js`: the store and the delivery pass.
  - ROOT/reminders.json, keyed by the agent's session name: `{ next, list: [{ id, at, text, setAt, state, tries, doneAt }] }`.
  - Read and written as roomarchive.json is: null-prototype tables, an atomic 0600 write, a file that does not parse copied aside by the next write.
  - On disk, so a board restart or the agent's own loses nothing.
  - Limits: 20 waiting per agent, 300 characters on one line, 30 days ahead.
  - Ids `r<n>` per agent, never reused while the agent has a row.
  - States: pending, then fired, or missed.
    - missed comes after 3 deliveries that reached nothing, or when the reminder is still undelivered a day after its time (the agent was stopped or removed).
    - A fired or missed reminder stays in `list` for a day.
  - `sweep()` types each due reminder once. Conditions:
    - only into a running, idle agent that has been settled for 50 s (assigner.idleCard, the same rules holdstale and missedtell use);
    - one line per agent per pass;
    - nothing while Kosmos may not type into agents.
  - The line starts with "Kosmos:", so the text can never be read as a slash command.
- `server.js`:
  - GET /api/remind (list), POST /api/remind (set), POST /api/remind/cancel.
    - In AGENT_TOKEN_ROUTES.
    - The handler takes the caller ONLY from its own header token (resolveAgentSender with no body, as /api/feedback/run), so no request can name another agent.
    - Refused for remote sessions and other sites.
  - A minute timer (`remindTick`) runs `reminders.sweep` when something is due.
  - A full leftover delete (the name freed) clears that agent's reminders. A remove does not, since it can be undone.
- `engine/didyoumean.js`: `remind` joins LISTABLE (it takes `list`).

## Decisions

- **Gated like the missed-run tell, not like the stale-hold tell.**
  - The agent asked for the line, so it does not wait for the Prompter to be on.
  - It does need Kosmos to be allowed to type into agents.
  - Not counted against Agent Communication's hourly limit: the agent asked for it, and 20 waiting bounds how many it can ask for.
- **Waits for idle.** A reminder can be late behind a long turn. Weakest premise, stated on the card.
- **Not added to the agents' instructions in this change.** Adding a line there changes every agent's instructions at once and marks them all "running on older instructions". The verb is in `kosmos --help`. Teaching it in the projects section next to `hold --until` is a follow-up, if the person wants it.
- **Rejected:**
  - a reminder as a hidden task (the ceremony the card asks to remove);
  - typing while the agent is busy;
  - reminders for other agents or for the person;
  - free-form times like "tomorrow 3pm".

## Tests

- engine/reminders-11037.test.js: the store, the sweep, a restart (a fresh module on the same root), cancel, missed, and the one-day bound.
- server.remind-11037.test.js: the routes over HTTP. Own reminders only, a body name ignored, no token, an unknown token and the screen refused, bad input in the engine's words.
- cli.remind-11037.test.js and tools.windows-kosmos-cli-remind-11037.test.js: the two CLIs against a recording stub.
- Updated pin: server.agent-token-sender-570 (the route set). tools.windows-kosmos-cli-verbs-parity and engine/didyoumean-8948 read the lists at run time; they needed the Windows subcommands and LISTABLE, not edits of their own.

## Done when (from the card)

On a throwaway board:
- a reminder set 2 minutes ahead wakes the agent once with its text;
- it survives a board restart in between;
- it shows in the list until it fires;
- a cancelled one never fires (control).
