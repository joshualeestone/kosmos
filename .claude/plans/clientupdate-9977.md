# clientupdate-9977: `kosmos agent list` says when an agent's Claude Code update waits for its restart

Card: kosmos#9977, slice 3 of 3 (slice 1 is PR #9988, this branch stacks on it).

## Problem (measured 12-04 22:00 CST on this Mac)
13 agents' processes mapped claude/versions/2.1.336 while the launcher ~/.local/bin/claude pointed at 2.1.337. Only each
agent's own pane said an update was waiting; the board, the list and the phone said nothing.

## Decision
engine/clientupdate.js reads one process: `ps -o comm=` (the launcher it was started as) resolved through its links,
against `lsof -d txt` (the binary it maps). Both must be native-installer versions; anything else says nothing.
status.js keeps it warm off the thread (CLIENT_UPDATE_TTL_MS, 10 min) using the pid the login notice's warm read already
holds (no tmux call of its own), for our own Claude panes, and the snapshot carries `clientUpdates`
[{ running, installed, agents }]. The list route keys it by sessionName as slice 1 does; rosterRow carries
clientRunning/clientInstalled for our own cards; stateLines prints one line.

Rejected: the transcript's "version" field (the newest row can predate a restart, and rows carry it sparsely); a tmux
display-message of its own (one more pane read per agent; status.sessions-gathered-9486 counts them).

## Weakest premise
That the pane leader is the Claude process (paneCcdRead's measured premise). A pane whose leader is a shell reads as
nothing, so the failure is silence, never a false line.

## Proof
engine/clientupdate.test.js (pure parts, readProcess with stubbed ps/lsof/realpath, rosterRow) and
server.agentlist-clientupdate-9977.test.js (the real route, stubbed reader: ours behind, a current control, a stranger
never read). Six mutants red. Live run of readProcess on this Mac: one group, 13 pids, 2.1.336 -> 2.1.337; pid 1 and a
shell said nothing.

## Review round 1 (Sonnet, blind), applied
- WARNING: a restarted agent kept its line for up to the TTL (the reading was keyed by pane only). Each reading now
  carries the pid it was read from; a changed or unread pid clears it at once and reads again, and a read landing for
  an old pid is dropped. Test: engine/status.clientupdate-9977.test.js. Mutants red: restart keeps line, late read kept.
- WARNING: the header said macOS and Linux, but Linux's ps prints a 15-character name, so it was always silent there.
  Now stated and gated as macOS only (the gate is read through the test seam too). Mutant red: gate removed.
- WARNING: a recycled pid could be another Claude process. Closed as far as the pid source allows: a reading belongs
  to the pane's current leader pid only. The residual (the login read's pid can be minutes old) is in the comment.
- WARNING: the tests never ran the production pid path. warmPaneLeaderPid is now tested against a seeded warm map;
  mutant red: reading the wrong field.
- NIT: ps and lsof by their macOS paths (/bin/ps, /usr/sbin/lsof), so a short PATH still reads them.
- NIT deferred: every agent is read in the same 10-minute tick (26 small processes for 13 agents; lsof measured 0.036 s).

## Review round 2 (Opus, blind), applied
- WARNING: after a restart the warm pid could stay the dead old one for about 5 to 10 minutes, keeping the line. A pid
  whose process is gone (process.kill 0, which starts nothing) is now unread, so the line goes at once. Mutant red.
- WARNING: on a board nobody watches, the first `kosmos agent list` calls say nothing (the pid map fills on the status
  page's snapshot). Silence, never a false line: now said in the comment. Not changed: reading the pid in the route
  would add the tmux call per agent this design avoids.
- NIT: a new pid's read waited for the old pid's read still out. It now starts at once. Mutant red.
- NIT: the comment's "minutes, never longer" replaced with the measured bound.
- NIT deferred: every agent's read in the same 10-minute tick (2N small processes; lsof about 40 ms).

## Review round 3 (Sonnet, blind), applied
- WARNING (recycled pid within the stale window): accepted and now stated in the comment. Tying a pid to its pane
  needs a tmux call per agent, which this design avoids. A wrong line needs a pid to wrap to another native Claude
  process within about 5 to 10 minutes.
- WARNING (a same-pid reading held for the TTL; a failed read is silent for the TTL): accepted. Restarts change the
  pid, and a missed read errs silent.
- WARNING (test gaps): added the TTL re-read test, the real liveness check (this process alive, a free pid gone), and
  the exact ps and lsof arguments. Mutants red: no TTL re-read, liveness always true.
- CONVENTION: the "Review N" notes moved out of this slice's code and tests (they are recorded here).
- NIT: the comment now says why a fresh board is silent at first (two rounds of reads), and "signal 0".
- NIT: pid 0 is refused (it would signal the process group).
- NIT left: named-world pane names follow slice 1's keying, so they are silent, never false.

## Review round 4 (Opus, blind), applied
- WARNING (pid source only on the gathered path): the held snapshot path (every safeRoster caller; the only path on a
  board with no page open) read the pane's pid with paneCcdRead and threw it away, so the notice could stay silent
  for ever there. That reading is now kept in the warm map (notePaneRead): no new tmux call. The stale window in the
  comment is corrected (one login TTL plus a snapshot).
- WARNING (tests could not see broken wiring): the pidOf and read seams are now optional, and a new test runs the held
  path end to end with a fake tmux and the REAL pid source and liveness: the login read's pid reaches the update read
  and the notice reaches the snapshot. Mutants red: the held read not kept; the pid source broken.
- CONVENTION: the comment's premises now name both paths.
- NIT left: reads fire together each TTL (about 30 ms each, measured); one signal-0 call per agent per snapshot.
- Removed my own "never over an in-flight read" guard: its mutant survived because it protects nothing (the in-flight
  read lands in the replaced entry). One unreproduced red in a 4-file run beside the 9486 timing test; two reruns and
  each file alone are green.

## Review round 5 (Sonnet, blind), applied
- WARNING (cost: every first read at once, then in lockstep every TTL): at most CLIENT_UPDATE_MAX_READS (4) reads run at
  once; the rest start on later snapshots, which also staggers the re-reads. Test; mutant red.
- WARNING (a failed read cached as nothing waiting for the TTL): readProcess now answers undefined when ps or lsof could
  not be read (null still means read and nothing waiting), and an unread one is asked again after
  CLIENT_UPDATE_RETRY_MS (60 s, as the login read retries). Tests; mutant red. Two readProcess assertions changed to the
  new contract (an unreadable process and an unresolvable launcher are unread).
- WARNING (comment): the rounds a fresh board needs now name both paths.
- NIT: notePaneRead's comment states the shared-cache coupling with the login notice.
- NIT: the EPERM arm of the liveness check is tested (pid 1, for a non-root user). Mutant red.
- NIT left: the stale-pid residual is stated in the comment; the restart wording is accurate.

### Round 6 (Opus, blind): no BLOCKER; two WARNINGs, four NITs
- WARNING (reasoned, accepted; my round 4 removal of the in-flight guard was wrong): notePaneRead replaced the warm entry
  whole. (a) A held read that failed replaced a good reading, so the login notice skipped the agent for two cache
  periods instead of one: now only a reading with a pid is kept. (b) Replacing an entry with a warm read in flight let
  that read reset the login cache and a second read start: now an in-flight entry is left alone. Tests with a fake tmux
  that really fails and really answers (premises asserted), and a control; both mutants red.
- NIT 3 (accepted): the cap of four counted entries, not reads, so a restarted agent's second read went past it. Reads
  running are now a set, cleared with the test seams. Own test (old read out, new read started, cap holds, control
  that the rest start once released); mutant red.
- NIT 4 (accepted as a comment): a launcher rollback can leave the line up for one TTL; stated.
- NIT 5 (accepted): pid reuse can only give silence (a fresh process runs the installed version); comment corrected.
- NIT 6 (accepted): removed the assertion that could not fail.
- Live (measured by the reviewer): ps 4 ms, lsof 31 ms per agent; a real agent on this Mac runs 2.1.336 with 2.1.337
  installed, a true positive.

### Round 7 (Sonnet, blind): one WARNING, four NITs
- WARNING (reasoned, accepted): a held reading with a pid but no Claude folder (ps eww failed after the pid read) still
  replaced a good warm reading, dropping the agent from the login notice. Only a whole reading (pid AND folder) is kept
  now. Writing its test found one more of my own: a rejected reading left the entry's `seen` stale, so after two TTLs
  the prune removed a good reading of a pane that is still there. A rejected reading now marks the pane seen. Tests
  (a free pid, so ps really fails; the prune case falls out of the same test); both mutants red.
- NIT 2 (declined, reasoned): a held write does not reset the login cache. The held snapshot computes the login notice
  from that same reading in that same call, so the cache it would reset is the one just written.
- NIT 3 (accepted): the comment said a fresh board is silent "a round or two"; it is up to one login TTL (5 min) after
  a start or restart, then the read. Corrected.
- NIT 4 (accepted): an unreadable process was asked every minute forever. Now 1, 2, 4, 8 minutes, up to the TTL,
  reset by a reading or a new pid. Test with control; mutant red.
- NIT 5 (accepted as a comment): the silent cases (started through a versioned path; binary already deleted) are named.

### Round 8 (Opus, blind, whole branch; the last round): two WARNINGs, four NITs
- WARNING (reasoned, then confirmed from the code; accepted): a pid freed by a restart and given to another process
  before any snapshot saw it die kept the old process's line, because the signal-0 check reads the new owner as alive.
  Snapshots run only when something asks (no timer), so with no board open the gap is unbounded, and pids wrap about
  every 9 minutes here (measured by the reviewer). My round 6 comment ("a recycled pid can only give silence") was
  wrong: it holds for a fresh read, not a cached one. Fix: each reading carries its process's start time (ps lstart,
  read before and after the version reads, so a reuse between them gives no reading); before a line is shown, one ps
  for every would-be line checks the pid still has that start time. A different time drops the reading and reads again;
  ps failing shows nothing. The check runs only while some agent has a line. Tests (reuse, ps failure, control);
  mutants red. Not tested: the before/after wrapper itself (it calls ps directly); reasoned.
- WARNING (declined as its own fix): a half held reading's new pid is thrown away, so the update reader keeps the old
  pid. With the start check that can only give silence (the old pid dead, or the old reading dropped as reused).
- NIT 3 (accepted): the installed version is read again (the launcher's link, one realpath, no process) each time a line
  is shown, so a newer install is named and a rollback shows nothing. Test with a real link; mutant red.
- NIT 4 (accepted as is): held snapshots in other test files can start background reads; bounded by the cap and the
  shell timeout, and they read nothing on a fake pid.
- NIT 5, 6 (accepted): dead `const next` removed; two test labels corrected (a "CONTROL" that was not one, a premise
  that could not fire).
- Live (measured): on this Mac, 20 Claude processes read, 13 run 2.1.336 with 2.1.337 installed, every start time read.

### Final whole-branch read (Sonnet, blind, nothing marked settled): no BLOCKER; two WARNINGs, four NITs
Run past 8 because round 8's own fixes (the start-time check) had not been read (the review-usage rule, point 4).
- WARNING (measured by the reviewer: about 65 ms for 40 pids; accepted): the start-time ps was synchronous on every
  snapshot while any agent had a line, which after an update is every snapshot for hours. Now one ps per pid set per
  2 s (startsOfPids). Residual, stated in the comment: a pid would have to die and be given to another process inside
  that window, and pass the signal-0 check, to slip by.
- WARNING (accepted): the production wiring was never run by a test. It is now two module functions, readWithStart and
  startsOfPids, tested directly: the before/after comparison with a control, and real ps on a child this test spawns
  (a live pid has a start time, a killed one has none after the window, the cache answers inside it, a ps that cannot
  run is null). Mutants red (comparison dropped; no cache; cache forever).
- NIT (accepted as a comment): a process read as current shows a later install up to 10 minutes late (silence).
- NIT (accepted): the comment said ps exits 1 for a gone pid; the reviewer measured 0 here. The comment is gone with
  the code moved; the code reads `ran` either way.
- CONVENTION (accepted for this branch's lines): round history removed from the new code's comments and test titles.
  "Review N" comments in the login notice's code predate this branch and are left.
- NIT (declined): rosterRow's undefined `now` argument; the parameter order is the existing signature's, and moving it
  would touch every caller for no behaviour.
