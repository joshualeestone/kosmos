# pipecwd-12018: supervisor tests keep their channel socket out of the repo root

Card: kosmos#12018. Red on main: run 52849547586, engine/win32boardwatch.test.js:1214, "a backslash-named folder leaked
into the worktree: \\.\pipe\kosmos-agent-chatinj". The name is the channel of agent "chatinj", started by
engine/win32launch.chat-10589.test.js.

## Cause
win32supervisor.main() opens the agent's channel with win32channel.serve(), listening on \\.\pipe\kosmos-agent-<name>.
On a Mac or Linux that is a relative Unix-socket path: the socket file is in the cwd while it listens and gone after close
(measured on this computer). boardwatch's check, in another process with the same cwd, flags any new backslash name.

## Call
The five test files that run main() (win32launch.chat-10589, win32presence-8415, win32supervisor.signals-9705,
win32supervisor, win32usage-6570) chdir to their own temp folder at load and back in test.after, the pattern 6 test
files already use (win32anchor and its two siblings, win32board, win32boardwatch, win32job). New engine/win32-pipecwd-12018.test.js: every test file (engine/ and the repo root) that runs
main() has a load-time chdir, plus a control that the listen really makes a file in the cwd.

## Rejected
- Loosening boardwatch's check: it would also miss a real leak.
- Faking the channel in each test: the channel is part of what main() is tested for.
- A shared test-support helper: 11 files would use it after this; moving the 6 existing ones onto it is a separate
  refactor, and a helper used by only the 5 new ones would leave two styles of one fact.

## Weakest premise
That only main() callers open the pipe by name. The channel's own tests pass an explicit temp `pipe:` address
(win32channel.test.js, win32channel.owner-1765.test.js), so they do not; a new test calling serve() with no `pipe:` would
not be caught by the guard.

## Tests
- The five files: 133 tests, 132 pass, 1 skipped; no backslash name left in the worktree.
- Guard: removing the load-time chdir from win32usage-6570 turns it red, naming that file. A first version matched the
  indented chdir in test.after and stayed green under that mutation; it now requires the load-time form.

## Review log
- Round 1 (opus): WARNING x2, FIXED: the guard missed a destructured main, a .js require, an argv variable, and
  repo-root files (each measured green by the reviewer); it now matches those and scans the root. The plan and card said
  24 files use the pattern; 24 call chdir, only 6 use it at load. NITs taken: <key> not <name>; "any new backslash
  name"; assert.equal for a number.
- Round 2 (sonnet): CLEAN at B/W/C. NITs recorded in the proof: the guard misses a path.join/backtick require and aliased calls, is loose on comments naming main(, and accepts any column-0 chdir; the card's "other 18" sentence corrected by comment.
