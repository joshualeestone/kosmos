# kosmos#10231: a Kosmos-started claude pane gets ~/.bun/bin on its PATH

## Cause (measured 2026-12-06, comment on #10231)
- tmux 3.6a gives a new session the PATH of the client that makes it, not the server's global PATH (private-socket test).
- So a supervisor-started pane gets the supervisor's PATH, which is the `com.kosmos.agent.<name>.plist` PATH. Kosmos writes no `~/.bun/bin` there.
- The Discord channel plugin's command is a bare `bun`, so it never starts in those sessions. The failure is silent.
- The token-only arm (#4491/#5516) builds the pane PATH from the server's PATH and the guard instead.

## Change
- `bin/agent-supervisor.sh` gets `with_tool_dirs PATH`. It appends `$HOME/.bun/bin` when the folder exists and is not already on PATH (trailing-slash spelling counted). `KOSMOS_PANE_TOOL_DIR` overrides it for the harness only; empty turns it off.
- Right after `RUNNER` is set, a claude agent's supervisor PATH goes through it, and the pane inherits that.
- The token-only guard's `_guard_path` goes through it before `abs_path_only`. The guard then covers the folder exactly as the pane gets it (#5516), and the cleaner still applies its rules to it.
- The folder is appended at the end, so the person's own folders still win.

## Not changed
- Other runners (codex, gemini, grok, antigravity, muse) do not get it: their supervisor's PATH is left as it was, and their panes inherit that.
- No plist rewrite: plists are never rewritten (#2955), so the fix has to be at start time.

## Test
- `engine/supervisor-bunpath-10231.test.js`: 7 tests, covering these arms:
- It runs the function from the supervisor's own text (append, already present, trailing slash, empty PATH, longer-name sibling, missing folder, switched off, override) and runs the RUNNER line for claude and, as a control, for codex.
- It checks that a child finds a program in the folder by bare name, and that the guard path is wired.
- The function and wiring tests fail without the change; the scan test checks the guard takes such a folder whole; the pin test was seen to fail with an extra claude PATH line.

## Weakest premise
The fix rests on a new pane inheriting the PATH of the client that runs `new-session`. That was measured on a private socket with the two tmux builds this fleet runs on macOS: Homebrew's 3.6a and Kosmos's bundled 3.5a. Both gave the pane the client's PATH, with or without `-e PATH`. It is not measured on Linux or on older tmux. A review reasoned from the tmux source that it is ordinary spawn behaviour and so likely the same there; that is reasoned, not measured. If a pane took the server's PATH instead, a server started by a non-claude supervisor would lack the folder.
The fix restores bun for the plugin, but a session-level proof (a real Kosmos restart of an agent showing the plugin loaded) waits on a release carrying it.

## Follow-up
- The #5516 and #3953 comments about where a pane's PATH comes from are left as main has them. A separate card covers what the measurement means for them, and this branch makes no claim about them.
- `engine/launchpath-5516.test.js` anchors on the guard line, so its anchor follows the new spelling.
- The supervisor's own later bare lookups (`command -v tmux`, the PATH node fallback) also search the folder, last.
- Done 12-06: #9535 has a comment saying this was a blocker for the move.
- Tests added in review 2: the guard scan takes a bun-shaped folder (a program and a link to it) whole, and no pane PATH line other than the guard's reaches a claude agent.
