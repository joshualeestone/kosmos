# runfile-10979: a run names a file in the project folder as its proof

Card: kosmos#10979 (split from #10936 ask 6, agent feedback 12-12).

## Problem
A run of a repeating task (`kosmos task ran`) is the agent's word: a note, a reading, or "nothing new". An agent asked
that a run could point at a file it wrote in the project's folder, with Kosmos itself confirming the file changed during
that run, so the run reads as checked rather than taken on trust.

## Change
- CLI (install/kosmos and tools/windows/kosmos-cli.js): `kosmos task ran <project> <n> ... --file <path>`. The CLI turns
  the path into an absolute one from its own working folder and sends it as `file`. It never sends a time.
- Board (server.js, the ran route): `file` must be a string. The board finds the project's folder, takes the path
  relative to it, and refuses (400, nothing recorded) a path outside the folder or one that resolveListedFile's gates
  refuse (a symlink, a hidden or scratch name, a folder). It reads the file's modified time itself (lstat) and passes
  `{ name, mtimeMs }` to recordRun. A file that is not there is refused with a sentence.
- Engine (engine/tasks.js recordRun): `opts.file = { name, mtimeMs }`. The run's window starts a minute after the previous
  run (lastRunAt) or, for a first run, when the task was set to repeat (repeatSetAt; a task from before that field:
  when it was made, createdAt), and ends at the report (plus a minute for clock skew). Review 4: with neither time
  known, the run keeps the file and its time with no verdict (no inRun, since "unknown"), and the words say only
  "(last changed <time>)". Review 5: the same when the file is dated after the report and its minute (the board reads
  the time at report time, so only a file dated ahead can be there). The window opens a minute after the run before,
  so a second run reported inside that minute reads "not since"; the same runner inside a minute is already a
  duplicate run, so this costs only two different runners a minute apart. The run keeps `file: { name, at, inRun }` on the task (lastRunFile) and on its history event.
- Words, the same on the page (web/index.html tkActPhrase), the CLI (engine/taskactphrase.js) and the phone
  (ios/Kosmos/TaskPageLogic.swift): after the run's other words, ", named <name> (changed <time>, since the run
  before)" or "(last changed <time>, not since the run before)"; a first run says "it was set to repeat" (or "the task
  was made") instead of "the run before". Review 4: a refused file refuses the run, and the sentence says the run
  was not recorded; the board takes only a full path. Review 6: the file is held to the Files list's limits (3 folders down, no build,
  dist or other unlisted folder), and those refusals say so; a retry of a recorded run (its run id already kept) is
  that run and is not judged on its file again. Review 1: not "checked" and not "during this run": Kosmos reads only the file's time, and the window
  is the whole stretch since the run before, so anyone's edit in it counts. Both CLIs say the same, and a run the
  board counts as a repeat says its file was not looked at again.

## Not changed
- The file's contents are never read or shown.
- Done-when checks on any task already take an attached file (#10697); untouched.
- A run with no --file is exactly as before.

## Tests
- engine: recordRun with a file inside the window, before it, a first run (createdAt), and the history event.
- server: the route refuses a path outside the folder, a symlink, a missing file; records a good one with the board's
  own time (a time the caller sends is ignored).
- CLI: --file sends an absolute path; refused shapes.
- page / phone / CLI phrase parity (the #9203 fixture guard and the iOS parity test get a run-with-file fixture).

## Weakest premise
That a file's modified time says the run made it. A tool can set a file's time, and copying can keep an old one. The
words say what Kosmos saw ("changed since the run before"), not that the run did the work. Review 2: a run's window
starts a minute after the run before's report (the same minute of clock skew the end allows), so one write never counts
for two runs; a task with no readable creation time never counts a first run's file as in the run.

## Not done here: a path relative to the project folder (rebased review)
A sandbox that shows the project folder under another path sends a full path the board cannot map, and the run is
refused with "not in this project's folder, so this run was not recorded" (nothing false is recorded; the agent can
run again without --file). Accepting a name relative to the project folder is a new form for the CLIs and the route,
not a fix to this one, so it is left for its own card.

## Not changed here: a task closed and reopened keeps its last run (rebased review round 7)
Closing a task drops repeatSetAt but keeps lastRunAt, as every lastRun* field already does on main. So when a closed
task is reopened and set to repeat again, its first run is judged "since the run before", against the last run of the
earlier rule, and the earlier lastRunFile stays on the closed task until the next run replaces it. This branch follows
the existing lastRun* behaviour rather than changing what a close clears; that belongs with the other lastRun* fields,
not in one of them.
