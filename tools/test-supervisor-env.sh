#!/bin/bash
# The token doors' handoff (#529): only names in engine/tokendoors.js ride into
# the agent's pane, and nothing else in secrets/env/ does. Drives a COPY of the real bin/agent-supervisor.sh from a
# sandbox laid out like the store (bin/ beside secrets/), against a stub
# tmux that records what new-session was asked for. The engine side is
# engine/tokendoors.test.js; this is the half nobody sees.
# 🛑 SANDBOX THE STORE. #1077 made the supervisor MINT a sender token at launch,
# which turned this from a store-free test into one that writes to the REAL
# store: running it put four tokens into the live sendertokens directory under
# this test's own session name, and they looked exactly like somebody else's
# probe on a sweep.
# ⇒ it copies the supervisor to a sandbox with no engine sibling. That is
# EXACTLY THE INSTALLED LAYOUT (#1139): SUPPORT_DIR/bin has no engine/, so the
# mint was skipped for every real agent and none ever got a token. This file
# had already noticed the skip and read it as convenient for the test rather
# than as what production does. It is now asserted BOTH ways below.
# Same rule every store-using test in this repo already follows: sandbox BEFORE
# anything can resolve the store root.
AGENT_WORKFORCE_DATA="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"; export AGENT_WORKFORCE_DATA
# 🛑 ONE TRAP FOR EVERY TEMP DIR IN THIS FILE (#1151). A second `trap ... EXIT`
# REPLACES the first rather than adding to it -- measured, not assumed. This file
# had THREE, so only the last one's dirs were ever removed and the sandbox above
# was left in TMPDIR on every run.
#
# 🔑 The body is evaluated when the trap FIRES, not when it is set, so naming
# variables that do not exist yet is correct and they are picked up if the run
# gets that far. `${VAR:-}` keeps `set -u` happy for the ones it never reaches.
#
# ⇒ ADD A NEW TEMP DIR TO THIS LINE. Do not write another trap.
trap 'rm -rf "$AGENT_WORKFORCE_DATA" "${SB:-}" "${SB2:-}" "${DATA2:-}" "${SB3:-}" "${DATA3:-}" "${SB4:-}" "${DATA4:-}" "${SB5:-}" "${DATA6:-}"' EXIT

set -u
cd "$(dirname "$0")/.." || exit 1
# kosmos#8929: the supervisor driven here asks agent-browser-config.js for a browser config, and from a worktree that
# lands on this account's REAL runners folder. This test is not about the browser: switch it off for the whole run.
export KOSMOS_AGENT_BROWSER=off
FAILS=0
ok()  { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; FAILS=$((FAILS+1)); }
SB="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"   # removed by the single trap above
mkdir -p "$SB/bin" "$SB/secrets/env" "$SB/work"
cp bin/agent-supervisor.sh "$SB/bin/agent-supervisor.sh"
printf '%s\n' 'sekrit-discord' > "$SB/secrets/env/DISCORD_BOT_TOKEN"
printf '%s\n' 'sekrit-brave' > "$SB/secrets/env/BRAVE_API_KEY"
printf '%s\n' 'never' > "$SB/secrets/env/lower-case"      # not a variable name
printf '%s\n' 'never' > "$SB/secrets/env/1STARTS_WITH_DIGIT"
printf '%s\n' 'never' > "$SB/secrets/env/BAD.NAME"
: > "$SB/secrets/env/EMPTY_TOKEN"                          # empty: nothing to hand over
cat > "$SB/tmux" <<'STUB'
#!/bin/sh
STUB_DIR="$(dirname "$0")"   # kosmos#11387: new-session is not given the supervisor's variables
case "$1" in
  has-session) exit 1 ;;
  new-session)
    printf '%s\n' "$@" > "$STUB_DIR/new-session.args"
    before=""
    for arg in "$@"; do
      if [ "$before" = --pane-entry ]; then
        cp "$arg" "$STUB_DIR/pane-secrets"
        break
      fi
      before="$arg"
    done
    exit 0
    ;;
  *) exit 0 ;;
esac
STUB
chmod 755 "$SB/tmux"
mkdir -p "$SB/knownhome"   # #3383c: a KNOWN HOME so the re-injection assertion below is deterministic
STUB_DIR="$SB" HOME="$SB/knownhome" AGENT_WORKFORCE_WAIT_POLL_SECS=1 \
  bash "$SB/bin/agent-supervisor.sh" envtest "$SB/work" /usr/bin/true "$SB/tmux" "$SB/start.log" > "$SB/out.log" 2>&1 || true
ARGS="$SB/new-session.args"
if [ -s "$ARGS" ]; then ok "the supervisor reached new-session"; else bad "new-session was never asked for: $(cat "$SB/out.log" | tail -5)"; fi
# #3383c: HOME MUST be re-injected into the pane, or a no-CLAUDE_CONFIG_DIR (default-account) agent
# reads the tmux server's HOME/.claude.json instead of homeDir()/.claude.json where trustFolder wrote,
# and parks on Claude Code's folder-trust prompt on every new agent (Josh's laptop, 0.6.86). tmux hands
# a pane the SERVER's env, not the client's, so only an -e puts the right HOME there.
if grep -qx "HOME=$SB/knownhome" "$ARGS"; then ok "HOME is re-injected into the pane (a default-account agent reads the config trustFolder wrote, no trust prompt)"; else bad "HOME did NOT reach the pane: the agent would read the tmux server's HOME/.claude.json and hit the trust prompt: $(tr '\n' ' ' < "$ARGS")"; fi
if ! grep -q 'sekrit-discord\|sekrit-brave' "$ARGS" "$SB/pane-secrets" 2>/dev/null \
  && grep -q 'DISCORD_BOT_TOKEN was not handed to the agent' "$SB/out.log" \
  && grep -q 'BRAVE_API_KEY was not handed to the agent' "$SB/out.log"; then
  ok "an unavailable token-door inventory fails closed and names the omitted variables"
else
  bad "a token door passed without the engine inventory, or its refusal was not logged"
fi
for junk in lower-case 1STARTS_WITH_DIGIT BAD.NAME EMPTY_TOKEN; do
  if grep -q "$junk" "$ARGS"; then bad "$junk was typed into the pane; only variable names with content may ride"; else ok "$junk stays out of the pane"; fi
done
if grep -q 'sekrit' "$SB/out.log" "$SB/start.log" 2>/dev/null; then bad "a token reached a log"; else ok "no token in the supervisor's own output"; fi

# ---------------------------------------------------------------- #1139
# THE INSTALLED LAYOUT, BOTH WAYS. The sandbox above is shaped like
# SUPPORT_DIR: a bin/ with no engine sibling. That is where every real agent's
# supervisor lives, and there it minted nothing.
#
# 🛑 THE SECOND ARM IS THE ONE THAT MATTERS AND IT MUST FAIL ON THE BROKEN
# ENVIRONMENT, not merely pass on a fixed one. With `engine-path` beside the
# script -- which `create.installSupervisor` now writes in the same refresh
# that installs it -- the mint must reach the pane. Before the fix this arm
# fails by name, because the supervisor only ever looked at `$0/../engine`.
if grep -q '^KOSMOS_AGENT_TOKEN=' "$ARGS"; then
  bad "a token rode into the pane with NO engine beside the script and NO pointer: the resolution is not conditional"
else
  ok "control: no engine sibling and no pointer means no token, rather than a broken one"
fi

SB2="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"   # removed by the single trap above
mkdir -p "$SB2/bin" "$SB2/work"
cp bin/agent-supervisor.sh "$SB2/bin/agent-supervisor.sh"
cp "$SB/tmux" "$SB2/tmux"
# What the board writes beside the supervisor: an absolute path to the engine.
printf '%s\n' "$PWD/engine" > "$SB2/bin/engine-path"
# ⚠️ NAMED, not created inline. As a bare command-prefix assignment this made a
# directory that no variable held, so no trap could ever have removed it.
DATA2="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"
AGENT_WORKFORCE_DATA="$DATA2" STUB_DIR="$SB2" AGENT_WORKFORCE_WAIT_POLL_SECS=1 \
  bash "$SB2/bin/agent-supervisor.sh" ptrtest "$SB2/work" /usr/bin/true "$SB2/tmux" "$SB2/start.log" > "$SB2/out.log" 2>&1 || true
ARGS2="$SB2/new-session.args"
if [ -s "$ARGS2" ]; then ok "the pointer run reached new-session"; else bad "pointer run never reached new-session: $(tail -3 "$SB2/out.log")"; fi
if grep -qE '^KOSMOS_AGENT_TOKEN=[0-9a-f]{64}$' "$SB2/pane-secrets" 2>/dev/null && ! grep -q '^KOSMOS_AGENT_TOKEN=' "$ARGS2"; then
  ok "#1139: engine-path beside the script mints into the one-use file, not tmux argv, in the layout every real agent runs in"
else
  bad "#1139: no private-file token with engine-path present, or it leaked into tmux argv: $(grep -c . "$ARGS2") args, $(tail -3 "$SB2/out.log")"
fi
if grep -q "$PWD/engine" "$SB2/out.log" "$SB2/start.log" 2>/dev/null; then bad "the engine path leaked into a log"; else ok "the pointer does not appear in the supervisor's output"; fi

# ---------------------------------------------------------------- #1897
# THE INSTALLED PATH, FAITHFULLY. The SB2 arm above mints -- but only because
# `command -v node` finds node on the TEST's PATH, the one fallback a real agent
# does NOT have: launchd hands the supervisor exactly /usr/bin:/bin:/usr/sbin:/sbin
# and there is no node there. Before #1897 the bundled-node candidate was derived
# from $_app (SUPPORT_DIR/..), which never pointed at the runtime, so with node
# off PATH BOTH candidates were empty and no installed agent ever minted a token.
# This arm strips PATH to the launchd set and lays the bundled node beside app
# the way install/kosmos does (runtime a sibling of app). It asserts a token IS
# present, so it FAILS on the old supervisor and passes only once node is derived
# from the engine pointer that already resolves ($_eng/../../runtime/bin/node).
#
# 🛑 STORE-FREE. sendertoken.js here is a stub whose mint returns a fixed hex
# token, so this proves NODE RESOLUTION without minting a real credential into
# any store -- the real mint is engine/sendertoken's own tests.
SB3="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"   # removed by the single trap above
mkdir -p "$SB3/bin" "$SB3/work" "$SB3/root/app/engine" "$SB3/root/runtime/bin"
cp bin/agent-supervisor.sh "$SB3/bin/agent-supervisor.sh"
cp "$SB/tmux" "$SB3/tmux"
cat > "$SB3/root/app/engine/sendertoken.js" <<'STUBJS'
module.exports = { mint: () => ({ ok: true, token: 'deadbeef' }) };
STUBJS
# The bundled node, beside app exactly as the installer lays it out. A real dir
# tree (not a symlinked engine), so `$_eng/../..` resolves to the layout root and
# not to a symlink target's parent.
ln -s "$(command -v node)" "$SB3/root/runtime/bin/node"
printf '%s\n' "$SB3/root/app/engine" > "$SB3/bin/engine-path"
DATA3="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"
# 🛑 THE LAUNCHD PATH, exactly -- no node, only coreutils. /bin/bash by absolute
# path so stripping PATH cannot lose the interpreter itself; PATH exported inside
# the subshell so the supervisor and everything it spawns sees the launchd set.
(
  export AGENT_WORKFORCE_DATA="$DATA3" STUB_DIR="$SB3" AGENT_WORKFORCE_WAIT_POLL_SECS=1
  export PATH="/usr/bin:/bin:/usr/sbin:/sbin"
  /bin/bash "$SB3/bin/agent-supervisor.sh" nodetest "$SB3/work" /usr/bin/true "$SB3/tmux" "$SB3/start.log"
) > "$SB3/out.log" 2>&1 || true
ARGS3="$SB3/new-session.args"
if [ -s "$ARGS3" ]; then ok "the launchd-PATH run reached new-session"; else bad "launchd-PATH run never reached new-session: $(tail -3 "$SB3/out.log")"; fi
if grep -qx 'KOSMOS_AGENT_TOKEN=deadbeef' "$SB3/pane-secrets" 2>/dev/null && ! grep -q '^KOSMOS_AGENT_TOKEN=' "$ARGS3"; then
  ok "#1897: node derived from the engine pointer mints into the one-use file with NO node on PATH, never tmux argv"
else
  bad "#1897: no private-file token from the bundled node with node off PATH, or it leaked into tmux argv: $(grep -c . "$ARGS3") args, $(tail -3 "$SB3/out.log")"
fi

# ---------------------------------------------------------------- #1911
# THE CODEX-DISMISS SHIM must use the RESOLVED bundled node, never a bare `node`.
# On a Kosmos-only host node is off the launchd PATH, so a bare call silently
# no-ops (the shim is `|| true`) and a codex agent hits the update prompt the shim
# exists to dismiss -- "started, reported healthy, and silently did nothing".
# Same launchd-PATH + bundled-node fixture as #1897, but RUNNER=codex (arg 7) and a
# codex-dismiss stub that writes a marker only if it actually RAN (i.e. node
# resolved). Asserts the marker exists: FAILS on the old bare-`node` dismiss line.
SB4="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"   # removed by the single trap above
mkdir -p "$SB4/bin" "$SB4/work" "$SB4/root/app/engine" "$SB4/root/runtime/bin"
cp bin/agent-supervisor.sh "$SB4/bin/agent-supervisor.sh"
cp "$SB/tmux" "$SB4/tmux"
cat > "$SB4/root/app/engine/sendertoken.js" <<'STUBJS'
module.exports = { mint: () => ({ ok: true, token: 'deadbeef' }) };
STUBJS
# #4592: the installed engine contains the shared runtime-home resolver and the
# canonical trust writer too. This arm isolates bundled-node resolution, so its
# stubs provide those two contracts without importing the whole engine tree.
cat > "$SB4/root/app/engine/codexruntime.js" <<'STUBJS'
const path = require('node:path');
module.exports = { forSession: (name) => path.join(process.env.AGENT_WORKFORCE_DATA, 'Kosmos', 'codex-homes', name) };
STUBJS
cat > "$SB4/root/app/engine/create.js" <<'STUBJS'
module.exports = { trustCodexFolder: () => {} };
STUBJS
ln -s "$(command -v node)" "$SB4/root/runtime/bin/node"
printf '%s\n' "$SB4/root/app/engine" > "$SB4/bin/engine-path"
# The shim writes a marker when it runs, so its running is observable. Its own
# path to node does not matter -- what is under test is that the SUPERVISOR
# invoked it with a node that resolves off PATH.
cat > "$SB4/bin/codex-dismiss-update.js" <<'STUBJS'
require('node:fs').writeFileSync(process.env.DISMISS_MARKER, 'shim');
STUBJS
# kosmos#8597: the supervisor runs launch prep through its ENGINE path (an installed supervisor's folder has no
# shim), so the stub engine carries codexupdate.js too, and the marker says which of the two ran.
cat > "$SB4/root/app/engine/codexupdate.js" <<'STUBJS'
require('node:fs').writeFileSync(process.env.DISMISS_MARKER, 'engine');
STUBJS
DATA4="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"
MARKER4="$SB4/dismiss-ran"
(
  export AGENT_WORKFORCE_DATA="$DATA4" STUB_DIR="$SB4" AGENT_WORKFORCE_WAIT_POLL_SECS=1
  export DISMISS_MARKER="$MARKER4"
  export PATH="/usr/bin:/bin:/usr/sbin:/sbin"
  /bin/bash "$SB4/bin/agent-supervisor.sh" codextest "$SB4/work" /usr/bin/true "$SB4/tmux" "$SB4/start.log" "" codex
) > "$SB4/out.log" 2>&1 || true
if [ "$(cat "$MARKER4" 2>/dev/null)" = engine ]; then
  ok "#1911, kosmos#8597: the engine's launch prep ran via the bundled node with node off PATH (a bare node would have silently no-op'd)"
elif [ -f "$MARKER4" ]; then
  bad "kosmos#8597: the supervisor ran the shim beside itself, not the engine's codexupdate.js (an installed supervisor has no shim)"
else
  bad "#1911, kosmos#8597: the engine's launch prep did not run with node off PATH -- a bare node cannot resolve on a Kosmos-only host: $(tail -3 "$SB4/out.log")"
fi

# ---------------------------------------------------------------- #3769
# THE SETUP GUIDE GETS NONE OF THE PERSON'S TOKENS (Josh, 2026-09-25 11:54: the helper
# agent must never give out passwords or keys). Its folder carries .kosmos-setup-guide
# from before its first start. Two runs of ONE sandbox: without the marker every token
# arrives (the control, so the second run can show the danger), with it none does.
SB5="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"   # removed by the single trap above
mkdir -p "$SB5/bin" "$SB5/engine" "$SB5/secrets/env" "$SB5/work" "$SB5/knownhome"
cp bin/agent-supervisor.sh "$SB5/bin/agent-supervisor.sh"
cp "$SB/tmux" "$SB5/tmux"
cat > "$SB5/engine/tokendoors.js" <<'STUBJS'
module.exports.SPECS = [{ envVar: 'BRAVE_API_KEY' }];
STUBJS
cat > "$SB5/engine/sendertoken.js" <<'STUBJS'
module.exports = { mint: () => ({ ok: true, token: 'deadbeef' }) };
STUBJS
printf '%s\n' "$SB5/engine" > "$SB5/bin/engine-path"
printf '%s\n' 'cf-canary-3769' > "$SB5/secrets/cloudflare.token"
printf '%s\n' 'gh-canary-3769' > "$SB5/secrets/github.token"
printf '%s\n' 'door-canary-3769' > "$SB5/secrets/env/BRAVE_API_KEY"
guide_run() {
  rm -f "$SB5/new-session.args" "$SB5/pane-secrets"
  STUB_DIR="$SB5" HOME="$SB5/knownhome" GH_TOKEN='inherited-canary-3769' AGENT_WORKFORCE_WAIT_POLL_SECS=1 \
    bash "$SB5/bin/agent-supervisor.sh" guidetest "$SB5/work" /usr/bin/true "$SB5/tmux" "$SB5/start.log" > "$SB5/out.log" 2>&1 || true
}
guide_run
if grep -qx 'CLOUDFLARE_API_TOKEN=cf-canary-3769' "$SB5/pane-secrets" && grep -qx 'BRAVE_API_KEY=door-canary-3769' "$SB5/pane-secrets" \
  && grep -q '^GH_TOKEN=' "$SB5/pane-secrets" && ! grep -q 'canary-3769' "$SB5/new-session.args"; then
  ok "#3769 CONTROL: an ordinary agent gets the Cloudflare, GitHub and token-door values"
else
  bad "#3769 CONTROL: an ordinary agent did not get the tokens, so the guide arm below proves nothing: $(tr '\n' ' ' < "$SB5/new-session.args")"
fi
printf '%s\n' 'guidetest' > "$SB5/work/.kosmos-setup-guide"
guide_run
if [ -s "$SB5/new-session.args" ]; then ok "#3769: the setup guide still starts"; else bad "#3769: the guide never reached new-session: $(tail -3 "$SB5/out.log")"; fi
if grep -q 'canary-3769' "$SB5/new-session.args" "$SB5/pane-secrets" 2>/dev/null; then
  bad "#3769: a token reached the setup guide's pane"
else
  ok "#3769: the setup guide's pane gets no Cloudflare, GitHub or token-door value, not even an inherited GH_TOKEN"
fi
if grep -qx "HOME=$SB5/knownhome" "$SB5/new-session.args"; then ok "#3769: and the rest of its environment is unchanged (HOME still rides)"; else bad "#3769: skipping tokens dropped HOME too"; fi
# A default-account Grok (or Gemini) guide signs in with the key door, so it keeps THAT one door and
# no other. The Claude guide above must not get it (the key file is present for both runs).
printf '%s\n' 'xai-own-key-3769' > "$SB5/secrets/env/XAI_API_KEY"
guide_run
if grep -q 'xai-own-key-3769' "$SB5/new-session.args" "$SB5/pane-secrets" 2>/dev/null; then bad "#3769: a Claude guide got the Grok key door"; else ok "#3769: a Claude guide does not get another runner's key door"; fi
rm -f "$SB5/new-session.args" "$SB5/pane-secrets"
STUB_DIR="$SB5" HOME="$SB5/knownhome" GH_TOKEN='inherited-canary-3769' AGENT_WORKFORCE_WAIT_POLL_SECS=1 \
  bash "$SB5/bin/agent-supervisor.sh" guidetest "$SB5/work" /usr/bin/true "$SB5/tmux" "$SB5/start.log" "" grok > "$SB5/out.log" 2>&1 || true
if grep -qx 'XAI_API_KEY=xai-own-key-3769' "$SB5/pane-secrets" && ! grep -q 'xai-own-key-3769' "$SB5/new-session.args"; then ok "#3769: a Grok guide on a default key gets its own XAI_API_KEY privately, so it can sign in"; else bad "#3769: a Grok guide lost its own key or exposed it in argv"; fi
if grep -q 'canary-3769' "$SB5/new-session.args" "$SB5/pane-secrets" 2>/dev/null; then bad "#3769: the Grok guide got another token"; else ok "#3769: and no other token"; fi

# ---------------------------------------------------------------- #4491
# THE PILOT SWITCH. An agent the person lists in agent-token-only.json launches with KOSMOS_AGENT_TOKEN_ONLY=1
# beside its own token, in the one-use file (never argv); an agent not listed, and every agent when the file is
# absent or broken, launches as today. Drives the SB2 layout (engine-path beside the script, a real mint) against
# its own sandboxed data root.
DATA6="$(mktemp -d "${TMPDIR:-/tmp}/test-supervisor-env.XXXXXXXXXX")"; mkdir -p "$DATA6/Kosmos"   # store.ROOT is <data>/Kosmos
tokenonly_run() {
  rm -f "$SB2/new-session.args" "$SB2/pane-secrets"
  AGENT_WORKFORCE_DATA="$DATA6" STUB_DIR="$SB2" AGENT_WORKFORCE_WAIT_POLL_SECS=1 \
    bash "$SB2/bin/agent-supervisor.sh" "$1" "$SB2/work" /usr/bin/true "$SB2/tmux" "$SB2/start.log" > "$SB2/out.log" 2>&1 || true
}
printf '%s\n' '{"agents":["pilotagent"]}' > "$DATA6/Kosmos/agent-token-only.json"
tokenonly_run pilotagent
if grep -qE '^KOSMOS_AGENT_TOKEN=[0-9a-f]{64}$' "$SB2/pane-secrets" 2>/dev/null && grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=1' "$SB2/pane-secrets" \
  && ! grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=1' "$SB2/new-session.args"; then
  ok "#4491: a listed agent launches with its own token AND the token-only switch, privately"
else
  bad "#4491: a listed agent did not get the switch beside its token: $(tr '\n' ' ' < "$SB2/pane-secrets" 2>/dev/null | sed -E 's/[0-9a-f]{64}/<tok>/g')"
fi
tokenonly_run pilotagent-discord
if grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=1' "$SB2/pane-secrets" 2>/dev/null; then ok "#4491: matched on the roster name, so the agent's -discord session gets it too"; else bad "#4491: the -discord session of a listed agent did not get the switch"; fi
tokenonly_run otheragent
if grep -qE '^KOSMOS_AGENT_TOKEN=[0-9a-f]{64}$' "$SB2/pane-secrets" 2>/dev/null && ! grep -q 'KOSMOS_AGENT_TOKEN_ONLY' "$SB2/pane-secrets"; then
  ok "#4491 CONTROL: an agent not listed gets its token and no switch"
else
  bad "#4491 CONTROL: an unlisted agent got the switch, or no token at all"
fi
# The pin: every pane is handed KOSMOS_AGENT_TOKEN_ONLY empty, so a value on the shared tmux server's global
# environment cannot put an unlisted agent into the pilot (tmux sessions inherit it, #1704).
if grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=' "$SB2/new-session.args"; then
  ok "#4491: an unlisted agent's pane is pinned to no switch, whatever the tmux server's environment holds"
else
  bad "#4491: no empty KOSMOS_AGENT_TOKEN_ONLY pin in new-session's arguments"
fi
printf '%s\n' '{"agents":"pilotagent"}' > "$DATA6/Kosmos/agent-token-only.json"
tokenonly_run pilotagent
if [ -s "$SB2/new-session.args" ] && grep -qE '^KOSMOS_AGENT_TOKEN=[0-9a-f]{64}$' "$SB2/pane-secrets" 2>/dev/null && ! grep -q 'KOSMOS_AGENT_TOKEN_ONLY' "$SB2/pane-secrets"; then
  ok "#4491: a wrongly shaped setting is off, and the agent still starts with its token"
else
  bad "#4491: a wrongly shaped setting turned the switch on or broke the launch"
fi

# Listed, but nothing minted: no token, so no switch. A stub engine (the SB3 layout) whose tokenOnlyFor says ON for
# everyone, so the only thing that can keep the switch out is the token guard. The control arm, the same stub with a
# working mint, shows the switch, so this arm can tell "suppressed" from "never asked".
tokenonly_stub() {
  cat > "$SB3/root/app/engine/sendertoken.js" <<STUBJS
module.exports = { mint: () => ($1), tokenOnlyFor: () => true };
STUBJS
  rm -f "$SB3/new-session.args" "$SB3/pane-secrets"
  ( export AGENT_WORKFORCE_DATA="$DATA3" STUB_DIR="$SB3" AGENT_WORKFORCE_WAIT_POLL_SECS=1
    /bin/bash "$SB3/bin/agent-supervisor.sh" pilotagent "$SB3/work" /usr/bin/true "$SB3/tmux" "$SB3/start.log" ) > "$SB3/out.log" 2>&1 || true
}
tokenonly_stub "{ ok: true, token: 'deadbeef' }"
if grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=1' "$SB3/pane-secrets" 2>/dev/null; then
  ok "#4491 CONTROL: the stub engine with a working mint does hand the switch over"
else
  bad "#4491 CONTROL: the stub engine with a working mint gave no switch, so the arm below proves nothing"
fi
tokenonly_stub "{ ok: false }"
if [ -s "$SB3/new-session.args" ] && ! grep -qx 'KOSMOS_AGENT_TOKEN_ONLY=1' "$SB3/new-session.args" "$SB3/pane-secrets" 2>/dev/null; then
  ok "#4491: a listed agent whose mint failed gets no switch, and still starts"
else
  bad "#4491: a listed agent with no token got the switch, or did not start"
fi
# Antigravity's launch-time report runs the bridge from this shell, not the pane: it must carry the switch too.
# STRUCTURAL (no test here drives a signed-in Antigravity launch): the seed's env line names it.
if grep -q 'KOSMOS_AGENT_TOKEN_ONLY="${_LAUNCH_TOKEN_ONLY:-}" TMUX_PANE="$_AGY_PANE"' bin/agent-supervisor.sh; then
  ok "#4491: the Antigravity launch-time report is handed the same switch"
else
  bad "#4491: the Antigravity launch-time report no longer carries KOSMOS_AGENT_TOKEN_ONLY"
fi

[ "$FAILS" -eq 0 ] && echo "supervisor env handoff: all hold" || echo "supervisor env handoff: $FAILS FAILED"
exit "$FAILS"
