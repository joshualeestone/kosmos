# homeprobe-10445: going home when this computer's own board does not answer

Card: kosmos#10445 (the app-side slice). Splinter's go, 2026-12-07 22:52 CST, with four conditions:
the restart is OFFERED and happens only on the person's press, and only when the board failed the probe (never when
it answered slowly); a failed load of the own board's page is said on a computer that runs agents too, in plain
words with the way back; both arms of each are tested (answers, holds the port and is silent, down); no Swift
compile on the fleet Mac.

## What was wrong (read from native-app/main.swift, not reproduced)

View > Back to This Computer, and a click on the person's own row (which runs it), ran a plain `kosmos start` and
then loaded the board's page. A plain start reads a held port as already running. So with a board that held its
port and said nothing, the page load never came; and when it failed, the app showed an alert only on a connect
computer. On a computer that runs agents: no words, and the window stayed on the other computer.

## What changes

1. `homeProbeStep` (pure): what going home does with the board's answer to `/api/health` (the wake path's probe).
   Answered: go home. Down: start and go home, as before. Silent: ask once more, and only a second silence offers.
2. `backToThisComputer` asks first (after its existing checks and the update hold), one ask at a time.
   `goHomeNow` is the old tail of the action, with a quiet re-check, because the asks take time.
3. `offerOwnBoardRestart`: a two-button dialog. The restart is the wake path's `reclaimStuckBoard`, behind the wake
   path's gate, read again after the press. `reclaimStuckBoard` gains `thenGoHome`, since no page of this computer
   is in the window to reconnect, and says so if the restart the person asked for fails.
4. `handleNavigationFailure`: a failed load of the own board's page (the load `loadBoard` began) is said on a
   computer that runs agents, with the way back that is on screen (`ownBoardLoadFailedSaid`).
5. `--kosmos-app-home-probe-selftest` prints the table and the words.

## The wake arm (Renet's times, 22:53 CST)

The laptop's board was not stuck: it was silent across a sleep and answered from the wake on. The window had been
left on another computer. Read: the wake path's own-board check (`recoverStuckBoardAfterWake`, its gate, its
observer) does not look at which page the window shows, so it runs in that case; a test now pins that. The asks
here go to 127.0.0.1, so going home needs no tunnel. What this branch does NOT fix: in that first minute the other
computer's board measured the laptop as Not connected, and its menu draws such a row as no link, so the menu
offered no way home at all. That is the page's rule (`computersOpens`), in April's label slice of the same card.

## Tests

- `native-app.homeprobe-10445.test.js`: the wiring, read from source, with controls. 15 mutants of the Swift, one at
  a time, each turned the suite red (list in the proof).
- The decision table, run from the compiled app: appended to `tools/test-scan-hatch-symlink-2125b.sh`, the one
  place a pull request's CI compiles the app (the macOS shell job), so it costs no second compile; and in the build
  gate (`tools/build-kosmos-bundle.sh`).
- Three existing pins moved with the code (`native-app.backhome-6411`, `native-app.reopen-8118`,
  `native-app.wake-reclaim-4342`).

## Not done here, and why

- Nothing was compiled on the fleet Mac (condition 4). The Swift is unverified until the macOS shell job runs.
- A silent board costs up to 24 s before the offer (10 s, a 4 s settle, 10 s), with nothing on screen meanwhile.
  A progress line needs a non-modal surface the app does not have on another computer's page. Named, not solved.
- The app still does not act on its own 10 s poll failing, does not notice a page that hangs, and still hides the
  way back when the page process ends. Each is its own change (listed on the card).

## Weakest premise

That a load of the own board's page failing is rare enough for an alert. It is one alert per `loadBoard` attempt,
never for a cancelled load; but a board that restarts during an update window could now produce it where there was
silence before.

## Review round 1 (Opus), fixed

- BLOCKER: my block appended to the compile test made the script's exit status mine, hiding a failed refusal arm
  (the script runs under set -u only). Both python arms now end in `|| exit 1`; the first was already hidden on
  main by the arm after it. A node pin reads that every python arm carries it.
- WARNING: a press could end in a log line only (the gate refusing after Restart Kosmos; a start beginning during the
  asks). Both are now said (`ownBoardBusySaid`). Left quiet on purpose: being home already, and a switch to connect.
  Left as it was: the reclaim's own stale-generation return after its 300 s re-arm.
- WARNING: the update hold was read only before the asks. `goHomeNow` reads it again.
- NIT taken: no notice under KOSMOS_URL, whose address is not this computer's board.
- NIT not taken: a failure of the board load after its page committed also says could not be opened.

## Review round 2 (Sonnet, whole branch): converged, no blocker or warning

NITs, none taken (a line changed after the last round would need another round):
- The offer can still appear on a computer switched to connect during the asks; the press is then ignored.
- About 24 s with no sign of progress on a silent board (already named above).
- The first python arm of the compile test is stricter than on main; if it was failing unseen, CI's macOS shell job
  goes red on this branch for an old reason. The job's result settles it.

## Review round 3 (Opus, whole branch): converged, no blocker or warning

It read the one commit made after round 2 (no offer on a computer that became a connect one; the test file's
tmpscope line). NITs left: a restart the person pressed that hangs past 300 s ends in a log line; the 24 s wait.
