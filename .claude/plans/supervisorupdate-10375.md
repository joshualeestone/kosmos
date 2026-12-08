# kosmos#10375 slice 1: the board says which Windows agents still run the code they started with

## Measured (the card's step 1), from source
An update keeps every running Windows supervisor on its old code until something restarts it.
- Each agent is a Scheduled Task whose command is fixed: anchored node plus `runtime/supervisor-boot.js`
  (win32job.js taskExec, win32anchor.js). The shim reads `engine-path` once at start and loads that install's
  win32supervisor.js.
- The update helper (win32apply.js: staged, stopping, moving-out, moving-in, interpreter, pointer, starting) stops only
  the board (`stopBoard`, `board.end()`, which ends the `Kosmos\board` task). Nothing in it ends an agent task.
- `schtasks /End` on the board ends only the board's own process (win32board.js comment on BOOT); supervisors are
  separate tasks, and their host-gone watch fires only when their own task is ended.
- A supervisor never re-execs itself: its respawn loop restarts the agent child in the same process.
So a supervisor picks up new code only on its own restart (the board's Restart, an account move, a reboot or logon).
win32board.js said "ONE refresh moves the board and every agent onto a new install"; corrected.
Not checked on a Windows box (none on this Mac); the source path above has no step that touches a supervisor.

## The call (this slice): report it, do not restart
- `engine/win32presence.js`: the presence record carries `app`, the version this supervisor loaded at its start.
  `startedOnVersion(name)`: the string, null for a record with none (a supervisor from before this change, so older
  by construction), undefined when there is no valid record.
- `engine/status.js` `olderCodeFields`: `{ olderCode: true }` on a Windows card of ours whose live supervisor's version
  differs from the board's, or is null. Absent everywhere else.
- `web/index.html`: on the agent's page, one sentence and the shared Restart (the #5333 lost-link pattern), only
  while the card says so and the agent is not stopped, signed out or restarting.

## Rejected
- Restarting supervisors automatically after an update (the card's other option). It ends a live agent's session;
  "a safe moment" needs a reliable no-turn signal per runner, and the account move's safety is a handoff wait plus
  time caps, not a turn check. That is slice 2, built on this slice's field (which says exactly whom to restart).
- Comparing install folders: an update moves the new install into the same path, so the folder does not change.
- A pill word or a grid-card mark: a new state word needs a design review, and the pill hover is being edited by
  #10422 slice 2. The detail page has the established place for a one-remedy note.

## Weakest premises
- That a version string identifies the code. Two builds with the same version (a local build) read as the same.
- That every supervisor from this version on writes `app`. A record without it is called older; true for every
  supervisor running today (none writes it), and only false if a later change drops the field.
- Not measured on a Windows box: an update that does restart supervisors by a path this reading missed would show
  no marks after it, the safe direction.

## Tests
- `engine/oldercode.win32-10375.test.js`: the default version recorded; another version marks (CONTROL: the board's
  own does not); a record without a version marks; no record, an ended supervisor and a rejected record do not; a
  throwing reader; a source pin; END TO END through snapshot() with the Windows roster: marked, the board's version
  not, and a restart onto the board's version clears it.
- `web.oldercode-10375.test.js`: the block run against a stub document (shown, aimed, CONTROLs, state guard, `in`
  read) and source pins for markup, empty-message rule, clear on open and the detail rail.
- Mutants, each red: app not recorded, a record without app not counted, the live-record check removed, null
  treated as current, the card wiring removed, the state guard removed, the Restart aim removed.

## Round 1 changes
- **A dead supervisor's record is not read.** `startedOnVersion` also asks whether the record's process is alive
  (win32orphan.pidAlive, the presenceByName check), never the pipe (a look at it opens a connection, every poll).
  Weakest premise: a pid taken by another process reads as alive; the page's stopped guard usually hides it then.
- **Both directions.** A supervisor on a newer version (after a rollback) is marked too, and the sentence no longer
  says "from before the last update": "...the version of Kosmos it started with, not the one Kosmos runs now, so
  recent fixes may not reach it. Restart it to bring it in step."
- One read of the record (`readRecord`, which readPresence now uses); new functions moved above the doc comments they
  had split; the board comment says a running supervisor keeps "what it loaded at its start" (a module it loads later
  comes from the new install); the note hides while #5333's lost-link notice shows (same Restart).

## Round 2 changes
- The note takes its neighbours' label-2 colour; it also hides while kosmos#9817's new-conversation notice shows.
- The supervisor's version is read once at the top of `start()`, before its pipe opens, not in the listen callback.
- Deferred: the per-snapshot cost (one small file read, a parse and a process check per Windows card). Bounded by the
  number of Windows agents, never throws; a cache by the record's mtime would add its own staleness rules for little.

## Round 4 changes
- **What the first update with this change looks like:** every Windows supervisor running then wrote no `app`, so
  every Windows agent's page shows the note at once, and each clears at its own restart. That is the true state (all
  of them run the code they started with, which is this card's bug), so it is kept, and said on the card. Slice 2
  (a restart at a safe moment) is what makes it quiet.
- The dead-supervisor test uses a pid that has just exited (a finished child) rather than an id that never existed,
  which on Windows can answer with an error pidAlive counts as alive.

## Round 5 changes
- The note hides while the CARD carries linkLost or conversationRefused (read from the card, not from their notices,
  so the lost-link notice's two-poll wait never swaps one note for the other, and paint order no longer matters).
- **Scope, stated plainly:** this slice says it on each agent's own page. Nothing on the board's grid marks it yet, so
  finding every affected agent means opening each. A grid mark is a design question (Mona Lisa's) and is listed on
  the card for a later slice; slice 2's restart would make most of it moot.
- The test's dash check is written as a unicode escape, no literal character.

## Final validation and round 7
- Focused pre-PR (22:45) was red on two tests, one mine: the page test built a card by hand (fixture-discipline), so it
  now takes Raph from test-support/fleet and sandboxes its launch jobs (#10167). The other,
  engine/status.clientupdate-9977.test.js, fails the same way on plain main (it reads this Mac's real "held" launch
  job); reported on #10167, not changed here.
- **One read of the version.** `win32presence.installedVersion()` is the only read of package.json for this: the
  supervisor's record and the board's comparison both go through it. A record whose `app` is '' (a supervisor that
  could not read its own version) is unknown and never marked, where before it read as older and no restart could
  clear it. A record with no `app` key is still older (written before records carried it).
- **The note seen in a page.** New browser check `docs/browser-checks/render-oldcode-10375.js` (gated, hermetic): the
  real paintDetailState with fixture cards and controls, the note measured laid out (a real size, the Restart under the
  sentence, nothing clipped), and the real button opening the ordinary restart confirm. It is also the browser-check
  change the #1720 gate asks for.
- The seven checks the surface gate named were run on this branch through queued-heavy (see the commit trailers).
- Round 8 (the cap): the check's "not clipped" half measured the inline span, whose scroll sizes are always 0; it now
  measures the block <p> and that the sentence ends inside it, plus a real text width. The page test asserts its end
  anchor was found. The per-poll read on Windows cards (a file read, a parse and a pid check) is left as it is: it
  cannot throw out of snapshot(), and a cache keyed on the record's mtime is the follow-up if it ever shows up.
