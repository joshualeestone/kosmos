# afterrestart-11825: one post-restart state command (kosmos#11825 item 1)

## Reading

Windows fleet feedback (kosmos#11825): after a restart the person checked five things by hand: the scheduled tasks, the
board answering, the agent round trip, a scan for torn stored files, and the last delivered message. What exists today:

- board answering: GET /api/health and /api/version; no Windows `status` verb.
- torn files: GET /api/board/start-check and `kosmos start-check` (kosmos#8865), engine/startcheckwords.js.
- round trip: `kosmos agent check` (kosmos#9496), which costs each agent a turn and waits up to 90 s.
- tasks: win32board.status() reads the board's sign-in task; nothing read-only reads the watchdog task (only
  ensureWatchdog, which also registers it); register.survey() says per agent whether a job starts it.
- last delivered message: no route or verb.

## The call

`kosmos after-restart [--check [--wait <seconds>]]` on both CLIs, reading one new read-only route,
GET /api/board/after-restart (engine/afterrestart.js gather()), in engine/afterrestartwords.js's words:

1. this version, and the route answering is the "board answers" check;
2. Windows only: the sign-in task (win32board.status) and the watchdog task (new read-only
   win32board.watchdogPresence, ensureWatchdog's look without its /Create);
3. which agents start on their own (register.survey, profile rows not removed), on every system;
4. this start's file check, in startcheckwords' own words;
5. the last message Kosmos typed into an agent and saw land (`placed`, or a kept message's `held-delivered` row), with
   no text.

`--check` then runs the existing agent check; the default prints a line saying how. Exit 0 all fine, 1 something
wrong, 4 nothing known wrong but a part unread (1 over 4, as agent check); agent check's 2 and 3 pass through.

## Rejected

- Five reads from the CLI: five places for the words to drift, and two of the reads have no route.
- The agent check inside the route: it needs an asking agent and takes up to 90 s.
- Running the agent check by default: it spends each agent's limit on every look.

## Weakest premises

- "Last delivered message" is read as the newest message typed into an agent; a person's direct thread is left out.
  The feedback did not define it.
- An agent with no job (register job false) is called wrong (exit 1). A person who removed an agent's job on purpose
  would see 1.
- When each task last ran is not reported: nothing parses a task's Last Run Time today.
- The Windows task words are tested through win32board's runner seam, never against a real Task Scheduler; the
  Windows check goes to Homer's machine through Splinter.

## Tests

- engine/afterrestart-11825.test.js: lastDelivered (placed, unconfirmed, held then typed, posts, bad times, no text),
  gather on win32 and darwin, each part failing alone, the words and codes, watchdogPresence through setRunner.
- server.afterrestart-11825.test.js: the real board and the real Mac CLI, damaged (exit 1) and clean (exit 0) arms,
  the Windows CLI printing the same words, malformed calls refused before any read.
- Mutants: accepting `unconfirmed` as delivered, and a damaged file not marking 1, each fail the engine test.
