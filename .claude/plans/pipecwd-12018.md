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
win32supervisor, win32usage-6570) chdir to their own temp folder at load and back in test.after, the pattern 24 test
files already use (engine/win32anchor.test.js). New engine/win32-pipecwd-12018.test.js: every test file that runs
main() has a load-time chdir, plus a control that the listen really makes a file in the cwd.

## Rejected
- Loosening boardwatch's check: it would also miss a real leak.
- Faking the channel in each test: the channel is part of what main() is tested for.
- A shared test-support helper: 24 files already inline the pattern; one more style would be a second copy of one fact.

## Weakest premise
That only main() callers open the pipe by name. The channel's own tests pass an explicit temp `pipe:` address
(win32channel.test.js, win32channel.owner-1765.test.js), so they do not; a new test calling serve() with no `pipe:` would
not be caught by the guard.

## Tests
- The five files: 133 tests, 132 pass, 1 skipped; no backslash name left in the worktree.
- Guard: removing the load-time chdir from win32usage-6570 turns it red, naming that file. A first version matched the
  indented chdir in test.after and stayed green under that mutation; it now requires the load-time form.

## Review log
