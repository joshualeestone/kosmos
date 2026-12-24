# arwarn-11825: the three warnings left open on #11830 (`kosmos after-restart`)

## Reading

#11830 (kosmos#11825 item 1) stopped at the 8-round review cap with three warnings open, listed on the PR:

1. engine/afterrestart.js: an agent with a job but no folder was listed as starting on its own. register.js's own note
   says such a job "fails every thirty seconds forever".
2. engine/afterrestart.js: when the only agents whose job could not be read are ones the person hid (survey's
   `hidden`, "asked not to be reminded about"), the words said "No agent starts on its own on this computer." with 0,
   about jobs nobody read.
3. engine/afterrestartwords.js: the watchdog task's own switch was not read, so one switched off by hand read
   "is there". win32board writes it always on, so off is only ever someone's hand in Task Scheduler.

## The calls

1. `noFolder`: job true and folder false, taken out of on/off and said on its own line as wrong (1): "Have a job but
   their folder is gone, so they cannot start after a restart: X." `folder` is survey's `fs.existsSync`, a boolean.
2. `hiddenNotRead` counts them. Still not named or counted in the words (the person asked not to be reminded), and
   still 0, but the empty answer says "..., apart from any you asked Kosmos not to remind you about."
3. `watchdogPresence` asks `/Query /TN Kosmos\board-watchdog /XML` and reads the switch with
   `win32job.taskEnabledFromQuery`, the reader status() uses for the board's task (locale-free, Windows' default when
   the element is absent). The words: off beside a switched-on sign-in task is 1; a switch that could not be read is 4
   (the label-free task list fallback, or a definition it cannot parse); beside a switched-off sign-in task the
   watchdog's switch does not matter, as before.

## Rejected

- Folding no-folder agents into `missing`: missing's words say "no job starts them", which is false for these.
- Naming the hidden agents: survey keeps them quiet at the person's request.
- A second query for the watchdog's switch: `/XML` on the one query already answers both, in the same budget.

## Weakest premises

- The watchdog's `/XML` answer is decoded the way the board's is (taskXmlFromQuery strips a BOM and NULs). That decode
  is confirmed only on a live box for the board task; the watchdog's is the same call shape, untested on Windows here.
- The fallback that finds the watchdog only in the task list now gives 4 where it gave 0. That path is reached only
  when the task's own query fails without English not-found words, so it is rare.

## Tests

engine/afterrestart-11825.test.js: a no-folder job said apart with 1 and a control that keeps a foldered agent on; the
hidden-only empty sentence, and not the plain one; watchdog off (1), unread switch (4), and off beside a switched-off
sign-in task (0); watchdogPresence reads `<Enabled>false</Enabled>`, a definition with no element (on), and true.
Each fix mutant-checked: undoing it fails a test.
