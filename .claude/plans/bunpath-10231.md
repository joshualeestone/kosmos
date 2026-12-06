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
- Other runners (codex, gemini, grok, antigravity, muse) do not get it from this change in their own supervisor. One case is not under this change's control: when a claude agent's supervisor is the one that starts the tmux server (the first launch at boot), the server's global PATH carries the folder at its end. The codex/gemini/grok arm then builds its pane PATH from that, and those panes get it too. That is harmless, because it is appended last.
- No plist rewrite: plists are never rewritten (#2955), so the fix has to be at start time.

## Test
- `engine/supervisor-bunpath-10231.test.js`: 7 tests, covering these arms:
- It runs the function from the supervisor's own text (append, already present, trailing slash, empty PATH, longer-name sibling, missing folder, switched off, override) and runs the RUNNER line for claude and, as a control, for codex.
- It checks that a child finds a program in the folder by bare name, and that the guard path is wired.
- The function and wiring tests fail without the change; the scan test checks the guard takes such a folder whole; the pin test was seen to fail with an extra claude PATH line.

## Weakest premise
The fix rests on a new pane inheriting the PATH of the client that runs `new-session`. That was measured on a private socket with the two tmux builds this fleet runs on macOS: Homebrew's 3.6a and Kosmos's bundled 3.5a. Both gave the pane the client's PATH, with or without `-e PATH`. It is not measured on Linux or on older tmux; there a pane might take the server's PATH, and a server started by a non-claude supervisor would lack the folder.
The fix restores bun for the plugin, but a session-level proof (a real Kosmos restart of an agent showing the plugin loaded) waits on a release carrying it.

## Follow-up
- `engine/launchpath-5516.test.js` anchors on the guard line, so its anchor follows the new spelling.
- The supervisor's own later bare lookups (`command -v tmux`, the PATH node fallback) also search the folder, last.
- Done 12-06: #9535 has a comment saying this was a blocker for the move.
- Tests added in review 2: the guard scan takes a bun-shaped folder (a program and a link to it) whole, and no pane PATH line other than the guard's reaches a claude agent.
