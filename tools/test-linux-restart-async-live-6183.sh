#!/bin/bash
# kosmos#6183: an account move's restart (remove.restartAsync) must not block the board on Linux, measured against real
# systemd and tmux, not with a faked runner. One real agent (a mock runner under its real systemd user unit) is restarted
# twice in one node process:
#   1. restartAsync, the account move's restart: every child process it starts is counted as it is started (the synchronous
#      calls in child_process are wrapped before any engine module loads), and a 10 ms timer records the longest gap
#      between its ticks, which is how long the board's thread was held.
#   2. the control, remove.restart (the synchronous restart other callers keep): the same counters must SEE it block,
#      or the instrument could not have seen arm 1 block either.
# Both must replace the agent's supervisor (a new MainPID, the unit active again).
# Both run with startIfDead: the mock runner shows tmux no agent pane, so this takes the start-from-dead branch (stop,
# start, confirm loaded). A move restarting a running Claude agent also closes its session (kill-session, has-session),
# which this does not reach; those are async steps on Linux by the code, not by this measurement.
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
export AGENT_WORKFORCE_WORKERS="$ROOT/workers"
export AGENT_WORKFORCE_DATA="$ROOT/data"
NAME=liverestart6183
cleanup() {
  systemctl --user stop "kosmos-agent-$NAME.service" >/dev/null 2>&1 || true
  systemctl --user disable "kosmos-agent-$NAME.service" >/dev/null 2>&1 || true
  rm -f "$HOME/.config/systemd/user/kosmos-agent-$NAME.service" || true
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  "$TMUX_BIN" kill-server >/dev/null 2>&1 || true   # private server (TMUX_TMPDIR above)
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

  const c = create.createAgent({ name, role: "pm", claudeBin: process.argv[2], tmuxBin: process.argv[3], platform: "linux" });
  if (c.outcome !== create.OUTCOME.CREATED) fail(3, "create: " + JSON.stringify(c));
  if (!waitActive()) fail(4, "the created unit never became active: " + sh(["status", unit, "--no-pager"]));

  (async () => {
    // Arm 1: the account move restart, at once: a wait lets the supervisor start the tmux session of the mock runner, and the
    // restart then takes the close-the-window path, which fails here for sync and async alike (kosmos#6183 review 2,
    // filed separately). NOT COVERED: a sync tmux session read during setup within 2 s could serve one inside this
    // window from the session cache (status.js SESSION_CACHE) uncounted; the 0.8.35 runs show the cache was cold here.
    const before = pid();
    let last = Date.now(); let maxGap = 0; let ticks = 0;
    const probe = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; ticks++; }, 10);
    counts.calls = []; counts.on = true;
    const t0 = Date.now();
    const r = await remove.restartAsync(name, "account", { platform: "linux", startIfDead: true });
    const took = Date.now() - t0;
    counts.on = false;
    clearInterval(probe);
    const asyncCalls = counts.calls.slice();
    console.log("async restart: outcome=" + r.outcome + " took=" + took + "ms ticks=" + ticks + " longest-gap=" + maxGap + "ms sync-calls=" + asyncCalls.length);
    for (const l of asyncCalls) console.log("  sync call during the async restart: " + l);
    if (r.outcome !== remove.OUTCOME.RESTARTED) fail(5, "restartAsync: " + JSON.stringify(r));
    if (!waitActive()) fail(6, "after restartAsync the unit is not active");
    const mid = pid();
    if (mid === before) fail(7, "restartAsync said RESTARTED but the supervisor pid did not change (" + before + ")");

    // Arm 2, the control: the synchronous restart, which the same counters must see block.
    counts.calls = []; counts.on = true;
    const s0 = Date.now();
    const s = remove.restart(name, "live check", { platform: "linux", startIfDead: true });
    const held = Date.now() - s0;   // the thread was held for the whole call: nothing else ran meanwhile
    counts.on = false;
    console.log("sync restart (control): outcome=" + s.outcome + " held the thread " + held + "ms sync-calls=" + counts.calls.length);
    if (s.outcome !== remove.OUTCOME.RESTARTED) fail(8, "restart: " + JSON.stringify(s));
    if (!waitActive() || pid() === mid) fail(9, "the control restart did not replace the supervisor");

    // The instrument can see a block: the control made synchronous calls and held the thread longer than any async gap.
    if (counts.calls.length === 0) fail(10, "the control made no synchronous call, so the counter cannot see one");
    if (asyncCalls.length !== 0) fail(11, "restartAsync made " + asyncCalls.length + " synchronous child-process call(s) (listed above)");
    if (!(held > maxGap)) fail(12, "the control held the thread " + held + "ms, no longer than the async restart longest gap " + maxGap + "ms, so the probe cannot tell them apart");
    if (maxGap >= 500) fail(13, "the board thread was held " + maxGap + "ms at once during restartAsync");
    console.log("PASS  restartAsync replaced the supervisor with no synchronous child process and the thread never held over " + maxGap + "ms; the sync control held it " + held + "ms");
    remove.remove(name, { platform: "linux" });
  })().catch((e) => fail(20, "threw: " + (e && e.stack || e)));
' "$NAME" "$MOCK" "$TMUX_BIN"; then
  echo "=== PASS (#6183) ==="
else
  rc=$?
  echo "=== FAIL (#6183): exit $rc ==="
  exit 1
fi
