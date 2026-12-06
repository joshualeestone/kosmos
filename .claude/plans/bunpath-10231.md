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
- Other runners (codex, gemini, grok, antigravity, muse) keep their own PATH. Their plugins do not use bun.
- No plist rewrite: plists are never rewritten (#2955), so the fix has to be at start time.

## Test
- `engine/supervisor-bunpath-10231.test.js`: 5 tests.
- It runs the function from the supervisor's own text (append, already present, trailing slash, empty PATH, longer-name sibling, missing folder, switched off, override) and runs the RUNNER line for claude and, as a control, for codex.
- It checks that a child finds a program in the folder by bare name, and that the guard path is wired.
- All 5 fail without the change.

## Weakest premise
The fix restores bun for the plugin, but a session-level proof (a real Kosmos restart of an agent showing the plugin loaded) waits on a release carrying it.

## Follow-up
- Add a line on #9535 saying this was a blocker for the move.
