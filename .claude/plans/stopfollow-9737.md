# stopfollow-9737: follow-ups to the Windows stop notice (#9705)

Stacked on `stopnotice-9705` (PR #9743). Card: kosmos#9737.

## Built
- **Item 8 (and 6): a board restart forgets every stop.** At the board's first reading, a dead presence record whose file was written after this machine booted is watched as if just seen up. Two readings later it is judged like any stop and started again. The log line says "was found down when the board started (<time>)", never "stopped at". A record older than the boot is left to the logon trigger, so a reboot starts nobody (review 8 of #9705). `presenceByName` fills an optional `written` map with each record's mtime; the server passes `bootMs` from `os.uptime()`, as `win32streamstate.liveNames` does.
- **Item 9:** `judge` answers a known gone or switched-off task before the change check, so a world-switch pause reads "switched off", with no second look 3 minutes later.
- **Item 11:** a stop waiting its turn (`notBefore`) does not count undecided readings.
- **Item 14:** the budget drops start times later than now.
- **Item 1:** `stopnotice.boardDeps(mods)` builds the tick's dependencies; the server uses it and a test runs it with fake modules. The source-text regexes it replaces are gone.
- **Item 2:** "told the person" is now "sent the phone notice".
- **Items 10, 12, 13:** boundary fixture at `pidSince === began`; a `goneSince` forget test with a control; the mislabelled title; `onProcess` injected in the supervisor's `main()` test.

## Decided, not built
- **Item 3 (phone shows a plain needs-you):** a stop kind on the phone needs the words stored where the phone can ask for them (`phonenotice.parseId` knows report, reply and post only). That is phone-side work. The `needsyouack.remember` rows are kept: they let opening the agent's chat ack the push and stop its deferred email, which works by id. The card's "can never match" was reasoned, not measured.
- **Item 4 (one 5-minute window per agent):** kept. The log line says truthfully that the notice was not sent, and a second phone push within 5 minutes for the same agent is the noise the window exists to stop.
- **Item 5 (another world's agent reads "its task is gone"):** left. It fails safe, nothing is started, and presence records are not world-keyed, so a fix needs a world on the record first.
- **Item 7 (budget in memory):** left. With item 8, a board restart can start a crash-looping agent again before the cap; the board restarting itself is rarer than the 30-minute window, and persisting the budget is a store change of its own.

## Weakest premise
That a presence record's mtime is its supervisor's start. A supervisor writes its record once when it starts; if a later version rewrote it on a timer, an agent dead since before the boot could not have a post-boot mtime anyway, so the reboot case stays safe either way.
