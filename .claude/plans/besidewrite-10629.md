# besidewrite-10629: an agent adding a file beside one another agent wrote minutes ago is told who, which file and when

kosmos#10629 (feedback, 0.8.55): two agents finished the same work and each wrote a file, under two names, into the
same project folder within a minute; neither was told.

## Finished looks like
The second agent, about to CREATE a file in a project folder where another member agent wrote a different file in the
last RECENT_OTHER_MS (10 minutes), gets the PreToolUse hook's additionalContext naming the other agent, its file and
when (engine/filewriters.js recentBeside / recentBesideText / recentBesideHook), through the same keep route and hooks
as #9950 (server.js as=hook, Mac `kosmos keep-copy --hook`, Windows engine/kosmos-report-hook.js). recentOther (the same
file) is asked first; recentBeside only when it has nothing.

## Decision
A notice, not a lock. New files only (lstat ENOENT); the same directory only; the newest other write; once per writer,
other agent and folder per window (besideSaid, in memory, emptied by resetForTests). The same guards as recentOther:
both members, a session name, not the writer, and the other file's mtime agrees with its record (writerOf).
Weakest premise: duplicates land in the same directory; bridged agents (Codex, Gemini, Grok, Antigravity) get the
JSON answer, not the hook line, so only Claude agents see it, as with #9950.

## Checks
engine/filewriters-beside-10629.test.js (4): told who/which/when with the exact sentence and the hook JSON; a subfolder
named; another folder, an existing file, the same agent and past the window quiet (CONTROL inside the window told);
once per window, newest named, told again after (CONTROL); an outsider and a file changed after its record quiet.
server.samefile-9950.test.js gains a route arm (8/8): through /api/undo/keep?as=hook the second agent adding a new
file is told; CONTROL an edit of an existing file is not. engine.reachable 8/8 and the filewriters neighbours green.
All new tests fail on main by construction (recentBeside does not exist; the route answers '').

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, fixed] recentBeside picked the newest write in the folder from anyone and only then checked it, so the
  writer's own newer scratch file (kitty writes summary.md, mona writes mona-notes.md, mona adds summary-v2.md: nothing
  said), or a newer entry whose file changed after its record or whose agent left, hid an older write that passed every
  check. Now every check runs per entry, newest first, and the newest that passes is named. The writer is looked up
  only once there is a recent write in the folder, as recentOther does. New test (both cases) fails on the pre-fix code
  and passes now.
- [NIT, fixed] the route test's "CONTROL" label on a stays-quiet assertion renamed.
- Checked fine: path safety (record keys are relative with no '..', a key in the same folder cannot carry '/', a key
  naming a folder or a link fails lstat+isFile, nothing is read); a file in a folder not yet made counts as new; a
  dangling link counts as existing; 2000 entries per call is negligible; the throttle prunes on each new key; the text
  quotes every agent-chosen name and the agent name is a session name; server.js asks recentBeside only when
  recentOther said nothing, writerOnce still at most once, a failure answers ''; a refused edit using up the window is
  harmless (the agent was already told).
- Follow-on: filewriters-beside-10629 5/5, server.samefile-9950 8/8, filewriters-recentother-9950 11/11,
  engine.reachable 8/8.

#### Iteration 2 (Sonnet, blind, whole branch)
- CLEAN. Every per-entry check runs newest first, so round 1's fix is real and its test covers both cases; the writer
  lookup is lazy, a throwing who() or rootOf answers null; the throttle is set only on a real hit; future-dated entries
  are excluded; names go through path.posix, so Windows-style paths behave the same.
- The text and hook JSON are one line, true, no em dash; every agent-chosen name goes through quotedName.
- server.js: recentBeside only when recentOther said nothing; writerOnce and the empty-answer catch unchanged.
- [NIT, accepted] the throttle is spent even when the hook line is never delivered (harmless: recorded above).
- [NIT, accepted] a new file in a folder not yet made counts as new (resolved handles missing parents); untested.
