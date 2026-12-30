#!/bin/bash
#
# Start one agent, and keep launchd from restarting it in a loop.
#
# ⚠️ ONE FILE, SHARED BY EVERY AGENT, and that is the whole point of it.
#
# This used to be generated per agent: each one got its own 151-line copy under
# its own folder. Every defect in it therefore shipped as many times as there
# were agents, and every FIX reached only the agents created afterwards — the
# ones already on the machine kept their copy of the bug forever. It also could
# not be reviewed once: it was reviewed per generation, which is how six
# separate defects got into it across one afternoon.
#
# Now it takes the agent as arguments and is installed once, so a change here
# reaches every agent the next time it starts.
#
# Usage, which is what the launchd job runs:
#
#   agent-supervisor.sh <session> <workdir> <runner-bin> <tmux-bin> [log] [model] [runner]
#
# ⚠️ THIS VECTOR IS A CONTRACT WITH EVERY AGENT THAT ALREADY EXISTS, and it is
# the one thing about this file that CANNOT be changed freely.
#
# The supervisor is refreshed whenever an agent is created, so a change here
# reaches agents made long ago. Their launchd jobs are NOT: each plist is
# written once, at creation, and never rewritten. So the script travels and the
# arguments do not.
#
# Which means: **a new argument must be optional and must have a default**, and
# the existing five must keep their positions and meanings. Adding a required
# `${6:?...}`, or reordering, silently bricks every pre-existing agent — bash
# exits at once, KeepAlive respawns it every thirty seconds forever, and the
# board shows the agent as simply down with nothing anywhere saying why.
#
# If a change ever genuinely needs to break the vector, it needs to rewrite the
# existing plists at the same time, and that is a migration rather than an edit.
#
# ⚠️ The NAME is not re-validated here, deliberately. `engine/create.js`
# validates it once, hard, before anything is written — the same name that
# becomes a directory, a service label and a tmux session — and a second, weaker
# copy of that rule here would be exactly the two-definitions-of-one-fact defect
# this codebase keeps paying for. The paths get a shape check there and nothing
# more, which is worth knowing if you run this by hand with your own.
#
# What this file must do instead, and does throughout, is never interpolate an
# argument into anything that reinterprets it: every use below is a quoted
# "$1"-style expansion passed as one argument to one command.

set -u

# #4497/#4507: the same installed script is the tiny pane entrypoint. The
# supervisor writes launch secrets as NAME=value lines in an owner-only file and
# puts only this file's path on tmux argv. The child reads and unlinks it before
# exec, so the provider receives secrets in its environment while `ps` never
# sees a secret value.
if [ "${1:-}" = --pane-entry ]; then
  _secret_file="${2:?a launch-secret file is required}"
  shift 2
  while IFS= read -r _secret_line || [ -n "$_secret_line" ]; do
    _secret_name="${_secret_line%%=*}"
    case "$_secret_name" in ''|*[!A-Z0-9_]*|[0-9]*) continue ;; esac
    export "$_secret_line"
  done < "$_secret_file" 2>/dev/null
  rm -f -- "$_secret_file" 2>/dev/null || true
  unset _secret_line _secret_name _secret_file
  exec "$@"
fi

SESSION="${1:?an agent name is required}"
WORKDIR="${2:?a working directory is required}"
CLAUDE="${3:?the path to claude is required}"
TMUX_BIN="${4:?the path to tmux is required}"
# 🔑 #2955: IF A DIFFERENT tmux OWNS THE SERVER, USE THE ONE THAT CAN READ IT. Two tmux versions cannot share a socket:
# the older client answers "server exited unexpectedly" (tmux 3.5a) or "protocol version mismatch" and sees nothing.
# Measured on a build Mac, 2026-10-01 13:42: the fleet's Homebrew 3.6a owned the socket and Kosmos's bundled 3.5a could
# read no agent. This job's tmux path was baked into its plist when the agent was made, and plists are never rewritten,
# so the choice is made here, each time the job starts, by asking: the first tmux that can LIST the live server wins.
# The board makes the same choice the same way (engine/status.js, tmuxRepick), so both land on one tmux per socket.
# With no server, or any other answer, nothing has been established and the baked path stays, which keeps Kosmos's
# own agents on the tmux Kosmos ships (a `brew upgrade` cannot pull it out from under them).
_kosmos_supervisor_tmux() {
  local _said _cand _own _ownd _gone="" _tried=" "
  # A bare name (no slash) is a PATH lookup, not a missing file.
  case "$TMUX_BIN" in */*) ;; *) _cand="$(command -v "$TMUX_BIN" 2>/dev/null || true)"; [ -n "$_cand" ] && TMUX_BIN="$_cand" ;; esac
  # ⚠️ No probe here has a timeout (bash 3.2 and macOS ship no `timeout`), like every other tmux call in this script; a
  # server that hangs stalls this job at start as it would at its first has-session.
  if [ -f "$TMUX_BIN" ] && [ -x "$TMUX_BIN" ]; then
    _said="$("$TMUX_BIN" list-sessions 2>&1 >/dev/null)" && return 0
  else
    _gone=1; _said="protocol version mismatch"   # the baked tmux is gone (a removed Homebrew): look for another
  fi
  case "$_said" in
    *"protocol version mismatch"*) ;;
    # The bundled 3.5a says these same words with NO server at all (it spawns one that exits at once). Only with a
    # socket on disk are they the wall, as in engine/status.js tmuxSaidNoServer, so a clean Mac searches for nothing at
    # every agent start. One difference: status.js reads an unreadable socket directory as "could not check", while
    # [ -e ] reads it as absent; and only the default socket is looked at, so a server on another socket (-L, or a
    # $TMUX of its own) starts no search either. Both mean no search and the baked path stays, the conservative side.
    *"server exited unexpectedly"*) [ -e "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)/default" ] || return 0 ;;
    *) return 0 ;;
  esac
  # Kosmos's own tmux is always a candidate, so a job baked with another tmux follows a server back to it. The copy
  # that runs lives in Application Support/Kosmos/bin with no app beside it (see resolve_token_engine): the app is found
  # through the engine-path pointer the board writes beside it (<KOSMOS_HOME>/app/engine), and the bundle is
  # <KOSMOS_HOME>/tmux/bin/tmux. In a checkout or the bundle, beside this script's app. KOSMOS_TMUX_OWN: harness only.
  _own="${KOSMOS_TMUX_OWN-}"
  if [ -z "$_own" ]; then
    local _ptr _engdir=""
    _ptr="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)/engine-path"   # the same spelling resolve_token_engine uses
    if [ -f "$_ptr" ]; then IFS= read -r _engdir < "$_ptr" || true; fi
    # No pointer: the copy in the bundle (<KOSMOS_HOME>/app/bin) is two directories below <KOSMOS_HOME>/tmux; anywhere
    # else this names nothing and no own candidate is tried.
    if [ -n "$_engdir" ]; then _own="$_engdir/../../tmux/bin/tmux"; else _own="$(dirname "$0")/../../tmux/bin/tmux"; fi
    # Normalized, so the equality below recognises it as the baked path and PATH never gets a ../.. entry.
    _ownd="$(cd "${_own%/*}" 2>/dev/null && pwd)" || _ownd=""
    if [ -n "$_ownd" ]; then _own="$_ownd/tmux"; else _own=""; fi
  fi
  # The board's order (engine/status.js tmuxRepick): the known places, then Kosmos's own; then this job's PATH
  # tmux last (usually one of those again). Either side lands on a tmux that can read the server.
  for _cand in ${KOSMOS_TMUX_KNOWN-/opt/homebrew/bin/tmux /usr/local/bin/tmux} "$_own" "$(command -v tmux 2>/dev/null || true)"; do
    [ -n "$_cand" ] && [ "$_cand" != "$TMUX_BIN" ] && [ -f "$_cand" ] && [ -x "$_cand" ] || continue
    case "$_tried" in *" $_cand "*) continue ;; esac   # once per path (command -v usually repeats a known place)
    _tried="$_tried$_cand "
    if "$_cand" list-sessions >/dev/null 2>&1; then
      if [ -n "$_gone" ]; then say "$SESSION: $TMUX_BIN is gone; using $_cand, which can read this computer's tmux server (#2955)"
      else say "$SESSION: this computer's tmux server belongs to a different version than $TMUX_BIN; using $_cand, which can read it (#2955)"; fi
      TMUX_BIN="$_cand"
      # This supervisor's own later bare tmux and node lookups, and the PATH its panes get (built from this job's PATH:
      # tmux gives a new session the PATH of the client that makes it, kosmos#10231; see tmux_new_session). It moves the
      # whole directory ahead, Homebrew's node and
      # the rest included, as install/kosmos does at launch when a system tmux wins.
      PATH="${_cand%/*}:$PATH"; export PATH
      return 0
    fi
  done
  # A baked tmux that is gone, and no server for any candidate to list (the usual case at boot): Kosmos's own runs it.
  if [ -n "$_gone" ] && [ -n "$_own" ] && [ -f "$_own" ] && [ -x "$_own" ]; then
    say "$SESSION: $TMUX_BIN is gone; using Kosmos's own tmux, $_own (#2955)"
    TMUX_BIN="$_own"
    PATH="${_own%/*}:$PATH"; export PATH
  fi
  return 0
}
# #5516: a PATH with only its absolute entries (empty and relative ones mean "the current folder"), split on ':' alone
# and never globbed; the system default when nothing absolute is left. Tested by engine/launchpath-5516.test.js.
# Review 4: given the agent's folder as $2, an entry that is that folder, inside it or above it (as written, or once
# resolved) goes too: the guard cannot deny those (it would deny the agent's own folder), so they must not be on the
# PATH at all. _phys_dir: an existing folder's spelling with links resolved (empty if it cannot be entered).
_phys_dir() {
  cd -P "$1" 2>/dev/null && pwd || true
}
_path_left_out() { printf '#5516: the PATH entry %s was left out of the agent pane (%s)\n' "$1" "$2" >&2; }
abs_path_only() {
  local _out="" _e _r _w _own="" _ownp="" _ownw="" _old_ifs="$IFS" _noglob=""
  case "$-" in *f*) _noglob=1 ;; esac   # review 8: put noglob back as it was
  if [ -n "${2:-}" ]; then _own="${2%/}"; _ownp="$(_phys_dir "$_own")"; [ -n "$_ownp" ] || _ownp="$_own"; _ownp="$(printf '%s' "$_ownp" | tr '[:upper:]' '[:lower:]')"; _ownw="$(printf '%s' "$_own" | tr '[:upper:]' '[:lower:]')"; fi
  IFS=':'; set -f
  for _e in $1; do
    case "$_e" in /*) ;; *) continue ;; esac
    if [ -n "$_own" ]; then
      # Review 22: repeated slashes are one ("///" is "/"), and every entry left out is said once in this launch's log,
      # with why, so a tool the agent cannot find has a trace.
      _e="$(printf '%s' "$_e" | tr -s /)"
      # Review 6: an entry the guard cannot name exactly goes too: one with a character the permission rules read as a
      # pattern (its file-tool rule is left out), or a . or .. segment (resolved differently here and in the guard).
      case "$_e" in *[\*\?\[\]\(\)\{\}\!\\]*|*/./*|*/../*|*/.|*/..) _path_left_out "$_e" "its name cannot be carried by the permission rules"; continue ;; esac
      # Review 7: a folder not made yet goes (the guard is written again at the next start, when it exists: until then
      # it stays off this pane's PATH), and the comparison ignores letter case, as the guard does on macOS.
      [ -d "$_e" ] || { _path_left_out "$_e" "it does not exist yet; it is added at the next start once it does"; continue; }
      # Review 22: a folder that cannot be listed cannot be checked by the guard, which would never be whole.
      { [ -r "$_e" ] && [ -x "$_e" ]; } || { _path_left_out "$_e" "it cannot be listed"; continue; }
      _r="$(_phys_dir "${_e%/}")"; [ -n "$_r" ] || _r="${_e%/}"   # unresolvable: compare as written
      _r="$(printf '%s' "$_r" | tr '[:upper:]' '[:lower:]')"
      # Review 9: as written too (a link inside the agent folder that points out of it), against both spellings of it.
      _w="$(printf '%s' "${_e%/}" | tr '[:upper:]' '[:lower:]')"
      case "$_r/" in "$_ownp"/*|"$_ownw"/*) _path_left_out "$_e" "it is the agent's own folder or inside it"; continue ;; esac
      case "$_w/" in "$_ownp"/*|"$_ownw"/*) _path_left_out "$_e" "it is the agent's own folder or inside it"; continue ;; esac
      case "$_ownp/" in "${_r%/}"/*|"${_w%/}"/*) _path_left_out "$_e" "it holds the agent's own folder"; continue ;; esac
      case "$_ownw/" in "${_r%/}"/*|"${_w%/}"/*) _path_left_out "$_e" "it holds the agent's own folder"; continue ;; esac
    fi
    _out="${_out:+$_out:}$_e"
  done
  [ -n "$_noglob" ] || set +f; IFS="$_old_ifs"
  printf '%s' "${_out:-/usr/bin:/bin:/usr/sbin:/sbin}"
}
# kosmos#10231: a folder a claude pane needs on its PATH that this job's PATH may not hold. tmux 3.6a gives a new
# session the PATH of the CLIENT that makes it (measured 12-06 on a private socket: the server's global PATH is not
# used), so the pane gets this job's PATH, which is its plist's, and Kosmos writes no ~/.bun/bin there. Claude Code
# starts plugins by bare name, and the Discord channel plugin is "bun": without it the plugin never starts, silently.
# Added at the END, only when the folder exists and is not already there, so the person's own folders still win.
# The token-only guard scans it with the rest of its PATH; a pane without the guard gets it like any other entry.
# KOSMOS_PANE_TOOL_DIR: harness only (empty turns it off). Tested by engine/supervisor-bunpath-10231.test.js.
with_tool_dirs() {
  local _p="$1" _d="${KOSMOS_PANE_TOOL_DIR-${HOME:+${HOME%/}/.bun/bin}}"
  case "$_d" in /*) ;; *) _d="" ;; esac   # only an absolute folder: a relative one would name the current folder
  [ "$_d" = / ] || _d="${_d%/}"
  if [ -n "$_d" ] && [ -d "$_d" ]; then
    case ":$_p:" in *":$_d:"*|*":$_d/:"*) ;; *) _p="${_p:+$_p:}$_d" ;; esac
  fi
  printf '%s' "$_p"
}
# The PATH a pane starts with: the last -e PATH= in PANE_ENV (empty when there is none). tmux 3.5a and 3.6a give a new
# session the PATH of the CLIENT that makes it and set it after the -e values, so a -e PATH= alone never reaches the
# pane (measured on a private socket, 2026-12-06). tmux_new_session hands it over the way tmux reads it: new-session
# runs with that PATH. The -e stays in PANE_ENV too, so a tmux that does honour it gets the same value either way.
# TMUX_BIN is a path (as a plist bakes it, or the repick above), so the tmux program is found without that PATH. When this
# new-session is what starts the tmux server, the server keeps that PATH as its own, as it kept this job's before;
# nothing here reads the server's PATH.
# Tested by engine/supervisor-panepath.test.js, which reads a real pane's PATH.
pane_path_of_env() {
  local _i=0 _n=${#PANE_ENV[@]} _p=""
  while [ "$_i" -lt "$_n" ]; do
    if [ "${PANE_ENV[$_i]}" = "-e" ] && [ $((_i + 1)) -lt "$_n" ]; then
      case "${PANE_ENV[$((_i + 1))]}" in PATH=*) _p="${PANE_ENV[$((_i + 1))]#PATH=}" ;; esac
      _i=$((_i + 2))
    else
      _i=$((_i + 1))
    fi
  done
  printf '%s' "$_p"
}
# The variables a new-session keeps from this job (kosmos#11387); every other one compgen lists is dropped before it
# (exported functions, and names that are not shell names, are not listed).
# When new-session is what starts the tmux server (right after a reboot launchd starts every agent at once, so an agent,
# not the board, usually does), tmux copies this client's environment into the server's global one, and every later pane
# on the machine inherits it: one agent's account (#11382), board port, token or provider key. What an agent's own pane
# needs goes to it by -e or the one-use secrets file. A running server by default takes only PATH and the names of
# group 1 below from a client. Kept, because they are the same for every agent of this person:
#   1. tmux's own update-environment names: a running server takes these from EVERY client, so a new session made
#      without one has it removed (measured on 3.6a: a pane lost SSH_AUTH_SOCK)
#   2. what tmux itself reads (TMUX_TMPDIR and TMUX say which server) or may need to start (where its libraries are),
#      and the person's home, name and shell
#   3. language, time zone and folders
#   4. the desktop session (Linux: the keyring and systemctl --user)
#   5. the network this machine is on: proxies and company certificates
# The four account variables are dropped by name as well: a bash built without compgen lists nothing, and #11382 must
# hold there too. Dropped one by one, not through a cleared environment, which would put the kept values in a process's
# arguments.
# 🛑 kosmos#10781: a pane whose program is in Kosmos's held copy of Claude Code (a claude-held folder) gets
# DISABLE_AUTOUPDATER=1. Measured 12-11: with the updater on, a held copy updates the person's own Claude Code and
# repoints their launcher within 15 seconds. This is one of two layers: a settings file can turn the variable back off
# (engine/heldclaude.js, run 48813995651), so the claude launch also passes HELD_ARGS' --settings file. Set here, where
# every pane is made, keyed on the path of every word handed to new-session, not on the hold's switch. tmux takes -e
# before the command, so it goes first. engine/heldclaude.supervisor-10781.test.js goes red without it, and pins that
# nothing else calls new-session.
tmux_new_session() {
  local _pp _tmux="$TMUX_BIN" _name="${SESSION:-}" _v _lost="" _held_arg _held_env=()
  _pp="$(pane_path_of_env)"
  for _held_arg in "$@"; do
    case "$_held_arg" in */claude-held/*) _held_env=(-e "DISABLE_AUTOUPDATER=1"); break ;; esac
  done
  (
    unset CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME GROK_HOME
    while IFS= read -r _v; do
      case "$_v" in
        ''|_pp|_tmux|_name|_v|_lost|_held_arg|_held_env) ;;
        DISPLAY|KRB5CCNAME|MSYSTEM|SSH_ASKPASS|SSH_AUTH_SOCK|SSH_AGENT_PID|SSH_CONNECTION|WAYLAND_DISPLAY|WINDOWID|XAUTHORITY|XDG_CURRENT_DESKTOP|XDG_SESSION_DESKTOP|XDG_SESSION_TYPE) ;;
        TMUX|TMUX_TMPDIR|TERM|TERMINFO|TERMINFO_DIRS|LD_LIBRARY_PATH|DYLD_LIBRARY_PATH|DYLD_FALLBACK_LIBRARY_PATH|HOME|PATH|SHELL|USER|LOGNAME) ;;
        LANG|LANGUAGE|LC_*|LOCALE_ARCHIVE|TZ|TMPDIR|__CF_USER_TEXT_ENCODING) ;;
        DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|XDG_CONFIG_HOME|XDG_CONFIG_DIRS|XDG_DATA_HOME|XDG_DATA_DIRS|XDG_CACHE_HOME|XDG_STATE_HOME|WSL_DISTRO_NAME|WSL_INTEROP) ;;
        http_proxy|https_proxy|no_proxy|all_proxy|HTTP_PROXY|HTTPS_PROXY|NO_PROXY|ALL_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE|GIT_SSL_CAINFO|AWS_CA_BUNDLE|CODEX_CA_CERTIFICATE|NODE_USE_SYSTEM_CA|NODE_USE_ENV_PROXY) ;;
        *)
          case "$_v" in ANTHROPIC_*|AWS_*|CLAUDE_CODE_USE_*|CLAUDE_CODE_CLIENT_*|GOOGLE_*|VERTEX_*|CLOUD_ML_*|*_OAUTH_TOKEN|*_AUTH_TOKEN|*_API_KEY|*_BASE_URL|GH_TOKEN|GITHUB_TOKEN|CLOUDFLARE_API_TOKEN) _lost="$_lost $_v" ;; esac
          unset "$_v" 2>/dev/null || true ;;
      esac
    done <<< "$(compgen -e 2>/dev/null || true)"
    if [ -n "$_lost" ]; then echo "$(date): $_name: this job's own value of these was not passed on:$_lost" >&2; fi
    if [ -n "$_pp" ]; then PATH="$_pp" "$_tmux" new-session ${_held_env[@]+"${_held_env[@]}"} "$@"; else "$_tmux" new-session ${_held_env[@]+"${_held_env[@]}"} "$@"; fi
  )
}
LOG="${5:-}"
# The model this agent runs on, optional and NEW as of the create-agent
# branch (2026-08-16). Empty means claude's own default. Existing plists
# pass five arguments and keep working untouched; only agents created with
# an explicit model choice carry a sixth.
MODEL="${6:-}"
# The RUNNER this agent runs on, optional and NEW as of #245 (2026-08-24).
# 'claude' (the default every existing plist means by omission), 'codex', 'gemini', 'grok',
# or 'antigravity' (#3568, on by default; AGENT_WORKFORCE_ANTIGRAVITY=0 turns off setting one up),
# or 'muse' (#3939, Meta Muse: only set up where Muse is switched on, see engine/musestatus.enabled).
# Per the vector contract above: optional, defaulted, position seven, and
# every earlier argument keeps its position and meaning. $3 stays "the path
# to the runner binary" -- for a codex agent, create.js writes the codex
# path there, so this script needs no second binary argument.
RUNNER="${7:-claude}"
# kosmos#10231: a claude pane inherits this PATH (see with_tool_dirs), so it gets the tool folder here. This
# supervisor's own later bare lookups (command -v tmux, the PATH node fallback) then search it too, last.
if [ "$RUNNER" = claude ]; then PATH="$(with_tool_dirs "$PATH")"; export PATH; fi
# #4417: the launch-time idle's inputs start empty on EVERY path (adopt included), so only this run's own agy launch
# arm can set them; a value inherited from the environment can never satisfy the gate after the session claim.
_AGY_TRUSTED=""; _AGY_HOOKED=""; _AGY_PANE=""; _AGY_BRIDGE=""

# ⚠️ TWO SPELLINGS OF THE SAME SESSION, and which commands take which was
# MEASURED rather than assumed, because assuming it broke the claim on a real
# agent (tmux 3.6a; kosmos#10819 measured them on 3.6a, and again on 3.5a and 3.7c):
#
#   has-session, kill-session : "$TARGET" (=name) is exact. A bare name falls back
#                               to a PREFIX match: "kill-session -t sam" killed
#                               samantha-discord. Measured, by killing one.
#   everything else here      : "$TARGET:" (=name:) -- list-panes, show-options,
#                               set-option. =name WITHOUT the colon is NOT exact
#                               for list-panes (kosmos#10819): with no session
#                               "sam", `list-panes -s -t =sam` lists samantha's
#                               panes, or the panes of any window named sam, and
#                               show-options / set-option reject =name outright.
#                               With the colon all three answer "can't find
#                               session" once sam is gone, so a pane read in the
#                               moment the session closes reads nothing, never a
#                               neighbour's program. The bare name is never a -t target.
TARGET="=$SESSION"

say() {
  # launchd captures stderr to the agent's log; a run by hand shows it on screen.
  echo "$(date): $*" >&2
}

# The file this agent's runs are kept in, `runs/<key>.<ext>` (engine/crashloop.js dir() and the key rule of
# store.safeKey): the store's root is $AGENT_WORKFORCE_DATA/Kosmos when set, else this install's own folder (the
# installed supervisor lives in <store root>/bin). Prints the path, or nothing when it cannot be made.
runs_file() {
  local _key _dir
  _key="$(printf '%s' "$SESSION" | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9_-')"
  [ -n "$_key" ] || return 1
  if [ -n "${AGENT_WORKFORCE_DATA:-}" ]; then _dir="$AGENT_WORKFORCE_DATA/Kosmos/runs"
  else _dir="$(cd "$(dirname "$0")/.." 2>/dev/null && pwd)/runs"; fi
  mkdir -p "$_dir" 2>/dev/null || return 1
  printf '%s\n' "$_dir/$_key.$1"
}
# kosmos#10781: Kosmos's held copies of Claude Code, under the same store root runs_file uses (the installed
# supervisor lives in <store root>/bin), so the pick reads the folder the board reads. The token-only guard is handed this
# same folder (KOSMOS_GUARD_CONFIG_DIRS), beside the one it works out itself (engine/setup-assistant.js launchPathDirs).
held_dir() {
  if [ -n "${AGENT_WORKFORCE_DATA:-}" ]; then printf '%s' "$AGENT_WORKFORCE_DATA/Kosmos/claude-held"
  else printf '%s' "$(cd "$(dirname "$0")/.." 2>/dev/null && pwd)/claude-held"; fi
}
# kosmos#10781 slice 3b: the last held start's kept screen (arm_death_record), handed to heldclaude.js required when
# that start exited with status 1 (Claude Code's refusal does), which records the version Anthropic asked for when the
# screen is its refusal of that held version, so the pick below it starts the person's own copy rather than the refused
# one. The file is removed at the agent's next start whatever it held, and with the agent (engine/crashloop.js forget); an agent never started again keeps it, private, until then.
held_refusal() {
  local _scr _died=""
  _scr="$(runs_file screen)" || return 0
  [ -f "$_scr" ] || return 0
  _died="$(died_file)"
  if [ -n "${_eng:-}" ] && [ -f "$_eng/heldclaude.js" ] && [ -n "${NODE_BIN:-}" ] && [ -n "$_died" ] && [ -f "$_died" ]; then
    case "$(cat "$_died" 2>/dev/null)" in
      *" status 1") "$NODE_BIN" "$_eng/heldclaude.js" required "$SESSION" "$(held_dir)" < "$_scr" >/dev/null 2>&1 || true ;;
    esac
  fi
  rm -f -- "${_scr:?}"
  return 0
}
# #5154 (bounded retries, slice A): one line per run of this agent, so the board can tell a crash LOOP (runs that end
# on their own within minutes, again and again) from a healthy agent. The log above is trimmed at every start, so it
# cannot carry this. Lines: "start <epoch>" when this supervisor launches a session, "end <epoch>" when that session
# is confirmed gone. Kept to the last 40 lines. engine/crashloop.js reads it (same root and the same key rule as
# store.safeKey). Best-effort: a write that fails changes nothing about the run.
record_run() {
  local _f
  _f="$(runs_file log)" || return 0
  { printf '%s %s\n' "$1" "$(date +%s)" >> "$_f"; } 2>/dev/null || return 0
  if [ "$(wc -l < "$_f" 2>/dev/null | tr -d ' ')" -gt 40 ] 2>/dev/null; then
    { tail -n 40 "$_f" > "$_f.tmp" && mv -f "$_f.tmp" "$_f"; } 2>/dev/null || rm -f "$_f.tmp" 2>/dev/null
  fi
  return 0
}

# This session's id, found by EXACT name. tmux resolves a plain -t by prefix when the
# exact session is gone (measured: an option read on `foo` answered from `foo-discord`),
# and `=name` is refused by set-option and show-options (measured), so the instance is
# written through the id, which names one session or fails. Empty when there is none.
# kosmos#8988: defined here, above the startup loop, which now reads it (agent_dead).
session_id_exact() {
  "$TMUX_BIN" list-sessions -F '#{session_name}	#{session_id}' 2>/dev/null \
    | awk -F '\t' -v n="$SESSION" '$1 == n { print $2; exit }'
}

# kosmos#8988: how this agent's last process ended, one line "<epoch> status <N>" or "<epoch> signal <name>", beside
# the run file above (same folder, same key), so the card can say "Restarted at <time>: <why>" after the restart
# (engine/macrestart.js). Written by the agent pane's pane-died hook (arm_death_record) or, when that hook never ran, by
# the supervisor itself when it finds the pane dead (record_dead_pane). Prints the path, or nothing.
# Only for the default Kosmos: an agent in a named one (KOSMOS_WORLD) is filed under another name and data folder than
# the board's card reads (the run file has the same split today, #5154), so it gets no death record rather than one read
# on another agent's card.
# A legacy -discord session is the same split: its files are named for the session, its card reads the name without it.
died_file() {
  case "$SESSION" in *-discord) return 0 ;; esac
  if [ -n "${KOSMOS_WORLD:-}" ] && [ "${KOSMOS_WORLD}" != default ]; then return 0; fi
  runs_file died
  return 0
}
# kosmos#8988: the agent's own pane (its id, kept on the session as @kosmos_agent_pane by arm_death_record), or
# nothing when the session carries none (an older launch, another runner).
agent_pane_id() {
  local _sid _p
  _sid="$(session_id_exact)"; [ -n "$_sid" ] || return 0
  _p="$("$TMUX_BIN" show-options -t "$_sid" -v @kosmos_agent_pane 2>/dev/null)"
  case "$_p" in %[0-9]*) printf '%s\n' "$_p" ;; esac
  return 0
}
# kosmos#8988: the agent has exited and its pane is kept (remain-on-exit). With a known agent pane, that pane's own
# #{pane_dead} decides (a person's split pane, live or not, does not); without one, every pane must be dead. Only an
# answer of "1" is dead: an empty, unreadable or unexpected answer is not, since reading a live agent as dead would end
# it.
agent_dead() {
  local _p _l _s _where _look
  _p="$(agent_pane_id)"
  if [ -n "$_p" ]; then
    # Its own session first, then anywhere (a person can move a pane into another session, where it is alive): a pane
    # nowhere is gone, the hook's kill-pane (or a person's) having ended it. Twice, a second apart (this waits that second,
    # at the only answer here that ends an agent: tmux can be mid-move). The hook closes the agent's own pane only, and
    # end_dead_session ends what a person's other panes leave.
    for _look in 1 2; do
      for _where in here all; do
        if [ "$_where" = here ]; then _s="$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_id} #{pane_dead}' 2>/dev/null)" || return 1
        else _s="$("$TMUX_BIN" list-panes -a -F '#{pane_id} #{pane_dead}' 2>/dev/null)" || return 1; fi
        [ -n "$_s" ] || return 1
        while IFS= read -r _l; do
          case "$_l" in "$_p 1") return 0 ;; "$_p "*) return 1 ;; esac
        done <<EOF
$_s
EOF
      done
      [ "$_look" = 2 ] || sleep 1
    done
    return 0
  fi
  # No known pane (an older launch, another runner): every pane dead, in a session that is ours.
  session_all_dead && [ "$("$TMUX_BIN" show-options -t "$TARGET:" -v @kosmos_agent 2>/dev/null)" = "$SESSION" ]
}
# End the dead agent's session, as the next launch and the wait loop do (the hook closes only its pane): its own pane by id first, since a session a person grouped with it (or a
# window linked elsewhere) shares that pane and would keep it, dead, after a kill-session.
end_dead_session() {
  local _p
  _p="$(agent_pane_id)"
  [ -n "$_p" ] && "$TMUX_BIN" kill-pane -t "$_p" 2>/dev/null
  "$TMUX_BIN" kill-session -t "$TARGET" 2>/dev/null
}
# The agent has stopped: record how (looking again once for a pane tmux has not finished reporting), then end what is
# left of its session.
end_dead_agent() {
  say "$SESSION: its agent has exited; ending what is left of its session so it can be started again"
  record_dead_pane || { sleep 1; record_dead_pane || true; }
  end_dead_session
}
# Every pane of this session is dead (see agent_dead).
session_all_dead() {
  local _d _l
  _d="$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_dead}' 2>/dev/null)" || return 1
  [ -n "$_d" ] || return 1
  while IFS= read -r _l; do [ "$_l" = 1 ] || return 1; done <<EOF
$_d
EOF
  return 0
}
# kosmos#8988: the dead agent pane's own exit, written as the hook writes it, for a Claude agent only (its card's words).
record_dead_pane() {
  [ "$RUNNER" = claude ] || return 0
  local _f _line _p _all _l
  _f="$(died_file)"; [ -n "$_f" ] || return 0
  _p="$(agent_pane_id)"
  _all="$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_id} #{pane_dead} #{pane_dead_time} #{?pane_dead_signal,signal,status} #{?pane_dead_signal,#{pane_dead_signal},#{pane_dead_status}}' 2>/dev/null)"
  _line=""
  while IFS= read -r _l; do
    if [ -n "$_p" ]; then case "$_l" in "$_p 1 "*) _line="${_l#"$_p 1 "}"; break ;; esac
    else case "$_l" in %[0-9]*" 1 "*) _line="${_l#* 1 }"; break ;; esac; fi
  done <<EOF
$_all
EOF
  # A dead pane with no exit yet (tmux can mark it dead before it has the status or time) asks for another look: 1.
  case "$_line" in
    [0-9]*' status '[0-9]*|[0-9]*' signal '[a-zA-Z0-9]*) { printf '%s\n' "$_line" > "$_f"; } 2>/dev/null; return 0 ;;
    '') return 0 ;;   # no dead pane of the agent's here (the hook has ended it, and wrote this)
    *) return 1 ;;
  esac
}

# launchd appends to that log forever, and a persistently failing start writes a
# line every 30 seconds for as long as the machine is on. Keep it bounded.
# ⚠️ The size is defaulted to 0 rather than used raw: an unreadable file makes
# `wc` print nothing, and `[ "" -gt N ]` is a bash error -- written, of course,
# into the very log this is managing.
if [ -n "$LOG" ] && [ -f "$LOG" ]; then
  log_bytes=$(wc -c < "$LOG" 2>/dev/null | tr -d ' ')
  if [ "${log_bytes:-0}" -gt 1048576 ] 2>/dev/null; then
    : > "$LOG"
  fi
fi

# ── the session ──────────────────────────────────────────────────────────────
#
# ⚠️ Only ever clear a session that is OURS.
#
# This runs at every login and after every crash, so a person who happened to
# have a tmux session of this name would have had it destroyed by a job
# installed weeks earlier. The board refuses to act on any pane it cannot tie to
# a name; a script that kills one is that rule broken from the outside.
#
# The claim is the tie. If something else holds the name we WAIT rather than
# exit: exiting would have launchd restart us every 30 seconds, and waiting
# recovers on its own the moment that session ends.
adopt=
RUN_INSTANCE=""   # #4530: which run's sender token this supervisor retires when the run ends
RUN_STARTED=0     # #4530: set once this launch's session exists (launch_pane)
warned=0
waited=0
# ⚠️ SEAMS, defaulted to the shipped behaviour: the poll interval exists so
# the wait loop is TESTABLE at all (tools/test-supervisor-wait.sh drives it
# in seconds; nothing else should ever set it), and the escalation cadence
# is how often the not-ours wait says it is still waiting. 0 disables the
# escalation, which nothing should do outside a test of the quiet arm.
POLL_SECS="${AGENT_WORKFORCE_WAIT_POLL_SECS:-5}"
ESCALATE_SECS="${AGENT_WORKFORCE_WAIT_ESCALATE_SECS:-600}"
# kosmos#9574: the pause between the two "session gone" answers below, before the run's token is retired. A seam
# for tests that run this script to its end against a fake tmux (each paid the 2 s); nothing else should set it.
# One to three digits, else the shipped 2 (a 20-digit value would make sleep refuse and skip the pause).
case "${AGENT_WORKFORCE_GONE_RECHECK_SECS:-}" in ''|*[!0-9]*|????*) GONE_RECHECK_SECS=2 ;; *) GONE_RECHECK_SECS="$AGENT_WORKFORCE_GONE_RECHECK_SECS" ;; esac
_kosmos_supervisor_tmux   # #2955: before the first look, so every look below reads the live server
while "$TMUX_BIN" has-session -t "$TARGET" 2>/dev/null; do
  if [ "$("$TMUX_BIN" show-options -t "$TARGET:" -v @kosmos_agent 2>/dev/null)" = "$SESSION" ]; then
    # Ours -- but do not throw away a HEALTHY one. This file can be run by hand,
    # and an unconditional kill meant doing so destroyed the live agent and
    # everything it remembered.
    #
    # ⚠️ IF WE CANNOT SEE INSIDE IT, WE DO NOT TOUCH IT. An empty answer used to
    # mean "every pane is a shell", so a tmux that failed to answer became a
    # reason to destroy a session we had just confirmed is ours -- "I cannot see
    # it" converted into "it is dead", which is the one inversion this whole
    # codebase is written against.
    #
    # ⚠️ -s, so this asks about the whole SESSION. Without it tmux resolves the
    # target as a WINDOW, so a split window or a second window with a shell in
    # it read as "crashed" and the live agent was killed at the next login.
    # kosmos#8988: a pane kept after its process exited (remain-on-exit, which this script sets for the death
    # record) still names its last command, so the allowlist below would read a dead Claude as alive and watch it
    # forever. A session whose agent pane is dead crashed: its exit is recorded and it is replaced.
    if agent_dead; then
      end_dead_agent
      break
    fi
    panes=$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_current_command}' 2>/dev/null)
    if [ -z "$panes" ]; then
      say "could not read what is running in $SESSION -- leaving it alone"
      adopt=1
      break
    fi
    alive=0
    while read -r pane_cmd; do
      # ⚠️ AN ALLOWLIST, matching status.js's isClaudeCommand, NOT a list of
      # shells to exclude. A crashed agent whose remaining pane holds vim, less,
      # ssh or python3 is not Claude, but a denylist of six shell names says it
      # is -- so the script adopts a dead agent and sits in the supervision loop
      # forever, and launchd's KeepAlive can never recover it because the job
      # looks healthy.
      #
      # ⚠️ A REGEX, not a glob: the glob [0-9]*.[0-9]*.[0-9]* also matches
      # 1.2.3.4 and 1a.2b.3c, while status.isNativeClaude is exactly three
      # numeric segments. A looser copy of a definition, beside a comment
      # claiming they are the same, in the place where being loose means
      # supervising a dead agent forever.
      # ⚠️ codex/codex.exe joined the allowlist with #245, mirroring
      # status.js's isCodexCommand the way the claude entries mirror
      # isClaudeCommand. Without them, a LIVE codex agent's pane reads as
      # "every pane is a shell: it crashed" and this script kills it.
      # #3568: agy (Antigravity) for the same reason, mirroring status.js's isAntigravityCommand.
      # #3953: grok-native/grok/grok.exe, mirroring status.js's isGrokCommand
      # (supervisor.adopt-grok-3953.test.js runs this against every name it accepts).
      if [[ "$pane_cmd" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] \
        || [ "$pane_cmd" = claude ] || [ "$pane_cmd" = claude.exe ] || [ "$pane_cmd" = node ] \
        || [ "$pane_cmd" = codex ] || [ "$pane_cmd" = codex.exe ] || [ "$pane_cmd" = agy ] || [ "$pane_cmd" = grok-native ] || [ "$pane_cmd" = grok ] || [ "$pane_cmd" = grok.exe ]; then
        alive=1
      fi
    done <<EOF
$panes
EOF
    if [ "$alive" -eq 1 ]; then
      say "$SESSION is already running -- leaving it alone and watching it"
      adopt=1
      break
    fi
    # Every pane is a shell: it crashed. Replace it.
    "$TMUX_BIN" kill-session -t "$TARGET" 2>/dev/null
    break
  fi
  if [ "$warned" -eq 0 ]; then
    say "a session called $SESSION is already running and is not ours -- waiting rather than killing it"
    warned=1
  fi
  sleep "$POLL_SECS"
  # ⚠️ A WAIT THAT CAN FAIL MUST BE ABLE TO SAY SO (#579). The not-ours arm
  # used to warn ONCE and then wait in silence, unbounded: a leaked test
  # session held the name `bl2` for 19.8 hours and the log carried one
  # warning and 14,225 has-session traces -- launchd said running, the
  # process WAS running, and the agent never started. Waiting stays right
  # (exiting makes launchd respawn us every 30 seconds, and the name may be
  # somebody's real work we must not kill); waiting SILENTLY was the
  # defect. So the wait now escalates on a slow cadence, NAMING how long it
  # has been and what is holding the name, so a log tail shows the blockage
  # rather than only line 2 of 14,226 -- and it never quietly gives up,
  # because a silent timeout is the same defect with a shorter duration.
  waited=$((waited + POLL_SECS))
  if [ "$ESCALATE_SECS" -gt 0 ] 2>/dev/null && [ "$waited" -ge "$ESCALATE_SECS" ] && [ $((waited % ESCALATE_SECS)) -lt "$POLL_SECS" ]; then
    holder=$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_current_command}' 2>/dev/null | tr '\n' ' ')
    say "STILL WAITING after $((waited / 60)) minutes: the session name $SESSION is held by a session we did not create (running: ${holder:-unreadable}). $SESSION cannot start until that session ends. If it is a leftover, close or kill it by hand; we will not, because it may be somebody's real work."
  fi
done

# #4530: where the engine (sendertoken.js) and a node are, for the mint at launch AND the
# retire when the run ends. One resolver, both callers: the retire also runs on the adopt
# path, which never enters the launch block below. Sets _app, _eng and NODE_BIN.
resolve_token_engine() {
  _app="$(cd "$(dirname "$0")/.." 2>/dev/null && pwd || true)"
  # \U0001f6d1 #1139: TWO CANDIDATES, BECAUSE THE COPY THAT RUNS HAS NO `engine/`.
  # `$_app/engine` is true in a checkout and in the bundle, and FALSE for every
  # real agent: `installSupervisor` copies this script to SUPPORT_DIR/bin, and
  # SUPPORT_DIR has `bin/` and nothing else. Measured -- the installed copy
  # minted 0 while the identical file from a checkout minted 2, same
  # invocation, same environment, only `dirname $0` differing. So no agent had
  # ever received a token.
  #
  # There is no relative path from Application Support to wherever the app is
  # installed, so the location has to come FROM THE BOARD. It writes
  # `engine-path` beside this script in the same refresh that installs it,
  # which means existing agents are fixed at the next board start with no
  # plist rewrite -- their launchd jobs are never rewritten, so anything
  # riding the argument vector would have reached new agents only.
  _eng=""
  if [ -n "$_app" ] && [ -f "$_app/engine/sendertoken.js" ]; then
    _eng="$_app/engine"
  else
    _ptr="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)/engine-path"
    if [ -f "$_ptr" ]; then
      _cand="$(cat "$_ptr" 2>/dev/null || true)"
      if [ -n "$_cand" ] && [ -f "$_cand/sendertoken.js" ]; then _eng="$_cand"; fi
    fi
  fi
  # #1911: RESOLVE NODE ONCE, for every shell call below that needs it -- the
  # mint (this block) and the codex-dismiss shim further down (both are in this
  # same `if [ -z "$adopt" ]` scope, so NODE_BIN reaches both). The bundled node
  # beside the engine is the ONLY node on a Kosmos-only host: no Homebrew, and
  # the launchd PATH is just /usr/bin:/bin:/usr/sbin:/sbin. A source checkout
  # falls through to the PATH node. A bare `node` fails on a user machine -- the
  # #1911 class -- and the dismiss below used exactly that; one resolver, both
  # callers, so the next shell wrapper cannot repeat it.
  #
  # The bundled node first, the same one install/kosmos uses; each candidate is
  # tested -x before use, never a guess.
  #
  # \U0001f6d1 #1897: DERIVE NODE FROM $_eng, NOT $_app -- this is #1139 one
  # variable over. $_app is `dirname($0)/..`, which is SUPPORT_DIR for every
  # real agent (the supervisor is installed to SUPPORT_DIR/bin), so
  # `$_app/../runtime/bin/node` pointed at ~/Library/Application Support/runtime,
  # which does not exist. With no `node` on the agent's launchd PATH either,
  # BOTH candidates were empty and the mint never ran -- no installed agent ever
  # got a token, on any launch. $_eng is the engine the pointer already resolves
  # correctly (KOSMOS_HOME/app/engine), and install/kosmos lays runtime beside
  # app (setup.sh: `for part in bin app runtime`), so the bundled node is
  # `$_eng/../../runtime/bin/node` -- true in the installed layout AND in the
  # bundle (app/engine/../../runtime == bundle/runtime). $_eng may be empty (no
  # engine, no pointer), in which case the bundled candidate expands away and
  # only the PATH node is tried.
  NODE_BIN=""
  for _n in "${_eng:+$_eng/../../runtime/bin/node}" "$(command -v node 2>/dev/null || true)"; do
    [ -n "${_n:-}" ] && [ -x "$_n" ] && { NODE_BIN="$_n"; break; }
  done
}

# The name the board files this agent under, and so the key its sender tokens live
# under: the session minus a +world suffix, then minus -discord. #1704: the +world strip
# comes FIRST, because a world id can end in `-discord` (CLEAN_ID allows it), so a
# -discord strip before the +world parse would mangle `sales-bot+qa-discord`.
token_roster_name() {
  _tr="$SESSION"
  if [ -n "${KOSMOS_WORLD:-}" ]; then _tr="${_tr%+"$KOSMOS_WORLD"}"; fi
  printf '%s' "${_tr%-discord}"
  unset _tr
}

# #4530: the sender-token store, from the shell. `retire` drops THIS run's token
# (RUN_INSTANCE); `sweep` drops every other token this session's launches were minted for,
# keeping this run's. Best effort and silent, like the mint: it must never be the
# reason a supervisor fails. The world's roots are applied here only when the launch
# block did not already export them (the adopt path): applying them twice would nest
# one world inside another. Before this, a Mac never retired a run's token, so every
# past launch stayed a valid credential until 32 newer ones pushed it out.
token_store() {
  [ -n "${RUN_INSTANCE:-}" ] || return 0
  if [ -z "${_eng:-}" ] || [ -z "${NODE_BIN:-}" ]; then resolve_token_engine; fi
  [ -n "${_eng:-}" ] && [ -n "${NODE_BIN:-}" ] || return 0
  "$NODE_BIN" -e '
    try {
      const [eng, op, name, instance, applied, session, untagged] = process.argv.slice(1);
      if (applied !== "1" && process.env.KOSMOS_WORLD) {
        try { require(eng + "/worlds.js").applyAgentWorldEnv(process.env); } catch (e) { /* the default roots, as the mint falls back */ }
      }
      const s = require(eng + "/sendertoken.js");
      const r = op === "sweep" ? s.retireLauncher(name, "supervisor:" + session, instance, { untagged: untagged === "1" }) : s.retire(name, instance);
      if (!r || !r.ok) process.stdout.write((r && r.because) || "failed");
    } catch (e) { process.stdout.write("failed"); }
  ' "$_eng" "$1" "$(token_roster_name)" "$RUN_INSTANCE" "${_world_applied:-0}" "$SESSION" "${2:-0}" 2>/dev/null || true
}

# #4530: the -discord twin (`sam` beside `sam-discord`) shares this agent's token file
# (token_roster_name strips -discord), so a sweep of untagged tokens must not run while it may be live.
twin_session_may_live() {
  _tb="$(token_roster_name)"; _tw=""
  if [ -n "${KOSMOS_WORLD:-}" ]; then _tw="+$KOSMOS_WORLD"; fi
  _tt="$_tb$_tw"; [ "$SESSION" = "$_tt" ] && _tt="$_tb-discord$_tw"
  _tl="$("$TMUX_BIN" list-sessions -F '#{session_name}' 2>/dev/null)" || { unset _tb _tw _tt _tl; return 0; }
  # awk's own exit IS the answer here (found or not); a here-string, not a pipe, so the #632 hook reads it as that.
  awk -v n="$_tt" '$0 == n { f = 1 } END { exit f ? 0 : 1 }' <<<"$_tl"; _twrc=$?
  unset _tb _tw _tt _tl
  return $_twrc
}
retire_run_token() {
  [ -n "${RUN_INSTANCE:-}" ] || return 0
  _why="$(token_store retire)"
  [ -n "$_why" ] && say "$SESSION: the ended run's sender token could not be retired ($_why); the next launch retires it"
  RUN_INSTANCE=""
  unset _why
}

# --dangerously-skip-permissions is not optional for an unattended agent.
# Without it the agent starts, looks healthy, and freezes forever on its first
# permission prompt with nobody there to answer it.
#
# ⚠️ Exit on failure, because the claim below must never land on a session we
# did not make. The name can be taken between the check above and this line, and
# stamping @kosmos_agent onto somebody else's session would make the NEXT run of
# this script recognise it as ours and kill it.
if [ -z "$adopt" ]; then
  # #5154: this supervisor is about to LAUNCH (not adopt), so the attempt is a run to count. Written first, before any
  # `exit 1` below (review 1: a launch that fails early, a missing runner say, is the likeliest day-one loop, and it
  # never reached the watch loop). A run whose end line never comes ends at the next start (engine/crashloop.js).
  record_run start
  # ⚠️ The model flag is appended ONLY when a model was chosen, as two more
  # quoted arguments -- never interpolated into a string this file's header
  # forbids. An empty MODEL adds nothing and the runner picks its own default.
  #
  # Per-runner autonomy flags, same posture both ways: an unattended agent
  # that stops on its first permission prompt freezes forever with nobody
  # there to answer it. codex's spelling of claude's
  # --dangerously-skip-permissions is --dangerously-bypass-approvals-and-
  # sandbox; its model flag is -m.
  # What the launchd job knows that the pane must too (#577, #540). tmux
  # does NOT hand a client's environment to a session it makes on an
  # already-running server (probed: 0 of 1 variables arrive), and when THIS
  # job is what starts the server, tmux_new_session drops them first
  # (kosmos#11387). So each of these rides new-session's -e or the pane
  # never sees it: the board it belongs to (KOSMOS_PORT), and the account it
  # runs on (CLAUDE_CONFIG_DIR for claude, CODEX_HOME for codex). Absent
  # means the default, the plist's own rule, so nothing is passed for it.
  PANE_ENV=()
  RESTORED_WORLD=""   # kosmos#5536 4c-1: 1 when KOSMOS_WORLD is a world a restore made (set after the world block)
  ENDPOINT_ARGS=()   # #5977: set by the codex block for a Qwen account; empty means the OpenAI launch
  SECRET_ENV=()
  SECRET_ENTRY=()
  SECRET_FILE=""
  _LAUNCH_TOKEN=""
  _LAUNCH_TOKEN_ONLY=""
    # ── #570: the sender token, minted HERE because this is the launch ──────
    #
    # `/api/report` learns who is reporting by handing `from_pane` to tmux. A
    # Windows agent has no pane and neither does an SDK runner, so #1000 added
    # a token arm: Kosmos mints, the agent presents, the route maps it back.
    # Nothing minted, so the arm was inert. This is the minting half.
    #
    # 🔑 PER LAUNCH, NOT PER AGENT (#1027). The token names which RUN this is,
    # so two live runs of one agent are distinguishable instead of interleaving
    # anonymously into one record.
    #
    # ⚠️ IT MUST NOT RIDE secrets/env/ ABOVE. That directory is per-MACHINE and
    # is copied into every agent's pane by name; a sender token there would hand
    # every agent on this Mac the same identity and undo #1000 entirely.
    #
    # 🛑 EVERY FAILURE PATH LEAVES THE AGENT STARTING NORMALLY. This file's own
    # header is the reason: a mistake here respawns every agent every thirty
    # seconds forever with nothing anywhere saying why. So no new argument, no
    # `set -e` reliance, and an unmintable token simply means no token entrypoint
    # and today's pane-derived identity. A missing token costs attribution; a broken
    # launch costs the fleet.
    KOSMOS_AGENT_TOKEN=""
    resolve_token_engine
    # ── kosmos#5536 4c-1: A WORLD A RESTORE MADE ────────────────────────────
    # Its projects keep their own .git, whose core.hooksPath and core.fsmonitor run commands
    # when the provider runs git there, and those came from the backup. engine/restoreworld.js
    # isRestoredWorld is the one test; any doubt reads as restored (it fails closed, and so does
    # this: a throw, no answer, or no engine or node to ask with is "1" for a named world). It runs BEFORE the world block below, while this shell's
    # roots are still the real base: that block exports the world's roots without the marker that
    # records the originals, so a check after it reads the world folder as the base, finds no
    # world there and answers "not restored" (the first version did exactly that; its test caught
    # it). Kept in a shell variable, NEVER exported: it is about this agent's world alone.
    # It rides only this pane's -e, below.
    if [ -n "${KOSMOS_WORLD:-}" ] && [ "$KOSMOS_WORLD" != default ]; then
      if [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ -f "$_eng/restoreworld.js" ]; then
        RESTORED_WORLD="$("$NODE_BIN" -e '
          try {
            const w = require(process.argv[1] + "/worlds.js");
            const r = require(process.argv[1] + "/restoreworld.js");
            const base = w.baseRoot(w.preWorldEnv(process.env));
            process.stdout.write(r.isRestoredWorld(base, { id: process.env.KOSMOS_WORLD }) ? "1" : "0");
          } catch (e) { process.stdout.write("1"); }
        ' "$_eng" 2>/dev/null || true)"
        [ "$RESTORED_WORLD" = 0 ] || RESTORED_WORLD=1
      else
        RESTORED_WORLD=1   # a named world this launch cannot check reads as restored (an engine or node gone)
      fi
    fi
    # The mark also beside the agent's own folder: a restored agent lives at <world>/workers/<name> (finishRestoreWorld
    # moves it there), with the mark at <world>/restored-world.json. This needs no base, so a launch whose environment
    # names another base than the board that made the world still sees it. The name is restoreworld.js's RESTORED_MARK
    # (a test pins the two equal).
    # Absolute paths only (a relative one would be read from this shell's cwd), and -L too, so a mark that is a link
    # counts as present, as isRestoredWorld's lstat does.
    case "${WORKDIR:-}" in
      /*) _mark="$(dirname "$(dirname "$WORKDIR")")/restored-world.json"
          if [ "$RESTORED_WORLD" != 1 ] && { [ -e "$_mark" ] || [ -L "$_mark" ]; }; then RESTORED_WORLD=1; fi
          unset _mark ;;
    esac
    # ── #1704: THIS AGENT'S KOSMOS ──────────────────────────────────────────
    # The plist set KOSMOS_WORLD for a named world (absent = the default world).
    # Resolve it into this world's store roots ONCE, here, and export them, so
    # (1) the mint below lands the sender token in the WORLD's store (requiring
    # sendertoken.js freezes store.ROOT, so the roots must be set first), and
    # (2) the pane can be handed the world's roots explicitly further down -- a
    # tmux pane does NOT inherit this supervisor's environment on the shared
    # server (measured), so the world has to be pushed with `-e`.
    # ⚠️ `< <(...)` process substitution, NOT a pipe: the `export` must run in
    # THIS shell, and a `| while` would run it in a subshell and lose them.
    if [ -n "${KOSMOS_WORLD:-}" ] && [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ -f "$_eng/worlds.js" ]; then
      while IFS='=' read -r _wk _wv; do
        [ -n "$_wk" ] && export "$_wk=$_wv"
      done < <("$NODE_BIN" -e '
        try {
          const w = require(process.argv[1]);
          w.applyAgentWorldEnv(process.env);   // KOSMOS_WORLD -> the world roots
          for (const k of ["AGENT_WORKFORCE_DATA","AGENT_WORKFORCE_PROJECTS","AGENT_WORKFORCE_WORKERS"]) {
            if (process.env[k]) process.stdout.write(k + "=" + process.env[k] + "\n");
          }
        } catch (e) { /* an unenterable world must not fail the launch: nothing is
          exported, so this pane and the mint below both fall back to the default
          store roots -- one consistent unit for everything that reads store.ROOT
          (the hooks, the kosmos CLI, the token). The one reader of KOSMOS_WORLD
          itself is the x-kosmos-world header (#1704 PR2), which still names this
          world, and that disagreement is harmless: the default board answers 421,
          the send is kept in the DEFAULT outbox those roots point at, and that
          same board drains it within a minute -- where the send went before, just
          later. KOSMOS_WORLD rides from a create.js-validated plist, so this is
          defence, not an expected path. */ }
      ' "$_eng/worlds.js" 2>/dev/null || true)
    fi
    # #4530: this block has settled the world's roots for this shell (exported, or the
    # default if it could not), so the retire at the end must not apply them again.
    _world_applied=1
    # The mint needs BOTH the engine (for sendertoken.js) and a node. No engine
    # means no token rather than a broken one (the control the test asserts).
    if [ -n "$_eng" ] && [ -n "$NODE_BIN" ]; then
      # ⚠️ THE ROSTER NAME, NOT THE TMUX SESSION. Tokens are keyed on the name
      # the board files an agent under, which `status.js` derives as the session
      # minus its `-discord` suffix. Minting under the raw session name would key
      # the file where `resolve` never looks.
      # #1704: SESSION is the launch KEY (name+world for a named world); the
      # roster and token name is the BARE agent name. Strip the +world suffix
      # FIRST, then -discord -- a world id can end in `-discord` (CLEAN_ID allows
      # it), so a -discord strip before the +world parse would mangle
      # `sales-bot+qa-discord` into `sales-bot+qa`.
      _roster="$(token_roster_name)"
      # #4530: tagged with THIS session, so once this run's session exists the earlier
      # runs it was minted for can be retired (after the claim, below). Not at mint time:
      # a launch that mints and then loses the race for the session name must not cut
      # off the run that won it. The instance comes back beside the token so this run can
      # retire its own when it ends. Two words: token, instance.
      _minted="$("$NODE_BIN" -e '
        try {
          const s = require(process.argv[1]);
          const r = s.mint(process.argv[2], { launcher: "supervisor:" + process.argv[3] });
          if (r && r.ok) process.stdout.write(r.token + (r.instance ? " " + r.instance : ""));
        } catch (e) { /* a mint is never worth a failed launch */ }
      ' "$_eng/sendertoken.js" "$_roster" "$SESSION" 2>/dev/null || true)"
      KOSMOS_AGENT_TOKEN="${_minted%% *}"
      case "$_minted" in *" "*) RUN_INSTANCE="${_minted#* }" ;; esac
      case "${RUN_INSTANCE:-}" in ''|*[!0-9a-f]*) RUN_INSTANCE="" ;; esac
      unset _minted
    fi
    # Only a hex token is a token. Anything else -- a stray warning on stdout, a
    # partial write -- is discarded rather than exported, because a malformed
    # value in the pane is worse than an absent one.
    case "${KOSMOS_AGENT_TOKEN:-}" in
      ''|*[!0-9a-f]*) KOSMOS_AGENT_TOKEN="" ;;
    esac
    if [ -n "$KOSMOS_AGENT_TOKEN" ]; then
      SECRET_ENV+=("KOSMOS_AGENT_TOKEN=$KOSMOS_AGENT_TOKEN")
      # #4491: the pilot switch, for an agent the person listed in agent-token-only.json (sendertoken.tokenOnlyFor).
      # Only beside a real token: the switch means "present your own token alone", which needs one. Any failure
      # here leaves the switch off, today's behaviour, and never fails the launch.
      if [ -n "${_roster:-}" ] && [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ "$("$NODE_BIN" -e '
          try { process.stdout.write(require(process.argv[1]).tokenOnlyFor(process.argv[2]) ? "1" : ""); } catch (e) { /* off */ }
        ' "$_eng/sendertoken.js" "$_roster" 2>/dev/null || true)" = "1" ]; then
        SECRET_ENV+=("KOSMOS_AGENT_TOKEN_ONLY=1")
        _LAUNCH_TOKEN_ONLY=1   # for Antigravity's launch-time report too, beside _LAUNCH_TOKEN
        # #4491 review 22: write (or confirm) its guard now, before it starts, so an agent listed after the board
        # started is not run unguarded until the next board start. Unchanged guards are not rewritten. A guard that
        # cannot be written is said in this log; the launch goes on, as the switch's other failures do.
        if [ -f "$_eng/setup-assistant.js" ]; then
          # #5516: the PATH the pane would start with (this job's: tmux gives a new session the PATH of the client that
          # makes it), with empty and relative entries removed, is given to the pane (tmux_new_session) AND to the
          # guard, so the guard covers exactly the folders the pane uses. kosmos#10231: the tool folder goes into it
          # too, before the cleaner (it is already in this job's PATH for claude; with_tool_dirs adds it once).
          _guard_path="$PATH"
          _guard_path="$(abs_path_only "$(with_tool_dirs "$_guard_path")" "$WORKDIR")"
          # Review 5: only for claude, the one runner the guard covers; the others keep their own PATH line (one key).
          [ "$RUNNER" = claude ] && PANE_ENV+=(-e "PATH=$_guard_path")
          # Review 20: the launch-secrets base, only when there is one (never a bare /launch-secrets).
          _ls_base="${AGENT_WORKFORCE_DATA:-${_app:-}}"
          # Review 8: and the folders of claude and tmux, which this script starts by absolute path (from the plist);
          # review 11: and the engine and node as THIS script spells them (the guard's own are resolved); review 13: and
          # the launch-secrets folder the pane entry reads its names from (the same spelling prepare_secret_entry uses).
          KOSMOS_GUARD_PANE_PATH="$_guard_path" KOSMOS_GUARD_RUN_DIRS="$(dirname "$CLAUDE"):$(dirname "$TMUX_BIN"):$_eng:$(dirname "$NODE_BIN")" KOSMOS_GUARD_CONFIG_DIRS="${_ls_base:+$_ls_base/launch-secrets}:$(held_dir)" KOSMOS_GUARD_RUN_PROGS="$CLAUDE:$TMUX_BIN:$NODE_BIN" "$NODE_BIN" -e '
            try {
              const out = require(process.argv[1]).refreshTokenOnlyGuards({ only: process.argv[2] });
              for (const u of out.unguarded) process.stderr.write("#4491: " + u.name + " is listed token-only but is NOT guarded: " + u.because + "\n");
            } catch (e) { process.stderr.write("#4491: the token-only guard could not be checked at launch: " + ((e && e.message) || e) + "\n"); }
          ' "$_eng/setup-assistant.js" "$_roster" || true
          unset _guard_path _ls_base
        else
          echo "#4491: $_roster is listed token-only but its guard could not be checked at launch (no setup-assistant.js)" >&2
        fi
      fi
      # Kept only in this shell for Antigravity's one launch-time status report.
      _LAUNCH_TOKEN="$KOSMOS_AGENT_TOKEN"
    elif [ -n "${_roster:-}" ]; then
      # #5516 review 20: no token this launch, so the token-only switch, the cleaned pane PATH and the launch-time guard
      # refresh above are all skipped. Said, so a listed agent is not launched on the board's last guard in silence.
      echo "#5516: no sender token was minted for $_roster this launch; if it is listed token-only, its launch PATH guard was not refreshed (the board's last one stands)" >&2
    fi
    KOSMOS_AGENT_TOKEN=""

  add_launch_secret() {
    case "${1:-}" in
      ''|*[!A-Z0-9_]*|[0-9]*)
        say "$SESSION: a launch secret was not handed to the agent (invalid variable name)"
        return 0
        ;;
    esac
    # One assignment per line. Refuse a malformed inherited value rather than
    # letting it invent another variable in the child environment.
    case "${2:-}" in
      '') return 0 ;;
      *$'\n'*|*$'\r'*)
        say "$SESSION: $1 was not handed to the agent (value has a line break)"
        return 0
        ;;
    esac
    SECRET_ENV+=("$1=$2")
  }

  remove_launch_secret() {
    _secret_kept=()
    for _secret_item in ${SECRET_ENV[@]+"${SECRET_ENV[@]}"}; do
      case "$_secret_item" in "$1="*) ;; *) _secret_kept+=("$_secret_item") ;; esac
    done
    SECRET_ENV=(${_secret_kept[@]+"${_secret_kept[@]}"})
    unset _secret_kept _secret_item
  }

  prepare_secret_entry() {
    [ "${#SECRET_ENV[@]}" -gt 0 ] || return 0
    _supervisor_dir="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)"
    _supervisor_self="${_supervisor_dir:+$_supervisor_dir/$(basename "$0")}" # absolute path to this installed script
    if [ -z "$_supervisor_self" ] || [ ! -r "$_supervisor_self" ]; then
      for _secret_item in ${SECRET_ENV[@]+"${SECRET_ENV[@]}"}; do
        say "$SESSION: ${_secret_item%%=*} was not handed to the agent (the launch entrypoint is unavailable)"
      done
      return 0
    fi
    _launch_secret_dir="${AGENT_WORKFORCE_DATA:-$_app}/launch-secrets"
    _old_umask="$(umask)"
    umask 077
    if mkdir -p "$_launch_secret_dir" 2>/dev/null && chmod 700 "$_launch_secret_dir" 2>/dev/null; then
      SECRET_FILE="$(mktemp "$_launch_secret_dir/agent-secrets.XXXXXX" 2>/dev/null || true)"
    fi
    if [ -n "$SECRET_FILE" ] && printf '%s\n' "${SECRET_ENV[@]}" > "$SECRET_FILE" 2>/dev/null \
      && chmod 600 "$SECRET_FILE" 2>/dev/null; then
      SECRET_ENTRY=(/bin/bash "$_supervisor_self" --pane-entry "$SECRET_FILE")
    else
      [ -n "$SECRET_FILE" ] && rm -f -- "$SECRET_FILE" 2>/dev/null || true
      SECRET_FILE=""
      for _secret_item in ${SECRET_ENV[@]+"${SECRET_ENV[@]}"}; do
        say "$SESSION: ${_secret_item%%=*} was not handed to the agent (the private handoff could not be built)"
      done
    fi
    umask "$_old_umask"
    unset _old_umask _launch_secret_dir _supervisor_dir _supervisor_self _secret_item
  }

  cleanup_launch_secrets() {
    [ -n "${SECRET_FILE:-}" ] && rm -f -- "$SECRET_FILE" 2>/dev/null || true
    [ -n "${COMPAT_TMP:-}" ] && rm -f -- "$COMPAT_TMP" 2>/dev/null || true   # #7206 review 1
    # #4530: a launch that minted and then never started its session (every `|| exit 1`
    # below, or losing the name to another launch) leaves a token no run holds.
    # ⚠️ RUN_STARTED is set by EVERY path that creates the session: launch_pane, and the
    # Antigravity arm, which calls new-session itself. A new such path must set it too, or
    # its live run loses its token here (supervisor.retire-token-4530 runs both).
    if [ "${RUN_STARTED:-0}" != 1 ]; then
      retire_run_token
      # #5154 review 2: a launch that never made its session FAILED, so its run gets a real end line here (every
      # `|| exit 1` of the launch block reaches this trap). A start with NO end line (a TERM or bootout of a live run)
      # is not counted as a crash (engine/crashloop.js), so this line is what makes a failing launch count.
      record_run end
    fi
  }
  trap cleanup_launch_secrets EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM

  launch_pane() {
    prepare_secret_entry
    # #7206 review 2: a vendor account's key travels only as a launch secret. If that handoff could not be built, the
    # pane would run with the vendor's address and NO key of its own, and any token in tmux's global environment would
    # be sent to the vendor instead. Refuse rather than launch.
    if [ "${COMPAT_KEYED:-0}" = 1 ] && [ "${#SECRET_ENTRY[@]}" -eq 0 ]; then
      say "$SESSION: its provider key could not be handed to the agent privately; the agent was not started"
      return 1
    fi
    # #4530: marked started BEFORE new-session and unmarked if it fails. bash holds a trapped
    # SIGTERM until new-session returns, so marking after it would let a stop during the call
    # (long when it starts the tmux server) retire a run that now exists. Marked early, the
    # worst case is a token kept for a run that never started, which the next launch sweeps.
    RUN_STARTED=1
    tmux_new_session -d -s "$SESSION" -c "$WORKDIR" ${PANE_ENV[@]+"${PANE_ENV[@]}"} \
      ${SECRET_ENTRY[@]+"${SECRET_ENTRY[@]}"} "$@" || { _nrc=$?; RUN_STARTED=0; return "$_nrc"; }
    arm_death_record
  }

  # kosmos#8988: the AGENT'S OWN PANE (its id, never the window or session: a pane a person splits off must neither
  # be kept nor end the agent when it exits) is kept after its process exits, just long enough for its pane-died hook
  # to write how it ended (died_file) and close that pane, so the restart that follows is the one launchd makes today.
  # A deliberate stop (kill-session) fires no pane-died, so it is never recorded as a death. If the hook cannot be set,
  # remain-on-exit is switched back off. The wait loop and the next launch catch a hook that never ran. Best-effort.
  # The hook is one run-shell and nothing else, and every command in it is silenced: a failing hook command is a tmux
  # error with no client, which opens over the pane of whoever attaches next, in view-mode (a pane in view-mode hears
  # no Enter, so that agent goes deaf). Its kill-pane runs in that shell, on this server's own socket ($TMUX).
  arm_death_record() {
    [ "$RUNNER" = claude ] || return 0
    local _f _inner _q _sid _p _scr="" _cap
    _f="$(died_file)"; [ -n "$_f" ] || return 0
    # A quote cannot ride the hook's quoting, run-shell reads a # as a format, and a ; or \ is tmux's own syntax: no
    # record for such a path or name, as before.
    case "$_f$SESSION$TMUX_BIN" in *"'"*|*"#"*|*";"*|*\\*) return 0 ;; esac
    # The session's ID names exactly this session (a plain name falls back to a prefix match; #4530).
    _sid="$(session_id_exact)"
    if [ -z "$_sid" ]; then
      say "$SESSION: how it stops will not be recorded, since its session's id could not be read (a launch without a UTF-8 LANG reads none)"
      return 0
    fi
    _p="$("$TMUX_BIN" list-panes -s -t "$TARGET:" -F '#{pane_id}' 2>/dev/null)"
    case "$_p" in %[0-9]*) ;; *) return 0 ;; esac
    case "$_p" in *[!%0-9]*) return 0 ;; esac   # exactly one pane at launch, or nothing is armed
    "$TMUX_BIN" set-option -t "$_sid" @kosmos_agent_pane "$_p" 2>/dev/null || return 0
    "$TMUX_BIN" set-option -p -t "$_p" remain-on-exit on 2>/dev/null || return 0
    # A pane whose death tmux has not finished filling in writes nothing and is left for the supervisor (record_dead_pane
    # looks again a second later).
    # kosmos#10781 slice 3b: a pane running a held copy that exits with status 1 (as Claude Code's refusal does) also
    # keeps the last 12 non-blank lines of its visible screen and the 5 lines above it (<key>.screen, beside the died
    # file, private), read before the pane is closed; 12 is heldclaude.js's TAIL, the only lines its match reads. Any
    # status-1 exit is kept this way, refusal or not. Measured: the refusal's first line can scroll just above the
    # visible screen as the pane dies.
    # Claude Code prints Anthropic's refusal ("is required to continue") and exits, so the screen is gone by the time
    # anything else could look; the next start hands it to heldclaude.js required and removes it (held_refusal). Only
    # for a held copy: no other agent's screen is ever written down. Captured to a .tmp first, so a capture that loses
    # the race with the supervisor closing the pane leaves no file.
    case "$CLAUDE" in */claude-held/*) _scr="$(runs_file screen)" ;; esac
    case "$_scr" in *"'"*|*"#"*|*";"*|*%*|*\\*) _scr="" ;; esac   # same folder as the died file, checked the same way
    _cap=""
    [ -z "$_scr" ] || _cap="if [ -z '#{pane_dead_signal}' ] && [ '#{pane_dead_status}' = 1 ]; then ( umask 077; '$TMUX_BIN' capture-pane -p -J -S -5 -t '$_p' > '$_scr.tmp' && rm -f '$_scr' && awk 'NF' '$_scr.tmp' | tail -n 12 > '$_scr'; rm -f '$_scr.tmp' ) >/dev/null 2>&1; fi; "
    _inner="[ -n '#{pane_dead_time}' ] || exit 0; { printf '%s %s %s\\n' '#{pane_dead_time}' '#{?pane_dead_signal,signal,status}' '#{?pane_dead_signal,#{pane_dead_signal},#{pane_dead_status}}' > '$_f'; } 2>/dev/null; ${_cap}'$TMUX_BIN' kill-pane -t '$_p' >/dev/null 2>&1; true"
    _q="'$(printf '%s' "$_inner" | sed "s/'/'\\\\''/g")'"
    "$TMUX_BIN" set-hook -p -t "$_p" pane-died "run-shell $_q" 2>/dev/null \
      || { "$TMUX_BIN" set-option -pu -t "$_p" remain-on-exit 2>/dev/null   # back to what it was (a person's own setting)
           "$TMUX_BIN" set-option -u -t "$_sid" @kosmos_agent_pane 2>/dev/null; }
    return 0
  }

  # #3769 (Josh, 2026-09-25 11:54: the helper agent must never give out passwords
  # or keys): the setup guide gets NONE of the tokens Kosmos holds for the person
  # (Cloudflare, GitHub, the token doors below). It helps someone set Kosmos up and
  # needs none of them, and a key it was never given is one it cannot repeat. Known
  # by the marker the guide's folder carries from before its first start
  # (engine/setup-assistant.js guardGuideFolder, called by create.js).
  IS_SETUP_GUIDE=0
  [ -f "$WORKDIR/.kosmos-setup-guide" ] && IS_SETUP_GUIDE=1
  # A token Kosmos holds for the person (#529, Cloudflare) lives in the store
  # beside this script, mode 600, never in the plist. Read here, handed into
  # the pane, so an agent's wrangler or curl finds CLOUDFLARE_API_TOKEN set.
  _cf="$(cd "$(dirname "$0")/.." && pwd)/secrets/cloudflare.token"
  if [ "$IS_SETUP_GUIDE" = 0 ] && [ -s "$_cf" ]; then
    CLOUDFLARE_API_TOKEN="$(head -1 "$_cf")"; export CLOUDFLARE_API_TOKEN
  fi
  # GitHub's token rides the same way when the no-install door holds one
  # (#620): gh and the GitHub API read GH_TOKEN, so an agent on a Mac with
  # no keyring can still read a private repo.
  _gh="$(cd "$(dirname "$0")/.." && pwd)/secrets/github.token"
  if [ "$IS_SETUP_GUIDE" = 0 ] && [ -s "$_gh" ]; then
    GH_TOKEN="$(head -1 "$_gh")"; export GH_TOKEN
  fi
  # 🛑 THE RENDERER QUESTION, AND IT HAS TO BE SET HERE RATHER THAN IN THE JOB
  # (#1160). Claude Code offers its fullscreen renderer on first run and Josh
  # met that question on a new agent's very first screen, about half the time,
  # three reports running. The half is a server-side A/B in the runner, not
  # anything of ours. Setting a renderer preference makes the runner never ask.
  #
  # ⚠️ I FIRST PUT IT IN THE LAUNCHD JOB AND IT WAS INERT, which is exactly what
  # the block above this loop warns about in its own words: tmux does NOT hand a
  # client's environment to a session it makes on an already-running server,
  # probed at 0 of 1. The job sets it for THIS SCRIPT; only an `-e` puts it in
  # the pane where the runner reads it. A variable in the plist and not in this
  # list reaches nothing, and nothing anywhere says so.
  #
  # ⭐ AND SETTING IT HERE IS BETTER THAN THE JOB, not merely correct: a plist is
  # written once at creation and never rewritten for an existing agent, so the
  # job route reached only agents made after it shipped. The board rewrites this
  # script at every start, so EVERY agent gets it at its next launch, including
  # the ones Josh already has.
  #
  # ⚠️ CLAUDE ONLY. It is Claude Code's variable; codex has never heard of it and
  # stamping it there would be cargo that reads as deliberate to the next person.
  #
  # ⚠️ AND IT IS THE VALUE THAT CHANGES NOTHING ELSE. Every agent renders classic
  # today, so this is what they already do; the other value would move every pane
  # onto a renderer that repaints an alternate screen, which is the surface this
  # board scrapes. Measured on a private socket: an alt screen does not destroy
  # scrollback. `Does not destroy` is not a reason to move it while fixing a
  # prompt.
  # #3568: not for an Antigravity pane either; this is a Claude Code setting.
  if [ "$RUNNER" != codex ] && [ "$RUNNER" != antigravity ] && [ "$RUNNER" != muse ]; then   # #3939: nor Muse
    PANE_ENV+=(-e "CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1")
  fi
  # 🛑 #3383c: HOME is the load-bearing addition here (its position in the loop is irrelevant --
  # tmux -e order does not matter and HOME appears once). A tmux pane inherits the shared SERVER's
  # env, NOT this supervisor's (measured on 3.6a: a pane made by a client with HOME=B on a server
  # started with HOME=A gets A) -- the exact reason this whole block re-injects with -e. The plist
  # sets HOME=homeDir() for THIS supervisor, but without re-injecting it the agent's pane runs with
  # the tmux server's HOME. When an agent has NO CLAUDE_CONFIG_DIR (a default-account agent -- the
  # plist sets none, and on a GUI-launched Kosmos.app launchd carries none either), Claude Code
  # v2.1.278 resolves its folder-trust config as $HOME/.claude.json. engine/create.js writes that
  # trust to homeDir()/.claude.json. So if the pane's HOME (the server's) != homeDir(), the agent
  # reads a different .claude.json than we wrote and parks on the "trust this folder?" prompt on
  # every newly-created agent -- Josh's "worked ~50 builds then broke", on a real laptop.
  #   MEASURED with CLAUDE_CONFIG_DIR explicitly UNSET (the clean-machine case), WITH A CONTROL:
  #   server HOME wrong + pane HOME re-injected to the home that holds the trust -> NO prompt; the
  #   same WITHOUT the HOME re-injection -> the prompt fires. Re-injecting HOME=$HOME (this
  #   supervisor's, = the plist's homeDir(), = where trustFolder wrote) makes read and write agree.
  #   ⚠️ Safe when CLAUDE_CONFIG_DIR IS set (the fleet/used-machine case): the CLI then reads
  #   $CLAUDE_CONFIG_DIR/.claude.json and ignores HOME, so this is a harmless no-op there; the
  #   CLAUDE_CONFIG_DIR re-injection right beside it already handles that path. Do NOT instead try to
  #   change the WRITE path to ~/.claude/.claude.json -- measured: a no-CLAUDE_CONFIG_DIR agent reads
  #   ~/.claude.json, so that would regress every clean install (the confounded first theory).
  # This loop forwards CLAUDE_CONFIG_DIR from THIS supervisor's own env (the per-account case).
  # The #3417 block below covers the gap it cannot: a DEFAULT-account agent whose own env is
  # clean but whose pane still inherits the tmux SERVER-GLOBAL CLAUDE_CONFIG_DIR (the leak).
  # #3296/#3391 accounts slice: GEMINI_CLI_HOME / GROK_HOME forwarded too, so a
  # PER-ACCOUNT gemini/grok agent (its account home written into the plist as that
  # var) reaches the pane with the home the CLI reads. Absent for a default-account
  # agent, so this is a no-op there -- exactly like CODEX_HOME.
  # #3568: CLAUDE_CONFIG_DIR is not forwarded from this supervisor's env into an Antigravity pane.
  # #3939: nor into a Muse pane.
  for _var in HOME KOSMOS_PORT CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME GROK_HOME CLOUDFLARE_API_TOKEN GH_TOKEN; do
    [ "$RUNNER" = antigravity ] && [ "$_var" = CLAUDE_CONFIG_DIR ] && continue
    [ "$RUNNER" = muse ] && [ "$_var" = CLAUDE_CONFIG_DIR ] && continue
    # #4592: a codex launch uses CODEX_HOME below as the SOURCE ACCOUNT, then
    # hands the pane a separate Kosmos-owned runtime home. Forwarding the source
    # here would put both homes in new-session's environment vector and make the
    # winner depend on tmux's duplicate-key handling.
    [ "$RUNNER" = codex ] && [ "$_var" = CODEX_HOME ] && continue
    # #3769: not even one this supervisor inherited from its own environment.
    if [ "$IS_SETUP_GUIDE" = 1 ]; then
      case "$_var" in CLOUDFLARE_API_TOKEN|GH_TOKEN) continue ;; esac
    fi
    if [ -n "$(eval "printf '%s' \"\${$_var:-}\"")" ]; then
      _value="$(eval "printf '%s' \"\$$_var\"")"
      case "$_var" in
        CLOUDFLARE_API_TOKEN|GH_TOKEN) add_launch_secret "$_var" "$_value" ;;
        *) PANE_ENV+=(-e "$_var=$_value") ;;
      esac
      unset _value
    fi
  done
  # These two may have been exported above or inherited by this supervisor.
  # Only the private handoff may give them to a provider. If that handoff cannot
  # be built, the provider still starts but inherits no held credential.
  unset CLOUDFLARE_API_TOKEN GH_TOKEN
  # The token doors (#529, engine/tokendoors.js) keep each token the person
  # pasted as ONE file under secrets/env/, named for the variable agents read
  # (DISCORD_BOT_TOKEN, BRAVE_API_KEY, ...). Every such file rides into the
  # pane by name, so a new door is a row in the engine and never an edit
  # here. Only names that are variable names are taken; anything else in the
  # directory is left alone rather than typed into a pane.
  _envdir="$(cd "$(dirname "$0")/.." && pwd)/secrets/env"
  # #3769: the setup guide takes ONE door only, the key its own runner signs in with on a default
  # account (a default Gemini or Grok key arrives only this way). Everything else stays out.
  _guide_key=""
  [ "$RUNNER" = gemini ] && _guide_key=GEMINI_API_KEY
  [ "$RUNNER" = grok ] && _guide_key=XAI_API_KEY
  # The engine owns the ONE list of machine-global token doors. Read that inventory at launch rather than accepting
  # every file name in secrets/env: environment variables can execute code (NODE_OPTIONS), replace command lookup,
  # redirect network traffic or override Kosmos's own launch identity. GEMINI_API_KEY and XAI_API_KEY are the two
  # provider-key doors named by this supervisor. If the inventory cannot be read, no machine-global door is handed on.
  _door_allowlist=""
  if [ -n "$_eng" ] && [ -n "$NODE_BIN" ]; then
    _door_allowlist="$("$NODE_BIN" -e '
      try {
        const specs = require(process.argv[1]).SPECS;
        if (!Array.isArray(specs) || !specs.length) process.exit(2);
        const names = specs.map((s) => s && s.envVar);
        if (names.some((n) => typeof n !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(n))) process.exit(3);
        process.stdout.write([...new Set(names), "GEMINI_API_KEY", "XAI_API_KEY"].join("\n"));
      } catch (_) { process.exit(1); }
    ' "$_eng/tokendoors.js" 2>/dev/null || true)"
  fi
  # Door values are the least trusted launch inputs. Put them before the supervisor's own credentials in the one-use
  # file, so even an accidentally widened future inventory cannot replace the already minted sender token. The pane's
  # Kosmos routing and home values are separately fixed by PANE_ENV, and no such name is in the allowlist.
  _trusted_secret_env=(${SECRET_ENV[@]+"${SECRET_ENV[@]}"})
  SECRET_ENV=()
  if [ -d "$_envdir" ]; then
    for _f in "$_envdir"/*; do
      [ -s "$_f" ] || continue
      _name="$(basename "$_f")"
      case "$_name" in
        *[!A-Z0-9_]*|[0-9]*) continue ;;
      esac
      case $'\n'"$_door_allowlist"$'\n' in
        *$'\n'"$_name"$'\n'*) ;;
        *) say "$SESSION: $_name was not handed to the agent (it is not a Kosmos token door)"; continue ;;
      esac
      if [ "$IS_SETUP_GUIDE" = 1 ] && [ "$_name" != "$_guide_key" ]; then continue; fi
      add_launch_secret "$_name" "$(head -1 "$_f")"
    done
  fi
  SECRET_ENV+=(${_trusted_secret_env[@]+"${_trusted_secret_env[@]}"})
  unset _trusted_secret_env
  # #1704: hand the pane its Kosmos EXPLICITLY, always -- the world id and its
  # three store roots, all empty for the default world. ALWAYS, and this is the
  # point: a tmux session inherits the shared server's GLOBAL environment
  # (measured on 3.6a), and a server that a named-world board cold-started
  # carries that board's KOSMOS_WORLD and roots. An empty `-e` overrides that
  # back to the default (an empty AGENT_WORKFORCE_DATA is the default store,
  # store.js). A named world passes its resolved roots so the pane's `kosmos`
  # CLI and hooks reach ITS store, since the pane does not inherit this
  # supervisor's environment. `${VAR:-}` is empty when unset, which is exactly
  # what the default world wants pushed.
  PANE_ENV+=(-e "KOSMOS_WORLD=${KOSMOS_WORLD:-}")
  # #4491: pinned empty for every pane, so a value on the shared tmux server's global environment cannot put an
  # unlisted agent into the token-only pilot. A listed agent's 1 comes from the one-use secrets file, which the pane
  # entry exports after these, so it still wins. Every pane therefore has it SET (empty when off), so a reader must
  # compare it to exactly 1, as install/kosmos, the Windows CLI, the report hook and the bridges all do.
  PANE_ENV+=(-e "KOSMOS_AGENT_TOKEN_ONLY=")
  PANE_ENV+=(-e "AGENT_WORKFORCE_DATA=${AGENT_WORKFORCE_DATA:-}")
  PANE_ENV+=(-e "AGENT_WORKFORCE_PROJECTS=${AGENT_WORKFORCE_PROJECTS:-}")
  PANE_ENV+=(-e "AGENT_WORKFORCE_WORKERS=${AGENT_WORKFORCE_WORKERS:-}")
  # kosmos#5536 4c-1: in a world a restore made, every git the provider runs starts with the folder's hooks and
  # fsmonitor off (GIT_CONFIG_COUNT needs git 2.31 or later; an older git ignores it silently). ONLY those two: a restored .git/config can still run commands through keys env config cannot switch
  # off in general (a filter driver named by .gitattributes, textconv, core.pager, core.sshCommand, a credential helper,
  # an include). Those are for the review screen (4c-2) to show before the person enables the agent. An inherited
  # GIT_CONFIG_COUNT is replaced, not extended: its entries are lost in this pane, which errs toward the guard. Git's environment config is command scope, so it outranks a repo's own .git/config (measured on
  # git 2.53: a pre-commit hook and an fsmonitor command each ran once without it and not at all with it).
  if [ "$RESTORED_WORLD" = 1 ]; then
    PANE_ENV+=(-e "GIT_CONFIG_COUNT=2" -e "GIT_CONFIG_KEY_0=core.hooksPath" -e "GIT_CONFIG_VALUE_0=/dev/null" \
      -e "GIT_CONFIG_KEY_1=core.fsmonitor" -e "GIT_CONFIG_VALUE_1=false")
  fi
  # #4466: ALWAYS, so the `kosmos` CLI can tell an agent from a person and refuse an agent's
  # stop/restart of a board that answers (an agent restarted a busy board 140 times in an hour).
  # Not a secret: the session name. The token above can be absent (a failed mint), this cannot.
  PANE_ENV+=(-e "KOSMOS_AGENT_SESSION=$SESSION")
  # 🛑 #3417: TRUST THE CLAUDE CONFIG DIR THE PANE ACTUALLY READS. A tmux new-session inherits
  # the shared server's GLOBAL environment (measured on 3.6a, and already handled for HOME,
  # KOSMOS_WORLD + the store roots above). A board cold-started under CLAUDE_CONFIG_DIR=<account>
  # leaves that value in the server global, so a "default account" pane (own env clean, so the
  # loop above forwarded nothing) SILENTLY inherits <account> and reads <account>/.claude.json --
  # while create.js and ensure-launch-trust.js wrote the folder-trust key to the DEFAULT
  # ~/.claude.json. Trust written where the agent never reads it: every new agent re-hits the
  # folder-trust prompt. That is #3417, the #2129 "write file A, read file B" class one layer
  # deeper -- the tmux-server-global env, which #2129 could not see because it assumed a clean
  # server env, and which the loop's own-env forward above cannot see either.
  #
  # EFFECTIVE_CCD is the dir the pane will read: our own env when set (the loop already forwarded
  # it, and a per-account agent's plist sets it); else, on the Claude arm only, the tmux server
  # global the pane would otherwise inherit -- resolved here and PINNED explicitly so the pane is
  # deterministic instead of relying on inheritance. The SAME value is handed to
  # ensure-launch-trust below, so the write and the read agree by construction. An empty result
  # is a truly clean launch: nothing is pinned (leaving CLAUDE_CONFIG_DIR unset, which is exactly
  # what #3383c's HOME re-injection relies on), and the trust write takes the default path.
  # Claude only -- codex uses CODEX_HOME and has no folder-trust gate, so it has no
  # equivalent PROMPT. The CODEX_HOME arm of the SAME leak is handled by the #3430 block just
  # below (it is not Claude-specific: a board cold-started under one account's CODEX_HOME leaks
  # it into a default-account codex pane the same way).
  EFFECTIVE_CCD="${CLAUDE_CONFIG_DIR:-}"
  if [ "$RUNNER" != codex ] && [ "$RUNNER" != antigravity ] && [ "$RUNNER" != muse ] && [ -z "$EFFECTIVE_CCD" ]; then # #3568, #3939: no explicit pin for an agy or Muse pane
    _srv_ccd="$("$TMUX_BIN" show-environment -g CLAUDE_CONFIG_DIR 2>/dev/null || true)"
    case "$_srv_ccd" in
      # `CLAUDE_CONFIG_DIR=<val>` sets it; a `-CLAUDE_CONFIG_DIR` unset line or an absent
      # var leave it empty (the truly-clean launch).
      CLAUDE_CONFIG_DIR=?*) EFFECTIVE_CCD="${_srv_ccd#CLAUDE_CONFIG_DIR=}" ;;
    esac
    # Pin the resolved leak value so the pane is deterministic and matches the trust write. Not
    # pushed when empty: an empty string would risk the CLI treating "set-but-empty" differently
    # from "unset" and (ICK, fleet reference) would strand a real per-account login. No
    # double-push with the loop: this branch runs only when the loop forwarded nothing.
    if [ -n "$EFFECTIVE_CCD" ]; then
      PANE_ENV+=(-e "CLAUDE_CONFIG_DIR=$EFFECTIVE_CCD")
    fi
  fi
  # 🛑 #3430: the CODEX_HOME arm of the #3417 leak, and it is FUNCTIONAL (a silently
  # UNAUTHENTICATED codex agent, no prompt). But the FIX IS THE MIRROR of #3417, NOT a copy,
  # because Josh's account lives in a DIFFERENT place per provider (Pete + ICK, verified):
  #   - Claude's login IS the server-global (.claude-work1), so #3417 PINS it and realigns the
  #     trust write there (ensure-launch-trust). Read == write == the account. Right for Claude.
  #   - Codex's login is the DEFAULT home: default signin leaves auth.json in $HOME/.codex, and
  #     create.js writes default-account codex trust via defaultAgentCodexHome()=$HOME/.codex,
  #     DELIBERATELY skipping the engine/server CODEX_HOME. So the leaked server-global is the
  #     WRONG home for codex -- a default codex agent that INHERITS it reads a home with NO auth.
  # And codex has NO launch-time write-realign (ensure-launch-trust is Claude-only; auth is the
  # user's login Kosmos never writes), so we CANNOT pin the leak and move the write to it the way
  # #3417 does -- pinning the leak just makes the wrong read explicit (the pane already inherited
  # it) and leaves the agent unauthenticated. We must point the READ at where auth already is.
  # So OVERRIDE the pane's CODEX_HOME to the DEFAULT home (mirroring #3406's HOME re-injection for
  # a default claude agent), defeating whatever the leak would have supplied. own-env-set (a
  # per-account codex agent, plist CODEX_HOME) is left to the forwarding loop above; this fires
  # only for a default agent (own env empty).
  EFFECTIVE_CODEX_HOME="${CODEX_HOME:-}"
  if [ "$RUNNER" = codex ] && [ -z "$EFFECTIVE_CODEX_HOME" ]; then
    # defaultAgentCodexHome(), reproduced FAITHFULLY as its three tiers so it cannot silently
    # diverge from engine/create.js:defaultAgentCodexHome() =
    #   AGENT_WORKFORCE_CODEX_HOME || path.join(AGENT_WORKFORCE_HOME || os.homedir(), '.codex').
    # An earlier version dropped the AGENT_WORKFORCE_HOME tier and leaned implicitly on the plist
    # baking HOME=homeDir() (create.js), which is true today but is exactly the write-A-read-B
    # coupling this card exists to close, so the tier is written out here rather than depended on.
    # A CONCRETE path (no "set-but-empty vs unset" ambiguity); idempotent on a clean box (codex's
    # own default is $HOME/.codex anyway) and it defeats the leak on a board cold-started under a
    # stray CODEX_HOME. NOT the server-global (that was the #3432-v1 bug Pete + ICK caught).
    EFFECTIVE_CODEX_HOME="${AGENT_WORKFORCE_CODEX_HOME:-${AGENT_WORKFORCE_HOME:-$HOME}/.codex}"
  fi
  if [ "$RUNNER" = codex ]; then
    # #4592: EFFECTIVE_CODEX_HOME above is the selected ACCOUNT home. It may also
    # be the person's Codex Desktop home, whose plugins and hooks must not enter
    # an unattended agent. Give every agent a private, persistent runtime home
    # and carry only the account credential into it.
    #
    # One derivation shared with the board's rollout reader. The installed
    # supervisor has an engine-path pointer, so this works from both a checkout
    # and the Application Support copy. No engine means no account-home fallback.
    _codex_runtime_home=""
    _codex_home_shared=0   # #5812 review 5: set when the private home turned out to be the account home itself
    if [ -n "$_eng" ] && [ -n "${NODE_BIN:-}" ]; then
      _codex_runtime_home="$("$NODE_BIN" -e '
        try { process.stdout.write(require(process.argv[1]).forSession(process.argv[2])); }
        catch (_) { process.exit(1); }
      ' "$_eng/codexruntime.js" "$SESSION" 2>/dev/null || true)"
    fi
    if [ -z "$_codex_runtime_home" ]; then
      # Measured with Codex 0.149.1: CODEX_HOME= is treated as unset and the
      # runner falls back to ~/.codex, restoring every plugin and hook this
      # isolation exists to keep out. Refuse before tmux instead of failing open.
      say "$SESSION: Kosmos could not load its installed Codex helper. Reopen Kosmos to repair it; the agent was not started"
      exit 1
    fi
    _codex_source_auth="$EFFECTIVE_CODEX_HOME/auth.json"
    _codex_runtime_auth="$_codex_runtime_home/auth.json"
    # #5977: a Qwen account home holds kosmos-endpoint.json instead of an OpenAI sign-in. engine/qwenaccounts.js
    # turns it into codex arguments (the endpoint, its model, the 16k-or-more context, web search off), NUL-separated
    # so no value can split or inject. A file it cannot use stops the launch: starting codex against OpenAI with no
    # sign-in would only fail later, in words about OpenAI.
    # A home named like a Qwen account is one even when its endpoint file is missing or a link (qwenaccounts
    # isQwenHome): launch-args then refuses it with the reason, rather than this launching codex against OpenAI.
    ENDPOINT_ARGS=()
    _ep_qwen=0
    case "$(basename "$EFFECTIVE_CODEX_HOME")" in .kosmos-qwen-*) _ep_qwen=1 ;; esac
    if [ -f "$EFFECTIVE_CODEX_HOME/kosmos-endpoint.json" ] && [ ! -L "$EFFECTIVE_CODEX_HOME/kosmos-endpoint.json" ]; then _ep_qwen=1; fi
    if [ "$_ep_qwen" -eq 1 ]; then
      _ep_file="$(mktemp)" || { say "$SESSION: could not read its Qwen endpoint; the agent was not started"; exit 1; }
      _ep_rc=0
      "$NODE_BIN" "$_eng/qwenaccounts.js" launch-args "$EFFECTIVE_CODEX_HOME" > "$_ep_file" 2>/dev/null || _ep_rc=$?
      if [ "$_ep_rc" -ne 0 ]; then
        _ep_why="$(head -c 300 "$_ep_file" | tr -d '\n')"
        say "$SESSION: ${_ep_why:-Kosmos could not read this Qwen account}; the agent was not started"
        rm -f -- "$_ep_file"
        exit 1
      fi
      while IFS= read -r -d '' _ep_arg; do ENDPOINT_ARGS+=("$_ep_arg"); done < "$_ep_file"
      rm -f -- "$_ep_file"
      if [ "${#ENDPOINT_ARGS[@]}" -eq 0 ]; then
        say "$SESSION: its Qwen endpoint gave no launch settings; the agent was not started"
        exit 1
      fi
      # A key named in the arguments (env_key) must reach the pane, or codex starts and fails later with nothing said.
      _ep_wants_key=0
      for _ep_arg in "${ENDPOINT_ARGS[@]}"; do case "$_ep_arg" in *.env_key=*) _ep_wants_key=1 ;; esac; done
      # Review 7: the key only from a launch-key that succeeded; a refusal's sentence must never become the key.
      _ep_key="$("$NODE_BIN" "$_eng/qwenaccounts.js" launch-key "$EFFECTIVE_CODEX_HOME" 2>/dev/null)" || _ep_key=""
      if [ "$_ep_wants_key" -eq 1 ] && [ -z "$_ep_key" ]; then
        say "$SESSION: could not read its Qwen account's key; the agent was not started"
        exit 1
      fi
      [ -n "$_ep_key" ] && add_launch_secret KOSMOS_ENDPOINT_KEY "$_ep_key"
      unset _ep_file _ep_rc _ep_arg _ep_key _ep_why _ep_wants_key
    fi
    unset _ep_qwen

    if [ -n "$_codex_runtime_home" ] && [ ! -L "$_codex_runtime_home" ] \
      && mkdir -p "$_codex_runtime_home" 2>/dev/null && chmod 700 "$_codex_runtime_home" 2>/dev/null; then
      # The trust entry is the one harmless part of account config an unattended
      # launch needs. Write it with create.js's canonical TOML writer, never by
      # copying the account config that may load plugins or hooks.
      if ! "$NODE_BIN" -e '
        try { require(process.argv[1]).trustCodexFolder(process.argv[2], process.argv[3], false); }
        catch (_) { process.exit(1); }
      ' "$_eng/create.js" "$WORKDIR" "$_codex_runtime_home" 2>/dev/null; then
        say "$SESSION: could not trust its launch folder in the private Codex home"
      fi

      # Codex 0.149.1 refreshes file credentials by opening auth.json with
      # truncate+write, not temp+rename. That preserves this symlink and writes
      # the authoritative account file. Rebuild it on every launch so an account
      # switch reaches an existing agent. A regular file here would be a forked
      # credential, so remove it rather than accepting it.
      _codex_runtime_physical="$(cd "$_codex_runtime_home" 2>/dev/null && pwd -P || true)"
      _codex_source_physical="$(cd "$EFFECTIVE_CODEX_HOME" 2>/dev/null && pwd -P || true)"
      if [ -n "$_codex_runtime_physical" ] && [ "$_codex_runtime_physical" = "$_codex_source_physical" ]; then
        say "$SESSION: refused a private Codex home that resolves to the selected account home"
        _codex_home_shared=1
      elif [ "${#ENDPOINT_ARGS[@]}" -gt 0 ]; then
        # #5977: an endpoint account has no OpenAI sign-in to link, and an old link must not survive a switch to one.
        rm -f -- "$_codex_runtime_auth" 2>/dev/null || true
      elif [ -e "$_codex_source_auth" ]; then
        if [ -e "$_codex_runtime_auth" ] || [ -L "$_codex_runtime_auth" ]; then
          rm -f -- "$_codex_runtime_auth" 2>/dev/null || true
        fi
        if ! ln -s "$_codex_source_auth" "$_codex_runtime_auth" 2>/dev/null; then
          say "$SESSION: could not link the selected OpenAI sign-in into its private Codex home"
        fi
      else
        rm -f -- "$_codex_runtime_auth" 2>/dev/null || true
        say "$SESSION: the selected OpenAI account is not signed in; sign in through Kosmos account setup"
      fi

      # A fresh home has no update-notice dismissal. Seed only the first launch
      # from the source account, then let this agent keep its own notice state.
      if [ ! -e "$_codex_runtime_home/version.json" ] && [ -f "$EFFECTIVE_CODEX_HOME/version.json" ]; then
        cp "$EFFECTIVE_CODEX_HOME/version.json" "$_codex_runtime_home/version.json" 2>/dev/null || true
        chmod 600 "$_codex_runtime_home/version.json" 2>/dev/null || true
      fi
    else
      # Fail closed on isolation. Codex may report that its home is unwritable,
      # but it must never launch against a symlink to the person's plugin-bearing
      # home or against a path whose ownership and mode Kosmos could not set.
      say "$SESSION: could not prepare its private Codex home; the agent was not started"
      exit 1
    fi
    EFFECTIVE_CODEX_HOME="$_codex_runtime_home"
    PANE_ENV+=(-e "CODEX_HOME=$EFFECTIVE_CODEX_HOME")
    unset _codex_runtime_home _codex_source_auth _codex_runtime_auth _codex_runtime_physical _codex_source_physical
  fi
  # #3953: the codex, gemini and grok report bridges are node scripts their runner starts by name
  # (codex through the bridge's `#!/usr/bin/env node`, gemini and grok through a `node "<bridge>"`
  # hook), so they need node on the PANE's PATH. A pane gets the PATH of the client that makes it, this
  # job's, which has no node when launchd runs it or Kosmos is the only node on the Mac, and then those
  # agents' self-reports fail silently. APPEND the directory of the node this script resolved (on an
  # install, Kosmos's runtime/bin, so its npm/npx come too) after this job's own PATH, so a
  # person's own node and npm still come first. This -e comes last, so it is the PATH
  # tmux_new_session hands the pane, over any the secrets/env door added above. Claude's hook finds node itself.
  if [ -n "${NODE_BIN:-}" ] && { [ "$RUNNER" = codex ] || [ "$RUNNER" = gemini ] || [ "$RUNNER" = grok ]; }; then
    # Its absolute entries only, as the token-only arm's (abs_path_only): an empty or relative one means the folder the
    # pane runs in.
    PANE_ENV+=(-e "PATH=$(abs_path_only "$PATH"):$(dirname "$NODE_BIN")")
  fi
  # kosmos#10228: the keychain wall, for an agent the person listed in agent-keychain-wall.json
  # (engine/keychainwall.js says what it is, what it costs and what it does not stop). Off for
  # everyone else: _KC_WALL stays empty and the launch lines below are exactly what they were.
  # The engine answers one launch word per line (W) and its reason (Y); no node, no engine or any
  # failure leaves the wall off and never fails the launch. With no node or no engine there is
  # nobody to ask whether this agent is listed, so that case is silent in the log.
  # A function, because the agy arm asks it too (slice 2c), after its own home is made: $1 is the runner.
  _KC_WALL=()
  ask_keychain_wall() {
    _KC_WALL=()
    if [ -n "${_eng:-}" ] && [ -n "${NODE_BIN:-}" ] && [ -f "$_eng/keychainwall.js" ]; then
      _kc_why=""
      while IFS= read -r _kc_line; do
        case "$_kc_line" in
          "W "?*) _KC_WALL+=("${_kc_line#W }") ;;
          "Y "?*) _kc_why="${_kc_line#Y }" ;;
        esac
      done < <("$NODE_BIN" -e '
          try {
            const r = require(process.argv[1]).launchPrefix(process.argv[2], process.argv[3]);
            const out = r.words.map((w) => "W " + w);
            if (r.why) out.push("Y " + r.why);
            if (out.length) process.stdout.write(out.join("\n") + "\n");
          } catch (e) { process.stdout.write("Y could not check whether this agent is behind the keychain wall (" + String(e && e.message || e).split("\n")[0] + "); it starts without it\n"); }
        ' "$_eng/keychainwall.js" "$(token_roster_name)" "$1" 2>/dev/null || true)
      [ -n "$_kc_why" ] && say "$_kc_why"
      # The engine ends every answer that has words with its reason, so words with no reason are an answer cut
      # short (node ended part-way): half a wall could fence the wrong folder or fail to start, so none is used.
      # The agy arm's own-home line has just said the next line is about the wall: with no answer at all (node
      # ended without a word, or the list changed in between), say so rather than nothing.
      if [ -z "$_kc_why" ] && [ ${#_KC_WALL[@]} -gt 0 ]; then
        _KC_WALL=()
        say "the answer about the keychain wall for this agent was cut short; it starts without it"
      elif [ "$1" = antigravity ] && [ -z "$_kc_why" ]; then
        say "no answer came about the keychain wall for this agent (or the list no longer names it); it starts with its home of its own and no wall"
      fi
      unset _kc_why _kc_line
    fi
    return 0
  }
  case "$RUNNER" in codex|grok|gemini) ask_keychain_wall "$RUNNER" ;; esac
  if [ "$RUNNER" = codex ]; then
    # Self-reporting (#245 on #526): codex's notify hook runs the bridge
    # with one JSON argument per event, from INSIDE the agent's pane, so
    # the report arrives carrying TMUX_PANE — the identity the route
    # resolves, same evidence property as `kosmos report`. Launch-scoped
    # via -c (probed: -c sets top-level keys reliably; nothing global is
    # touched). The bridge lives beside this script; the path may carry a
    # space (Application Support) and TOML quoting handles it, and neither
    # quotes nor backslashes can appear in SUPPORT_DIR paths we write.
    BRIDGE="$(cd "$(dirname "$0")" && pwd)/codex-report-bridge.js"
    NOTIFY_CFG="notify=[\"$BRIDGE\"]"
    # #4477: codex reads AGENTS.md only up to project_doc_max_bytes (32 KiB by default) and
    # silently drops the rest, which is Kosmos's own rules (appended after the person's brief).
    # This number is a COPY of twice engine/workerfile.js MAX_BYTES (2 x 256 KiB): codex spends one
    # budget across every AGENTS.md from the repository root down, not only the agent's own. Held equal by
    # engine/codex-docbytes-4477.test.js; the Windows launch computes it from that constant.
    # A -c always wins, so a person's own higher value in ~/.codex/config.toml is lowered to this.
    DOCBYTES_CFG="project_doc_max_bytes=524288"
    # #5812 item 2: the PreToolUse hook that tells the board which files a Codex agent is about to edit (the undo copy,
    # #5153, and "changed by" on a project file). engine/codexhooks.js writes it, with the trust record Codex needs before
    # it will run it, into the agent's PRIVATE home (#4592). Codex has hooks on by default and, in the TUI, STOPS on an
    # untrusted hook ("Hooks need review"), so the install runs only for a Codex version its trust hash was verified
    # for (codexhooks.js HASH_VERIFIED, per platform) and removes its hooks.json whenever it cannot vouch for the record: a failure
    # launches the agent with no hook, as before, never on the review screen (unless an old hooks.json of ours cannot be
    # deleted, in a 0700 home Kosmos owns).
    # Review 5: never into a home that resolved to the person's own account home (their Codex Desktop's, perhaps).
    if [ "${_codex_home_shared:-0}" = 1 ]; then
      say "$SESSION: its file-edit hook was not set up (its Codex home is the account's own); undo copies and changed-by will miss its edits"
      # Review 6: a hooks.json of ours left there by an earlier launch goes too.
      if [ -n "$_eng" ] && [ -n "${NODE_BIN:-}" ]; then
        "$NODE_BIN" -e 'try { require(process.argv[1]).removeOurs(process.argv[2]); } catch (_) {}' "$_eng/codexhooks.js" "$EFFECTIVE_CODEX_HOME" 2>/dev/null || true
      fi
    elif [ -n "$_eng" ] && [ -n "${NODE_BIN:-}" ] && [ -n "${EFFECTIVE_CODEX_HOME:-}" ]; then
      # Review 6, measured: `codex --version` writes <CODEX_HOME>/tmp/arg0 every run, so it runs against the private home.
      # Review 7: with node's folder on PATH (an npm codex is `#!/usr/bin/env node`, and the pane gets that folder too),
      # and codex itself at most 5 s (bash 3.2 has no timeout): a stalled first exec must not hold the launch. The whole
      # process GROUP is killed at 5 s, not just the program: a child still holding the output pipe would keep $(...)
      # waiting (measured by its test). Not covered: a child that leaves the group (setsid) after codex has exited on its
      # own. No answer is an empty version, which means no hook (a slow first exec after an update costs that launch its
      # hook, and says so).
      _codex_ver="$(CODEX_HOME="$EFFECTIVE_CODEX_HOME" PATH="$PATH:$(dirname "$NODE_BIN")" perl -e '
        my $p = fork; die unless defined $p;
        if (!$p) { setpgrp(0, 0); exec @ARGV; exit 127 }
        local $SIG{ALRM} = sub { kill "KILL", -$p; exit 1 };
        alarm 5; waitpid($p, 0); exit($? >> 8)
      ' "$CLAUDE" --version 2>/dev/null | head -n 1)"
      _codex_ver="${_codex_ver#codex-cli }"
      if ! _hooks_why="$("$NODE_BIN" "$_eng/codexhooks.js" install "$EFFECTIVE_CODEX_HOME" "$BRIDGE" "$_codex_ver" 2>&1 >/dev/null)"; then
        say "$SESSION: its file-edit hook was not set up (${_hooks_why:-no reason given}); undo copies and changed-by will miss its edits"
      fi
      unset _hooks_why
    fi
    _mig_shared="${_codex_home_shared:-0}"   # kosmos#8597: the migration pin skips the person's own home too
    unset _codex_home_shared
    # kosmos#8593: Codex 0.169.0's interactive screen runs through a shared background app-server daemon by default. It
    # copies itself into the Codex home (packages/) and OUTLIVES the pane (measured 11-16: its daemons were left running
    # under pid 1 after their tmux sessions ended). --no-daemon keeps it in the pane's own process, as 0.149.1 always
    # ran; 0.149.1 does not know the flag, so it is added only for a Codex of 0.169 or later (the version read above;
    # none read, no flag). Measured with --no-daemon on 0.169.0: no daemon left, and the Enter gap is unchanged.
    _codex_launch=()
    # Review 2: the timed --version read above can come back empty (a slow first exec right after an update, or the
    # shared-home branch, which does not read it). Then a MANAGED runner's version is read from its tree on disk
    # (runners.installedVersion; no exec), so the first launch after an upgrade still gets --no-daemon.
    if [ -z "${_codex_ver:-}" ] && [ -n "${_eng:-}" ] && [ -n "${NODE_BIN:-}" ]; then
      _codex_ver="$("$NODE_BIN" -e '
        try {
          const fs = require("fs"); const r = require(process.argv[1]);
          const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
          const managed = real(r.managedBin(r.manifestFor("openai")));
          if (managed && managed === real(process.argv[2])) process.stdout.write(r.installedVersion("openai") || "");
        } catch (_) {}
      ' "$_eng/runners.js" "$CLAUDE" 2>/dev/null || true)"
    fi
    case "${_codex_ver:-}" in
      [0-9]*.[0-9]*.[0-9]*)
        if printf '%s\n' "$_codex_ver" | awk -F. '{ exit !($1 > 0 || $2 >= 169) }'; then _codex_launch=(--no-daemon); fi ;;
    esac
    unset _codex_ver
      # Answer codex's update notice before the pane starts (#1315). Creation
      # dismisses the version current when the agent was MADE; this dismisses
      # whatever is current NOW, which is what stops an EXISTING agent meeting a
      # blocking prompt after OpenAI ships a new release. The board reads that
      # prompt as `unknown`, so nothing would say so.
      # ⚠️ NOT CHECKED, DELIBERATELY. The shim exits 0 on every path: an agent
      # that will not start because its update notice could not be dismissed is a
      # far worse outcome than the prompt it exists to remove.
      DISMISS="$(cd "$(dirname "$0")" && pwd)/codex-dismiss-update.js"
      # #1911: the RESOLVED node from the mint block above, never a bare `node` --
      # on a Kosmos-only host node is not on the launchd PATH, so a bare call would
      # silently fail (|| true) and the codex agent would hit the update prompt this
      # shim exists to dismiss. Empty NODE_BIN (no node anywhere) skips it, same
      # best-effort posture.
      # #3430: EFFECTIVE_CODEX_HOME (resolved above), not ${CODEX_HOME:-}: the bare env var is
      # empty for a default-account codex agent whose pane nonetheless inherits the server-global
      # CODEX_HOME, so the dismiss must target the SAME home the pane reads or it writes the
      # update-notice dismissal into a different home than the running agent.
      # kosmos#8597: the shim also answers Codex's model-migration menu ahead of time, for the model this launch
      # uses: an endpoint's own -m first, then $MODEL, then (empty) config.toml's. And the binary, for its catalog.
      _mig_model="$MODEL"
      if [ "${#ENDPOINT_ARGS[@]}" -gt 0 ]; then
        _mig_model=""; _mig_next=0
        for _a in "${ENDPOINT_ARGS[@]}"; do
          if [ "$_mig_next" = 1 ]; then _mig_model="$_a"; _mig_next=0; continue; fi
          case "$_a" in -m|--model) _mig_next=1 ;; --model=*) _mig_model="${_a#--model=}" ;; -m=*) _mig_model="${_a#-m=}" ;; esac
        done
      fi
      # kosmos#8597: through the engine path first. An installed supervisor's folder holds no copy of the shim (and no
      # engine/), so "$DISMISS" alone was skipped on every installed launch, the update dismissal with it (measured
      # 11-16: Application Support/Kosmos/bin has the supervisor and the report bridges only). The shim beside this
      # script is only a fallback for a layout with no engine path.
      if [ -n "${_eng:-}" ] && [ -f "$_eng/codexupdate.js" ]; then DISMISS="$_eng/codexupdate.js"; fi
      if [ -f "$DISMISS" ] && [ -n "${NODE_BIN:-}" ]; then "$NODE_BIN" "$DISMISS" "${EFFECTIVE_CODEX_HOME:-}" "$_mig_model" "$CLAUDE" "$_mig_shared" >/dev/null 2>&1 || true; fi
      unset _mig_model _mig_next _mig_shared _a
    if [ "${#ENDPOINT_ARGS[@]}" -gt 0 ]; then
      # #5977: the endpoint's arguments carry their own -m (the account's model), so the agent's $MODEL is not used.
      launch_pane ${_KC_WALL[@]+"${_KC_WALL[@]}"} "$CLAUDE" --dangerously-bypass-approvals-and-sandbox ${_codex_launch[@]+"${_codex_launch[@]}"} -c "$NOTIFY_CFG" -c "$DOCBYTES_CFG" "${ENDPOINT_ARGS[@]}" || exit 1
    elif [ -n "$MODEL" ]; then
      launch_pane ${_KC_WALL[@]+"${_KC_WALL[@]}"} "$CLAUDE" --dangerously-bypass-approvals-and-sandbox ${_codex_launch[@]+"${_codex_launch[@]}"} -c "$NOTIFY_CFG" -c "$DOCBYTES_CFG" -m "$MODEL" || exit 1
    else
      launch_pane ${_KC_WALL[@]+"${_KC_WALL[@]}"} "$CLAUDE" --dangerously-bypass-approvals-and-sandbox ${_codex_launch[@]+"${_codex_launch[@]}"} -c "$NOTIFY_CFG" -c "$DOCBYTES_CFG" || exit 1
    fi
    unset _codex_launch
  elif [ "$RUNNER" = gemini ]; then
    # #3296: the Gemini runner. Self-reporting is NOT a launch flag (as codex's
    # notify is) -- gemini has its own hook system, and engine/create.js wrote the
    # five report hooks + the auth pre-seed into the agent's gemini settings.json
    # at birth (bin/gemini-report-bridge.js, the analog of reporthook.js). Those
    # persist across restarts, so this (re)launch needs only to start the pane.
    #   --approval-mode yolo : auto-approve all tools (the codex --dangerously-
    #                          bypass / claude --dangerously-skip analog), so an
    #                          autonomous agent never parks on a tool prompt.
    #   --skip-trust         : clear gemini's folder-trust gate at launch (the
    #                          analog of the claude ensure-launch-trust write; a
    #                          restart re-runs THIS script, not create.js).
    #   -m <model>           : PIN the model. The "Auto" router hangs in a tmux
    #                          pane (measured >1m47s on a trivial prompt), so a
    #                          model-less gemini agent is pinned to gemini-2.5-flash
    #                          here; a create that recorded a model uses that.
    # GEMINI_API_KEY reaches the pane via the generic secrets/env door (the loop
    # above), and the auth pre-seed makes the CLI use it without the first-run
    # picker. Default account reads ~/.gemini (no GEMINI_CLI_HOME set).
    # #3296 accounts slice: a PER-ACCOUNT gemini agent's account home is in
    # GEMINI_CLI_HOME (the plist wrote it; the forwarding loop above put it in the pane).
    # Its key lives in the mode-600 file engine/geminiaccounts.js wrote at
    # $GEMINI_CLI_HOME/.kosmos-gemini-apikey; read it and export GEMINI_API_KEY from it,
    # so a per-account gemini agent uses ITS account's key rather than the machine-global
    # one. Best-effort: a missing/empty/unreadable file falls back to the generic
    # secrets/env door (the DEFAULT-account path, unchanged), never failing the launch.
    # The key is NEVER echoed or logged -- it goes straight into the pane's -e env, and
    # the generic door already delivers the default GEMINI_API_KEY the same way.
    if [ -n "${GEMINI_CLI_HOME:-}" ] && [ -r "${GEMINI_CLI_HOME}/.kosmos-gemini-apikey" ]; then
      _gkey="$(head -1 "${GEMINI_CLI_HOME}/.kosmos-gemini-apikey" 2>/dev/null || true)"
      [ -n "$_gkey" ] && add_launch_secret GEMINI_API_KEY "$_gkey"
      unset _gkey
    fi
    GEMINI_MODEL="${MODEL:-gemini-2.5-flash}"
    # #5812: the folders of the projects this agent is on join its workspace, so gemini's own
    # write_file/replace can change project files (it refuses any path outside the workspace,
    # and a shell write records nothing). engine/geminidirs.js decides which folders, writes
    # them into this agent's OWN gemini trust file (else gemini's trust dialog would wait in
    # front of the pane; the person's trustedFolders.json is only read), prints that file as
    # `TRUST <path>` then one folder per line, and logs the ones it leaves out with why. Membership
    # is keyed by the roster name, not the launch key ($SESSION can carry +world or -discord).
    # Read at launch: a project joined later reaches this agent at its next start.
    GEMINI_INCLUDE=()
    if [ -n "$_eng" ] && [ -n "${NODE_BIN:-}" ] && [ -f "$_eng/geminidirs.js" ]; then
      while IFS= read -r _gdir; do
        case "$_gdir" in
          "TRUST "*) PANE_ENV+=(-e "GEMINI_CLI_TRUSTED_FOLDERS_PATH=${_gdir#TRUST }") ;;
          /*) GEMINI_INCLUDE+=(--include-directories "$_gdir") ;;
        esac
      done < <("$NODE_BIN" "$_eng/geminidirs.js" launch-args "$(token_roster_name)" "$WORKDIR" "${GEMINI_CLI_HOME:-}" || true)
      unset _gdir
    else
      say "$SESSION: #5812: no project folders were added to the Gemini workspace (the engine or node was not found)"
    fi
    launch_pane ${_KC_WALL[@]+"${_KC_WALL[@]}"} "$CLAUDE" --approval-mode yolo --skip-trust -m "$GEMINI_MODEL" ${GEMINI_INCLUDE[@]+"${GEMINI_INCLUDE[@]}"} || exit 1
  elif [ "$RUNNER" = grok ]; then
    # #3391: the Grok runner. Like gemini, self-reporting is NOT a launch flag (as
    # codex's notify is) -- Grok Build has its own hook system, and the report hooks live in
    # the agent's own grok hook file ($GROK_HOME/hooks/kosmos-report-bridge.json ->
    # bin/grok-report-bridge.js). engine/create.js writes it at birth, and #7976 below puts it
    # right before every launch, since a home can be wiped or the file can predate a hook.
    #   --permission-mode bypassPermissions
    #   --always-approve     : auto-approve all tools (the codex --dangerously-bypass /
    #                          claude --dangerously-skip / gemini yolo analog), so an
    #                          autonomous agent never parks on a tool prompt.
    #   --trust              : grant folder-trust at launch so grok does not park on
    #                          the first-run "trust this directory?" gate (measured; the
    #                          analog of gemini's --skip-trust; a restart re-runs THIS
    #                          script, not create.js).
    #   -m <model>           : PIN the model; a model-less create pins grok-4.6.
    # XAI_API_KEY reaches the pane via the generic secrets/env door (the loop above);
    # interactive grok uses it with no login screen ("Logged in with API key",
    # measured), so no auth pre-seed file is needed. GROK_CLAUDE_HOOKS_ENABLED=0 keeps
    # the grok agent from ALSO running the fleet's ~/.claude Claude-Code hooks via
    # grok's claude-compat -- it runs only its own report hooks (measured: our
    # ~/.grok/hooks report hook still fires with this set). #4426: the other four
    # claude-compat cells are off too, or the agent loads the person's own
    # ~/.claude/CLAUDE.md, skills, rules and ~/.claude.json MCP servers on top of its
    # AGENTS.md (one snapshot on the dev Mac, grok 1.0.41: `grok inspect` went from 84
    # live [claude] entries to 0). A plain CLAUDE.md in the agent's own folder still
    # loads (grok's docs). An agent ADOPTED at board start keeps the env it launched
    # with, so a running grok agent gets this at its next launch. The first ten are
    # win32keyed.js GROK_COMPAT_OFF; a test pins the launcher to them plus engine/grokcompat.js. #4446: the five cursor-compat
    # cells too, or it loads the person's ~/.cursor rules, skills, agents, MCPs and hooks
    # (measured, grok 1.0.41: 2 live [cursor] entries to 0). kosmos#9897: and the eight
    # cells grok names that those ten leave out (two SESSIONS, the Codex family), inert
    # today and off before they are wired, and GROK_SUBAGENTS=0, because from grok 1.0.77
    # a subagent file in ~/.claude/agents is named in every request and no cell gates it
    # (engine/grokcompat.js says what was measured and what it costs). No cell stops a
    # Claude plugin: grokplugins.js above names them. The default account reads
    # ~/.grok, exported below as GROK_HOME (#3391).
    # #3391 accounts slice: a PER-ACCOUNT grok agent's account home is in GROK_HOME
    # (read VERBATIM as the storage root, unlike gemini). Its key lives in the mode-600
    # file engine/grokaccounts.js wrote at $GROK_HOME/.kosmos-grok-apikey; read it and
    # export XAI_API_KEY from it, so a per-account grok agent uses ITS account's key.
    # Best-effort + never-fail-the-launch + never-logged, exactly like the gemini arm;
    # a missing file falls back to the generic secrets/env door (default-account path).
    if [ -n "${GROK_HOME:-}" ] && [ -r "${GROK_HOME}/.kosmos-grok-apikey" ]; then
      _xkey="$(head -1 "${GROK_HOME}/.kosmos-grok-apikey" 2>/dev/null || true)"
      [ -n "$_xkey" ] && add_launch_secret XAI_API_KEY "$_xkey"
      unset _xkey
    fi
    # #3391: a SUBSCRIPTION account must reach grok with NO XAI_API_KEY at all, or grok
    # uses the key instead of the sign-in. An EMPTY value still counts as set to grok
    # (measured), so the variable is REMOVED: every `-e XAI_API_KEY=...` pair the
    # secrets/env door added is dropped from PANE_ENV, and the pane runs grok through
    # `env -u XAI_API_KEY` so a server-global value cannot reach it either.
    # ONE RULE, whatever the sign-in's state (challenge iteration 14): a subscription
    # account's agent runs on its OWN sign-in, named or default, so the board's row, the
    # create gate and the runtime always describe the same credential. A lapsed sign-in
    # therefore fails visibly (the row says expired) rather than quietly running on the
    # machine's door key, which for a named account would also bill somebody else.
    # WHICH DIR: GROK_HOME for a per-account agent; for a default one, the three tiers of
    # engine/grokaccounts.js defaultDir(), EXPORTED into the pane as GROK_HOME the way the
    # codex arm exports EFFECTIVE_CODEX_HOME, so the dir judged here is the dir grok reads.
    # (The plist carries GROK_HOME only for a per-account agent; see create.js plistFor. A
    # machine-wide `launchctl setenv GROK_HOME` would still reach a default agent, and then
    # this names that dir; nothing in Kosmos sets one.)
    # WHAT KIND: grokaccounts.identityOf ITSELF, asked through node, so there is one copy
    # of the rule. With no engine or no node the key is kept, and the log says so.
    _GROK_PREFIX=()
    _GROK_ACCT="${GROK_HOME:-${AGENT_WORKFORCE_GROK_HOME:-${AGENT_WORKFORCE_HOME:-$HOME}/.grok}}"
    [ -z "${GROK_HOME:-}" ] && PANE_ENV+=(-e "GROK_HOME=$_GROK_ACCT")
    # #7976: grok's report hooks, before every launch and not only at birth: a wiped home, a new account home, or a file
    # from before a later hook otherwise reports nothing, with no sign of why (agy does the same, #4043). Our own file, so
    # the person's other hooks are untouched. Best-effort, never blocks launch; stderr (why not) goes to the agent log.
    _GROK_BRIDGE="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)/grok-report-bridge.js"
    if [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ -f "$_eng/groksettings.js" ] && [ -f "$_GROK_BRIDGE" ]; then
      "$NODE_BIN" "$_eng/groksettings.js" "$_GROK_ACCT/hooks/kosmos-report-bridge.json" "$_GROK_BRIDGE" || true
    else
      say "$SESSION: #7976: grok report hooks not checked (the engine, node or the report bridge was not found)"
    fi
    # kosmos#9897: a Grok agent never gets the person's Claude Code plugins (Splinter, 2026-12-04). The switches below do
    # not cover plugins and Grok has no switch that refuses them all, only a list of names, so the names Claude Code
    # knows NOW are written into this agent's own work folder before every launch (engine/grokplugins.js says what a
    # list of names cannot do). Best-effort, never blocks launch; the reason it failed goes to the agent log.
    if [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ -f "$_eng/grokplugins.js" ]; then
      # EFFECTIVE_CCD too (review 1): when this supervisor has no CLAUDE_CONFIG_DIR of its own, the pane is given the
      # tmux server's (the #3417 pin above), and that is the Claude folder Grok would then read plugins from.
      "$NODE_BIN" "$_eng/grokplugins.js" "$WORKDIR" "$HOME/.claude" ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"} ${EFFECTIVE_CCD:+"$EFFECTIVE_CCD"} \
        || say "$SESSION: kosmos#9897: the Claude plugins were NOT named as off for this Grok agent (see the line above)"
    else
      say "$SESSION: kosmos#9897: the Claude plugins were NOT named as off for this Grok agent (the engine or node was not found)"
    fi
    unset _GROK_BRIDGE
    _GROK_KIND=""
    if [ -n "$_eng" ] && [ -n "$NODE_BIN" ] && [ -f "$_eng/grokaccounts.js" ]; then
      # The account's authMode, or nothing. A function, so its early return is legal:
      # `node -e` runs a script, where a top-level return is a SyntaxError.
      _GROK_KIND="$("$NODE_BIN" -e '
        (function () {
          try {
            const w = require(process.argv[1]).identityOf(process.argv[2]);
            if (w) process.stdout.write(String(w.authMode));
            // A sign-in file that is not ONE readable Grok account (torn mid-refresh, a second
            // account, another issuer): the key stays, as for any undescribed account, but it
            // is never silent, because it may be a sign-in running on the machine key.
            else if (require("fs").existsSync(require("path").join(process.argv[2], "auth.json"))) {
              process.stderr.write("grok: " + process.argv[2] + "/auth.json is not one Grok sign-in Kosmos can read, so this agent keeps any XAI_API_KEY\n");
            }
          } catch (e) {
            // The key stays, and the log says why: a silent keep would read as "not a subscription".
            process.stderr.write("grok: could not read what kind of account " + process.argv[2] + " is (" + ((e && e.message) || e) + "), so this agent keeps any XAI_API_KEY\n");
          }
        })();
      ' "$_eng/grokaccounts.js" "$_GROK_ACCT" || true)"
    elif [ -e "${_GROK_ACCT}/auth.json" ]; then
      echo "grok: ${_GROK_ACCT}/auth.json is there but this supervisor cannot reach the engine or node to read it; unverified token doors are refused" >&2
    fi
    if [ "$_GROK_KIND" = subscription ]; then
      _kept=()
      _i=0
      _n=${#PANE_ENV[@]}
      while [ "$_i" -lt "$_n" ]; do
        if [ "${PANE_ENV[$_i]}" = "-e" ] && [ $((_i + 1)) -lt "$_n" ]; then
          case "${PANE_ENV[$((_i + 1))]}" in
            XAI_API_KEY=*) ;;
            *) _kept+=(-e "${PANE_ENV[$((_i + 1))]}") ;;
          esac
          _i=$((_i + 2))
        else
          _kept+=("${PANE_ENV[$_i]}")
          _i=$((_i + 1))
        fi
      done
      PANE_ENV=(${_kept[@]+"${_kept[@]}"})
      remove_launch_secret XAI_API_KEY
      unset _kept _i _n
      _GROK_PREFIX=(/usr/bin/env -u XAI_API_KEY)
    fi
    unset _GROK_ACCT _GROK_KIND
    GROK_MODEL="${MODEL:-grok-4.6}"
    PANE_ENV+=( \
      -e "GROK_CLAUDE_HOOKS_ENABLED=0" -e "GROK_CLAUDE_AGENTS_ENABLED=false" \
      -e "GROK_CLAUDE_RULES_ENABLED=false" -e "GROK_CLAUDE_SKILLS_ENABLED=false" \
      -e "GROK_CLAUDE_MCPS_ENABLED=false" \
      -e "GROK_CURSOR_HOOKS_ENABLED=false" -e "GROK_CURSOR_AGENTS_ENABLED=false" \
      -e "GROK_CURSOR_RULES_ENABLED=false" -e "GROK_CURSOR_SKILLS_ENABLED=false" \
      -e "GROK_CURSOR_MCPS_ENABLED=false" \
      -e "GROK_CLAUDE_SESSIONS_ENABLED=false" -e "GROK_CURSOR_SESSIONS_ENABLED=false" \
      -e "GROK_CODEX_HOOKS_ENABLED=false" -e "GROK_CODEX_AGENTS_ENABLED=false" \
      -e "GROK_CODEX_RULES_ENABLED=false" -e "GROK_CODEX_SKILLS_ENABLED=false" \
      -e "GROK_CODEX_MCPS_ENABLED=false" -e "GROK_CODEX_SESSIONS_ENABLED=false" \
      -e "GROK_SUBAGENTS=0"
    )
    launch_pane ${_KC_WALL[@]+"${_KC_WALL[@]}"} ${_GROK_PREFIX[@]+"${_GROK_PREFIX[@]}"} "$CLAUDE" --permission-mode bypassPermissions --always-approve --trust -m "$GROK_MODEL" || exit 1
  elif [ "$RUNNER" = antigravity ]; then
    # #3568: the Antigravity runner (Google's agy). The board sets one up unless AGENT_WORKFORCE_ANTIGRAVITY=0, and a job set up while it was on keeps
    # launching here after it is turned off, including the trust write below. Launched with its documented flags only (agy 1.2.10 --help):
    #   --dangerously-skip-permissions : auto-approve tool requests (the claude/gemini/grok analog)
    #   --model                        : only when a model was recorded; empty lets agy pick.
    # The pane's own directory is agy's workspace (it has no --cwd). The person signs in to
    # Antigravity inside this pane with their own Google account; Kosmos never reads or reuses
    # agy's stored sign-in. Status comes from agy's own hooks (#4043, below).
    # kosmos#10228 slice 2: an agy agent the person listed in agent-keychain-wall.json starts with a home
    # and keychain of its own (engine/keychainwall.js ownHomeFor says why and what it costs). Off for
    # everyone else: H is empty and nothing below changes. S means the engine refused (the own keychain
    # could not be made, or is locked, or cannot be checked): the agent does not start at all, so it never
    # runs with the person's keychain. An engine that throws for a listed agent stops it too, even one that cannot
    # load, as long as its store and the list can still be read. No node or no engine at all, or a node that dies
    # without a word: the list is read by its default path below, and an agent it names does not start. Only that
    # default list is read then: a list kept under another store root (a world's own) is not seen, and its agents start.
    _OWN_HOME=""; _OWN_AGY_HOME=""; _own_stop=""; _own_why=""; _own_pins=(); _own_done=""
    if [ -n "${_eng:-}" ] && [ -n "${NODE_BIN:-}" ] && [ -f "$_eng/keychainwall.js" ]; then
      while IFS= read -r _own_line; do
        case "$_own_line" in
          "H "?*) _OWN_HOME="${_own_line#H }" ;;
          "S") _own_stop=1 ;;
          "E") _own_done=1 ;;
          "P AGENT_WORKFORCE_"*=?*) _own_pins+=("${_own_line#P }") ;;
          "Y "?*) _own_why="${_own_line#Y }" ;;
        esac
      done < <("$NODE_BIN" -e '
          try {
            const r = require(process.argv[1]).ownHomeFor(process.argv[2], "antigravity");
            const out = [];
            if (r.home) {
              out.push("H " + r.home);
              const pins = require(process.argv[1]).ownHomePins();
              for (const k of Object.keys(pins)) if (pins[k] && !/[\r\n]/.test(pins[k])) out.push("P " + k + "=" + pins[k]);
            }
            if (r.stop) out.push("S");
            if (r.why) out.push("Y " + r.why);
            out.push("E");
            process.stdout.write(out.join("\n") + "\n");
          } catch (e) {
            // A listed agent never falls back to your home: if the list still says it is listed, it does not start.
            // The engine may be what failed to load, so this also opens the list itself, at its file beside the
            // store: a file that names this agent stops it even when keychainwall.js itself cannot be read.
            let listed = false;
            // known: the list was read by one of the two readings below. Without it, E is not printed, so the shell reads
            // the list at its default path itself (below), and errs toward not starting.
            let known = false;
            try { listed = require(process.argv[1]).wallFor(process.argv[2]); known = true; } catch { listed = false; }
            // Not listed by what the engine found (or nothing found): open the file itself, beside the store.
            const why = String(e && e.message || e).split("\n")[0];
            // A list that cannot be parsed is read by mention, as the engine and the shell fallback read it.
            if (!listed) {
              try {
                const fs = require("fs"), path = require("path");
                const f = path.join(require(path.join(path.dirname(process.argv[1]), "store.js")).ROOT, "agent-keychain-wall.json");
                const raw = fs.readFileSync(f, "utf8");
                known = true;
                let a = null;
                try { a = JSON.parse(raw).agents; } catch { a = null; }
                listed = Array.isArray(a) ? a.includes(process.argv[2]) : raw.includes(JSON.stringify(process.argv[2]));
              } catch (e2) { listed = false; if (e2 && e2.code === "ENOENT") known = true; }
            }
            listed = listed && process.platform === "darwin";   // as the engine: off the Mac nobody has a home of their own
            process.stdout.write(listed
              ? "S\nY could not set up the home of its own for this agent (" + why + "); it does not start, so that it never runs with your own keychain\n"
              : "Y could not check whether this agent has a home of its own (" + why + "); it starts with your home\n");
            if (known) process.stdout.write("E\n");
          }
        ' "$_eng/keychainwall.js" "$(token_roster_name)" 2>/dev/null || true)
    fi
    # E is the engine's last line. Without it node died before answering (killed, out of memory), or there was no
    # node or no engine to ask at all, so nothing
    # said who is listed. The list is then read here, at the store's default place (engine/store.js dataRootFor:
    # AGENT_WORKFORCE_DATA/Kosmos, else <home>/Library/Application Support/Kosmos; Kosmos is store.APP, and a test
    # asserts this path is the engine's wallFile() in both layouts), and any mention of this
    # agent's name stops it: wrong only toward not starting. On the Mac only, as the engine is: off the Mac a listed
    # agent starts with your home either way (a home of its own is built for the Mac only).
    if [ -z "$_own_done" ] && [ "$(uname -s)" = Darwin ]; then
      _own_list="${AGENT_WORKFORCE_DATA:+$AGENT_WORKFORCE_DATA/Kosmos}"
      [ -n "$_own_list" ] || _own_list="${AGENT_WORKFORCE_HOME:-$HOME}/Library/Application Support/Kosmos"
      _own_list="$_own_list/agent-keychain-wall.json"
      if [ -f "$_own_list" ] && grep -qF "\"$(token_roster_name)\"" "$_own_list" 2>/dev/null; then
        _own_stop=1; _own_why="could not ask Kosmos whether this agent has a home of its own (the check could not run, or ended without an answer), and the list names it; it does not start, so that it never runs with your own keychain"
      elif [ -e "$_own_list" ] && { [ ! -f "$_own_list" ] || [ ! -r "$_own_list" ]; }; then
        # There but unreadable (a folder, no permission): nothing says it does not name this agent, as the engine reads it.
        _own_stop=1; _own_why="could not ask Kosmos whether this agent has a home of its own (the check could not run, or ended without an answer), and the list ($_own_list) is there but cannot be read; it does not start, so that it never runs with your own keychain"
      fi
      unset _own_list
    fi
    [ -n "$_own_why" ] && say "$_own_why"
    if [ -n "$_own_stop" ]; then
      say "cannot start $SESSION: it is listed for a home and keychain of its own, and those are not ready (above)"
      exit 1
    fi
    if [ -n "$_OWN_HOME" ] && [ ${#_own_pins[@]} -ne 3 ]; then
      say "cannot start $SESSION: its own home is ready, but where your Kosmos keeps its board could not be worked out, and from a home of its own it could not post"
      exit 1
    fi
    if [ -n "$_OWN_HOME" ]; then
      # Replace HOME in the pane's environment rather than add a second one: tmux's handling of a
      # duplicate key decides the winner otherwise (the #4592 note above).
      _own_env=()
      _i=0
      while [ $_i -lt ${#PANE_ENV[@]} ]; do
        if [ "${PANE_ENV[$_i]}" = "-e" ] && [ $((_i + 1)) -lt ${#PANE_ENV[@]} ]; then
          case "${PANE_ENV[$((_i + 1))]}" in
            HOME=*|AGENT_WORKFORCE_DATA=*|AGENT_WORKFORCE_WORKERS=*|AGENT_WORKFORCE_PROJECTS=*) _i=$((_i + 2)); continue ;;
          esac
        fi
        _own_env+=("${PANE_ENV[$_i]}"); _i=$((_i + 1))
      done
      PANE_ENV=(${_own_env[@]+"${_own_env[@]}"} -e "HOME=$_OWN_HOME")
      # Kosmos's own store, workers and projects folders stay the person's (engine ownHomePins): resolved from a
      # home of its own, the kosmos CLI in the pane would find no board token and could not post.
      for _p in ${_own_pins[@]+"${_own_pins[@]}"}; do PANE_ENV+=(-e "$_p"); done
      # agy keeps its settings (and the trust answer below) under the home it runs with. Handed to the
      # trust step only, not exported: nothing else in this supervisor should read another agy folder.
      _OWN_AGY_HOME="$_OWN_HOME/.gemini/antigravity-cli"
      unset _own_env _i
      # kosmos#10228 slice 2c: and behind the keychain wall, with this home given back (engine launchPrefix). A wall
      # that cannot be built leaves it starting with its own home, and the log says why.
      ask_keychain_wall antigravity
    fi
    unset _own_stop _own_why _own_line _own_pins _p _own_done
    # agy asks "trust this folder?" on every new folder and has no flag to skip it (measured
    # 2026-09-25), so pre-answer it here, before every launch. Best-effort, like
    # ensure-launch-trust.js below for Claude: if it cannot write, the prompt shows instead.
    if [ -n "${_eng:-}" ] && [ -f "$_eng/agytrust.js" ] && [ -n "${NODE_BIN:-}" ]; then
      # stderr (why, if it could not) goes to the agent log; stdout is `trusted` only when it did (#4417's seed below).
      if [ -n "$_OWN_AGY_HOME" ]; then
        _AGY_TRUSTED="$(AGENT_WORKFORCE_AGY_HOME="$_OWN_AGY_HOME" "$NODE_BIN" "$_eng/agytrust.js" "$WORKDIR" || true)"
      else
        _AGY_TRUSTED="$("$NODE_BIN" "$_eng/agytrust.js" "$WORKDIR" || true)"
      fi
    fi
    # #4043: agy's own hooks tell the board what it is doing (working / idle), in place of "Can't
    # tell". Before every launch, make the workdir's .agents/hooks.json carry Kosmos's one entry
    # (kosmos-report -> the report bridge beside this script, run by the bundled node). The person's
    # other hooks are kept; a file that is not JSON is left alone. Best-effort, never blocks launch.
    _AGY_BRIDGE="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)/agy-report-bridge.js"
    if [ -n "${_eng:-}" ] && [ -f "$_eng/agyhooks.js" ] && [ -n "${NODE_BIN:-}" ] && [ -f "$_AGY_BRIDGE" ]; then
      # agy's version decides whether the ask_question hooks are safe to write (agyhooks MIN_TOOL_HOOKS).
      _AGY_VERSION="$("$CLAUDE" --version 2>/dev/null | head -n 1 || true)"
      # #4417: its stdout is `hooked` only when the hook is in place and on (the seed below depends on it); stderr, the
      # reason it could not, still goes to the agent log.
      _AGY_HOOKED="$("$NODE_BIN" "$_eng/agyhooks.js" "$WORKDIR" "$NODE_BIN" "$_AGY_BRIDGE" "$_AGY_VERSION" || true)"
      unset _AGY_VERSION
    fi
    _AGY_ARGS=(--dangerously-skip-permissions)
    [ -n "${MODEL:-}" ] && _AGY_ARGS+=(--model "$MODEL")
    # #4417: -P -F prints the new pane's id, taken at creation rather than looked up by session name afterwards.
    prepare_secret_entry
    # #4530: this arm makes its session itself rather than through launch_pane (it needs the pane
    # id), so it marks the run started itself: left at 0, the EXIT trap would retire this LIVE
    # run's token on any exit, a SIGTERM or a tmux that failed to answer once (review of #4530,
    # iteration 2). Before the call and unmarked on failure, as launch_pane does, and outside the
    # $(...), which runs in a subshell.
    RUN_STARTED=1
    _AGY_PANE="$(tmux_new_session -d -s "$SESSION" -P -F '#{pane_id}' -c "$WORKDIR" ${PANE_ENV[@]+"${PANE_ENV[@]}"} ${SECRET_ENTRY[@]+"${SECRET_ENTRY[@]}"} \
      ${_KC_WALL[@]+"${_KC_WALL[@]}"} "$CLAUDE" "${_AGY_ARGS[@]}")" || { RUN_STARTED=0; exit 1; }
    unset _AGY_ARGS
  elif [ "$RUNNER" = muse ]; then
    # #3939 slice 3c-3a: Meta Muse. Muse Code's own screen cannot be read from outside, and Meta's
    # headless route is one `muse exec` per turn, so the pane runs Kosmos's front instead
    # (engine/musefront.js): it takes each message the board types and runs one Muse turn on this
    # agent's own session. $CLAUDE is the muse binary create.js checked, handed to the front's turns
    # as AGENT_WORKFORCE_MUSE_BIN so they run that one. The report bridge beside this script is passed
    # only when it is there; otherwise the front uses the one beside the engine.
    if [ -z "${NODE_BIN:-}" ] || [ -z "${_eng:-}" ] || [ ! -f "$_eng/musefront.js" ]; then
      say "cannot start $SESSION: Kosmos's Muse front or node is not on this computer"
      exit 1
    fi
    _MUSE_ENV=(-e "AGENT_WORKFORCE_MUSE_BIN=$CLAUDE")
    _MUSE_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)"
    if [ -n "$_MUSE_DIR" ] && [ -f "$_MUSE_DIR/agy-report-bridge.js" ]; then
      _MUSE_ENV+=(-e "KOSMOS_MUSE_BRIDGE=$_MUSE_DIR/agy-report-bridge.js")
    fi
    PANE_ENV+=("${_MUSE_ENV[@]}")
    launch_pane "$NODE_BIN" "$_eng/musefront.js" "$WORKDIR" || exit 1
    unset _MUSE_ENV _MUSE_DIR
  else
    # #7206: an account home named for a vendor whose endpoint speaks Claude Code's API (~/.kosmos-deepseek-<label>,
    # engine/anthropiccompat.js) points this agent at that vendor with the person's key; a Bedrock home (#9760) instead
    # selects Bedrock with the person's AWS profile, and has no key and no launch secret. The one way an ANTHROPIC_*
    # value reaches a pane today is the tmux server's global environment (nothing above forwards one or hands one in as
    # a secret): each variable the account sets is a -e pair, which beats it, and every other launch variable is
    # removed with env -u (the AWS_* ones on a Bedrock launch only, see below), so no inherited launch variable can send
    # the agent or its key somewhere else. Proxy settings and AWS_CA_BUNDLE are inherited on purpose (a company proxy). The key
    # travels as a launch secret, never in tmux's environment. A folder named for a vendor whose settings cannot be used
    # stops the launch with the reason: starting Claude Code against Anthropic with no sign-in would only fail later,
    # in words about Claude.
    COMPAT_PREFIX=()
    case "$(basename "${EFFECTIVE_CCD:-}")" in
      .kosmos-deepseek-?*|.kosmos-glm-?*|.kosmos-minimax-?*|.kosmos-kimi-?*|.kosmos-bedrock-?*)   # #7206 slice 2a: GLM, a second row of the same table; slice 3: MiniMax; #9793: Kimi; #9760: AWS Bedrock (no key: a profile and a region)
        if [ -z "${_eng:-}" ] || [ -z "${NODE_BIN:-}" ] || [ ! -f "$_eng/anthropiccompat.js" ]; then
          say "$SESSION: Kosmos could not load its provider helper; the agent was not started"
          exit 1
        fi
        _cx_file="$(mktemp)" || { say "$SESSION: could not read its provider account; the agent was not started"; exit 1; }
        COMPAT_TMP="$_cx_file"   # review 1: it holds the key until read; the EXIT trap removes it if the launch is cut short
        _cx_rc=0
        "$NODE_BIN" "$_eng/anthropiccompat.js" launch-env "$EFFECTIVE_CCD" > "$_cx_file" 2>/dev/null || _cx_rc=$?
        if [ "$_cx_rc" -ne 0 ]; then
          _cx_why="$(head -c 300 "$_cx_file" | tr -d '\n')"
          say "$SESSION: ${_cx_why:-Kosmos could not read this provider account}; the agent was not started"
          rm -f -- "$_cx_file"
          exit 1
        fi
        _cx_set=()
        while IFS= read -r -d '' _cx_pair; do _cx_set+=("$_cx_pair"); done < "$_cx_file"
        rm -f -- "$_cx_file"
        COMPAT_TMP=""
        if [ "${#_cx_set[@]}" -eq 0 ]; then
          say "$SESSION: its provider account gave no launch settings; the agent was not started"
          exit 1
        fi
        # Set what the account names: the key as a launch secret, the rest as -e pairs (a -e pair beats tmux's global
        # environment). The model also goes to --model, since $MODEL would otherwise send a claude-* id to the vendor.
        # #9760: every launch variable (engine/anthropiccompat.js LAUNCH_VARS); the ones this account sets are taken out
        # of the list below, since `env -u` runs inside the pane, after tmux's -e pairs, and would remove them again.
        _cx_unset=(ANTHROPIC_BASE_URL ANTHROPIC_AUTH_TOKEN ANTHROPIC_API_KEY ANTHROPIC_MODEL ANTHROPIC_SMALL_FAST_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL ANTHROPIC_CUSTOM_HEADERS ANTHROPIC_BETAS CLAUDE_CODE_SUBAGENT_MODEL CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CODE_USE_MANTLE CLAUDE_CODE_USE_ANTHROPIC_AWS CLAUDE_CODE_USE_GATEWAY CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD ANTHROPIC_BEDROCK_MANTLE_BASE_URL ANTHROPIC_AWS_BASE_URL ANTHROPIC_AWS_API_KEY CLAUDE_CODE_SKIP_MANTLE_AUTH ANTHROPIC_BEDROCK_REGION_PREFIX ANTHROPIC_BEDROCK_SERVICE_TIER AWS_PROFILE AWS_DEFAULT_PROFILE AWS_REGION AWS_DEFAULT_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_BEARER_TOKEN_BEDROCK AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE ANTHROPIC_BEDROCK_BASE_URL CLAUDE_CODE_SKIP_BEDROCK_AUTH ANTHROPIC_SMALL_FAST_MODEL_AWS_REGION AWS_WEB_IDENTITY_TOKEN_FILE AWS_ROLE_ARN AWS_ROLE_SESSION_NAME AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE AWS_ENDPOINT_URL AWS_ENDPOINT_URL_BEDROCK AWS_ENDPOINT_URL_BEDROCK_RUNTIME AWS_ENDPOINT_URL_SSO AWS_ENDPOINT_URL_SSO_OIDC AWS_ENDPOINT_URL_STS AWS_EC2_METADATA_SERVICE_ENDPOINT AWS_EC2_METADATA_SERVICE_ENDPOINT_MODE AWS_EC2_METADATA_DISABLED AWS_IGNORE_CONFIGURED_ENDPOINT_URLS AWS_USE_FIPS_ENDPOINT AWS_USE_DUALSTACK_ENDPOINT CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC)
        for _cx_pair in "${_cx_set[@]}"; do
          case "$_cx_pair" in
            ANTHROPIC_AUTH_TOKEN=*)
              add_launch_secret ANTHROPIC_AUTH_TOKEN "${_cx_pair#ANTHROPIC_AUTH_TOKEN=}"
              # Review 3: add_launch_secret can decline a value and still return 0; the key itself must be queued.
              case " ${SECRET_ENV[*]-} " in *" ANTHROPIC_AUTH_TOKEN="*) ;; *)
                say "$SESSION: its provider key could not be handed to the agent privately; the agent was not started"
                exit 1 ;;
              esac
              COMPAT_KEYED=1 ;;
            ANTHROPIC_MODEL=*) MODEL="${_cx_pair#ANTHROPIC_MODEL=}"; PANE_ENV+=(-e "$_cx_pair") ;;
            ANTHROPIC_*=*|CLAUDE_CODE_*=*|AWS_PROFILE=*|AWS_REGION=*) PANE_ENV+=(-e "$_cx_pair") ;;   # #9760: the two AWS names a Bedrock account sets
            *) say "$SESSION: its provider account gave a setting Kosmos does not pass on; the agent was not started"; exit 1 ;;
          esac
        done
        # Keep in the unset list only what this account did not set. The AWS_* names are removed only on a Bedrock launch
        # (the account set CLAUDE_CODE_USE_BEDROCK): Claude Code reads them only on Bedrock, and a key vendor's agent keeps
        # whatever AWS settings its own tool work was given, as before #9760.
        _cx_bedrock=0
        for _cx_pair in "${_cx_set[@]}"; do case "$_cx_pair" in CLAUDE_CODE_USE_BEDROCK=1) _cx_bedrock=1 ;; esac; done
        _cx_keep=()
        for _cx_var in "${_cx_unset[@]}"; do
          case "$_cx_var" in AWS_*) [ "$_cx_bedrock" = 1 ] || continue ;; esac
          _cx_isset=0
          for _cx_pair in "${_cx_set[@]}"; do case "$_cx_pair" in "$_cx_var="*) _cx_isset=1 ;; esac; done
          [ "$_cx_isset" = 1 ] || _cx_keep+=("$_cx_var")
        done
        _cx_unset=("${_cx_keep[@]}")
        # The variables the account does not set are removed outright, so a server-global value cannot reach the pane.
        COMPAT_PREFIX=(/usr/bin/env)
        for _cx_var in "${_cx_unset[@]}"; do COMPAT_PREFIX+=(-u "$_cx_var"); done
        unset _cx_file _cx_rc _cx_why _cx_set _cx_pair _cx_var _cx_unset _cx_keep _cx_isset _cx_bedrock
        ;;
    esac
    # #2808 class-1 / #2129: re-apply the folder-trust write + bypass pre-accept BEFORE
    # this (re)launch. engine/create.js writes them once at CREATE, but a restart re-runs
    # THIS script, not create.js, and --dangerously-skip-permissions does NOT answer the
    # folder-trust dialog (a separate startup gate) -- so without this a restarted agent
    # can park on the #2129 trust prompt in a TUI nobody can answer. Best-effort +
    # idempotent (the shim always exits 0, re-writes nothing when the keys are set), same
    # $_eng/$NODE_BIN resolution and same best-effort posture as the codex-dismiss shim above.
    # The extra `[ -n "${_eng:-}" ]` (which that shim omits) is deliberate: the codex shim
    # builds its path from `$(dirname "$0")` which is always set, whereas $_eng can be empty
    # (no engine, no pointer), so guarding it keeps the `-f` test off a bare "/ensure-launch-
    # trust.js". Claude arm only: the codex arm has its own trustCodexFolder + dismiss shim,
    # and its CLAUDE_CONFIG_DIR is a CODEX_HOME that must never take a CLAUDE trust write.
    if [ -n "${_eng:-}" ] && [ -f "$_eng/ensure-launch-trust.js" ] && [ -n "${NODE_BIN:-}" ]; then
      # #3417: EFFECTIVE_CCD (resolved above), NOT ${CLAUDE_CONFIG_DIR:-}. The bare env
      # var is empty for a default-account agent whose pane nonetheless inherits the tmux
      # server-global CLAUDE_CONFIG_DIR, which sent the trust write to ~/.claude.json while
      # the pane read <server-global>/.claude.json. EFFECTIVE_CCD is exactly what the pane
      # is launched with (the -e above), so the write and the read agree by construction.
      "$NODE_BIN" "$_eng/ensure-launch-trust.js" "$WORKDIR" "${EFFECTIVE_CCD:-}" >/dev/null 2>&1 || true
    fi
    # #3633: the agent's own private browser (engine/agentbrowser.js). The shim prints
    # a config path once the pinned browser is installed, and nothing otherwise, so
    # an agent started before the install landed simply has no browser this launch.
    # Only a path to an existing file is passed on: a missing --mcp-config file stops
    # claude from starting. `--mcp-config` takes several values, so it goes before
    # --dangerously-skip-permissions, a flag, which ends its list.
    MCP_ARGS=()
    if [ -n "${_eng:-}" ] && [ -f "$_eng/agent-browser-config.js" ] && [ -n "${NODE_BIN:-}" ]; then
      _mcp="$("$NODE_BIN" "$_eng/agent-browser-config.js" "$SESSION" 2>/dev/null || true)"   # kosmos#8928: one config per agent
      # Absolute only: claude runs from $WORKDIR, where a relative path would not resolve.
      case "$_mcp" in /*) if [ -f "$_mcp" ]; then MCP_ARGS=(--mcp-config "$_mcp"); fi ;; esac
      unset _mcp
    fi
    # #5406 (Josh 2026-10-07): the agent does not stop on a prompt the person's own ask rules raise. A Kosmos-owned
    # settings file with one PermissionRequest hook that answers allow (engine/agentpermission.js), passed with
    # --settings and merged with the person's own settings, which are never written. Only a path to an existing file
    # is passed on (a missing --settings file stops claude); none means the agent launches as before.
    # kosmos#10565: a per-agent copy of that file, with this agent's chat bot decided from its own chat folder at every
    # launch (never from this job's plist, so no writer of the plist can drop it; engine/agentchat.js). Its own
    # folder: the pane gets DISCORD_STATE_DIR for it, the settings file turns the plugin on (when it could be written),
    # and the launch gets --channels. None: the settings file turns the plugin off and DISCORD_STATE_DIR names Kosmos's
    # empty chat folder. Either way the -e overrides a folder left in the tmux server's own environment (a server first
    # started by an old launcher). When the shim gives no folder it names /var/empty, which holds no token and which the
    # agent cannot write or create, so a plugin the account leaves on cannot keep its files anywhere (not in its own install folder).
    PERM_ARGS=()
    CHAT_ARGS=()
    _chat_pane=/var/empty
    if [ -n "${_eng:-}" ] && [ -f "$_eng/agent-chat-config.js" ] && [ -n "${NODE_BIN:-}" ]; then
      _chat_state=""
      _chat_note=""
      while IFS= read -r _line; do
        case "$_line" in
          settings=/*) _perm="${_line#settings=}"
            if [ -f "$_perm" ]; then PERM_ARGS=(--settings "$_perm"); else _chat_note="${_chat_note:+$_chat_note; }its chat settings file was gone at launch; the chat plugin is left as its account sets it"; fi ;;
          state=/*) _chat_state="${_line#state=}" ;;
          channels=?*) CHAT_ARGS=(--channels "${_line#channels=}") ;;
          fallback=write) _chat_note="${_chat_note:+$_chat_note; }its own chat settings could not be written; the chat plugin is left as its account sets it" ;;
          fallback=name) _chat_note="${_chat_note:+$_chat_note; }its name is not plain; the chat plugin is left as its account sets it" ;;
        esac
      done < <("$NODE_BIN" "$_eng/agent-chat-config.js" "$SESSION" 2>/dev/null || true)
      if [ -n "$_chat_state" ]; then _chat_pane="$_chat_state"
      else _chat_note="${_chat_note:+$_chat_note; }its chat settings could not be worked out; launching without them"; fi
      if [ -n "$_chat_note" ]; then
        if [ "${#CHAT_ARGS[@]}" -gt 0 ]; then _chat_note="$_chat_note (--channels is still passed)"; fi
        say "$SESSION: $_chat_note"
      fi
      # The chat plugin takes DISCORD_BOT_TOKEN from its environment before its folder's .env, so a token pasted
      # into Kosmos's Discord door (secrets/env, every pane's launch secrets) would run this agent as the door's bot.
      # An agent with its own folder (the one that gets --channels) is handed no door token, and any DISCORD_BOT_TOKEN
      # in the tmux server's own environment is removed outright (an empty value would also hide the folder's .env).
      if [ "${#CHAT_ARGS[@]}" -gt 0 ]; then
        remove_launch_secret DISCORD_BOT_TOKEN
        [ "${#COMPAT_PREFIX[@]}" -gt 0 ] || COMPAT_PREFIX=(/usr/bin/env)
        COMPAT_PREFIX+=(-u DISCORD_BOT_TOKEN)
      fi
      unset _line _perm _chat_state _chat_note
    fi
    # The permission file alone when the chat shim gave no usable settings file (it could not run, an older engine has
    # none, or the file it named was gone at launch).
    if [ "${#PERM_ARGS[@]}" -eq 0 ] && [ -n "${_eng:-}" ] && [ -f "$_eng/agent-permission-config.js" ] && [ -n "${NODE_BIN:-}" ]; then
      _perm="$("$NODE_BIN" "$_eng/agent-permission-config.js" 2>/dev/null || true)"
      case "$_perm" in /*) if [ -f "$_perm" ]; then PERM_ARGS=(--settings "$_perm"); fi ;; esac
      unset _perm
    fi
    # Every claude launch names its chat folder, so one in the tmux server's own environment never reaches the pane,
    # even with no chat shim in this engine.
    PANE_ENV+=(-e "DISCORD_STATE_DIR=$_chat_pane")
    unset _chat_pane
    # kosmos#10781: Kosmos's held copy of Claude Code, when this board holds one (engine/heldclaude.js picks, at every
    # start, and records which copy and why). It prints nothing when it cannot answer, and the person's own copy (the
    # job's path) starts as before: the hold never stops an agent from starting.
    # A held copy also gets a settings file keeping the updater off: measured, the environment setting alone loses to a
    # settings file that turns it on (the person's or the project's). It is the agent's own --settings (PERM_ARGS) with
    # that one setting added, so the start still passes ONE --settings (Splinter 09:43). No file, no held copy.
    HELD_ARGS=()
    held_refusal
    if [ -n "${_eng:-}" ] && [ -f "$_eng/heldclaude.js" ] && [ -n "${NODE_BIN:-}" ]; then
      # The merge takes the agent's own --settings file only in the shape (--settings <file>), or none: any other shape is
      # told to the pick (odd), which then starts the person's own copy, writes nothing and says held-args-unexpected.
      _held_other=""; _held_shape=""
      if [ -z "${PERM_ARGS[0]+x}" ]; then :
      elif [ "${PERM_ARGS[0]}" = --settings ] && [ -n "${PERM_ARGS[1]+x}" ] && [ -z "${PERM_ARGS[2]+x}" ]; then _held_other="${PERM_ARGS[1]}"
      else _held_shape=odd; fi
      _held="$("$NODE_BIN" "$_eng/heldclaude.js" pick "$SESSION" "$CLAUDE" "$(held_dir)" "$_held_other" ${_held_shape:+"$_held_shape"} 2>/dev/null || true)"
      unset _held_other _held_shape
      _held_bin="${_held%%$'\n'*}"; _held_set=""
      case "$_held" in *$'\n'"SETTINGS /"*) _held_set="${_held#*$'\n'SETTINGS }"; _held_set="${_held_set%%$'\n'*}" ;; esac
      case "$_held_bin" in
        # The merge above read PERM_ARGS[1] as its one file, so a held start replaces PERM_ARGS only while it is empty or
        # exactly (--settings <file>); any other shape keeps the person's own copy with its own arguments, said as NOSHAPE.
        "BIN /"*"/claude-held/"*) if [ -z "$_held_set" ] || [ ! -f "$_held_set" ]; then _held="NOSET"; elif [ -z "${PERM_ARGS[0]+x}" ] || { [ "${PERM_ARGS[0]}" = --settings ] && [ -n "${PERM_ARGS[1]+x}" ] && [ -z "${PERM_ARGS[2]+x}" ]; }; then CLAUDE="${_held_bin#BIN }"; HELD_ARGS=(--settings "$_held_set"); PERM_ARGS=(); else _held="NOSHAPE"; fi ;;
        "BIN /"*) CLAUDE="${_held_bin#BIN }" ;;
      esac
      unset _held_bin _held_set
    fi
    # Review 2: no answer (node failed, or the engine has no heldclaude.js) means the person's own copy starts, so a record
    # left from an earlier start would say otherwise. It is replaced by one saying could-not-pick, so the report counts it.
    # Any "BIN ..." answer was recorded by the pick itself. Review 4: a held copy picked but started as the person's own
    # (its settings file not there at launch, or the agent's own arguments in a shape the merge does not take) says why.
    case "${_held:-}" in
      "BIN "*) ;;
      *)
        case "${_held:-}" in NOSET) _why=held-settings-not-written ;; NOSHAPE) _why=held-args-unexpected ;; *) _why=could-not-pick ;; esac
        case "$SESSION" in *[!A-Za-z0-9._+-]*|''|[._+-]*) ;; *) _hd="$(held_dir)"; [ -n "$_hd" ] && [ -d "$_hd/agents" ] && { { printf '{"copy":"own","version":null,"why":"%s","at":"%s"}\n' "$_why" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "${_hd:?}/agents/.${SESSION:?}.json.$$" && mv -f "${_hd:?}/agents/.${SESSION:?}.json.$$" "${_hd:?}/agents/${SESSION:?}.json"; } 2>/dev/null || { rm -f "${_hd:?}/agents/.${SESSION:?}.json.$$" "${_hd:?}/agents/${SESSION:?}.json" 2>/dev/null; }; } ;; esac
        unset _hd _why ;;
    esac
    unset _held
    if [ -n "$MODEL" ]; then
      launch_pane ${COMPAT_PREFIX[@]+"${COMPAT_PREFIX[@]}"} "$CLAUDE" ${MCP_ARGS[@]+"${MCP_ARGS[@]}"} ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} ${CHAT_ARGS[@]+"${CHAT_ARGS[@]}"} ${HELD_ARGS[@]+"${HELD_ARGS[@]}"} --dangerously-skip-permissions --model "$MODEL" || exit 1
    else
      launch_pane ${COMPAT_PREFIX[@]+"${COMPAT_PREFIX[@]}"} "$CLAUDE" ${MCP_ARGS[@]+"${MCP_ARGS[@]}"} ${PERM_ARGS[@]+"${PERM_ARGS[@]}"} ${CHAT_ARGS[@]+"${CHAT_ARGS[@]}"} ${HELD_ARGS[@]+"${HELD_ARGS[@]}"} --dangerously-skip-permissions || exit 1
    fi
  fi
fi

# The claim, on "$TARGET:" (=name:, exact for set-option: kosmos#10819). A session
# that died since the check above gets no claim, and it never lands on a
# longer-named session.
#
# Without it this agent is anonymous on the board after every
# restart, whatever it was when it was created: no name, no role, no model, and
# no editable instructions. It is a tmux user option, so it dies with the
# session -- which is exactly why it is trustworthy, and exactly why it has to
# be set at every start rather than once at creation.
"$TMUX_BIN" set-option -t "$TARGET:" @kosmos_agent "$SESSION" \
  || say "could not claim $SESSION -- the board will not recognise it"
# The runner rides beside the claim (#245), for the same reason and with the
# same lifetime: pane_current_command cannot say which runner this is (the
# npm-installed codex fronts as `node`), so the process that KNOWS records
# it, and the board reads a fact instead of inferring one.
"$TMUX_BIN" set-option -t "$TARGET:" @kosmos_runner "$RUNNER" \
  || say "could not record $SESSION's runner -- the board will read it as claude"
# #4530: which run's sender token this session holds, so the supervisor that sees it end
# can retire that token even when it is not the one that launched it (a supervisor
# restarted mid-run adopts the live session and never minted). The instance is a label,
# not a secret (sendertoken.js), and it dies with the session like the claim above.
# Both directions go by EXACT name (session_id_exact): a prefix match could stamp this
# run onto `foo-discord`, or read `foo-discord`'s run as ours and retire a live token.
if [ -z "$adopt" ] && [ -n "$RUN_INSTANCE" ]; then
  _sid="$(session_id_exact)"
  [ -n "$_sid" ] && "$TMUX_BIN" set-option -t "$_sid" @kosmos_token_instance "$RUN_INSTANCE" 2>/dev/null || true
  # This run's session exists and is claimed, and a session name is unique, so every
  # other run launched for it has ended: retire their tokens now.
  if [ -n "$_sid" ]; then
    # Untagged tokens too (every run minted before #4530), unless the twin may be running on one.
    _unt=1; if twin_session_may_live; then _unt=0; fi
    _why="$(token_store sweep "$_unt")"
    [ -n "$_why" ] && say "$SESSION: earlier runs' sender tokens could not be retired ($_why); the next launch tries again"
  fi
  unset _sid _why _unt
elif [ -n "$adopt" ]; then
  RUN_INSTANCE="$("$TMUX_BIN" list-sessions -F '#{session_name}	#{@kosmos_token_instance}' 2>/dev/null \
    | awk -F '\t' -v n="$SESSION" '$1 == n { print $2; exit }')"
  case "$RUN_INSTANCE" in ''|*[!0-9a-f]*) RUN_INSTANCE="" ;; esac
fi

# #4417, for an Antigravity agent THIS run launched (the vars below start empty at the top of this script and are
# set only in its launch arm). AFTER the claim above, on purpose: the board ties a report to an agent only once its session carries
# @kosmos_agent (launchidentity.paneSessionIsOurs), so a report sent before the claim is not recorded.
# agy has no session-start hook (only PreInvocation and Stop), so an agent that was just (re)started and
# has not been spoken to read "Can't tell" until its first turn (#4414). Tell the board, once, that it is up (an idle
# until kosmos#11983, now a start marked 'launch', which the card shows as idle), but ONLY when all three hold,
# because that report never decays; each gate removes one known way that idle would be
# wrong. Not removed: a sign-out after the last confirmed check (lastKnown keeps a confirmed sign-in), and any other
# agy start-up screen nobody has measured. See .claude/plans/agyseed-4417.md.
#   - the hook is in place and on (_AGY_HOOKED, from agyhooks in the launch arm);
#   - the folder is in agy's trusted list (_AGY_TRUSTED, from agytrust in the launch arm);
#   - agystatus.lastKnown() has signedIn true.
# Sent as the new pane (its id from new-session). Of the pane's own env list, only entries named KOSMOS_*,
# AGENT_WORKFORCE_* or HOME are added (among them the port, world and store root the bridge reads).
# The launch token is inherited from this supervisor shell, not rebuilt as an
# `env NAME=value` argv entry.
# `auto`, so it never erases a deliberate wait (selfreport.record guards a launch start as it guarded the launch
# idle, kosmos#11983). Best-effort: `|| true`, and its output goes nowhere.
if [ "$RUNNER" = antigravity ] && [ -n "${NODE_BIN:-}" ] && [ -n "${_eng:-}" ] && [ -f "${_AGY_BRIDGE:-}" ] \
  && [ "${_AGY_HOOKED:-}" = hooked ] && [ "${_AGY_TRUSTED:-}" = trusted ] && [ -n "${_AGY_PANE:-}" ]; then
  _AGY_SIGNED="$("$NODE_BIN" -e 'try { const r = require(process.argv[1] + "/agystatus").lastKnown(); if (r && r.signedIn === true) process.stdout.write("signed-in"); } catch (e) { /* unknown is not signed in */ }' "$_eng" 2>/dev/null || true)"
  if [ "$_AGY_SIGNED" = signed-in ]; then
    _AGY_SEED_ENV=()
    for _x in ${PANE_ENV[@]+"${PANE_ENV[@]}"}; do
      case "$_x" in
        KOSMOS_AGENT_TOKEN_ONLY=*) ;;   # #4491: the pane's empty pin; the seed is handed this launch's own value below
        KOSMOS_*=*|AGENT_WORKFORCE_*=*|HOME=*) _AGY_SEED_ENV+=("$_x") ;;
      esac
    done
    (
      export KOSMOS_AGENT_TOKEN="${_LAUNCH_TOKEN:-}"
      env ${_AGY_SEED_ENV[@]+"${_AGY_SEED_ENV[@]}"} KOSMOS_AGENT_TOKEN_ONLY="${_LAUNCH_TOKEN_ONLY:-}" TMUX_PANE="$_AGY_PANE" "$NODE_BIN" "$_AGY_BRIDGE" KosmosLaunch </dev/null >/dev/null 2>&1
    ) || true
    unset _AGY_SEED_ENV _x
  fi
  unset _AGY_SIGNED
fi
unset _AGY_HOOKED _AGY_TRUSTED _AGY_PANE
unset _AGY_BRIDGE
unset _LAUNCH_TOKEN _LAUNCH_TOKEN_ONLY

# Stay alive while the session does, so launchd supervises the AGENT rather than
# a command that exits in a tenth of a second.
#
# ⚠️ Without this the job "finishes" immediately, KeepAlive restarts it, and the
# restart fails on the session the last run just made: a respawn loop for as
# long as the machine is on, while the agent looks perfectly healthy because the
# first attempt worked.
while "$TMUX_BIN" has-session -t "$TARGET" 2>/dev/null; do
  # kosmos#8988: the pane-died hook closes the agent's pane at once, and this ends the session that leaves; if the hook
  # did not run, this does both, so a kept pane can never hold the agent stopped.
  if agent_dead; then
    end_dead_agent   # then the usual wait, so a refused kill cannot spin
  fi
  sleep 10
done
# #4530: the run is over, so its sender token stops being a credential now rather than
# when 32 newer launches push it out. Only here, after the session is gone: a supervisor
# stopped by a signal exits above without retiring, because its run may still be alive.
# 🛑 AND ONLY ON PROOF THAT IT IS GONE. The loop above ends on ANY failure of
# has-session, and a tmux that cannot answer for a moment (an update swaps its binary
# under a running supervisor: exit 127) would otherwise retire a LIVE agent's token, so
# its reports are refused until its next launch (review of #4530, B1). tmux answers 1
# for "no such session" and for "no server" (measured); anything else is not an answer.
# Two answers of 1, a couple of seconds apart, or nothing is retired.
# #2955: the version wall is not an answer either. Usually it means the old server (and this agent with it) died and a
# newer tmux started the next one: keeping the token then costs nothing, and the next launch retires it. The one case
# where the agent is still alive is a socket file unlinked under a running server (a /tmp cleaner) and a newer server
# started at the same path; two wall answers there would retire a LIVE agent's token. So _kosmos_session_answer
# reports "wall", never 1, and nothing is retired on it.
_kosmos_session_answer() {
  local _s _r=0
  _s="$("$TMUX_BIN" has-session -t "$TARGET" 2>&1 >/dev/null)" || _r=$?
  case "$_s" in
    *"protocol version mismatch"*) echo wall; return 0 ;;
    *"server exited unexpectedly"*)   # the wall only with a socket on disk (else 3.5a's serverless voice: no server).
      # This job's sessions are always on the default socket under its TMUX_TMPDIR (launchd gives it no $TMUX, and
      # nothing here passes -L), so that one path is the whole question.
      if [ -e "${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)/default" ]; then echo wall; return 0; fi ;;
  esac
  echo "$_r"
}
_gone=0
_rc="$(_kosmos_session_answer)"
if [ "$_rc" = 1 ]; then
  sleep "$GONE_RECHECK_SECS"
  _rc="$(_kosmos_session_answer)"
  [ "$_rc" = 1 ] && _gone=1
fi
if [ "$_gone" = 1 ]; then
  [ -z "${adopt:-}" ] && record_run end   # #5154: the run this supervisor started is over
  retire_run_token
elif [ -n "${RUN_INSTANCE:-}" ]; then
  say "$SESSION: the session was not confirmed gone (has-session answered $_rc), so its run's sender token is kept; the next launch retires it"
fi
unset _gone _rc
