# bootrecord-2958: every board start says why it made no restart note, and when remote access came back

Addresses kosmos#2958 (non-closing). Branch `bootrecord-2958`, off origin/main b8a0252ce1. Owner: Renet Tilley.
Design posted on the card 12-29 (comment 8204632584).

## Why
The 12-22 restart of this computer left no restart note (engine/restartnote.js, #5359/#8287), and nothing records which
of its tests failed: the last-alive file is rewritten every minute, so the reason is lost. And nothing records whether the
box could be reached from outside after a restart, which is the second half of #2958.

## What (all in engine/restartnote.js; one wiring line in server.js)
- `whyNoNote(args)`: null exactly when noteFor makes a note, else the first failed test as one word (no-clock,
  no-last-alive, started-by-person, no-restart, not-running-at-boot, started-late). noteFor is now built on it, so the two
  cannot disagree (a test asserts they agree on every case).
- `board-starts.json` (the last 30 starts, oldest first, written 0600 like the other records): at, bootAt, startedBy
  (supervisor, person or unknown), lastAliveAt, note ('written' or the reason). A bounded JSON file like
  board-restart-history.json, not the jsonl the card comment named: same writer, same damage handling.
- `noteRemote(status)`, called from the minute tick with engine/remote.js status(): once per start, the first time the
  tunnel is up (remoteUpAt), or past WINDOW_MS the state it was in (remoteNotUpBy, remoteState; an unknown word is kept as
  'unknown'). Written to this start's entry only, and to the note when this start made one.
- No page wording changes: the record is read from the file (absolute simplification; the card is answered by the file).

## As built
- Tests (first build): engine/restartnote-2958.test.js, 6 tests; with the existing restartnote tests 43/43. Later counts
  are in each review section below.
- Mutations, each red then restored: no start kept (5 fail), never settled (1), patches the oldest entry (1), note not
  patched (1), started-late dropped (1).

## Known gaps
- No test reaches the server.js wiring line (the minute tick calling noteRemote). A string match would only show the
  text is there, not that it runs; left to review and to the next real restart.
- "up" means the way in from outside is open, not that a message reached an agent (the card's weakest premise).

## Review 1 (opus): 2 WARNING, 1 CONVENTION, 3 NIT, all taken
- remote.status() is not read-only (it can end a stray tunnel, resets the backoff), so the tick asks it only while this
  start's remote outcome is open (`remotePending()`): about 16 minutes after a start, then never from this line.
- A later start never writes its remote line onto an earlier start's note (test; red with the upAt guard removed).
- Each start reopens the remote line (test settles one start before the next; red without the reset).
- The 15-minute window is timed on performance.now(), so a wall clock corrected at boot does not end it early (test).
- The start record reads the last-alive time the way whyNoNote does (a number too), and says "written" only once the note
  file is saved, else "not-saved" (tests: a numeric last-alive; a folder where the note goes).
- Mutations, each red then restored: the note guard, the per-start reset, a wall-clock window, "written" before saving,
  the old last-alive read, remotePending always true. 47/47 restartnote tests.

## Review 2 (sonnet): 1 WARNING, NITs
- A last-alive number no Date can hold (1e20) threw in atStart before the beat, so the damaged file was never replaced and
  every start threw again (my review-1 change). Times now go through isoOf (null past the Date range), and the start
  record has its own try so it can never stop the beat (test: 1e20 and -1e20, the alive file is rewritten).
- Taken NITs: a test with a nonzero steady start; a damaged board-starts.json test; the tunnel's reason kept when it
  was not up (remoteBecause). As first built it kept remote.js's sentence, which review 3 showed is NOT fixed: see below.
- Not taken: a passing read failure replaces the 30 kept starts with one (they are a courtesy record); 30 starts can be
  pushed out by a crash loop (the restart note itself, and its history, keep the reboot); indexOf vs lastIndexOf (only two
  starts with the same millisecond).
- Mutations red: no range guard, steady start ignored, no entry filter, no reason kept. 50/50 restartnote tests.

## Review 3 (opus): 2 BLOCKER, 1 WARNING, 1 CONVENTION, all taken
- remoteBecause kept remote.js's sentence, and some carry the person's email ("waiting for the code sent to ..."), a
  home-folder path or the tunnel's output, in files that last months. It is now one fixed word (switch-off,
  awaiting-code, awaiting-signin, other), matched on the sentence's fixed start; a test feeds an email and a path and
  finds neither in either file (red when the sentence is kept).
- tools/test-install.sh EXPECTED_ADDS lists board-starts.json (a fresh board writes it at its first start).
- Uninstall removes board-starts.json (setup.sh rm line, its "Nine tiny files" count and the not-swept note), and the
  uninstall test's list derived from restartnote.js includes it. That test was already red on this branch: I had run only
  the restartnote tests. Now run: every test that names these records (restartnote x4, uninstall 1531, boot-adds 5584,
  storecheck 8863, restartnote-stop 5359, irreversiblehold 11627): 86/86.
- engine/storecheck.js names board-starts.json for the damaged-file notice.

## Review 4 (sonnet): no BLOCKER/WARNING/CONVENTION; 4 NITs, all taken
- The damaged-file name says "whether each made a restart note" (some did). Tests: waiting-allow is not up (red when
  treated as up); a negative or NaN uptime keeps no boot time (red without bootOk), with a real-uptime control. The
  first-build count above is dated. Swept: no other list of the data-folder files needs board-starts.json (Windows
  scripts name none; install/kosmos stop removes only board-alive.json, correctly). 88/88 across the nine files.
