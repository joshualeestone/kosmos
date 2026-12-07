# A pane gets the PATH the supervisor means it to have

## Measured (2026-12-06, private tmux socket, macOS)
- tmux 3.6a (Homebrew) and 3.5a (Kosmos's bundled build) give a new session the PATH of the client that runs `new-session`, set after the `-e` values. So `new-session -e PATH=<x>` alone does not set a pane's PATH.

## Change
- `bin/agent-supervisor.sh` gets two functions:
  - `pane_path_of_env` returns the last `-e PATH=` in `PANE_ENV`: the value tmux would use if it honoured `-e`. It returns empty when there is none.
  - `tmux_new_session` runs `"$TMUX_BIN" new-session "$@"` with `PATH` set to that value for that one command, or unchanged when it is empty.
- Both places that make a pane (the launch pane and the Antigravity pane) call `tmux_new_session`. The `-e PATH=` stays in `PANE_ENV`, so a tmux that does honour `-e` gets the same value either way.
- The two arms that name a pane PATH build it from this job's own PATH, the PATH a pane inherits, with its absolute entries only (`abs_path_only`):
  - the token-only arm (#5516): `abs_path_only "$PATH" "$WORKDIR"`, which is also what its guard is given, so the pane is handed the PATH the guard scans;
  - the codex/gemini/grok arm (#3953): `abs_path_only "$PATH"` plus the node folder.
  - Built from `$PATH` rather than the tmux server's global PATH, a pane's PATH does not depend on which process started the server.
- Comments at the tmux repick, #5516 and #3953, and in `engine/setup-assistant.js`, `engine/create.test.js` and `engine/launchprune-5663.test.js`, say the pane's PATH comes from the launching job.
- With no `-e PATH=` (an ordinary claude agent), the pane keeps inheriting this job's PATH.

## Test
- `engine/supervisor-panepath.test.js` starts real panes on a private tmux server and reads what each pane's own PATH is.
  - Every tmux call names the socket by path (`-S`, in the sandbox) and runs with no `TMUX` in its environment. The supervisor's `TMUX_BIN` in the test is a wrapper that unsets `TMUX` and passes `-S`. The server is ended with `killServerAt` from `test-support/tmux-kill.js`, the repo's one sanctioned `-S` kill, which refuses the machine's own server at run time (kosmos#6857).
  - One long-lived session holds the server open between tests.
  - CONTROL: `-e PATH=` alone does not reach the pane on this tmux. If a tmux ever honours it, this control says the other tests prove nothing there.
  - `tmux_new_session` hands over the PATH that `PANE_ENV` names. A repeated `-e PATH=` resolves to the last. With none, the pane keeps the client PATH. An empty `PANE_ENV` under `set -u` works. The supervisor's own PATH is unchanged after.
  - The same holds on a fresh server (this `new-session` starts it) and on one already running with a different global PATH.
  - A text check that every pane is made through `tmux_new_session`: the only direct `new-session` is inside it, and nothing makes a pane with `new-window`, `split-window` or `respawn-*`.
  - The codex/gemini/grok arm, run from the supervisor's text: its pane PATH is this job's absolute PATH entries plus node. Claude gets none from it (CONTROL).
- On main's supervisor, most of its tests fail. Measured when the file had 7 tests (it has 9 now): 5 failed. The two that passed were the CONTROL, which reads tmux itself, and the own-PATH check.
- `engine/create.test.js`'s two anchors on the launch seam (the session is made with the plain name; two launch seams pass `PANE_ENV`) accept `tmux_new_session -d -s "$SESSION"` as well as `new-session`.
- `engine/supervisor.pane-reach-1160.test.js`, `engine/agyhooks.test.js` and `engine/agyseed-4417.test.js` now anchor their Antigravity pins on `tmux_new_session -d`. The agyhooks pin had matched a later comment.

## Weakest premise
Measured only on macOS with tmux 3.5a and 3.6a. On a tmux that honours `-e PATH=`, both routes carry the same value, so the change is safe there too; the CONTROL test reports it.
A side effect, measured by a review on a private server: when this `new-session` starts the tmux server, the server keeps that pane's PATH as its global PATH, and `run-shell` hooks run with it. Before, it kept this job's raw PATH. Nothing in the supervisor or the engine reads the server's PATH (only its CLAUDE_CONFIG_DIR), and the hooks call tmux by path.

## After the rebase over kosmos#10231 (2026-12-06)

Main gained `with_tool_dirs` (a claude pane gets `~/.bun/bin`) while this was open. Both are kept: the token-only arm is now
`abs_path_only "$(with_tool_dirs "$PATH")" "$WORKDIR"`, handed to the pane by `tmux_new_session`. A new test reads a real
guarded pane: the tool folder is there once, last, with no empty or relative entry; an unguarded pane inherits it.
One blind round on the merged result (Sonnet): no blocker, no warning in the code; the missing test it named is that one.
