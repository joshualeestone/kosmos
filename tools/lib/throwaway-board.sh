# throwaway-board.sh - kosmos#9929: the FULLY SANDBOXED throwaway board a release gate boots from a pointer's own
# tarball. Moved out of tools/plus-signin-auto.sh (kosmos#9018), unchanged, so the first Kosmos+ sign-in gate and the
# board-renders gate (tools/board-render-auto.sh) boot the same board the same way. Sourced, never run.
#
# The caller defines say() and die() (die exits 2), and sets:
#   SHA      the pointer's sha256          ART      its artifact file name
#   TARBALL  a local tarball, or empty     BASE_URL where ART is downloaded from when TARBALL is empty
#   PORT     the port to boot on           V        the pointer's version (only for the "up" line)
#   KEEP     1 leaves the work folder      TB_LABEL the work folder's and tmux socket's prefix (e.g. kplusgate)
#   TB_UP_S  seconds to wait for the board
#   TB_UNLOAD_S  whole seconds to wait for launchd to let go of the jobs booted out together (default 25, see tb_unload)
#
# tb_init        makes the work folder (sets WORK, SOCK, TMUX_REAL; BOARD_PID empty). Call it, then set the EXIT trap.
# tb_fetch       copies or downloads the tarball, checks its sha256 against SHA, unpacks it into $WORK/tree.
# tb_boot        boots the board (sets D, BOARD_PID, TB_UP = its x-kosmos-board identity) and checks the port is its.
#                First it links the agents' store to the board's (kosmos#11140), and dies if something else is there.
# tb_stop        stops the board, unloads its agents' launchd jobs, anything else still running from $WORK, and its
#                tmux server.
# tb_sweep_orphans  unloads the launchd jobs a killed run left behind (tb_init calls it; also safe on its own). It
#                reaches run folders directly in this run's TMPDIR only: a killed run made under another TMPDIR is
#                reached only through a job file of its that still exists.
# tb_remove      removes the work folder (or says it was kept).
# tb_url         prints the board's address.

tb_init() {
  # kosmos#10839: first, before this run has a work folder a Ctrl-C here could strand (callers set their trap after).
  [ -z "${TB_LAUNCHCTL_SEAM:-}${TB_TEST_UNAME:-}${TB_SWEEP_MATCH:-}" ] || say "note: throwaway board test seams are set (TB_LAUNCHCTL_SEAM / TB_TEST_UNAME / TB_SWEEP_MATCH)"
  TMUX_REAL="$(command -v tmux || echo /usr/bin/false)"
  tb_sweep_orphans
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/${TB_LABEL}.XXXXXX")" || die "could not make a work folder"
  # Canonical, because the sweep below matches it against command lines, and the board's children name their paths
  # from node's realpath'd __dirname: on a Mac TMPDIR is /var/folders/.../T/ (a symlinked /var and a trailing slash),
  # so the raw mktemp answer matched none of them.
  local canon
  canon="$(cd "$WORK" && pwd -P)" || { rm -rf "${WORK:?}"; die "could not resolve the work folder"; }
  WORK="$canon"
  SOCK="${TB_LABEL}-$$"
  BOARD_PID=""
  # kosmos#10839: who owns this work folder, so a later run can tell a killed run's launchd jobs from a live one's.
  # The start time guards against a reused pid.
  # Written whole, then moved into place, so a concurrent sweep never reads it half written.
  printf 'pid=%s\nstart=%s\nsock=%s\n' "$$" "$(tb_started "$$")" "$SOCK" > "$WORK/tb.owner.new" && mv "$WORK/tb.owner.new" "$WORK/tb.owner"
}

# kosmos#10839: the board's agents ARE registered in the account's real launchd (gui/<uid>), even though their job
# files are written to $WORK/launch: the engine gives them the label com.kosmos.agent.<name>+launch-<8 hex> (its
# launchScope, kosmos#8860) so they never share a label with the real board's agents. Those jobs outlived the board
# and restarted forever (seen at 6,031 starts each, exit 127, once the folder was gone). Everything below acts on
# exact labels of that one shape only: never a bare com.kosmos.agent.<name>, a named world's +<world>, or
# com.kosmos.board, which are a real board's.
# Test seams, read from the environment (tools/test-throwaway-board-launchd-10839.sh): TB_LAUNCHCTL_SEAM (a fake
# launchctl), TB_TEST_UNAME (the platform), TB_SWEEP_MATCH (one exact label). Gates leave them unset; tb_init says so
# when any of them is set.
TB_LAUNCHCTL="${TB_LAUNCHCTL_SEAM:-/bin/launchctl}"
tb_darwin() { [ "${TB_TEST_UNAME:-$(uname -s)}" = Darwin ]; }
tb_is_scoped_label() { [[ "$1" =~ ^com\.kosmos\.agent\.[^/[:space:]+]+\+launch-[0-9a-f]{8}$ ]]; }
# The job file launchd loaded a label from: the first line of `launchctl print` that reads "<tab>path = ...".
tb_job_path() {
  local out
  out="$("$TB_LAUNCHCTL" print "gui/$(id -u)/$1" 2>/dev/null)" || return 1
  awk 'index($0, "\tpath = ") == 1 { print substr($0, 9); exit }' <<<"$out"
}
# Every label loaded in gui/<uid>, the domain the bootouts act on (a bare `launchctl list` reads the caller's own
# domain, which over SSH or from a launchd job is user/<uid>, not gui/<uid>). The services block lists one job per
# line, its label after the last tab.
tb_gui_labels() {
  local out
  out="$("$TB_LAUNCHCTL" print "gui/$(id -u)" 2>/dev/null)" || return 1
  awk -F'\t' '/^\tservices = \{/ { f = 1; next } f && /^\t\}/ { exit } f { print $NF }' <<<"$out"
}
# Whether launchd no longer holds an exact label: print answers 113 for that, and nothing else counts. Any other
# failure of print cannot tell, so it reads as still there, the safe direction (as engine/remove.js printSaysGone).
tb_gone() { "$TB_LAUNCHCTL" print "gui/$(id -u)/$1" >/dev/null 2>&1; [ $? = 113 ]; }
# kosmos#11155: boot the given exact labels out, then wait for launchd to let go of them. bootout can return while the
# job is still listed and its supervisor is shutting down (engine/remove.js #4964 measured 4.5 s and waits up to 25 s),
# so one look straight after it calls a job stuck that is only finishing. Every bootout is sent first, then all of them
# share ONE wait: a look at each job still there every half second, about TB_UNLOAD_S seconds in all, however many jobs.
# Fails when any is still there at the end, with those in TB_STUCK (one per line). bootout's own answer is not used: 3
# or 113 means it was not loaded, and what counts is whether launchd holds it now.
case "${TB_UNLOAD_S:-}" in ""|*[!0-9]*) TB_UNLOAD_S=25 ;; esac
tb_unload() {
  local l i=0 left
  TB_STUCK=""
  for l in "$@"; do "$TB_LAUNCHCTL" bootout "gui/$(id -u)/$l" >/dev/null 2>&1; done
  while :; do
    left=""
    for l in "$@"; do tb_gone "$l" || left="$(tb_add_line "$left" "$l")"; done
    [ -n "$left" ] || return 0
    if [ "$i" -ge $((10#$TB_UNLOAD_S * 2)) ]; then TB_STUCK="$left"; return 1; fi
    [ "$i" != 4 ] || say "waiting up to ${TB_UNLOAD_S}s for launchd to let go of:$(printf '%s' "$left" | tr '\n' ' ')"
    i=$((i + 1)); sleep 0.5
    # The labels hold no blank (tb_is_scoped_label), and the engine's agent names hold no glob character, so splitting
    # on lines is exact.
    # shellcheck disable=SC2086
    set -- $left
  done
}
# Whether a line is in a newline-separated list.
tb_has_line() { case "
$1
" in *"
$2
"*) return 0 ;; esac; return 1; }
# A process's start time, spelled the same whatever TZ or locale the asking run has (ps prints local time), so a live
# run is never read as dead by a run with another TZ.
tb_started() { TZ=UTC0 LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null; }
# TMPDIR as the engine's job paths spell it (tb_init's WORK is canonical, pwd -P), without a trailing slash.
tb_tmp_root() { (cd "${TMPDIR:-/tmp}" 2>/dev/null && pwd -P) || printf '%s' "${TMPDIR:-/tmp}"; }
# Whether the run that wrote <folder>/tb.owner is still alive: same pid AND same start time. A record with no start
# time (ps gave none when it was written) cannot tell a reused pid from the run, so a live pid then counts as the run:
# a wrong "alive" leaves jobs for a later sweep, a wrong "dead" stops a running gate. kill -0 is refused for another
# user's pid; every path of the sweep that stops a run's processes acts only on folders this user owns
# (tb_folder_ours, -O), so that case does not arise. (A gone job file in an ownerless TMPDIR run folder is only booted
# out, in this user's own gui domain.)
tb_owner_alive() {
  local pid start
  pid="$(sed -n 's/^pid=//p' "$1/tb.owner" 2>/dev/null)"; start="$(sed -n 's/^start=//p' "$1/tb.owner" 2>/dev/null)"
  # No pid at all (a record that could not be read): cannot tell, so alive, the safe direction.
  [ -n "$pid" ] || return 0
  kill -0 "$pid" 2>/dev/null || return 1
  local now; now="$(tb_started "$pid")"
  # No answer from ps for a live pid cannot tell either way either: alive, the safe direction.
  [ -z "$start" ] || [ -z "$now" ] || [ "$now" = "$start" ]
}

# A newline-separated list with <line> added once: prints the new list.
tb_add_line() { case "
$1
" in *"
$2
"*) printf '%s' "$1" ;; *) printf '%s\n%s' "$1" "$2" ;; esac; }

# Whether a dead-owner folder is still the sweep's to stop: this user's, and not stopped cleanly already (tb.swept:
# a kept folder whose board an operator may have started again by hand, or a tb_stop whose bootout failed). Otherwise
# the job is named and left.
tb_folder_ours() {
  if [ ! -O "$1" ]; then say "left launchd job $2: $1 is not this user's"; return 1; fi
  if [ -e "$1/tb.swept" ]; then say "left launchd job $2: $1 was stopped cleanly (kept), so what runs there now is not a killed run's"; return 1; fi
  return 0
}

# Unload every loaded job of one folder's hash (com.kosmos.agent.<name>+launch-<hash>). Fails if one stays loaded. A
# label in <gave up> (one per line) was already waited for in this sweep: it is not waited for again, and it fails.
tb_bootout_hash() {
  local loaded label bad=0 labels=""
  loaded="$(tb_gui_labels)" || return 1
  while read -r label; do
    tb_is_scoped_label "$label" && [ "${label##*+launch-}" = "$1" ] || continue
    [ -z "${TB_SWEEP_MATCH:-}" ] || [ "$label" = "$TB_SWEEP_MATCH" ] || continue
    if tb_has_line "${2:-}" "$label"; then bad=1; continue; fi
    labels="$labels $label"
  done <<<"$loaded"
  # shellcheck disable=SC2086
  tb_unload $labels || bad=1
  for label in $labels; do
    if tb_has_line "$TB_STUCK" "$label"; then say "WARNING: launchd job $label is still loaded, or could not be confirmed gone, ${TB_UNLOAD_S}s after bootout"
    else say "unloaded leftover launchd job $label (its run folder's own hash)"; fi
  done
  return "$bad"
}

# Stop every process whose command line names one of the given folders (one per line): unique mktemp work folders.
# TERM, up to 5 s, then KILL, as tb_stop does; anything still there is named.
tb_kill_under_each() {
  local d p left
  while read -r d; do
    [ -n "$d" ] || continue
    for p in $(tb_pids_under "$d"); do kill "$p" 2>/dev/null; done
    for _ in 1 2 3 4 5; do [ -z "$(tb_pids_under "$d")" ] && break; sleep 1; done
    for p in $(tb_pids_under "$d"); do kill -9 "$p" 2>/dev/null; done
    left="$(tb_pids_under "$d" | tr '\n' ' ')"
    [ -z "$left" ] || say "WARNING: processes from $d are still running: $left"
  done <<<"$1"
}

# This run's own jobs: every <label>.plist in $WORK/launch, unloaded by that exact label.
tb_bootout_own() {
  tb_darwin && [ -d "${WORK:-}/launch" ] || return 0
  local f label own stuck=0 labels=""
  own="$(printf '%s' "$(cd "$WORK/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)"
  for f in "$WORK/launch"/*.plist; do
    [ -e "$f" ] || continue
    label="$(basename "$f" .plist)"
    if ! tb_is_scoped_label "$label"; then
      say "WARNING: left $f alone: $label is not a throwaway board's label (+launch-<hash>), so it could be a real agent's job"
      continue
    fi
    # The engine's hash for this folder (create.js launchScopeFor: sha256 of the canonical job folder, 8 hex). A job
    # file seeded here from another folder's scope names another board's label, so it is left.
    if [ "${label##*+launch-}" != "$own" ]; then say "WARNING: left $f alone: its label is not this folder's (launch-$own)"; continue; fi
    labels="$labels $label"
  done
  # A job of this folder's hash still loaded whose file is no longer in $WORK/launch: unloaded by its label too.
  local loaded
  if loaded="$(tb_gui_labels)"; then
    while read -r label; do
      tb_is_scoped_label "$label" && [ "${label##*+launch-}" = "$own" ] || continue
      [ -e "$WORK/launch/$label.plist" ] && continue
      labels="$labels $label"
    done <<<"$loaded"
  else
    # Unread, a job whose file is gone could still be loaded: not marked swept, so the next run's sweep looks again.
    say "WARNING: could not list this account's launchd jobs, so one of this folder's with no file here may still be loaded; the next throwaway run's sweep looks again"
    stuck=1
  fi
  # shellcheck disable=SC2086
  tb_unload $labels || stuck=1
  while read -r label; do
    [ -z "$label" ] || say "WARNING: launchd job $label is still loaded, or could not be confirmed gone, ${TB_UNLOAD_S}s after bootout; the next throwaway run's sweep tries it again"
  done <<<"$TB_STUCK"
  return "$stuck"
}

# Jobs an earlier run left because it was killed (no EXIT trap, so no tb_stop). One is unloaded only when its job file
# is gone, or its work folder's tb.owner names a run that is no longer alive. A job whose folder has no tb.owner
# (a board this lib did not boot, or one from before #10839) is named and left. The "job file gone" rule reaches only
# a job whose folder was a mktemp-shaped run folder directly in this TMPDIR (where this lib makes them); any other
# +launch-<hash> job whose file is gone is named and left. TB_SWEEP_MATCH limits the sweep to one exact label (the
# live test uses it so it can never reach anybody else's job).
# Order, for a dead run: its processes first (a killed gate usually leaves its board running, and a live board can
# load an agent's job again), then the bootouts, then its processes again (launchd may have restarted a supervisor in
# between) and its tmux server.
tb_sweep_orphans() {
  tb_darwin || return 0
  local list label plist w dead="" why todo="" stuck="" root tmux_bin="${TMUX_REAL:-$(command -v tmux || echo /usr/bin/false)}"
  list="$(tb_gui_labels)" || { say "WARNING: launchctl print gui/$(id -u) gave no answer, so no leftover throwaway board jobs were looked for"; return 0; }
  # A session domain always holds jobs; none read means its print format was not the one parsed here, and the sweep
  # would find nothing while reporting nothing.
  root="$(tb_tmp_root)"
  [ -n "$list" ] || say "WARNING: read no jobs at all from launchctl print gui/$(id -u), so no leftover throwaway board jobs could be found"
  while read -r label; do
    tb_is_scoped_label "$label" || continue
    [ -z "${TB_SWEEP_MATCH:-}" ] || [ "$label" = "$TB_SWEEP_MATCH" ] || continue
    plist="$(tb_job_path "$label")" || plist=""
    [ -n "$plist" ] || { say "left launchd job $label: launchctl print named no job file for it this time"; continue; }
    w=""
    if [ ! -e "$plist" ]; then
      # Only a job whose folder was a run's mktemp folder directly in this TMPDIR, where this lib makes them; a
      # +launch- job from a board elsewhere (another harness's folder) is named and left.
      case "$plist" in "$root"/*.??????/launch/"$label".plist) ;; *) plist="";; esac
      case "${plist#"$root"/}" in ""|*/*/*/*) say "left launchd job $label: its job file is gone, but it was not in a throwaway run's folder"; continue ;; esac
      # The folder may still be there with only the job file gone: a live run's job is still that run's, and a dead
      # run's gets the same stop, bootout, stop as when the file is there.
      if [ -f "${plist%/launch/*}/tb.owner" ]; then
        tb_owner_alive "${plist%/launch/*}" && continue
        w="${plist%/launch/*}"
        tb_folder_ours "$w" "$label" || continue
      fi
      why="its job file $plist is gone"
    else
      case "$plist" in */launch/"$label".plist) w="${plist%/launch/*}" ;; *) continue ;; esac
      if [ ! -f "$w/tb.owner" ]; then say "left launchd job $label: $w has no throwaway board owner record"; continue; fi
      tb_owner_alive "$w" && continue
      tb_folder_ours "$w" "$label" || continue
      why="the throwaway board run in $w is gone"
    fi
    todo="$todo$label	$why	$w
"
    [ -z "$w" ] || dead="$(tb_add_line "$dead" "$w")"
  done <<<"$list"
  local d s
  # A killed run with no job loaded still leaves its board, supervisors and tmux server: every run folder of this
  # lib's in this TMPDIR whose owner is dead is stopped once (tb.swept marks it, so later runs do not repeat it).
  if [ -z "${TB_SWEEP_MATCH:-}" ]; then
    for d in "$root"/*.??????; do
      [ -d "$d" ] && [ -O "$d" ] && [ -f "$d/tb.owner" ] && [ ! -e "$d/tb.swept" ] || continue
      tb_owner_alive "$d" && continue
      dead="$(tb_add_line "$dead" "$d")"
    done
  fi
  [ -z "$dead" ] || say "stopping what killed throwaway runs left running: $(printf '%s' "$dead" | grep -c .) folder(s)"
  tb_kill_under_each "$dead"
  local labels="" gave_up
  while IFS='	' read -r label why w; do labels="$labels $label"; done <<<"$todo"
  # shellcheck disable=SC2086
  tb_unload $labels
  gave_up="$TB_STUCK"
  while IFS='	' read -r label why w; do
    [ -n "$label" ] || continue
    if tb_has_line "$gave_up" "$label"; then
      say "WARNING: could not unload leftover launchd job $label ($why); the next sweep tries it again"
      [ -z "$w" ] || stuck="$(tb_add_line "$stuck" "$w")"
    else say "unloaded leftover launchd job $label ($why)"; fi
  done <<<"$todo"
  tb_kill_under_each "$dead"
  while read -r d; do
    [ -n "$d" ] || continue
    s="$(sed -n 's/^sock=//p' "$d/tb.owner" 2>/dev/null)"
    # Only a name of the shape tb_init writes (<label>-<pid>), so a damaged record can never name another server.
    [[ "$s" =~ ^[A-Za-z0-9._-]+-[0-9]+$ ]] || s=""
    # The name ends in the dead run's pid. If that pid is alive again it may be a NEWER run's, whose socket would have
    # the same name: leave the server rather than stop a live run's (a leftover server is the safer mistake).
    if [ -n "$s" ] && kill -0 "${s##*-}" 2>/dev/null; then
      say "left tmux server $s: its pid is in use again, so it may be another run's"; s=""
    fi
    [ -n "$s" ] && "$tmux_bin" -L "$s" kill-server >/dev/null 2>&1
    # Any job of this folder's own hash still loaded (one missed above, or one its board loaded meanwhile) is unloaded
    # now; while one stays loaded the folder is not marked, so the next sweep finds it again.
    if [ -d "$d/launch" ] && tb_bootout_hash "$(printf '%s' "$(cd "$d/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)" "$gave_up"; then :; else
      [ -d "$d/launch" ] && stuck="$(tb_add_line "$stuck" "$d")"
    fi
    # Not while one of its jobs is still loaded: the next sweep must find it again to retry the bootout.
    case "
$stuck
" in *"
$d
"*) continue ;; esac
    { : > "$d/tb.swept"; } 2>/dev/null || true
    say "left the killed run's work folder $d on disk (remove it once nothing needs it; this sweep stopped every process that named it, once)"
  done <<<"$dead"
  return 0
}

# A backstop for anything still running from inside $WORK (a fresh mktemp folder) once the board is stopped: stop
# every process whose command line names $WORK, then check none is left. Matching the unique work folder, never a
# program name, is what keeps this from reaching any other process on the machine.
tb_pids_under() { ps -axo pid=,command= | while read -r p c; do case "$c" in *"$1/"*) [ "$p" != "$$" ] && echo "$p" ;; esac; done; }
tb_under_work() { tb_pids_under "$WORK"; }

tb_stop() {
  if [ -n "$BOARD_PID" ]; then
    kill "$BOARD_PID" 2>/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$BOARD_PID" 2>/dev/null || break; sleep 1; done
    kill -9 "$BOARD_PID" 2>/dev/null; wait "$BOARD_PID" 2>/dev/null
  fi
  [ -n "${WORK:-}" ] || return 0
  # kosmos#10839: after the board (so it cannot load one again) and before the sweep (so launchd cannot restart what
  # the sweep stops).
  local all_out=0; tb_bootout_own || all_out=1
  for p in $(tb_under_work); do kill "$p" 2>/dev/null; done
  for _ in 1 2 3 4 5; do [ -z "$(tb_under_work)" ] && break; sleep 1; done
  for p in $(tb_under_work); do kill -9 "$p" 2>/dev/null; done
  [ -z "$(tb_under_work)" ] || say "WARNING: processes from $WORK are still running: $(tb_under_work | tr '\n' ' ')"
  "$TMUX_REAL" -L "$SOCK" kill-server >/dev/null 2>&1 || true
  # kosmos#10839: stopped cleanly, so a later sweep never takes a kept folder (KEEP=1) for a killed run's and stops
  # what an operator runs on it. tb_stop is a run's END: a caller that boots this folder's board again after it
  # must remove tb.swept first, or a later kill of that board would not be swept.
  # Not when a job of its own is still loaded: the next run's sweep must still see this folder as a dead run's. A failed
  # write only means the next sweep visits the folder again.
  [ "$all_out" = 1 ] || { : > "$WORK/tb.swept"; } 2>/dev/null || true
}

tb_remove() {
  [ -n "${WORK:-}" ] || return 0
  if [ "$KEEP" = 1 ]; then say "kept the work folder $WORK"; else rm -rf "${WORK:?}"; fi
}

tb_fetch() {
  local t="$WORK/k.tar.gz" got
  if [ -n "$TARBALL" ]; then cp "$TARBALL" "$t" || die "cannot read $TARBALL"
  else curl -fsSL --max-time 600 "$BASE_URL/$ART" -o "$t" || die "could not download $BASE_URL/$ART"; fi
  got="$(shasum -a 256 < "$t" | cut -d' ' -f1)"
  [ "$got" = "$SHA" ] || die "the tarball's sha256 is $got, not the pointer's $SHA: refused, nothing was booted"
  mkdir -p "$WORK/tree" && tar -xzf "$t" -C "$WORK/tree" || die "could not unpack the tarball"
  [ -x "$WORK/tree/runtime/bin/node" ] && [ -f "$WORK/tree/app/server.js" ] || die "the tarball has no runtime/bin/node and app/server.js"
}

# The fully sandboxed throwaway board (every AGENT_WORKFORCE_* data root and HOME in the work folder, tmux on its own
# socket): it cannot read or type into the fleet's terminals, and it writes no board.token. It DOES register any
# agent made on it in the account's real launchd, under its own +launch-<hash> labels (kosmos#10839): tb_stop unloads
# them, and the next tb_init unloads those a killed run left.
# Auto-update is switched off BEFORE it first starts (no file means on). The agents' own browser is switched off too:
# a board fetches it at start (about 100 MB, engine/agentbrowser.js), and its download outlived a stopped board and
# wrote into a removed work folder (measured, 0.8.21 run).
tb_boot() {
  D="$WORK/data"; mkdir -p "$D/Kosmos" "$WORK/tmp" "$WORK/runners" "$WORK/home" "$WORK/awhome" "$WORK/launch" "$WORK/workers" "$WORK/projects"
  printf '{"on":false}\n' > "$D/Kosmos/autoupdate.json"
  # kosmos#11140: one store for the board and its agents. The board's store is $D/Kosmos (AGENT_WORKFORCE_DATA), but
  # an agent made on it writes its sender token under its own HOME ($WORK/awhome/Library/Application Support/Kosmos),
  # where the board never reads, so the board could prove no agent token and refused every agent-token verb. On a
  # real install the two are one folder; a link makes them one here. Kept if tb_boot runs again on the same WORK.
  # Anything else already at that path (put there by a caller before the first boot) is refused rather than replaced.
  local aw_store="$WORK/awhome/Library/Application Support/Kosmos"
  if [ -L "$aw_store" ]; then
    # The folders are compared, not the link's text: a link to the same folder spelled another way is ours.
    [ "$(cd "$aw_store" 2>/dev/null && pwd -P)" = "$(cd "$D/Kosmos" && pwd -P)" ] \
      || die "$aw_store links somewhere other than the board's store $D/Kosmos: refused"
  elif [ -e "$aw_store" ]; then
    die "$aw_store already exists and is not a link to the board's store $D/Kosmos: refused"
  else
    mkdir -p "$WORK/awhome/Library/Application Support" && ln -s "$D/Kosmos" "$aw_store" \
      || die "could not link $aw_store to the board's store"
  fi
  printf '#!/bin/sh\nexec "%s" -L "%s" "$@"\n' "$TMUX_REAL" "$SOCK" > "$WORK/tmux"; chmod +x "$WORK/tmux"
  ( cd "$WORK/tree/app" && exec env -i HOME="$WORK/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 \
      AGENT_WORKFORCE_DATA="$D" AGENT_WORKFORCE_HOME="$WORK/awhome" AGENT_WORKFORCE_LAUNCH="$WORK/launch" \
      AGENT_WORKFORCE_WORKERS="$WORK/workers" AGENT_WORKFORCE_PROJECTS="$WORK/projects" AGENT_WORKFORCE_TMUX_BIN="$WORK/tmux" \
      AGENT_WORKFORCE_RUNNERS_DIR="$WORK/runners" KOSMOS_AGENT_BROWSER=off KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off TMPDIR="$WORK/tmp/" PORT="$PORT" "$WORK/tree/runtime/bin/node" server.js ) > "$WORK/board.log" 2>&1 &
  BOARD_PID=$!
  local up_s="${TB_UP_S:-90}" i=0 listener
  TB_UP=""
  while [ "$i" -lt "$up_s" ]; do
    i=$((i + 1))
    kill -0 "$BOARD_PID" 2>/dev/null || break
    TB_UP="$(curl -s -o /dev/null -D - --max-time 2 "http://127.0.0.1:$PORT/" 2>/dev/null | tr -d '\r' | sed -n 's/^[Xx]-[Kk]osmos-[Bb]oard: //p' | head -1)"
    [ -n "$TB_UP" ] && break
    sleep 1
  done
  [ -n "$TB_UP" ] || { tail -5 "$WORK/board.log" | sed 's/^/  board: /'; die "the throwaway board did not come up on port $PORT"; }
  # The answer must be from the board this run booted, not another that took the port first.
  listener="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ')"
  if [ "$listener" != "$BOARD_PID " ]; then
    # #9018 round 8: the board plus another listener (IPv6 under another pid, say) is not "not the board".
    case " $listener" in
      *" $BOARD_PID "*) die "port $PORT is answered by the throwaway board (pid $BOARD_PID) and also by pid(s) $(printf '%s' "$listener" | tr ' ' '\n' | grep -vx "$BOARD_PID" | tr '\n' ' '): refused, since a request might reach the other" ;;
      *) die "port $PORT is answered by pid(s) ${listener:-none}, not the throwaway board (pid $BOARD_PID): refused" ;;
    esac
  fi
  say "throwaway board up on :$PORT as $TB_UP (from the pointer's $V tarball, sha256 ${SHA:0:12})"
}

tb_url() { printf 'http://127.0.0.1:%s/' "$PORT"; }
