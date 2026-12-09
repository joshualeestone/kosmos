# applastapp-10493: the Mac app writes how its last run ended (kosmos#10493, slice 3 of 3)

## Why
#10445: a force quit of the Kosmos app just after a wake left nothing that says what the app was doing. Slice 1
(#10494) made the board send `appLast` from `<Kosmos home>/app-last.json`; slice 2 (kosmos-relay) keeps it; the
off check-in follow-up (#10552) sends it while remote access is off too. Nothing writes the file yet: this slice does.

## Change (native-app/main.swift)
- Two files in the Kosmos home, so the board always reads a FINISHED run:
  - `app-run.json`: this run. Written at launch and every 10 s with `exit: running`, and at a clean quit with
    `exit: clean`.
  - `app-last.json`: written once at launch from the `app-run.json` the run before left. `running` becomes
    `unclean` (the run never quit cleanly), `clean` stays. No file, no valid exit, an over-size file or text that is
    not a JSON object removes `app-last.json`, so the board never resends a record older than the run before.
- Fields, from the board's own lists (`APP_LAST_VALUES`): `main` (how long a no-op sent to the main thread waited:
  ok / stalled-5s / -30s / -120s), `page` (a script ping to the page unanswered at a write, 10 s to 20 s after it went: stalled), `window` (own, or
  other when the window shows another computer, `isOnAnotherComputer()`), `sinceWake` (awake time since the last
  wake: under-1m / under-10m / later / none), `at` (when the run last wrote, a whole minute, an integer).
- `AppRunRecorder`: one serial queue does every write and the 10 s tick, so the clean write at quit (queued, waited on at most 2 s) is
  never overtaken by a running write, and nothing writes after it. The stall is timed FROM that queue, so a stuck main
  thread is recorded while it is stuck, which is the case the record exists for.
- Started in applicationDidFinishLaunching right after the single-instance check, so a duplicate that defers and
  quits never rotates the running app's record (its quit finds no recorder). Written clean first thing in
  applicationWillTerminate, in every computer mode.
- Both files are written atomically (`.atomic`: a temp file, then a rename). The run before's file is read with
  O_NOFOLLOW | O_NONBLOCK, a regular file only, at most 4096 + 1 bytes (the board's cap).
- The home is `resolveInstall(...).kosmosHome`. A missing home folder starts no record (nothing is created). On an install with a
  custom `KOSMOS_HOME` the board reads only the default root, so there the record is written and not sent (harmless).
- sinceWake: a sleep is seen on the recorder's queue (the wall clock ran 30 s or more past uptime between two ticks),
  so a main thread stuck after the wake cannot hide it. The wake is dated at the tick before the sleep, the earliest
  uptime it can have had, so a force quit reads further from the wake, never nearer. How much further is the gap
  between that tick and the sleep: 10 s while the timer runs on time, and more when macOS delays the app's timers
  (App Nap, with the window hidden). A strict timer was rejected: it costs power every tick for the app's whole
  life and macOS still treats it as best effort.
  The main thread's own wake note is not used: after a stall it is taken late, which reads the wake as more recent.
  start() records the first reference point, so a sleep before the first timer tick is seen too. At a wake
  (NSWorkspace.didWakeNotification) the app queues one tick at once, so a force quit in the first seconds awake
  already reads the wake; the notice is only a trigger, the wake is still found and dated on the queue. page stalled with main stalled is ambiguous (the
  page's answer needs main); page stalled with main ok is the page.
- The selftest also runs the live measurements, ticks every 0.2 s: main held 9 s reads stalled-5s, and the wall
  clock stepped 100 s past uptime reads under-1m; a woke() with no timer tick reads none with no step (the control)
  and under-1m after a step taken before the first tick.
- A write failure is logged with logLine, which writes only the test harness's log; on a person's Mac it is not
  recorded (the record itself is what reports, and free text stays out of the unified log). A first launch before
  the Kosmos home exists records nothing for that run.
- page: the page is pinged only while the window is on screen. The app hides its window rather than quitting, and
  WebKit can throttle a hidden page, so a ping there would read stalled with nothing wrong; a hidden page reads ok.
  The page ping and `window: other` have no behavioural test (the selftest has no web view); only source pins
  cover them, so like the real force quit they are unmeasured until someone runs the built app.
- A quit that stops waiting marks the record abandoned, so a late clean write that had not begun never lands (one
  already inside the disk write can; on an update, it would
  land on the fresh run's file). The queue is user-initiated, since main waits on it.
- A write that fails is logged once until a write works again, not every 10 s.
- An update's relaunch starts the fresh copy BEFORE this one quits, and the fresh copy rotates the record at its
  launch, so `relaunch()` ends the record (clean) before `openApplication`, and resumes it (running) if the fresh copy
  does not start. Ending it only in applicationWillTerminate would read every update as unclean, and this run's late
  clean write would land on the fresh run's file (review round 1).
- When `app-last.json` cannot be written, or the run before left nothing readable, the old `app-last.json` is
  unlinked (a file only), so the board never resends a run older than the one before.

## Tests
- `--kosmos-app-applast-selftest`: every bucket edge, the minute rounding, and the launch rotation (running,
  clean, off-list values, a boolean `at`, an off-list exit, an array, not JSON, no file, over the cap).
  The same hatch runs the recorder itself in a throwaway folder: first launch, clean quit, a failed relaunch's resume,
  a quit after the clean one (writes nothing), the next launch (reads clean), a force quit (reads unclean), an
  unreadable run (no record), no home folder (nothing starts); and the read of the run before against a regular
  file, a symlink, a FIFO, a folder and a missing file.
  `tools/test-scan-hatch-symlink-2125b.sh` (CI's Mac compiles the app there) diffs the table and feeds each record the
  app makes to the board's `appLastFrom`, which must read it unchanged. No node on that host fails it.
- The clean write at quit waits at most 2 s (APP_RUN_QUIT_WAIT), so a stuck disk cannot hold a quit or a relaunch;
  past it the run reads unclean, an over-report.
- `native-app.applast-10493.test.js`: the file name, size cap and value lists equal the board's; the start is after
  the duplicate check; the clean write is first in applicationWillTerminate; atomic writes on one queue; the CI Mac
  wiring.
- Measured on this Mac: compiled at the floor (macOS 13.5), the script passes; a mutant (the 30 s edge moved to 31)
  fails it by name; 33 test files (every native-app test plus fixture-discipline and tmpscope-first): 299 of 299 (round 0).

## Rejected
- Writing live state into `app-last.json`: a relaunch would erase the answer the moment it is needed.
- Timing the stall on the main thread itself: a stuck main thread could never record that it is stuck.
- Keeping `app-last.json` when the run before left nothing readable: the board would resend an older run as the last.

## Weakest premise
That `applicationWillTerminate` runs on every quit a person makes (Cmd-Q, Quit from the Dock, logout); an update's
relaunch ends the record itself, before the fresh copy starts. A path that exits without it reads as `unclean`, an over-report rather than a miss.
One arm misses instead: an update writes `clean` before the fresh copy is opened, so a crash or power cut in the
seconds before the fresh copy's launch rotates the record reads `clean`. Accepted: the window is the fresh copy's own
launch, and a handoff state the fresh copy would have to interpret is more machinery than that window is worth.
`start()` waits on the queue at launch (a read and two small writes); a disk that stuck there would hold the launch,
as the app's other launch-time reads of the home already would. `resume()` and `quit()` never wait unbounded.
A clock set by 30 s or more also reads as a wake. Not measured with a
real force quit on this Mac: the app's live behaviour is unobserved until someone runs the built app.
