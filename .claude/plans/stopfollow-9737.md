# stopfollow-9737: follow-ups to the Windows stop notice (#9705)

Stacked on `stopnotice-9705` (PR #9743). Card: kosmos#9737.

## Built
- **Item 8 (and 6): a board restart forgets every stop.** At the board's first reading, a dead presence record whose file was written after this machine booted is watched as if just seen up. After `FOUND_GRACE_MS` (5 min, review 1) and two more readings it is judged like any stop and started again. The log line says "was found down when the board started (<time>)", never "stopped at". A record older than the boot is left to the logon trigger, so a reboot starts nobody (review 8 of #9705). `presenceByName` fills an optional `written` map with each record's mtime; the server passes `bootMs` from `os.uptime()`, as `win32streamstate.liveNames` does.
- **Item 9:** `judge` answers a known gone task before the change check. A task switched off during a change says "its task is switched off ... during a Kosmos restart" rather than "a Kosmos restart was in progress", but keeps the change's second look (review 1): a Kosmos restart switches the task off for a moment too, and a supervisor that died during one is started once the change is over.
- **Item 11:** a stop waiting its turn (`notBefore`) does not count undecided readings.
- **Item 14:** the budget drops start times later than now.
- **Item 1:** `stopnotice.boardDeps(mods)` builds the tick's dependencies; the server uses it and a test runs it with fake modules. What the deps DO is now tested by running them; the server test still reads server.js's text, but only for what only the text can show (the module each key is given, the Windows-only block, its own try).
- **Item 2:** "told the person" is now "sent the phone notice".
- **Item 10:** the boundary fixture at `pidSince === began`, and a `goneSince` forget test with a control (the card's "also untested").
- **Item 12:** the mislabelled title. **Item 13:** `onProcess` injected in the supervisor's `main()` test.
- **Review 1:** an agent found down at the board's start is judged only after `FOUND_GRACE_MS` (5 min), because under Fast Startup uptime counts from the last full boot, so the logon start brings those up first.
- **A found-down agent whose task is off or gone says nothing** (review 2), unless a line already said we would look again (review 4). Deliberate: under Fast Startup a pause made before the shutdown reads as written this boot, and one line per paused agent at every start is noise. The cost: a stop made while the board was down leaves no line either; the task being off is its record.
- **Review 2:** the server's wiring sits in its own try (a module that cannot load never blocks the board's start, and says so); `boardDeps` refuses a missing function; one found down whose task is off or gone is not logged (a pause made before the shutdown is not an incident).

## Decided, not built
- **Item 3 (phone shows a plain needs-you):** a stop kind on the phone needs the words stored where the phone can ask for them (`phonenotice.parseId` knows report, reply and post only). That is phone-side work. The `needsyouack.remember` rows are kept: they let opening the agent's chat ack the push and stop its deferred email, which works by id. The card's "can never match" was reasoned, not measured.
- **Item 4 (one 5-minute window per agent):** kept. The log line says truthfully that the notice was not sent, and a second phone push within 5 minutes for the same agent is the noise the window exists to stop.
- **Item 5 (another world's agent reads "its task is gone"):** left. Item 9's reordering must not make it louder, so a gone task answers first only when no change is on file; during a world switch it is left to the change, as before (review 6). It fails safe, nothing is started, and presence records are not world-keyed, so a fix needs a world on the record first.
- **Item 7 (budget in memory):** left. With item 8, a board restart can start a crash-looping agent again before the cap; the board restarting itself is rarer than the 30-minute window, and persisting the budget is a store change of its own.

## Weakest premise

That the logon start brings an agent up within the 5-minute grace after a shut down and power on under Fast Startup (a Restart is a full boot, so it is not the risky case). If it does not, the board starts it as "found down"; that cannot run it twice, because the task is registered with `MultipleInstancesPolicy` `IgnoreNew` (`engine/win32job.js`), so whichever start comes second does nothing. The cost is a misleading line and one start counted toward the cap.

Also, that a presence record's mtime is its supervisor's start. A supervisor writes its record once when it starts; if a later version rewrote it on a timer, an agent dead since before the boot could not have a post-boot mtime anyway, so the reboot case stays safe either way.
