#!/bin/bash
# kosmos#6183: an account move's restart (remove.restartAsync) must not block the board on Linux, measured against real
# systemd and tmux, not with a faked runner. One real agent (a mock runner under its real systemd user unit, its tmux
# session up, as a running agent's is) is restarted twice in one node process, each the way its caller does it:
#   1. restartAsync(name, "account"), as engine/accountmove.js calls it: every SYNCHRONOUS child process it starts is
#      counted as it is started (execFileSync, execSync and spawnSync are wrapped before any engine module loads; async
#      execFile and spawn are not counted, as they do not hold the thread), and a 10 ms timer records the longest gap
#      between its ticks, up to the moment the restart answers, which is how long the board's thread was held.
#   2. the control, remove.restart (the synchronous restart other callers keep): the same counters must SEE it block,
#      or the instrument could not have seen arm 1 block either.
# Each restart must give the agent a new session (its pane's pid changes): the close-the-window path, kill-session then
# the supervisor's new session, which is what a move does to a running agent.
# AGENT_WORKFORCE_TMUX_BIN is set to the tmux on PATH, as install/kosmos sets it for a real board (and engine/linuxboard.js
# carries it into the board's unit): without it remove.js asks /opt/homebrew/bin/tmux, which a Linux box does not have,
# and the close fails for sync and async alike (#9405, measured in run 46287289100).
set -euo pipefail
# It writes real units under ~/.config/systemd/user and uses sudo: CI only (the same rule as test-linux-systemd-live-4918).
[ -n "${CI:-}" ] && [ -n "${GITHUB_ACTIONS:-}" ] || { echo "refusing: this test changes the real user systemd and uses sudo; it runs on GitHub Actions only (CI and GITHUB_ACTIONS set)" >&2; exit 2; }

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO" || exit 1   # every node -e requires ./engine/..., relative to here

echo "=== Linux account-move restart, live (#6183) ==="

U="$(id -u)"
export XDG_RUNTIME_DIR="/run/user/$U"
if [ ! -d "$XDG_RUNTIME_DIR" ]; then
  sudo mkdir -p "$XDG_RUNTIME_DIR"; sudo chown "$U:$U" "$XDG_RUNTIME_DIR"; sudo chmod 700 "$XDG_RUNTIME_DIR"
fi
if ! systemctl --user is-system-running >/dev/null 2>&1; then
  sudo loginctl enable-linger "$(id -un)" || true
  for _ in $(seq 1 15); do systemctl --user is-system-running >/dev/null 2>&1 && break; sleep 1; done
fi
_um_state="$(systemctl --user is-system-running 2>/dev/null || true)"
if [ "$_um_state" != "running" ] && [ "$_um_state" != "degraded" ]; then
  echo "FAIL  no systemd user manager ($_um_state)"; exit 1
fi
TMUX_BIN="$(command -v tmux || true)"
[ -n "$TMUX_BIN" ] || { echo "FAIL  tmux is not installed"; exit 1; }

ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-linux-restart-async-live-6183.XXXXXXXXXX")"
# A private tmux server, as test-linux-systemd-live-4918 does (#6851): this test's kill-server can reach nothing else.
export TMUX_TMPDIR="$ROOT/tmux"; mkdir -p "$TMUX_TMPDIR"; unset TMUX TMUX_PANE
TMUX_SOCK="$TMUX_TMPDIR/tmux-$(id -u)/default"   # kosmos#9898: the line that ends the server names its socket
export AGENT_WORKFORCE_WORKERS="$ROOT/workers"
export AGENT_WORKFORCE_DATA="$ROOT/data"
# kosmos#10803 slice 2: a test board writes no settings of this computer's own; its agent's Claude settings live here.
export AGENT_WORKFORCE_CLAUDE_CONFIG="$ROOT/claude.json"   # a default-account agent's trust file (not CLAUDE_CONFIG_DIR: #2129)
export AGENT_WORKFORCE_CLAUDE_SETTINGS="$ROOT/claude-settings.json"
export AGENT_WORKFORCE_TMUX_BIN="$TMUX_BIN"   # as a real board has it (see the header)
NAME=liverestart6183
cleanup() {
  systemctl --user stop "kosmos-agent-$NAME.service" >/dev/null 2>&1 || true
  systemctl --user disable "kosmos-agent-$NAME.service" >/dev/null 2>&1 || true
  rm -f "$HOME/.config/systemd/user/kosmos-agent-$NAME.service" || true
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  "$TMUX_BIN" -S "$TMUX_SOCK" kill-server >/dev/null 2>&1 || true   # this test's own server, or nothing
  rm -rf "$ROOT"
}
trap cleanup EXIT

MOCK="$ROOT/mock-runner.sh"
printf '#!/bin/bash\nwhile true; do sleep 1; done\n' > "$MOCK"; chmod +x "$MOCK"

if node -e '
  // Wrap every synchronous way to start a process BEFORE any engine module loads (a module that destructures
  // execFileSync at load then holds the wrapper). Counted only while `window` is open.
  const cp = require("child_process");
  const counts = { on: false, calls: [] };
  for (const fn of ["execFileSync", "execSync", "spawnSync"]) {
    const real = cp[fn];
    cp[fn] = function (...a) {
      if (counts.on) {
        // Where it came from: the engine frames of the stack, so a failure names its caller.
        const at = String(new Error().stack).split("\n").filter((l) => /engine\/|server\.js/.test(l)).slice(0, 6).map((l) => l.trim()).join(" <- ");
        counts.calls.push(fn + " " + String(a[0]) + " " + (Array.isArray(a[1]) ? a[1].join(" ") : "") + "  [" + at + "]");
      }
      return real.apply(this, a);
    };
  }
  require("./engine/live-execution").allowLiveExecution();
  const create = require("./engine/create");
  const remove = require("./engine/remove");
  const unit = require("./engine/linuxjob").unitName(process.argv[1]);
  const name = process.argv[1];
  const sh = (args) => { try { return String(cp.execFileSync("systemctl", ["--user", ...args], { encoding: "utf8" })).trim(); } catch (e) { return String((e && e.stdout) || "").trim(); } };
  const pid = () => sh(["show", "-p", "MainPID", "--value", unit]);
  const waitActive = () => { for (let i = 0; i < 30; i++) { if (sh(["is-active", unit]) === "active" && pid() !== "0") return true; cp.execFileSync("sleep", ["1"]); } return false; };
  const fail = (code, msg) => { console.error("FAIL  " + msg); process.exit(code); };
  // Exit 0 only by reaching PASS: an await that never settled would otherwise let node end with nothing failed.
  let passed = false;
  process.on("beforeExit", () => { if (!passed) fail(21, "the check ended without reaching PASS"); });

  const c = create.createAgent({ name, role: "pm", claudeBin: process.argv[2], tmuxBin: process.argv[3], platform: "linux" });
  if (c.outcome !== create.OUTCOME.CREATED) fail(3, "create: " + JSON.stringify(c));
  if (!waitActive()) fail(4, "the created unit never became active: " + sh(["status", unit, "--no-pager"]));

  (async () => {
    const tmux = process.argv[3];
    let told = false;
    const panePid = () => {
      try { return String(cp.execFileSync(tmux, ["list-panes", "-s", "-t", "=" + name + ":", "-F", "#{pane_pid}"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })).trim().split("\n")[0]; }
      catch (e) { if (!told) { told = true; console.log("  (no session yet: " + String((e && e.stderr) || (e && e.message) || "").trim().slice(0, 160) + ")"); } return ""; }
    };
    // Wait for the supervisor to have the session up (a running agent), then wait out the 2 s tmux session cache in status.js
    // (SESSION_CACHE), so no setup read can answer one inside the counted window uncounted.
    const waitSession = async (not) => { for (let i = 0; i < 40; i++) { const p = panePid(); if (p && p !== not) return p; await new Promise((r) => setTimeout(r, 500)); } return ""; };
    const before = await waitSession("");
    if (!before) fail(5, "the supervisor never started a tmux session for the agent");
    await new Promise((r) => setTimeout(r, 2500));

    // Arm 1: the account move restart.
    let last = Date.now(); let maxGap = 0; let ticks = 0;
    const probe = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; ticks++; }, 10);
    counts.calls = []; counts.on = true;
    const t0 = Date.now();
    const r = await remove.restartAsync(name, "account");
    const took = Date.now() - t0;
    maxGap = Math.max(maxGap, Date.now() - last);   // the stretch after the last tick counts too
    counts.on = false;
    clearInterval(probe);
    const asyncCalls = counts.calls.slice();
    console.log("async restart: outcome=" + r.outcome + " took=" + took + "ms ticks=" + ticks + " longest-gap=" + maxGap + "ms sync-calls=" + asyncCalls.length);
    for (const l of asyncCalls) console.log("  sync call during the async restart: " + l);
    if (r.outcome !== remove.OUTCOME.RESTARTED) fail(6, "restartAsync: " + JSON.stringify(r));
    const mid = await waitSession(before);
    if (!mid) fail(7, "restartAsync said RESTARTED but the agent has no new session (pane pid still " + before + ")");
    await new Promise((r) => setTimeout(r, 2500));

    // Arm 2, the control: the synchronous restart, which the same counters must see block.
    counts.calls = []; counts.on = true;
    const s0 = Date.now();
    const s = remove.restart(name, "live check");
    const held = Date.now() - s0;   // the thread was held for the whole call: nothing else ran meanwhile
    counts.on = false;
    console.log("sync restart (control): outcome=" + s.outcome + " held the thread " + held + "ms sync-calls=" + counts.calls.length);
    if (s.outcome !== remove.OUTCOME.RESTARTED) fail(8, "restart: " + JSON.stringify(s));
    if (!(await waitSession(mid))) fail(9, "the control restart gave the agent no new session");

    // The instrument can see a block: the control made synchronous calls and held the thread longer than any async gap.
    if (counts.calls.length === 0) fail(10, "the control made no synchronous call, so the counter cannot see one");
    if (asyncCalls.length !== 0) fail(11, "restartAsync made " + asyncCalls.length + " synchronous child-process call(s) (listed above)");
    if (!(held > maxGap)) fail(12, "the control held the thread " + held + "ms, no longer than the async restart longest gap " + maxGap + "ms, so the probe cannot tell them apart");
    if (maxGap >= 500) fail(13, "the board thread was held " + maxGap + "ms at once during restartAsync");
    console.log("PASS  restartAsync gave the running agent a new session with no synchronous child process and the thread never held over " + maxGap + "ms; the sync control held it " + held + "ms");
    passed = true;
    remove.remove(name, { platform: "linux" });
  })().catch((e) => fail(20, "threw: " + (e && e.stack || e)));
' "$NAME" "$MOCK" "$TMUX_BIN"; then
  echo "=== PASS (#6183) ==="
else
  rc=$?
  echo "=== FAIL (#6183): exit $rc ==="
  exit 1
fi
