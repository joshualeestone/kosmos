# kosmos#6183: an account move's restart, measured on real Linux, and the one sync call it still made

## Measured (GitHub ubuntu-latest, real systemd user units and tmux, the 0.8.35 tree at pin 1bc7d54877)
tools/test-linux-restart-async-live-6183.sh restarts one real agent (a mock runner under its real unit) twice in one
node process: restartAsync, as an account move does, with every synchronous child_process call counted (wrapped
before any engine module loads, each with its engine stack) and a 10 ms timer recording the longest gap; then the sync
remove.restart as the control.
- 0.8.35, three runs each (runs 46284501335 and 46284597199; the second recorded each call's engine stack): restartAsync RESTARTED, new supervisor pid, longest gap 11-41 ms,
  and ONE synchronous call every time: `tmux list-sessions -F #{session_name}\t#{session_created}`, from
  communityblock.tellAgent -> instructions.read -> staleness -> status.sessionStartedAtFromTmux. The control: 5 sync
  calls, thread held 83-108 ms.
- With the fix, three runs (run 46284935131): 0 synchronous calls, longest gap 11-14 ms; control unchanged.

## Change
- instructions.read(agent, exactSession, { staleness: false }) answers staleness: null without asking tmux.
- instructions.write's own guard read (it decides only exists, version and text) never asks for staleness; its answer's
  staleness is skipped only when the caller passes { staleness: false } (6th argument).
- communityblock.tellAgent, which every restart runs before closing the session and which uses only text and version,
  passes it to both. It is the only caller changed.
- The live script runs in the linux-systemd CI job (and is listed in tools.every-test-runs MANUAL, as its siblings are).
- engine/communityblock.notmux-6183.test.js: tellAgent adds and removes the section with 0 session reads (control: a
  plain read does ask); a staleness:false read has the same text and version.

## Decisions
- Fix at the writer, not by making staleness async: staleness is synchronous by contract for its many readers (cards,
  routes); tellAgent never needed it.
- 500 ms as the live ceiling: measured gaps are 11-41 ms, the sync control 100+ ms; the zero-sync-call assertion is the
  sharp one, the ceiling catches a block that is not a child process (a large sync read).
- Weakest premise: one mock-runner agent on an idle runner. A real agent's restart may take other branches (a running
  Claude pane, the startIfDead path not taken); the counter would name any new sync call there, but only where run.

## Windows (read from the code, not measured: needs the Windows PC)
- NOT covered by this branch, filed as #9403 (review round 1): outside the async steps, restartSteps' job lookup runs
  `schtasks /Query` synchronously (its 2 s memo is cleared by every step-driven stop and start), and win32stop.endSteps
  reads `claude agents --json` synchronously and uncached before each taskkill (the 3431 test fakes that read).
- The pane roster: the board's injected win32roster source is synchronous; it serves a cached list (fresh 2 s,
  stale-while-refresh 30 s) and reads `agents --json` synchronously only when the cache is colder than 30 s.
- tellAgent's tmux read is on Windows' path too, so this fix removes it there as well.
- Needs the Windows PC with a second Claude account: a real move with the event-loop probe (Homer, 11-05).

## Review round 1
- SHOULD-FIX taken: the Windows section claimed every win32 act was async; it now names the two synchronous reads and
  routes them to #9403.
- NITs taken: the stack-recording run is cited; the script header says it takes the start-from-dead branch (a mock
  runner shows no session), not "as an account move does"; the modules restartSteps runs synchronously
  (communityswitch, communitystore, orgpolicy, disruption, projects) join the workflow's path filter; a test pins that
  instructions.write still returns staleness by default (the editor's save sends it to the browser).

## Review round 2 (NITs only), taken
- Tried, then reverted: waiting 2.5 s before arm 1 (past the 2 s session cache). The wait let the supervisor start
  the mock runner's session, and the restart then took the close-the-window path, which answered "could not close its
  window" for the SYNC restart and the async one alike (diagnostic run 46286228935). So it is not an async defect, and
  it is filed as its own card. The cache gap is stated in the script instead: a setup read within 2 s could serve one
  inside the window uncounted; the 0.8.35 runs counted the tellAgent read, so the cache was cold there.
- The control's range across both 0.8.35 runs is 83-108 ms (it said 102-108).
- The unchanged-bytes path of write passes opts through, now tested; remove.test.js's stale comment about a restart's
  tmux read is corrected.
- Final script re-run live on the fixed 0.8.35 tree (run 46286396229): 3/3 PASS, 0 sync calls, 11 ms longest gap.
