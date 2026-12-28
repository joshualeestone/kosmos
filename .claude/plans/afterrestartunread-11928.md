# afterrestartunread-11928 (kosmos#11928)

When kosmos after-restart could not read some Windows task switches, every agent in `on` sat under one
sentence that says "has not read yet", so the agents read as on were lumped in with the unread one and the
words suggested a later run would help.

## Change
- engine/afterrestart.js agents(): `switchNotRead` lists the withJob agents in the reader's `unread` set (not
  off), shown names. They STAY in `on`, as before, so a words module from an older install (board and engine
  files on disk at different versions) still names them under its old sentence. `switchesPartial` is now
  `switchNotRead.length > 0`, the same meaning as before.
- engine/afterrestartwords.js agentLines(): when the board sends `switchNotRead`, `on` is said with the plain
  "Start on their own after a restart" sentence over `on` minus `switchNotRead`, and the unread ones in a separate sentence that promises no
  later read. A board without the field (older) keeps the old covering sentence, with "has not read yet" now "could not
  read". Exit 4 stays. A newer board read by an older words module still prints the old sentence, "yet"
  included: that module is not changed by this branch.

## Rejected
- Dropping switchesPartial: the Windows CLI can read an older board's JSON, so the boolean stays.
- Leaving the unread agents out of `on` in the JSON (round 1): an older words module would then never name them.
- Card's example wording "Kosmos could not read whether these are switched on": used the existing
  switchesUnread sentence's shape ("whether each is switched on") so the two read alike.

## Weakest premise
That `dis.unread` never also holds an agent in `dis.jobs`; if it did, the agent is said as off (read), which
is the safer reading.

## Tests
engine/afterrestart-11825.test.js: new 11928 test (split, a control where every switch is read, an older
board's JSON, two agents with one shown name, every switch unread). Shapes in both afterrestart-11825 test files gain `switchNotRead: []`.
