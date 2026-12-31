# lastalive-12055: a "last alive at" time in kosmos after-restart (kosmos#12055 item 2)

## Finished looks like
After a crash or a restart, `kosmos after-restart` (Mac, Linux and the Windows CLI, which share engine/afterrestartwords.js) prints one line right after "Kosmos ... is running and answered." saying when Kosmos was last alive before this start, when it started again, and whether the computer reports restarting in between. The time comes from Kosmos's own once-a-minute beat, not from the operating system's restart record, so it is the honest crash time to within a minute. GET /api/board/after-restart carries the same facts as a `lastRun` part. Item 1 of the card is #11433 (Kano) and is not touched.

## Finding
The board already beats once a minute into store.ROOT/board-alive.json (engine/restartnote.js beat), and every start reads that record before overwriting it and keeps it in board-starts.json as `lastAliveAt`, beside `bootAt` (now minus os.uptime()) and `startedBy` (the launcher's word: person, supervisor, or unknown). The card's report: on a Windows box the reboot record was about 20 minutes stale, and the only accurate crash time was the last line Kosmos itself wrote. That last line is at most a minute after the last beat.

## Change
- `engine/restartnote.js`: new `thisStart()`, the board-starts.json entry whose `at` is this run's start (the in-memory `startedAt`), or null when this process has not started (tests, or atStart failed) or the entry was not kept. Exported.
- `engine/afterrestart.js`: new part `lastRun`, from `restartnote.thisStart()` (injectable as `restartnote`). `{ known: false }` when there is no entry; otherwise `{ known: true, startedAt, startedLocal, startedBy, lastAliveAt, lastAliveLocal, bootAt, bootLocal, aliveBeforeBoot }`, where a time that is not a valid ISO time is null, a last-alive time later than this start (a clock moved) is dropped and flagged `lastAliveUnusable`, and `aliveBeforeBoot` is true, false, or null when either time is missing. Local times through the same `localStamp` the delivered line uses. Never throws.
- `engine/afterrestartwords.js`: `lastRunLines`, one line after the version line:
  - last alive before the computer's start: "Kosmos was last alive at L. The computer then restarted (it reports starting at B), and Kosmos started again at S."
  - last alive after it: "Kosmos was last alive at L and started again at S. The computer reports no restart in between (it last started at B). If that is right, Kosmos stopped while the computer stayed on: a crash, an update, a switch to another Kosmos, signing out, or someone quitting it." On Windows (the answer's tasks.windows) it adds "On Windows, shutting down with fast startup on does not count as a restart here." A Windows update and a switch stop the board without clearing its record, so neither can be told apart from a crash.
  - either way the precision: "Kosmos notes this once a minute while it runs, so it stopped within about a minute after that time (later, if the computer was asleep then)."
  - who started it is not said: install/kosmos's `cmd_start` writes the person mark for the installer's own `start --force` too, so after a night-time update "a person started it" would be false; `startedBy` stays in the JSON.
  - no last-alive time: "Kosmos has no last-alive time from before this start (at S). On a Mac or Linux the record is removed when Kosmos is stopped on purpose (kosmos stop, kosmos restart, or an update, which runs them); otherwise this is the first start Kosmos recorded here, or the record could not be read." (install/kosmos `cmd_stop` clears board-alive.json on every successful stop, the installer's and `cmd_restart`'s included, so after a Mac or Linux update this is the line, not a crash time.)
  - a part present but not known: "Kosmos could not read when it was last alive before this start.", code unchanged.
  - no `lastRun` part at all (an older board answering a newer CLI): no line and no change to the code.
- Tests: new `engine/afterrestart-12055.test.js` (thisStart against a real atStart in a sandbox; the gather part with fakes; every words branch; the older-board answer; a control that the line comes from the start entry, not from the clock).

## Why this source and not another
- restartnote's start entry, not engine/boardup.js's board-up.json: boardup also beats once a minute and keeps down times, but it has no boot time, so it cannot say whether the computer went down, and it reads a deliberate `kosmos stop` the same as a crash. The start entry pairs the last beat with this start's boot time and the launcher's word, all read at the same moment.
- Not the board log's last line: the log is the board's stdout and the new run appends to it at once; finding the previous run's last line means parsing text whose format is not a contract, and Windows has no board log before #8373 routes it.
- Not a new heartbeat: the beat exists and is already read before it is overwritten; a second one is a second derivation of the same fact.

## Exit code
Never changed by this part. A crash is not called wrong (1): it already happened, and nothing a person checks after the restart fixes it. A last-alive time that could not be read is not 4 either: no check after a restart depends on it, and an older board (no part) or a process with no start (the 11825 tests call gather with no start) would otherwise flip a clean answer to 4. Measured: marking it 4 made 5 of afterrestart-11825's tests fail on exactly that.

## Out of scope
Telling a crash from a person quitting on Windows (no stop verb clears the record there, restartnote's own note). A board hung with its timer running still beats, so a hang reads as alive until it was killed. The Mac's `kosmos stop` record removal stays as it is.

## Weakest premise
That the computer's reported start time (now minus os.uptime() at the board's start) is a real restart. On Windows with Fast Startup, a shut down and power on does not reset uptime, so the line would say "no restart in between" after what the person saw as a power cycle. The words attribute it to the computer ("the computer reports"), and the last-alive time itself does not depend on it. Second: the beat is a setInterval timer, so a computer asleep for an hour then losing power gives a last-alive time from before the sleep; the precision sentence says so.

## Verify
`node --test engine/afterrestart-12055.test.js engine/afterrestart-11825.test.js engine/restartnote-2958.test.js server.afterrestart-11825.test.js`, the restartnote neighbours, and the repo-wide lints. Mutations: drop thisStart's `at` match (a stale entry must not be used), swap the before/after-boot test, drop the clock check.
