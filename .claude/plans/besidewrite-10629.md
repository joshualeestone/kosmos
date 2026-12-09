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
