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
3. which agents start on their own, and survey's own `missing` and `unknown` lists (agents that have run here, less
   the ones the person hid), so this calls wrong exactly the agents Settings' restart notice names; off a Mac survey
   lists no `unknown`, so an agent that has run and whose job could not be read is added;
4. this start's file check, in startcheckwords' own words;
5. the last message Kosmos typed into an agent and saw land (`placed`, or a kept message's `held-delivered` row), with
   no text, the names as their cards show them, and the time on this computer's clock.

`--check` then runs the existing agent check; the default prints a line saying how. Exit 0 all fine, 1 something
wrong, 4 nothing known wrong but a part unread (1 over 4, as agent check); agent check's 2 and 3 pass through.

## Rejected

- Five reads from the CLI: five places for the words to drift, and two of the reads have no route.
- The agent check inside the route: it needs an asking agent and takes up to 90 s.
- Running the agent check by default: it spends each agent's limit on every look.

Round 1 (review): a sign-in task the person switched off is their choice and is said, not called wrong (code 0, and a
missing watchdog beside it likewise); the two task reads share one Task Scheduler budget (one schtasks timeout between them); survey's task list
and the switched-off reader's few definition reads come on top, as they do for GET /api/register and the Settings
restart notice, so on a slow Task Scheduler the route can hold the board's thread past the CLIs' 45 s wait, and the
CLI then says the board did not answer in time; the bash reader exits 40 + code so a node failure is never read as "something is wrong".

Round 2 (review): the message record is read through messages.record(), whose `ok: false` is "could not read"
(readLog reads it as an empty log); "last message" is said as one agent's message to another, which is what is read;
every agent whose job could not be read is "could not check", on every system; a job that is there but switched off
(create.disabledJobsResult, kosmos#8417) is said as the person's choice, and switches that could not be read are not
called on (code 4).

Round 3 (review): off a Mac an unread job is named only for an agent that has run here (survey's own filters), and
the rest are counted, never called "none"; on Windows the "on" line does not say "switched on", because the switch
reader may not have reached every task yet; the --check hint says an agent runs it from its own session, since from a
plain shell the agent check refuses; the Mac reader sets exitCode so stdout drains.

Round 4 (review): a kept message is said as kept and typed later, without a cause; a watchdog beside a switched-off
sign-in task is said to do nothing while it is off (its own task description); win32job.switchedOffNames names the
tasks whose switch it has not read (`unreadNames`, additive), so an agent whose switch is unread is not called on and
the answer is 4; an unread job is 4, less the agents the person hid; an agent-check code neither CLI expects is 1.

Round 5 (review): with --check a wrong read is 1 whatever the agent check says, and the check's 2 and 3 count only
over a clean read; the --wait number is refused by the agent check's own rule (10 to 600) before anything is read, on
both CLIs; local times come from the daily log's own helpers. Deferred: a deadline over the whole route. On Windows the
route does the Task Scheduler work GET /api/register and the Settings restart notice already do (survey's list, the
switch reader's few reads); bounding all of it needs a deadline through survey() and win32job, shared code beyond
this card, so it is left as a weakest premise below rather than half done here.

Round 6 (review): the code rule is one function per CLI (engine/afterrestartwords.js combineCodes, which the Windows
CLI calls, and install/kosmos _after_restart_code), and a test sources the bash one and holds it to the JS one for
every pair; `--wait ""` is refused before the read on both. Deferred: the plan's name has no timestamp, as the repo's
other plans in .claude/plans/ are named, and the gate finds it by branch.

Round 7 (review): the local time is read inside its own try, so it cannot take the answer down; the Windows "on"
line no longer invites running the command again, since each run is itself a Task Scheduler read. The code rule,
stated exactly: 1 if the read or the check is 1 (or the check gives a code it never gives); else the check's 2 or 3,
over a read of 0 or 4; else 4 if either is 4; else 0.

## Weakest premises

- "Last delivered message" is read as the newest message typed into an agent; a person's direct thread is left out.
  The feedback did not define it.
- An agent survey lists as missing is called wrong (exit 1). A person who removed an agent's job on purpose and did not
  hide its notice would see 1, as Settings shows them the notice.
- Whether a boot re-registers a missing watchdog beside a switched-off sign-in task was not read to the end, so the
  words say only what was read.
- On Windows the switched-off reader reads four task definitions per call, so just after a restart with many agents
  the answer is 4 until a few more reads (this command's own, or the board's polls) reach every switch.
- An unread job on a Mac is often a plist only waiting its turn, so the code can move between 0 and 4 from one run to
  the next on an unchanged computer; it says what was read on that run.
- No single deadline covers the whole route on Windows (see round 5), so a slow Task Scheduler can hold the board's
  thread past the CLIs' 45 s, as the routes that already do this work can.
- An agent check's own ping is a message from one agent to another, so after a --check the last delivered message
  is that ping.
- When each task last ran is not reported: nothing parses a task's Last Run Time today.
- The Windows task words are tested through win32board's runner seam, never against a real Task Scheduler; the
  Windows check goes to Homer's machine through Splinter.

## Tests

- engine/afterrestart-11825.test.js: lastDelivered (placed, unconfirmed, held then typed, posts, bad times, no text),
  gather on win32 and darwin, each part failing alone, the words and codes, watchdogPresence through setRunner.
- server.afterrestart-11825.test.js: the real board and the real Mac CLI, damaged (exit 1) and clean (exit 0) arms,
  the Windows CLI printing the same words, malformed calls refused before any read.
- Mutants: accepting `unconfirmed` as delivered, and a damaged file not marking 1, each fail the engine test.
