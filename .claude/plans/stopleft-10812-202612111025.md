# #10812: a stopped agent's program that outlives its window

**Problem.** Stopping, restarting or removing an agent on a Mac or Linux closes its tmux session and checks that the session
is gone. Gemini CLI 0.61.0 goes on running with no window: 12 of 12 closes once it had been open a few seconds, about half
a gigabyte each.

**Fix.** Read the window's own process group before the close; 10 seconds after it, end what is left of exactly those
processes (same number, same start time, no window still holding them), TERM first, KILL 10 seconds later. `engine/windowleft.js`
decides, `sessionOps` in `engine/remove.js` runs it, so a stop, a restart, a removal and a pause all get it.

**Decided**
- The window's process group, not the whole tree. Claude Code and Gemini CLI give each shell command a group of its own
  (measured), and a test run or a server an agent left going may be meant to stay. The other providers were not measured.
- The stop does not wait for it: it answers as soon as the window is gone, as before.
- Nothing is read or signalled where the commands are not real (an injected runner, a dry run, the live gate closed).

**Not covered, on purpose**
- A board that ends within those seconds leaves the program behind. Switching to another Kosmos does that.
- A command the agent was in the middle of can still finish, as before.

**What would change it:** a provider whose shell commands share the window's group.
