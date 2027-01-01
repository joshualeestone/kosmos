#!/bin/bash
# queued-heavy.sh "<what>" <command> [args...]
# Run a heavy one-off (a browser-check proof, a pre-push cargo test) as a REAL TURN in the same FIFO queue the
# suites use (Splinter 2026-09-30 02:10), instead of squeezing it in beside someone's suite:
#   1. wait with kosmos_wait_until_clear --suite-queue, so it holds a queue place and goes when no suite, harness,
#      machine claim or renewing release cut (kosmos#12042) is live and no earlier waiter is ahead (run-tests.sh's
#      own check, _rt_box_clear, except that run-tests.sh may start beside KOSMOS_SUITE_MAX - 1 other suites, #6334;
#      this script's own _qh_clear waits until none runs);
#   2. take kosmos_claim_machine for the run, so a waiting suite (which asks kosmos_refuse_if_machine_claimed on
#      every poll) does not start beside it;
#   3. keep that claim alive while the command runs (renewed every 10 minutes), then release it, whatever the
#      command did. Before 2026-09-30 09:0x the claim was a fixed 30 minutes, so a turn that ran longer was given
#      a neighbour silently (Ice Cream Kitty's #4665 turn overlapped Baron's #4658 at 08:58).
# The renewals stop after QUEUED_HEAVY_MAX_RENEWALS (default 12, so about 2 hours), so a hung command cannot hold
# the box for ever; the claim then lapses one claim length later and the END line still prints when it exits.
# The guards come from tools/lib/cut-guard.sh (with #4609) in the checkout named by QUEUED_HEAVY_LIB (default below).
# Prints QUEUED-HEAVY lines for the start, the turn, and the end with the command's rc.
# Exit 7 (#10262): refused before joining, because the disk TMPDIR is on (or /tmp, for a removed TMPDIR) has less than KOSMOS_DISK_MIN_GB (default 20) GB free.
# #4977: this file in the repo (tools/queued-heavy.sh) is the reviewed source; tools/test-queued-heavy-4977.sh pins it
# in CI. The copy agents run, ~/.cache/claude-handoffs/queued-heavy.sh, is installed separately; since #10676 it
# replaces itself with origin/main's when it joins (_qh_self_update below says when). heavy-gate.sh's BUSY hint names
# that installed copy when it AND its lib exist, and a repo copy otherwise (#5446). That hint does not check that the
# lib is new enough (this script's own #5923 check below does), and the installed copy is not reviewed here.
# TO CHANGE THE INSTALLED COPY: write the new version beside it and mv it over. Never edit it in place: waiters are
# running it, and bash reads a script by byte offset, so an in-place edit kills them.
set -u
# #9118: a process's start, as one stable string, for the label file and --withdraw (the writer and the reader must use
# this same function). Review 2: on Linux from /proc/<pid>/stat field 22 (clock ticks since boot, fixed at fork); some
# procps compute lstart from "now minus uptime", which can read 1 s apart. Elsewhere (macOS) ps lstart, fixed at fork.
_qh_pid_start() {
  if [ -r "/proc/$1/stat" ]; then sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | awk '{print "t" $20}'; return; fi
  TZ=UTC LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//'
}
# kosmos#10196: who started this run, noted FIRST (review 3: the lock wait and the checkout below can take minutes, and
# a caller that died in them was never noted, so the watch was silently off). "<this pid>|<its parent>|<the parent's
# start time>"; exported so the copy this script execs itself into (same pid) reads the same note, and tied to this
# pid so a note inherited from anywhere else is not believed. Read where the watch is set up, far below.
case "${QH_CALLER_NOTE:-}" in "$$|"*) ;; *) QH_CALLER_NOTE="$$|${PPID:-1}|$(_qh_pid_start "${PPID:-1}")"; export QH_CALLER_NOTE ;; esac
# #5467: while it waits, this process must not carry the wrapped command in its own command line. A hand-written
# "is X running?" check (pgrep -f X) read a waiter for X as a running X, and on 2026-10-07 a release that waited for
# running browser checks waited on a waiter that was waiting for the release (0.7.27, a deadlock a person had to break).
# So the first thing it does is write its arguments (NUL-separated, private to this user) to a file and exec itself
# with only that file's name; it reads them back and deletes the file at once. The command, once its turn comes,
# starts as its own process with its own command line, so the real run IS matched. Same pid throughout (exec), so a
# waiter marker or a pid someone holds stays right. Not covered: the CALLER's own command line (a `bash -c "...
# queued-heavy.sh ... browser-checks.sh"` shell) still carries it; anchor such checks to the start of the line. #5470 tracks
# one anchored helper for those checks.
# The cost: `ps` no longer says what a waiter waits for (its label went into the file too); its own log lines do.
# The re-exec is always /bin/bash with no options, on purpose (the fleet's one bash, the 3.2 this file is written for):
# a `bash -x queued-heavy.sh`, or one started under another bash, runs as plain /bin/bash from here.
if [ "${1:-}" = --queued-args ]; then
  [ "$#" -eq 2 ] || { echo "QUEUED-HEAVY: --queued-args is internal" >&2; exit 2; }   # review 4: nothing after the file
  _qh_af="${2:-}"
  # Its own file only: under TMPDIR or /tmp (the stale-TMPDIR fallback below), with no further path after the name.
  case "$_qh_af" in
    "${TMPDIR:-/tmp}"/queued-heavy-args.*/*|/tmp/queued-heavy-args.*/*) echo "QUEUED-HEAVY: --queued-args is internal" >&2; exit 2 ;;
    "${TMPDIR:-/tmp}"/queued-heavy-args.*|/tmp/queued-heavy-args.*) ;;
    *) echo "QUEUED-HEAVY: --queued-args is internal" >&2; exit 2 ;;
  esac
  # Review 4: not a symlink (-f and -O follow one, so a planted link could name any file of ours).
  [ ! -L "$_qh_af" ] && [ -f "$_qh_af" ] && [ -O "$_qh_af" ] || { echo "QUEUED-HEAVY: --queued-args file is missing or not ours" >&2; exit 2; }
  _qh_args=()
  while IFS= read -r -d '' _qh_a; do _qh_args+=("$_qh_a"); done < "$_qh_af"
  rm -f "$_qh_af"
  # printf writes at least one NUL, so there is always one argument; the guard is for a file emptied by hand (bash 3.2:
  # an empty array is unbound under set -u).
  if [ "${#_qh_args[@]}" -gt 0 ]; then set -- "${_qh_args[@]}"; else set --; fi
  unset _qh_af _qh_a _qh_args
else
  # Review 4: a TERM, INT or HUP before the re-exec removes the file it wrote (an exec drops these traps).
  _qh_af=""; trap '[ -n "$_qh_af" ] && rm -f "$_qh_af"' EXIT; trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP   # review 5: each signal's own code
  # Review 1: a stale TMPDIR (a folder since removed) falls back to /tmp, as the capper's files do below (review 3 there).
  _qh_af="$(umask 077 && { mktemp "${TMPDIR:-/tmp}/queued-heavy-args.XXXXXX" 2>/dev/null || mktemp /tmp/queued-heavy-args.XXXXXX; })" \
    || { echo "QUEUED-HEAVY: could not write its arguments aside (mktemp); if the disk is full, that is why (#10262): $(df -Pk /tmp 2>/dev/null | awk 'NR==2 {print int($4/1048576) " GB free in /tmp, the last place it tried"}')" >&2; exit 3; }
  printf '%s\0' "$@" > "$_qh_af" || { rm -f "$_qh_af"; echo "QUEUED-HEAVY: could not write its arguments aside; if the disk is full, that is why (#10262)" >&2; exit 3; }
  trap - INT TERM HUP
  shopt -s execfail   # review 5: without it a failed exec ends this shell at once (126) and the line below never runs
  # Review 7: a script fed on stdin has no file to restart from; the exec below would then run nothing.
  [ -f "${BASH_SOURCE[0]:-}" ] || { rm -f "$_qh_af"; echo "QUEUED-HEAVY: run it as a file (bash tools/queued-heavy.sh), not on stdin" >&2; exit 3; }
  # #10676: the installed copy can be replaced between the args file being written and this exec, so the copy that
  # reads it may be a newer one: keep the --queued-args file format readable across versions.
  exec /bin/bash "${BASH_SOURCE[0]}" --queued-args "$_qh_af"
  _qh_rc=$?; rm -f "$_qh_af"   # by hand: bash clears the traps while it tries the exec (measured)
  echo "QUEUED-HEAVY: could not restart itself ($_qh_rc)" >&2; exit 3
fi
# #4609 light lane (Renet, 2026-09-30): `queued-heavy.sh --light "<what>" <cmd...>` for ONE browser check or ONE focused
# test file (a run that holds the box for seconds to a couple of minutes). It goes ahead of full suites and heavy runs,
# still one run at a time; a heavy waiter past 45 min goes first. Honest use only: a long job marked light jumps the
# line for everyone. Needs a cut-guard.sh with the lane (lightlane-4609); an older lib ignores the class.
# #4911: a run started from inside another's side turn must not inherit it as its own (review 3), and must not wait
# for it either: it would wait on its own parent until the cap stopped both (review 4). Kept to refuse below.
QH_INHERITED_SIDE="${KOSMOS_LIGHT_SIDE_COOKIE:-}"
# kosmos#9978: the board label of this run's claim (cut-guard's _kosmos_claim_board) is set only by this run's own
# announcement, unexported, never taken from the caller's environment (where it would label every claim this run takes).
unset KOSMOS_CLAIM_BOARD_LABEL _KOSMOS_CLAIM_BOARD_WORDS 2>/dev/null   # review 5: and the helper's own note of them
QH_INHERITED_MAIN="${KOSMOS_MACHINE_CLAIM_COOKIE:-}"   # review 12: see below, after the lib is loaded
unset KOSMOS_LIGHT_SIDE_COOKIE KOSMOS_SIDE_CAPABLE KOSMOS_WAIT_LANE KOSMOS_SIDE_HOLDER_COOKIE   # round 17: the holder is this run's own
# Every waiter of this script knows about side turns (marker line 6 "aware", or "side" for one that takes them), so a
# side turn waits only on waiters of an OLDER script, which would not wait for it.
export KOSMOS_SIDE_AWARE=1
# kosmos#9553: a bare mkdir is not a lock where the command is uutils' (Ubuntu 26.04, coreutils 0.10.0, CI's ubuntu-latest): it
# tells a loser of the race that it made the dir. Only there, perl makes it (the system call, one winner); the locks
# themselves are unchanged, so an older copy still agrees with them. No perl: the plain mkdir, as before.
_QH_MKDIR_UUTILS=""
_qh_mkdir_excl() {
  [ -n "$_QH_MKDIR_UUTILS" ] || case "$(mkdir --version 2>/dev/null)" in *uutils*) _QH_MKDIR_UUTILS=yes ;; *) _QH_MKDIR_UUTILS=no ;; esac
  if [ "$_QH_MKDIR_UUTILS" = yes ] && command -v perl >/dev/null 2>&1; then
    perl -e 'exit(mkdir($ARGV[0]) ? 0 : 1)' "$1" 2>/dev/null
  else
    mkdir "$1" 2>/dev/null
  fi
}
# The marker dir as the lib names it (_kosmos_marker_dir in cut-guard.sh; keep the two the same), needed before the lib
# is loaded (and, #9118, by --withdraw below).
_qh_marker_dir_raw() { printf '%s' "${KOSMOS_RUN_MARKER_DIR:-${HOME:-/tmp}/.cache/kosmos-run-markers}"; }
# kosmos#9118 item 1: `queued-heavy.sh --withdraw "<what>"` takes a run out by its label, waiting or holding the turn,
# instead of its owner finding and killing pids by hand (nine runs were moved that way on 11-25). Every run records its
# label in <marker dir>/qh-label.<pid> while it waits or runs (below). This sends a TERM to each LIVE queued-heavy.sh
# whose label is exactly "<what>": a waiter then leaves the queue; a holder stops its whole command and releases the
# claim (the stop above). It waits up to QUEUED_HEAVY_WITHDRAW_WAIT_S (default 90 s, past the 60 s grace) for them to
# end. Exit 0 when every one ended, 1 when no live run has that label, 3 when one is still ending at the bound, 5 when a
# matching run could not be verified or signalled (it says which), 4 when
# a matching run was NOT signalled because its command runs in the foreground (a terminal; see QH_FG below: a TERM
# there would release the claim and leave the command running, so it is refused, and said, instead).
# Exit 6: two or more live runs carry that label and --all was not given (all are listed, none signalled). The wait is
# at least QUEUED_HEAVY_WITHDRAW_WAIT_S (default 90 s) and never shorter than the longest withdrawn holder's grace + 30 s.
# The label file is four lines: the label, the state (waiting, bg or fg), the process's start time (as the lib's
# waiter markers record it) and its grace. Review 1: a pid is signalled only when it is alive, runs queued-heavy.sh AND has that same
# start time, so a reused pid (another run's renewer or watcher, any shell) is never signalled. A file whose pid is gone
# (ESRCH, not a refused probe) is stale and removed.
if [ "${1:-}" = --withdraw ]; then
  # Review 3: more than one live match is refused unless --all is given (labels are free text on a shared Mac, so one
  # owner's "store shots" can be another's too). The matches are listed (pid, state, age) so the owner can pick.
  _qw="${2:-}"; _qall=""; [ "${3:-}" = --all ] && _qall=1
  { [ -n "$_qw" ] && [ "$_qw" != --all ] && { [ "$#" = 2 ] || { [ "$#" = 3 ] && [ -n "$_qall" ]; }; }; } || { echo "usage: queued-heavy.sh --withdraw \"<what>\" [--all]" >&2; exit 2; }
  _qoth=""; _qd="$(_qh_marker_dir_raw)"; _qn=0; _qp=""; _qfg=0; _qbad=0; _qc=""; _qcn=0; _qgmax=60; _qall_n=0; _qall_p=""
  _qgone() { local e; e="$(LC_ALL=C kill -0 "$1" 2>&1)" && { case "$(ps -o stat= -p "$1" 2>/dev/null)" in Z*) return 0 ;; esac; return 1; }; case "$e" in *"No such process"*) return 0 ;; *) return 1 ;; esac; }
  _qnot() { echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT withdrawn: $*"; }
  for _qf in "$_qd"/qh-label.*; do
    [ -e "$_qf" ] || continue   # an unmatched glob stays literal
    _q="${_qf##*/qh-label.}"
    case "$_q" in
      *.tmp) _qt="${_q%.tmp}"; case "$_qt" in ''|*[!0-9]*) ;; *) _qgone "$_qt" && rm -f "$_qf" ;; esac; continue ;;   # a dead run's .tmp (review 4: the pid is the name's middle)
      ''|*[!0-9]*) continue ;;
    esac
    [ "$_q" = "$$" ] && continue
    if _qgone "$_q"; then rm -f "$_qf"; continue; fi
    _ql1=""; _ql2=""; _ql3=""; _ql4=""
    if ! { IFS= read -r _ql1; IFS= read -r _ql2; IFS= read -r _ql3; IFS= read -r _ql4; true; } < "$_qf" 2>/dev/null; then
      # Review 4: a run that ended between the look and the read (any run, any label) is not a failure.
      { [ ! -e "$_qf" ] || _qgone "$_q"; } && continue
      _qnot "the label file of pid $_q could not be read"; _qbad=$((_qbad + 1)); continue
    fi
    # kosmos#10196: a live run under ANOTHER label is kept for the "no live run" answer below. The match is exact, and a
    # label read off a claim line or typed from memory misses by a word; the answer then shows the labels that are here.
    # Review 1: only a run PROVEN to be this label's (a queued-heavy.sh, with the start time the label recorded), as the
    # match below requires; a killed run's label under a reused pid would otherwise be offered and then refused, in a
    # loop. It is printed whole, less control characters. Review 3: not the C1 bytes, which are the middle of every
    # non-ASCII character in UTF-8, and not shortened; the text shown has to be the text to type. In quotes, so a
    # space at either end shows (review 7).
    if [ "$_ql1" != "$_qw" ]; then
      case "$(ps -ww -o command= -p "$_q" 2>/dev/null)" in *queued-heavy.sh*)
        [ -n "$_ql3" ] && [ "$(_qh_pid_start "$_q")" = "$_ql3" ] && _qoth="${_qoth:-}  pid $_q ($(printf '%s' "${_ql2:-?}" | LC_ALL=C tr -d '\000-\037\177')): \"$(printf '%s' "$_ql1" | LC_ALL=C tr -d '\000-\037\177')\"
" ;;
      esac
      continue
    fi
    _qcmd="$(ps -ww -o command= -p "$_q" 2>/dev/null)"; _qnow="$(_qh_pid_start "$_q")"
    # Review 3: an EMPTY live read (ps refused, a hidden /proc) is "cannot verify", never "not a run".
    # Review 4: every live match counts for --all (below), signalable, foreground or unverifiable; a PROVEN reused pid
    # (another command, or another start time) is not a match.
    # Review 5: a run that ended during these reads is gone, not unverifiable.
    if { [ -z "$_qcmd" ] || [ -z "$_qnow" ]; } && _qgone "$_q"; then rm -f "$_qf"; continue; fi
    if [ -z "$_qcmd" ] || [ -z "$_qnow" ] || [ -z "$_ql3" ]; then
      _qnot "pid $_q ($_qw) could not be verified (no command line or start time)"; _qbad=$((_qbad + 1))
      _qall_n=$((${_qall_n:-0} + 1)); _qall_p="${_qall_p:-} $_q"; continue
    fi
    case "$_qcmd" in *queued-heavy.sh*) ;; *) continue ;; esac   # a reused pid running something else
    [ "$_qnow" = "$_ql3" ] || continue                             # a reused pid: not the run that wrote this label
    _qall_n=$((${_qall_n:-0} + 1)); _qall_p="${_qall_p:-} $_q"
    if [ "$_ql2" = fg ]; then
      _qnot "pid $_q ($_qw) runs its command in the foreground of a terminal; a TERM would not stop it. Stop it in that terminal (Ctrl-C)."
      _qfg=$((_qfg + 1)); continue
    fi
    _qc="$_qc $_q"; _qcn=$((_qcn + 1))
    case "$_ql4" in ''|*[!0-9]*) ;; *) [ "$_ql4" -gt "$_qgmax" ] && _qgmax="$_ql4" ;; esac
  done
  # Review 4: the count is every live match (signalable, foreground, unverifiable), not only the signalable ones: a
  # foreground twin left out of it let a colleague's background run be withdrawn without --all.
  if [ "${_qall_n:-0}" -gt 1 ] && [ -z "$_qall" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT withdrawn: ${_qall_n} live runs are labelled \"$_qw\"; nothing was signalled. They are:"
    for _q in $_qall_p; do echo "  pid $_q: $(sed -n 2p "$_qd/qh-label.$_q" 2>/dev/null), running for $(ps -o etime= -p "$_q" 2>/dev/null | tr -d ' ')"; done
    echo "  Withdraw all of them with: queued-heavy.sh --withdraw \"$_qw\" --all"
    exit 6
  fi
  for _q in $_qc; do
    if kill -TERM "$_q" 2>/dev/null; then _qp="$_qp $_q"; _qn=$((_qn + 1)); echo "QUEUED-HEAVY $(date '+%H:%M:%S') withdrawing pid $_q: $_qw"
    else _qnot "pid $_q ($_qw) could not be signalled"; _qbad=$((_qbad + 1)); fi
  done
  # Exit codes: 1 only when nothing live matched at all; 5 a match could not be verified or signalled; 4 a fg holder.
  if [ "$_qn" = 0 ]; then
    [ "$_qbad" -gt 0 ] && exit 5; [ "$_qfg" -gt 0 ] && exit 4
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') no live run labelled \"$_qw\" to withdraw (a run started by an older installed queued-heavy.sh records no label)"
    # kosmos#10196: the label must match exactly. Say which labels ARE live here, so a near miss is seen at once.
    if [ -n "${_qoth:-}" ]; then echo "  Live labelled runs here (the label must match exactly):"; printf '%s' "$_qoth"
    else echo "  No other labelled run could be confirmed live here."; fi
    exit 1
  fi
  # Review 3: the wait covers the longest grace a withdrawn holder recorded (its label's line 4), plus 30 s.
  _qe="${QUEUED_HEAVY_WITHDRAW_WAIT_S:-90}"; case "$_qe" in ''|*[!0-9]*|?????*) _qe=90 ;; esac; _qe=$((10#$_qe))
  [ "$_qe" -ge $((_qgmax + 30)) ] || _qe=$((_qgmax + 30))
  _qe=$(( $(date +%s) + _qe ))
  while :; do
    _ql=""; for _q in $_qp; do _qgone "$_q" || _ql="$_ql $_q"; done   # review 1: a zombie counts as ended
    # Review 5: one that took its turn in the foreground just before the TERM records it and runs to its end: say so.
    _qnl=""; for _q in $_ql; do
      if [ "$(sed -n 2p "$_qd/qh-label.$_q" 2>/dev/null)" = fg ]; then
        _qnot "pid $_q ($_qw) took its turn in the foreground just before the TERM; it runs to its end. Stop it in that terminal (Ctrl-C)."
        _qfg=$((_qfg + 1)); _qn=$((_qn - 1))
      else _qnl="$_qnl $_q"; fi
    done; _ql="$_qnl"; _qp="$_qnl"
    [ -n "${_ql// /}" ] || break
    [ "$(date +%s)" -lt "$_qe" ] || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') still ending at the bound:$_ql ($_qw)"; exit 3; }
    sleep 0.5
  done
  [ "$_qn" -gt 0 ] && echo "QUEUED-HEAVY $(date '+%H:%M:%S') withdrew $_qn run(s) labelled \"$_qw\""   # review 6: never "withdrew 0"
  [ "$_qbad" -gt 0 ] && exit 5; [ "$_qfg" -gt 0 ] && exit 4; exit 0
fi
# kosmos#10628: announce a cut or promote, so ordinary runs hold behind it (the lib's kosmos_refuse_if_release_announced
# reads the file; its header says the format). Exit 0 written or removed; 1 (--announce-end) no live announcement with
# that label; 2 usage; 5 could not write; 6 (--announce) another label is live (named), so nothing is written.
# --announce for an already-live SAME label extends it. --for is minutes, default 50, at most 720. The default is chosen
# so that an announcement nobody ends (a killed promote) lapses before relay CI's 60-minute job limit cancels the capped
# runs it holds. It does not keep every waiter: the queue's 6300 s bound counts from when a run ahead last left, so a
# waiter that had already waited long can still give up with "run it again later" during the hold. A cut, which runs
# longer, is announced with a longer --for.
if [ "${1:-}" = --announce ] || [ "${1:-}" = --announce-end ]; then
  _qa_verb="$1"; _qa_label="${2:-}"; _qa_min=50
  if [ "$_qa_verb" = --announce ] && [ "${3:-}" = --for ]; then _qa_min="${4:-}"; _qa_n=4; else _qa_n=2; fi
  case "$_qa_min" in ''|*[!0-9]*|?????*) _qa_min="" ;; esac   # five digits or more is a typo, not a long hold
  { [ -n "$_qa_label" ] && [ "$_qa_label" = "$(printf '%s' "$_qa_label" | head -1)" ] && [ "$#" = "$_qa_n" ] && [ -n "$_qa_min" ]; } \
    || { echo "usage: queued-heavy.sh --announce \"<label>\" [--for <minutes, at most 720>] | --announce-end \"<label>\"" >&2; exit 2; }
  _qa_min=$((10#$_qa_min)); [ "$_qa_min" -ge 1 ] || _qa_min=1; [ "$_qa_min" -le 720 ] || _qa_min=720
  _qa_d="$(_qh_marker_dir_raw)"; _qa_f="$_qa_d/release-announce"; _qa_lk="$_qa_f.lock"
  mkdir -p "$_qa_d" 2>/dev/null
  # Review 1: the read, the check and the write happen under one lock, so two announcers cannot both see nothing live
  # and both be told "announced". The lock is a no-clobber file holding the pid; one whose pid is gone is removed and
  # taken. Not covered (review 2): two announcers that both find the SAME dead lock, where the slower one's remove can
  # take the faster one's new lock; it needs a crashed announcer first, and then costs one lost write, not a wedge.
  # QUEUED_HEAVY_ANNOUNCE_LOCK_TRIES (tenths of a second, default 100) is how long a live lock is waited for.
  _qa_got=""; _qa_tries="${QUEUED_HEAVY_ANNOUNCE_LOCK_TRIES:-100}"; case "$_qa_tries" in ''|*[!0-9]*|0) _qa_tries=100 ;; esac
  for _qa_i in $(seq 1 "$_qa_tries"); do
    if ( set -C; printf '%s\n' "$$" > "$_qa_lk" ) 2>/dev/null; then _qa_got=1; break; fi
    _qa_lp="$(sed -n 1p "$_qa_lk" 2>/dev/null)"
    case "$_qa_lp" in ''|*[!0-9]*) ;; *) kill -0 "$_qa_lp" 2>/dev/null || rm -f "$_qa_lk" 2>/dev/null ;; esac
    perl -e 'select(undef, undef, undef, 0.1)'
  done
  [ -n "$_qa_got" ] || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT changed: $_qa_lk stayed held by a live process"; exit 5; }
  trap 'rm -f "$_qa_lk" 2>/dev/null' EXIT
  _qa_now="$(date +%s)"; _qa_cur=""; _qa_exp=""
  if [ -f "$_qa_f" ]; then
    { IFS= read -r _qa_cur; IFS= read -r _; IFS= read -r _qa_exp; } < "$_qa_f" 2>/dev/null || true
    case "$_qa_exp" in ''|*[!0-9]*) _qa_cur="" ;; *) [ "$_qa_exp" -gt "$_qa_now" ] || _qa_cur="" ;; esac
  fi
  if [ "$_qa_verb" = --announce-end ]; then
    if [ -z "$_qa_cur" ] || [ "$_qa_cur" != "$_qa_label" ]; then
      echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT ended: no live announcement labelled \"$_qa_label\"${_qa_cur:+ (\"$_qa_cur\" is live)}"; exit 1
    fi
    rm -f "$_qa_f" || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT ended: could not remove $_qa_f"; exit 5; }
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') announcement \"$_qa_label\" ended; held runs start in their queue order"; exit 0
  fi
  if [ -n "$_qa_cur" ] && [ "$_qa_cur" != "$_qa_label" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT announced: \"$_qa_cur\" is announced until $(date -r "$_qa_exp" '+%H:%M' 2>/dev/null || date -d "@$_qa_exp" '+%H:%M' 2>/dev/null); end it first (--announce-end \"$_qa_cur\")"; exit 6
  fi
  _qa_until=$((_qa_now + _qa_min * 60))
  { printf '%s\n%s\n%s\n' "$_qa_label" "$_qa_now" "$_qa_until" > "$_qa_f.tmp.$$" && mv -f "$_qa_f.tmp.$$" "$_qa_f"; } 2>/dev/null \
    || { rm -f "$_qa_f.tmp.$$" 2>/dev/null; echo "QUEUED-HEAVY $(date '+%H:%M:%S') NOT announced: could not write $_qa_f"; exit 5; }
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') announced \"$_qa_label\" for $_qa_min min${_qa_cur:+ (extended)}: ordinary runs hold behind it until --announce-end \"$_qa_label\". Run it with KOSMOS_ANNOUNCED_RUN=\"$_qa_label\" so its own queued steps are not held."
  # Review 4: the runs this wrapper starts hold only if the lib they load knows announcements; say so when it does not.
  _qa_lib="${QUEUED_HEAVY_LIB:-$HOME/work/kosmos-bc-main-4610}/tools/lib/cut-guard.sh"
  grep -q '^_kosmos_release_announce_live()' "$_qa_lib" 2>/dev/null \
    || echo "QUEUED-HEAVY WARNING: $_qa_lib does not know announcements (kosmos#10628), so runs that load it are NOT held; update that checkout"
  exit 0
fi
# kosmos#10628: `queued-heavy.sh --where "<label>"`: one line per live run with that label, waiting (with how many are
# ahead of it) or running, plus a line naming a live announcement. It finds only runs this wrapper started (they write qh-label.<pid>); a bare
# run-tests.sh suite has no label. Changes nothing of its own (like every reader, it removes markers whose run is
# gone). Exit 0 one or more found, 1 none, 2 usage.
if [ "${1:-}" = --where ]; then
  _qw="${2:-}"; { [ -n "$_qw" ] && [ "$#" = 2 ]; } || { echo "usage: queued-heavy.sh --where \"<label>\"" >&2; exit 2; }
  # Review 2: asked from inside the announced run, the inherited label would make every waiter read "0 ahead".
  unset KOSMOS_ANNOUNCED_RUN
  _qwd="$(_qh_marker_dir_raw)"; _qwn=0; _qwlib=""
  for _qwl in "${QUEUED_HEAVY_LIB:-$HOME/work/kosmos-bc-main-4610}/tools/lib/cut-guard.sh" "$(dirname "$0")/lib/cut-guard.sh"; do
    # Review 1: only a lib that knows announcements (kosmos#10628) also reads a waiter's class from its own marker; an
    # older one would count a light waiter as heavy, so it is not used for a position.
    [ -f "$_qwl" ] && . "$_qwl" 2>/dev/null && command -v _kosmos_release_announce_live >/dev/null 2>&1 && { _qwlib=1; break; }
  done
  _qwnow="$(date +%s)"
  for _qwf in "$_qwd"/qh-label.*; do
    [ -e "$_qwf" ] || continue
    _qwp="${_qwf##*.}"; case "$_qwp" in ''|*[!0-9]*) continue ;; esac
    [ "$(sed -n 1p "$_qwf" 2>/dev/null)" = "$_qw" ] || continue
    [ "$(sed -n 3p "$_qwf" 2>/dev/null)" = "$(_qh_pid_start "$_qwp")" ] || continue   # gone, or the pid was reused
    _qws="$(sed -n 2p "$_qwf" 2>/dev/null)"; _qwn=$((_qwn + 1))
    _qwmt="$(perl -e 'my @s = stat shift; print $s[9] // ""' "$_qwf" 2>/dev/null)"; case "$_qwmt" in ''|*[!0-9]*) _qwmt="$_qwnow" ;; esac
    _qwage=$(( (_qwnow - _qwmt) / 60 ))
    if [ "$_qws" = waiting ]; then
      if [ -n "$_qwlib" ]; then _qwpos="its place could not be read (no queue marker)"
      else _qwpos="its place could not be read (no lib that knows kosmos#10628 was found)"; fi
      _qwm="$_qwd/suitewait.$_qwp"
      if [ -n "$_qwlib" ] && [ -f "$_qwm" ] && read -r _qwts _qwmp 2>/dev/null < "$_qwm"; then
        _qwa="$(_kosmos_suite_waiters_ahead "$_qwts" "$_qwmp" | grep -c .)" || true
        _qwpos="${_qwa:-0} ahead of it"
      fi
      echo "\"$_qw\": waiting, $_qwpos (pid $_qwp, label written ${_qwage} min ago)"
    else
      echo "\"$_qw\": running ($_qws, pid $_qwp, since ${_qwage} min ago)"
    fi
  done
  if [ -n "$_qwlib" ] && _qwal="$(_kosmos_release_announce_live 2>/dev/null)"; then
    echo "  announced: \"${_qwal#* }\" until $(date -r "${_qwal%% *}" '+%H:%M' 2>/dev/null || date -d "@${_qwal%% *}" '+%H:%M' 2>/dev/null); ordinary runs hold behind it"
  fi
  [ "$_qwn" -gt 0 ] || { echo "\"$_qw\": no live run with that label here"; exit 1; }
  exit 0
fi
# kosmos#10628 (the 12-21 feedback): `queued-heavy.sh --status`: the one check to run just before acting. Three lines:
# whether a release is announced and until when (HH:MM with its zone, and minutes left), who holds the box (the lib's
# kosmos_machine_claim_status, as tools/who-has-the-box.sh prints it), and how many queued runs are running and waiting.
# Exit 0 when none of these holds an ordinary run queued now: no live announcement, the box line is the free line, and
# no queued run waits or runs (review 2: a long run can outlive its renewed claim, and still runs); 1 when one does (also when the box could not be read but an announcement is live); 3 when nothing
# read holds it but the box could not be read (no lib that knows announcements: never a false clear); 2 usage. Not read
# here (review 1): a bare run-tests.sh suite, an install harness, a relay pre-push build. The queue still waits for
# those; before a heavy run outside the queue, tools/heavy-gate.sh is the check that reads them. Read-only
# (like every reader, the lib's claim read removes a claim whose holder is gone). Not in who-has-the-box.sh on purpose:
# heavy-gate.sh compares that script's whole answer with its free line, and an announced promote's own gates call it.
if [ "${1:-}" = --status ]; then
  [ "$#" = 1 ] || { echo "usage: queued-heavy.sh --status" >&2; exit 2; }
  unset KOSMOS_ANNOUNCED_RUN
  _qsd="$(_qh_marker_dir_raw)"; _qsnow="$(date +%s)"; _qsrc=0
  _qsl=""; _qse=""
  if [ -f "$_qsd/release-announce" ]; then
    { IFS= read -r _qsl; IFS= read -r _; IFS= read -r _qse; } < "$_qsd/release-announce" 2>/dev/null || true
    case "$_qse" in ''|*[!0-9]*) _qsl="" ;; *) [ "$_qse" -gt "$_qsnow" ] || _qsl="" ;; esac
  fi
  if [ -n "$_qsl" ]; then
    _qsrc=1
    echo "announced: \"$_qsl\" until $(date -r "$_qse" '+%H:%M %Z' 2>/dev/null || date -d "@$_qse" '+%H:%M %Z' 2>/dev/null || printf 'epoch %s' "$_qse") ($(( (_qse - _qsnow + 59) / 60 )) min left, or until --announce-end \"$_qsl\"); ordinary runs wait behind it"
  else
    echo "announced: nothing; ordinary runs go in their queue order"
  fi
  _qslib=""
  # Review 1: this copy's own lib first (an older checkout's lib can predate the marked-cut line of kosmos#11851).
  for _qsf in "$(dirname "$0")/lib/cut-guard.sh" "${QUEUED_HEAVY_LIB:-$HOME/work/kosmos-bc-main-4610}/tools/lib/cut-guard.sh"; do
    [ -f "$_qsf" ] && . "$_qsf" 2>/dev/null && command -v _kosmos_release_announce_live >/dev/null 2>&1 \
      && command -v kosmos_machine_claim_status >/dev/null 2>&1 \
      && type kosmos_machine_claim_status 2>/dev/null | grep -q 'a release cut is running' && { _qslib=1; break; }
    # Review 3: and only a lib whose box line names a marked cut with no claim live (kosmos#11851); an older one says
    # the free line during such a cut.
  done
  if [ -n "$_qslib" ]; then
    _qsbox="$(kosmos_machine_claim_status 2>/dev/null)"
    printf '%s\n' "$_qsbox" | sed 's/^/box: /'
    [ "$_qsbox" = "no release holds the machine right now." ] || _qsrc=1
  else
    echo "box: could not be read (no lib that knows kosmos#10628 was found; run this from a current checkout of main)"
    [ "$_qsrc" = 1 ] || _qsrc=3
  fi
  _qsrun=0; _qswait=0
  for _qsf in "$_qsd"/qh-label.*; do
    [ -e "$_qsf" ] || continue
    _qsp="${_qsf##*.}"; case "$_qsp" in ''|*[!0-9]*) continue ;; esac
    _qsst="$(sed -n 3p "$_qsf" 2>/dev/null)"   # review 1: an empty start time would match any dead pid's empty one
    { [ -n "$_qsst" ] && [ "$_qsst" = "$(_qh_pid_start "$_qsp")" ]; } || continue   # gone, or the pid was reused
    if [ "$(sed -n 2p "$_qsf" 2>/dev/null)" = waiting ]; then _qswait=$((_qswait + 1)); else _qsrun=$((_qsrun + 1)); fi
  done
  _qsdr=0   # #10865: runs waiting outside the queue for the lib to move
  for _qsf in "$_qsd"/qh-drain.*; do
    [ -e "$_qsf" ] || continue
    _qsp="${_qsf##*/qh-drain.}"; case "$_qsp" in ''|*[!0-9]*) continue ;; esac
    _qsst="$(sed -n 1p "$_qsf" 2>/dev/null)"
    { [ -n "$_qsst" ] && [ "$_qsst" = "$(_qh_pid_start "$_qsp")" ]; } && _qsdr=$((_qsdr + 1))
  done
  _qsdrs=""; [ "$_qsdr" = 0 ] || _qsdrs=", $_qsdr waiting outside it for the lib to move (#10865)"
  echo "queue: $_qsrun running, $_qswait waiting${_qsdrs} (--where \"<label>\" for one run's place)"
  { [ "$_qswait" = 0 ] && [ "$_qsrun" = 0 ] && [ "$_qsdr" = 0 ]; } || _qsrc=1
  exit "$_qsrc"
fi
if [ "${1:-}" = --light ]; then export KOSMOS_QUEUE_CLASS=light; shift; fi
# kosmos#10628: an option this copy does not know (a newer verb, or a typo) is refused, never read as "<what>" with
# the next argument run as the command. On 12-09 `--where "<label>"` on a copy older than --where joined the queue.
case "${1:-}" in --*) echo "QUEUED-HEAVY: unknown option $1 (this copy knows --light, --withdraw, --where, --status, --announce, --announce-end; an older copy may lack a newer one: run it from a current checkout of main)" >&2; exit 2 ;; esac
WHAT="${1:?what}"; shift
# 2026-09-30 10:44: a batch waited 97 minutes for its turn and then died "Permission denied" (rc 126): the script it
# ran was never made executable. Refuse NOW, before the wait, when the command is a file that cannot be executed.
if [ -e "${1:-}" ] && [ ! -x "${1:-}" ]; then
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') REFUSED before waiting: $1 is not executable (chmod +x it, or run it as: zsh $1)"
  exit 126
fi
[ "$#" -gt 0 ] || { echo "usage: queued-heavy.sh \"<what>\" <command> [args...]" >&2; exit 2; }
# kosmos#10262: refuse to start on a nearly full disk. On 12-06 the fleet Mac ran out at 15:47 and two pre-pr runs that
# started with 13 GB and 6 GB free were read as code results; one died on mkstemp and named an unrelated test as red.
# Checked where a run joins, before it marks a place or claims anything, so a refusal leaves nothing to undo. The volume
# measured is the one TMPDIR is on, where tests write. KOSMOS_DISK_MIN_GB sets the floor (default 20, the fleet's own
# guidance); 0 turns the check off. Skipped only on GitHub-hosted runners (RUNNER_ENVIRONMENT=github-hosted): those have
# their own disk, often under 20 GB free by design. A self-hosted runner on a fleet Mac (relay CI on Mortals) shares that
# Mac's disk, so it is checked like any other run (review 1). Exits 7 after a REFUSED line and with no END line, which
# is how a caller tells it from a red (1), from try-again-later (75), and from a wrapped command that itself exits 7.
QH_DISK_MIN_GB="${KOSMOS_DISK_MIN_GB:-20}"
# Review 1: a whole number of at most 4 digits, read as decimal (10#), so 010 is 10, not octal 8, and 08 or a 20-digit
# value is refused here instead of breaking the comparison below and skipping the check without a word.
case "$QH_DISK_MIN_GB" in ''|*[!0123456789]*|?????*) echo "QUEUED-HEAVY: KOSMOS_DISK_MIN_GB must be a whole number of GB, at most 4 digits (0 turns the check off), not '$QH_DISK_MIN_GB'" >&2; exit 2 ;; esac
QH_DISK_MIN_GB=$(( 10#$QH_DISK_MIN_GB ))
# Review 7: a run started inside another's turn (an inherited claim cookie) is checked too. Only the lib can tell a live
# cookie from a lapsed or leaked one, and a skip keyed on the cookie let a leaked one turn the check off for good. If the
# parent's own command filled the disk, the nested run's refusal names the disk, which is the true result. The tests a
# suite or pre-pr starts are kept off it by the KOSMOS_DISK_MIN_GB=0 those two export.
if [ "$QH_DISK_MIN_GB" -gt 0 ] && [ "${RUNNER_ENVIRONMENT:-}" != github-hosted ]; then
  QH_DISK_DIR="${TMPDIR:-/tmp}"
  QH_FREE_K=$(df -Pk "$QH_DISK_DIR" 2>/dev/null | awk 'NR==2 {print $4}')
  # Review 1: a stale TMPDIR (a folder since removed) is measured at /tmp instead, the fallback the script uses elsewhere.
  case "$QH_FREE_K" in ''|*[!0123456789]*) QH_DISK_DIR=/tmp; QH_FREE_K=$(df -Pk /tmp 2>/dev/null | awk 'NR==2 {print $4}') ;; esac
  case "$QH_FREE_K" in
    ''|*[!0123456789]*) echo "QUEUED-HEAVY $(date '+%H:%M:%S') could not read free disk space for $QH_DISK_DIR; going on without the check (#10262)" >&2 ;;
    *) if [ "$QH_FREE_K" -lt $(( QH_DISK_MIN_GB * 1048576 )) ]; then
         echo "QUEUED-HEAVY $(date '+%H:%M:%S') REFUSED: only $(( QH_FREE_K / 1048576 )) GB free on the disk holding $QH_DISK_DIR, under the ${QH_DISK_MIN_GB} GB floor, so \"$WHAT\" would measure the disk, not the code (#10262). Nothing was claimed. Free space first, or run it later; KOSMOS_DISK_MIN_GB=0 skips this check." >&2
         exit 7
       fi ;;
  esac
fi
# #4977: the guards come from ONE checkout shared by every waiter on the Mac, never the worktree this is run from: each
# branch's own lib would put several lib generations in one queue (the cause of #4977's item 1). That checkout is meant
# to sit at origin/main; the #5923 block below checks it on every join and moves it when that is safe.
LIB_CHECKOUT="${QUEUED_HEAVY_LIB:-$HOME/work/kosmos-bc-main-4610}"
# #5446: that default folder exists on one Mac only, so elsewhere a REPO copy of this script died here (exit 3) before
# joining the queue. With QUEUED_HEAVY_LIB unset (or empty) and no cut-guard.sh in the default, a repo copy uses the MAIN checkout
# of the repo it is in (common dir ending in /.git); every worktree of one clone resolves that same folder. A second
# clone, or a run with QUEUED_HEAVY_LIB set, can still bring another lib generation; the line below names the folder
# and its commit so that is visible. A copy outside any repo (the installed one under ~/.cache), a bare-repo worktree
# or a submodule has no such checkout and still exits 3 as before, as does a QUEUED_HEAVY_LIB that is set and wrong.
# The main checkout is not guaranteed to be on main, so the line names its branch too. --path-format needs git 2.31 or
# newer; an older git does not reach a working fallback and still exits 3, with a garbled path in its message (every
# fleet Mac runs a newer git).
# heavy-gate.sh's BUSY hint looks for this marker before it names a main checkout's copy: #5446-lib-fallback
QH_LIB_FALLBACK=""
QH_MAIN_TRIED=""
# #5923: not when the default folder is a git checkout. A #5923 move there recreates cut-guard.sh, and a run reading in
# that instant would fall back to a different lib; such a checkout that really lacks it exits 3 at the load below.
if [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ ! -f "$LIB_CHECKOUT/tools/lib/cut-guard.sh" ] && [ ! -e "$LIB_CHECKOUT/.git" ]; then
  _qh_common="$(env -u GIT_DIR -u GIT_WORK_TREE -u GIT_COMMON_DIR git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || _qh_common=""
  case "$_qh_common" in
    */.git) if [ -f "${_qh_common%/.git}/tools/lib/cut-guard.sh" ]; then
              echo "QUEUED-HEAVY: $LIB_CHECKOUT has no tools/lib/cut-guard.sh; using this repo's main checkout ${_qh_common%/.git} at $(env -u GIT_DIR -u GIT_WORK_TREE -u GIT_COMMON_DIR git -C "${_qh_common%/.git}" rev-parse --short HEAD 2>/dev/null || echo '?') on $(env -u GIT_DIR -u GIT_WORK_TREE -u GIT_COMMON_DIR git -C "${_qh_common%/.git}" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?') for the queue's guards (set QUEUED_HEAVY_LIB to choose)" >&2
              LIB_CHECKOUT="${_qh_common%/.git}"; QH_LIB_FALLBACK=1
            else QH_MAIN_TRIED="${_qh_common%/.git}"
            fi ;;
  esac
  unset _qh_common
fi
# #5923: that shared checkout sat five days and 2,058 commits behind main, and nothing said so. On every join, compare
# the two files the queue loads (cut-guard.sh and the process-fixture.sh it sources), as they are on disk, with
# origin/main's:
# commit distance is the wrong measure (2,058 commits behind and both files unchanged). origin/main is read from the
# checkout's own refs. The DEFAULT checkout's origin/main is fetched first (#10628): on Mortals nothing else fetches that
# checkout, and it sat at 12-01 while main moved on. _qh_lib_fetch below says how it is bounded and what it covers.
# Only the DEFAULT checkout (QUEUED_HEAVY_LIB unset, no #5446 fallback) is ever moved, and only when moving it cannot
# put two lib generations in one queue (#4977): detached and clean, no other queued-heavy.sh process (waiter or
# holder), and no queue marker (suitewait.*, a machine claim, a side claim). A stale marker only blocks the move; the
# line says why and this run joins on the lib as it is. The check, the move and the load below are one step under a
# lock (the residuals of its takeover are in the plan, .claude/plans/libdrift-5923.md).
# Weakest premise: a process is matched only as `<shell> <path>/queued-heavy.sh ...` or a direct exec of it (what a
# waiter shows, before and after its #5467 re-exec), split on spaces. A path with a space is not seen, nor (for the
# instant before its re-exec) one started with shell options before the path or through `env bash`.
# This run and its direct children are not counted (the subshell of the `out="$(ps ...)"` substitution below keeps
# this script's argv; keep ps in that substitution, not deeper in a pipeline, or a grandchild carries it too).
# A copy of this script older than #5923 takes no lock here, so one that STARTS during a move is not held off by it.
# Test seams, never set in production: QH_TEST_PS names a command printing "pid ppid command" lines in place of ps;
# QH_TEST_PS_NAME replaces the script name matched (queued-heavy.sh), so a test sees only its own processes;
# QH_TEST_CWD names a command printing lsof -Fn style lines (n<directory>) in place of the working-directory probe;
# QH_TEST_MOVE_FAIL stands in for a checkout stopped part way (=nochange: one that failed before touching anything);
# QH_TEST_RESTORE_FAIL stands in for the forced checkout back failing too; QH_TEST_FETCH_SECS shortens the fetch's bound.
# All six are ignored when HOME is this user's real home (every test arm runs under a scratch HOME), so one left
# exported in a shell cannot swap out a safety probe or append to the shared lib.
QH_LIB_LOCK=""
# The functions this script calls unguarded from the lib (checked again after the load, below). Before a move they
# are looked for in origin/main's cut-guard.sh only, as `name()` or `function name()` at the start of a line: one moved
# to process-fixture.sh, or indented, would refuse every move (safely, and the line names it) until this check follows.
QH_NEED_BASE="kosmos_wait_until_clear kosmos_mark_suite_waiting kosmos_unmark_suite_waiting kosmos_refuse_if_earlier_suite_waiter _kosmos_suite_waiter_file kosmos_claim_machine kosmos_release_machine kosmos_refuse_if_machine_claimed kosmos_refuse_if_suite_live kosmos_refuse_if_harness_live _kosmos_marker_dir"
# GIT_OPTIONAL_LOCKS=0: a status here must not take the index lock another git in that checkout may want.
# GIT_CEILING_DIRECTORIES: git must never walk up out of the lib folder to an enclosing repo (a lib that lost its .git,
# or whose .git is not a repo, would otherwise be read, and moved, as some other checkout). Built from the RESOLVED path,
# because git compares the ceiling with the physical one: a symlinked lib path would otherwise not stop it.
_qh_libceil() { dirname "$(CDPATH= cd -- "$LIB_CHECKOUT" 2>/dev/null && pwd -P || printf '%s' "$LIB_CHECKOUT")"; }   # also the fetch's
_qh_libgit() { env -u GIT_DIR -u GIT_WORK_TREE -u GIT_COMMON_DIR -u GIT_INDEX_FILE GIT_OPTIONAL_LOCKS=0 GIT_CEILING_DIRECTORIES="$(_qh_libceil)" git -C "$LIB_CHECKOUT" "$@"; }
# #10628: bring the default checkout's origin/main up to date: origin's main branch only, no tags, no gc or maintenance
# started on a repo other agents share. It runs inside the lock every joiner waits on, so:
# - at most one ATTEMPT per 10 min per checkout, failed and "no origin" ones included. The stamp is this check's own
#   (an unrelated fetch by someone else does not count), touched before each try, and kept in the checkout's own git
#   dir: per worktree, so two worktrees of one repo each try once per 10 min against the same origin/main ref. With
#   no perl, which reads the stamp, every join tries (and says perl is missing). The last log sits beside the stamp:
#   git's words unedited, readable by this user only;
# - bounded: git runs in its own process group, and at the bound perl kills the whole group, helpers too
#   (git-remote-https, ssh), whose output goes to that log file, not a pipe, so nothing left behind can hold this script;
# - nothing can ask anyone: no terminal prompt (GIT_TERMINAL_PROMPT=0, stdin /dev/null), no credential helper and
#   no askpass program (all switched off: kosmos is public, so a fetch needs no credentials; were it ever private,
#   the fetch would fail and say so). ssh runs with BatchMode when nothing else sets how git runs ssh; one set up by
#   core.sshCommand or GIT_SSH(_COMMAND) that asks about a host key is ended only by the bound;
# - a stalled transfer also gives up by itself (http.lowSpeedTime), should the bound's perl be killed;
# - a checkout too far behind to fetch within the bound on a slow link never catches up by itself: each try starts
#   over, and says so every 10 min. It needs one fetch by hand;
# - an INT, TERM or HUP that reaches the fetch's perl (a terminal Ctrl-C does: same process group) kills git's group
#   and then perl by the same signal, so the run stops as it did before. One sent to this script's pid alone does not
#   reach it: the fetch then ends at its bound, and a joiner taking over the lock meanwhile runs beside it (a fetch
#   moves only the origin/main ref, never the files). A git killed before it cleans up can leave that ref's .lock
#   behind, refusing every fetch of main in that repo until it is removed; this check's next try shows git's words;
# - git's words, when it fails, are shown with any user:password@ in a URL taken out.
# A failure is said in one line and changes nothing else: the check goes on with the origin/main it already has.
_qh_lib_fetch() {
  local secs=30 out="" gd log stamp age rc   # 30 s: far inside the 5 min the joiners behind this lock wait before giving up
  case "${QH_TEST_FETCH_SECS:-}" in ''|*[!0-9]*|0) : ;; *) secs="$QH_TEST_FETCH_SECS" ;; esac
  gd="$(_qh_libgit rev-parse --absolute-git-dir 2>/dev/null)"
  [ -n "$gd" ] && [ -d "$gd" ] || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: git did not name its git dir, so origin/main is not fetched (#10628)"; return 0; }
  stamp="$gd/queued-heavy-fetch-tried"; log="$gd/queued-heavy-fetch.log"
  if [ -f "$stamp" ]; then   # with no perl, age reads empty and the attempt goes ahead (and says why it cannot fetch)
    age="$(perl -e 'my @s = stat shift; print @s ? time - $s[9] : 999999' "$stamp" 2>/dev/null)"
    case "$age" in ''|*[!0-9]*) : ;; *) [ "$age" -lt 600 ] && return 0 ;; esac
  fi
  : > "$stamp" 2>/dev/null || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: could not write $stamp, so origin/main is not fetched (#10628)"; return 0; }
  command -v perl >/dev/null 2>&1 || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: perl is missing, so origin/main is not fetched (#10628)"; return 0; }
  [ -n "$(_qh_libgit config --get remote.origin.url 2>/dev/null)" ] || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT has no remote named origin, so origin/main is not fetched (#10628)"; return 0; }
  rm -f "$log" 2>/dev/null; ( umask 077; : > "$log" ) 2>/dev/null
  local ssh_env=()
  [ -z "${GIT_SSH_COMMAND:-}" ] && [ -z "${GIT_SSH:-}" ] && [ -z "$(_qh_libgit config --get core.sshCommand 2>/dev/null)" ] \
    && ssh_env=(GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=15")
  GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never perl -e '
    my $s = shift; my $pid; my $reaped = 0;
    $SIG{INT} = $SIG{TERM} = $SIG{HUP} = sub {   # TERM first, so git can remove its ref lock, as at the bound
      if ($pid) { kill "TERM", -$pid; select(undef, undef, undef, 0.5); kill "KILL", -$pid }
      $SIG{$_[0]} = "DEFAULT"; kill $_[0], $$; exit 128 };
    $SIG{ALRM} = sub { return if $reaped; kill "TERM", -$pid; select(undef, undef, undef, 0.5); kill "KILL", -$pid; waitpid($pid, 0); exit 124 };
    $pid = fork; defined $pid or exit 126;
    if (!$pid) { $SIG{$_} = "DEFAULT" for qw(INT TERM HUP ALRM); setpgrp(0, 0); exec @ARGV; exit 127 }
    setpgrp($pid, $pid);   # also done by the child itself; whichever runs first closes the window before it does
    alarm $s; waitpid($pid, 0); $reaped = 1; alarm 0; exit($? & 127 ? 128 + ($? & 127) : $? >> 8)' "$secs" \
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_COMMON_DIR -u GIT_INDEX_FILE -u GIT_ASKPASS -u SSH_ASKPASS GIT_CEILING_DIRECTORIES="$(_qh_libceil)" ${ssh_env[@]+"${ssh_env[@]}"} \
    git -C "$LIB_CHECKOUT" -c credential.helper= -c credential.interactive=never -c core.askPass= \
      -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=20 -c maintenance.auto=false -c gc.auto=0 \
    fetch -q --no-tags --no-recurse-submodules origin +refs/heads/main:refs/remotes/origin/main < /dev/null > "$log" 2>&1
  rc=$?
  if [ "$rc" != 0 ]; then
    out="$(tr '\n' ' ' < "$log" 2>/dev/null | sed -e 's#://[^/@ ]*@#://#g' | cut -c1-160)"
    if [ "$rc" = 124 ]; then out="cut off at the ${secs} s bound${out:+; $out}"; else out="git exit $rc${out:+; $out}"; fi
    case "$out" in *"could not read Username"*|*[Aa]uthentication*) out="$out; origin wants credentials, which this fetch never uses" ;; esac
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: could not fetch origin/main ($out); comparing with the origin/main it already has (#10628)"
  fi
  return 0
}
# The files the queue loads: cut-guard.sh and what it sources itself (process-fixture.sh, at its top). Kept by hand:
# if cut-guard.sh ever sources another lib file, add it here, or the #5923 check says "match" while that file differs
# and #10676 installs a copy beside it. Both read this one list.
QH_QUEUE_FILES="tools/lib/cut-guard.sh tools/lib/process-fixture.sh"
_qh_lib_check() {
  local files="$QH_QUEUE_FILES" f head main diff="" why="" p="" g=_qh_libgit busy="" transient=""
  local rh; rh="$(eval "printf '%s' ~$(id -un)" 2>/dev/null)"   # the account's home, by name (not $HOME)
  rh="$(CDPATH= cd -- "$rh" 2>/dev/null && pwd -P)"   # both resolved, so a trailing slash or a symlinked spelling still matches
  if [ -z "$rh" ] || [ "$(CDPATH= cd -- "${HOME:-/}" 2>/dev/null && pwd -P)" = "$rh" ]; then   # the real home (or unknown): no test seams
    local QH_TEST_PS="" QH_TEST_CWD="" QH_TEST_PS_NAME="" QH_TEST_MOVE_FAIL="" QH_TEST_RESTORE_FAIL="" QH_TEST_FETCH_SECS="" QH_TEST_NO_ANCESTOR=""
  fi
  [ -e "$LIB_CHECKOUT/.git" ] || return 0   # not a git checkout (a test fixture): nothing to say, and nothing above it is read
  head="$($g rev-parse --verify -q HEAD 2>/dev/null)" || {
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: git could not read this checkout, so it is loaded unchecked (#5923)"; return 0; }
  [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ -z "$QH_LIB_FALLBACK" ] && _qh_lib_fetch   # only the checkout this script may move
  main="$($g rev-parse --verify -q refs/remotes/origin/main 2>/dev/null)" || { echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT at ${head:0:9}; it has no origin/main to compare with (#5923)"; return 0; }
  # The files on disk (what is sourced), against origin/main's.
  for f in $files; do
    $g diff --quiet "$main" -- "$f" >/dev/null 2>&1 || diff="${diff:+$diff, }${f##*/}"
  done
  if [ -z "$diff" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT at ${head:0:9}: the queue's files match origin/main ${main:0:9} (#5923)"
    [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ -z "$QH_LIB_FALLBACK" ] && rm -f "$(_qh_marker_dir_raw)/qh-libdrift"
    return 0
  fi
  if [ -n "${QUEUED_HEAVY_LIB:-}" ] || [ -n "$QH_LIB_FALLBACK" ]; then why="it is not the default shared checkout"
  elif $g symbolic-ref -q HEAD >/dev/null 2>&1; then why="it is on a branch, not detached"
  elif [ -n "$($g status --porcelain --untracked-files=no 2>/dev/null)" ]; then why="it has local changes"
  elif ! $g merge-base --is-ancestor "$head" "$main" 2>/dev/null; then why="its commit is not behind origin/main (ahead or diverged)"
  else
    local d m wp ke; d="$(_qh_marker_dir_raw)"
    for m in "$d"/suitewait.* "$d/machine-claim" "$d/light-side-claim"; do   # an unmatched glob stays literal, so -e is false
      [ -e "$m" ] || continue
      # #10865: the marker of a waiter whose pid is gone (ESRCH, not a refused probe) holds no lib. While joins drain
      # (below) no lib is loaded, so nothing else would remove it and the drain could never end. Only a name that is
      # exactly suitewait.<digits>: a half-written marker (.tmp.) still blocks.
      # A half-written one (suitewait.<pid>.tmp.<pid>, the writer's pid twice) is skipped only when that writer is gone
      # too: a waiter KILLed between its write and its mv leaves one that nothing else removes.
      wp="${m##*/}"; wp="${wp#suitewait.}"
      case "$wp" in [0-9]*.tmp.[0-9]*) case "${wp%%.tmp.*}" in *[!0-9]*) ;; *) wp="${wp%%.tmp.*}" ;; esac ;; esac
      case "$wp" in ''|*[!0-9]*) ;; *) ke="$(LC_ALL=C kill -0 "$wp" 2>&1)" || case "$ke" in *"No such process"*) continue ;; esac ;; esac
      # A claim the lib reads as none: too few fields (machine-claim needs 5), a pid or expiry that is not a number, an
      # expiry passed, or a holder gone (ESRCH). The lib removes such a file on its next read; a drain loads no lib.
      case "${m##*/}" in machine-claim|light-side-claim)
        # Its fields by awk (never globbed); an answer that did not come (a pipe or awk that failed) blocks, as before.
        local cl cf cp ce ca; cl="$(head -1 "$m" 2>/dev/null)" || { busy="a queue marker is present (${m##*/})"; break; }
        ca="$(printf '%s\n' "$cl" | awk 'NR == 1 { print "n" NF, "p" $2, "e" $3 }')"
        case "$ca" in n[0-9]*) ;; *) busy="a queue marker is present (${m##*/})"; break ;; esac
        cf="${ca%% *}"; cf="${cf#n}"; ca="${ca#* }"; cp="${ca%% *}"; cp="${cp#p}"; ce="${ca#* }"; ce="${ce#e}"
        [ "${m##*/}" = machine-claim ] && [ "$cf" -lt 5 ] && continue
        [ "$cf" -lt 3 ] && continue
        case "$cp$ce" in ''|*[!0-9]*) continue ;; esac
        [ "$ce" -le "$(date +%s)" ] 2>/dev/null && continue
        kill -0 "$cp" 2>/dev/null || continue ;;   # as the lib reads a holder: any failed probe is a holder gone
      esac
      busy="a queue marker is present (${m##*/})"; break
    done
    if [ -z "$busy" ]; then
      local out=""
      # A ps that fails or prints nothing must not read as "nothing live": it always lists at least this run.
      out="$(${QH_TEST_PS:-ps -axww -o pid= -o ppid= -o command=} 2>/dev/null)" || out=""
      if [ -z "$out" ]; then
        why="could not list processes"; transient=1
      else
        # #10865: a run waiting OUTSIDE the queue for this move (a valid qh-drain.<pid>) holds no lib, nor do its subshells.
        local ex=" " df dp ds
        for df in "$d"/qh-drain.*; do
          [ -e "$df" ] || continue
          dp="${df##*/qh-drain.}"; case "$dp" in ''|*[!0-9]*) continue ;; esac
          ds="$(sed -n 1p "$df" 2>/dev/null)"
          if [ -n "$ds" ] && [ "$ds" = "$(_qh_pid_start "$dp")" ]; then ex="$ex$dp "
          else ke="$(LC_ALL=C kill -0 "$dp" 2>&1)" || case "$ke" in *"No such process"*) rm -f "$df" ;; esac; fi   # a KILLed waiter's
        done
        p="$(printf '%s\n' "$out" | awk -v me="$$" -v ex="$ex" -v nm="${QH_TEST_PS_NAME:-queued-heavy.sh}" '
          function isq(w) { return w == nm || (length(w) > length(nm) && substr(w, length(w) - length(nm)) == "/" nm) }
          $1 != me && $2 != me && index(ex, " " $1 " ") == 0 && index(ex, " " $2 " ") == 0 && (isq($3) || ($3 ~ /(^|\/)(ba|z|da|k)?sh$/ && isq($4))) { print $1; exit }')"
      fi
      [ -n "$p" ] && busy="another queued-heavy.sh is live (pid $p)"
    fi
    # A move replaces the whole tree, so nothing may be working inside it: a process whose working directory is in the
    # checkout (a browser check or a board started there by hand) blocks it. An empty answer blocks it too.
    if [ -z "$why" ]; then
      local real cw=""
      real="$(CDPATH= cd -- "$LIB_CHECKOUT" 2>/dev/null && pwd -P)" || real=""
      cw="$(${QH_TEST_CWD:-lsof -bnP -d cwd -Fn} 2>/dev/null)"
      if [ -z "$real" ] || [ -z "$cw" ]; then why="could not list working directories"; transient=1
      else
        p="$(printf '%s\n' "$cw" | awk -v a="n$real" -v b="n$LIB_CHECKOUT" '
          /^p/ { pid = substr($0, 2) }
          $0 == a || $0 == b || index($0, a "/") == 1 || index($0, b "/") == 1 { print pid; exit }')"
        if [ -n "$p" ] && { [ "$p" = "$$" ] || [ "$p" = "$PPID" ]; }; then why="this run or its caller is working inside it (pid $p)"; transient=1
        elif [ -n "$p" ]; then why="a process is working inside it (pid $p)"; fi
      fi
    fi
  fi
  # Origin/main's lib must still define every function this copy calls unguarded (QH_NEED_BASE), or the move would
  # make every later join exit 3 until this copy (the installed one, say) is updated too.
  if [ -z "$why" ]; then
    local fn tgt need="$QH_NEED_BASE"; tgt="$($g show "$main:tools/lib/cut-guard.sh" 2>/dev/null)"
    # And the side lane's, which the load below requires when the lib offers side turns. Matched as `name()` or
    # `function name()` at the start of a line; any other spelling reads as missing, and the move is refused.
    printf '%s\n' "$tgt" | grep -qE '^(function )?kosmos_light_side_clear ?\(\)' && need="$need kosmos_light_side_take kosmos_publish_light_side_pgid kosmos_release_light_side"
    [ -n "$tgt" ] || why="could not read origin/main's cut-guard.sh"
    for fn in $need; do
      [ -n "$why" ] && break
      printf '%s\n' "$tgt" | grep -qE "^(function )?$fn ?\(\)" || { why="origin/main's cut-guard.sh has no $fn, which this copy calls; update this copy first"; break; }
    done
    # The INSTALLED copy (what agents run) must also find every function it calls unguarded, or a repo copy's move
    # would make every join of the installed copy exit 3 until someone reinstalls it. It names them in its own
    # QH_NEED_BASE; an installed copy with no such line predates this check, so its needs are unknown: no move.
    local inst="$HOME/.cache/claude-handoffs/queued-heavy.sh" ineed
    if [ -z "$why" ] && [ -f "$inst" ] && ! [ "$inst" -ef "${BASH_SOURCE[0]}" ]; then
      ineed="$(sed -n 's/^QH_NEED_BASE="\(.*\)"$/\1/p' "$inst" 2>/dev/null | head -1)"
      if [ -z "$ineed" ]; then why="the installed copy $inst predates this check, so what it needs is unknown; install this copy first"
      else
        for fn in $ineed; do
          printf '%s\n' "$tgt" | grep -qE "^(function )?$fn ?\(\)" || { why="origin/main's cut-guard.sh has no $fn, which the installed copy $inst calls; update it first"; break; }
        done
      fi
    fi
  fi
  # #10865: a busy queue (busy) is decided last, so every other reason not to move (a process inside the checkout,
  # origin/main's lib lacking a function, the installed copy) has been checked whether or not the queue was busy: only a
  # join for which the busy queue is the ONE reason may drain, and a drain that empties the queue then always moves.
  local onlybusy=""
  [ -z "$why" ] && [ -n "$busy" ] && { why="$busy"; onlybusy=1; }
  if [ -z "$why" ]; then
    # The checkout runs as its own process group (job control on for this one start), so a Ctrl-C at the terminal
    # does not reach git; bash ignores INT, TERM and HUP while it waits. git sets its own handlers, so a signal sent
    # to git itself still stops it part way: then the old commit is checked out again, by force, and the line says so.
    local mrc=0 gp gerr qtraps
    gerr="$(mktemp "${TMPDIR:-/tmp}/qh-libmove.XXXXXX" 2>/dev/null || mktemp /tmp/qh-libmove.XXXXXX)" || gerr=/dev/null
    # Whatever INT, TERM and HUP traps are set now (none today: the EXIT and signal traps come later) are saved and
    # put back after. The ignored signals are inherited by git, which installs its own handlers, so a signal sent to
    # git itself still stops it.
    qtraps="$(trap -p INT TERM HUP)"
    trap '' INT TERM HUP
    if [ "${QH_TEST_MOVE_FAIL:-}" = nochange ]; then mrc=128   # test seam: a checkout that failed before changing anything
    elif [ -n "${QH_TEST_MOVE_FAIL:-}" ]; then
      echo '# a partial move' >> "$LIB_CHECKOUT/tools/lib/cut-guard.sh"; mrc=1   # test seam: a checkout stopped part way
    else
      set -m
      $g -c core.hooksPath=/dev/null checkout -q --detach "$main" </dev/null >/dev/null 2>"$gerr" &   # off the terminal: a stopped job (SIGTTIN/TTOU) would hang the wait
      gp=$!
      set +m
      # git runs in its own group, so it outlives a wrapper KILLed (or ALRMed) mid-checkout. The pid recorded is the
      # subshell running git ($g is a function), which lives exactly as long as that git; in the lock it keeps a joiner
      # from taking the lock over (and loading a half-written lib) while git is still writing.
      [ -n "$QH_LIB_LOCK" ] && { ps -ww -o command= -p "$gp" > "$QH_LIB_LOCK/gitcmd"; echo "$gp" > "$QH_LIB_LOCK/gitpid"; } 2>/dev/null
      wait "$gp" || mrc=$?
      [ -n "$QH_LIB_LOCK" ] && rm -f "$QH_LIB_LOCK/gitpid" "$QH_LIB_LOCK/gitcmd"   # git has exited: nothing left to wait for
    fi
    if [ "$mrc" = 0 ]; then
      trap - INT TERM HUP; [ -n "$qtraps" ] && eval "$qtraps"
      [ "$gerr" = /dev/null ] || rm -f "$gerr"   # never remove /dev/null (the fallback when mktemp fails)
      echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT moved ${head:0:9} -> origin/main ${main:0:9}: ${diff} differed and no queue waiter, claim or process inside it was live (#5923; back with: git -C '$LIB_CHECKOUT' checkout --detach $head)"
      rm -f "$(_qh_marker_dir_raw)/qh-libdrift"
      return 0
    fi
    local gmsg; gmsg="$(head -c 300 "$gerr" 2>/dev/null | tr '\n' ' ')"; [ "$gerr" = /dev/null ] || rm -f "$gerr"
    # Forced back to the old commit: this discards any tracked edit made inside the checkout since the clean check above.
    # Run like the move (its own group, off the terminal, INT/TERM/HUP still ignored here), so a Ctrl-C cannot stop it
    # part way either.
    local rok=no rp
    if [ -z "${QH_TEST_RESTORE_FAIL:-}" ]; then
      set -m
      $g -c core.hooksPath=/dev/null checkout -q -f --detach "$head" </dev/null >/dev/null 2>&1 &
      rp=$!
      set +m
      [ -n "$QH_LIB_LOCK" ] && { ps -ww -o command= -p "$rp" > "$QH_LIB_LOCK/gitcmd"; echo "$rp" > "$QH_LIB_LOCK/gitpid"; } 2>/dev/null
      wait "$rp" && [ -z "$($g status --porcelain --untracked-files=no 2>/dev/null)" ] && rok=yes
      [ -n "$QH_LIB_LOCK" ] && rm -f "$QH_LIB_LOCK/gitpid" "$QH_LIB_LOCK/gitcmd"
    fi
    trap - INT TERM HUP; [ -n "$qtraps" ] && eval "$qtraps"
    if [ "$rok" = yes ]; then
      why="git checkout failed (rc $mrc${gmsg:+: $gmsg}) and the checkout was put back at ${head:0:9}"
    # The checkout back failed too (the same index.lock, say), but nothing had changed: still at the old commit, no
    # tracked file differing from it (diff exits non-zero on a difference AND on an error, so an error reads as MIXED).
    elif [ "$($g rev-parse --verify -q HEAD 2>/dev/null)" = "$head" ] && $g diff --quiet HEAD -- >/dev/null 2>&1; then
      why="git checkout failed (rc $mrc${gmsg:+: $gmsg}) and left the checkout unchanged at ${head:0:9}"
    else
      echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT: the move to origin/main ${main:0:9} FAILED PART WAY (rc $mrc${gmsg:+: $gmsg}) and could not be put back, so its files may be MIXED; repair with: git -C '$LIB_CHECKOUT' checkout -f --detach $head (#5923)"
      return 0
    fi
  fi
  QH_DRIFT_NOTE=""
  # Refused for another reason: this join does not drain. A lasting reason (a process inside the checkout, a branch,
  # local changes, origin/main lacking a function, a failed checkout) also restarts the drift clock, since no drain
  # could end in a move; a probe that failed once, or this run's own working directory, does not.
  if [ -n "$onlybusy" ]; then _qh_drift "$head" "$why"
  elif [ -z "$transient" ]; then _qh_drift "$head" "$why" restart
  elif [ -n "$QH_DRAIN_T0" ] && [ $(( $(date +%s) - QH_DRAIN_T0 )) -lt "$(_qh_drain_num "${QUEUED_HEAVY_LIB_DRAIN_MAX_S:-}" 5400)" ]; then
    QH_DRAIN=1; return 0   # already draining: one failed probe polls again, it does not make this run join
  fi
  [ -n "$QH_DRAIN" ] && return 0   # draining: _qh_drift said it, and the caller polls again
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT at ${head:0:9} DIFFERS from origin/main ${main:0:9} (${diff}); not moved ($why)${QH_DRIFT_NOTE}, so this run joins on the lib as it is (#5923)"
}
# #10865: on a busy Mac the check above found the queue busy on every join for hours after a lib merge (4h14m on 12-11),
# so the lib, and the installed copy's update (#10676), waited for a quiet moment that a steady stream of joins never
# left. _qh_drift is called, under the lib lock, when the ONLY reason not to move is that the queue is busy. It keeps
# <marker dir>/qh-libdrift, "<key> <epoch>": when a join first saw this lib (key: its HEAD's blobs of the queue files)
# differ from origin/main. Under QUEUED_HEAVY_LIB_DRAIN_S (default 1800 s) of drift the join goes on as before, the age
# added to its line. Past it the join DRAINS: it waits OUTSIDE the queue (no marker, no claim), registered in
# qh-drain.<pid> (its start time, so the scan above skips it and a reused pid is not skipped), and polls every
# QUEUED_HEAVY_LIB_DRAIN_POLL_S (default 15 s): the runs already queued finish on the lib they loaded, later joins
# drain too, and the first poll that finds the queue empty moves the lib; every drain waiter then joins on the new lib.
# A drain that lasts QUEUED_HEAVY_LIB_DRAIN_MAX_S (default 5400 s: a stuck holder, a claim that never ends) gives up:
# that waiter marks this lib state given up (qh-libdrift's third field) and joins on the old lib, the others follow at
# their next poll, and no join drains for this lib state again (it moves at a quiet moment, as before this change). A join refused for a lasting other reason as well restarts the clock (no drain could
# end in a move). Light runs drain too: a stream of side turns would otherwise keep the queue busy for good. Sets QH_DRAIN (wait and poll again) and QH_DRIFT_NOTE (the not-moved line's).
# NOT covered, so a drain can still run to its cap: joins that never drain keep the queue busy. Those are suites started
# by run-tests.sh (their own checkout's lib), kosmos-relay's pre-push queue waiter (the same lib, no wrapper), runs with
# QUEUED_HEAVY_LIB set, copies older than this one, and every run exempt below (nested, announced, no-wait, a caller that
# bounds its wait or is watched: kosmos-relay's CI steps). A marker whose pid was REUSED (not gone) blocks too. The cap
# is each waiter's own (from its first drain poll): waiters that keep being stopped before it never write the give-up. And a run waiting outside it has
# no label yet, so --where and --withdraw do not see it (stop it by its pid), nor is its caller watched until it joins
# (the #10196 watch is defined after the lib loads). Each poll takes the lib lock for the full check.
QH_DRAIN=""; QH_DRAIN_T0=""; QH_DRAIN_SAID=""; QH_DRIFT_NOTE=""; QH_DRAIN_SLEEP=""
_qh_drain_num() { case "$1" in ''|*[!0-9]*) printf '%s' "$2" ;; *) printf '%s' "$1" ;; esac; }
_qh_drift() {
  local head="$1" why="$2" g=_qh_libgit f k="" b fk="" ft="" now age bound cap df rf
  [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ -z "$QH_LIB_FALLBACK" ] || return 0   # only the default shared checkout drains
  df="$(_qh_marker_dir_raw)/qh-libdrift"; now="$(date +%s)"
  bound="$(_qh_drain_num "${QUEUED_HEAVY_LIB_DRAIN_S:-}" 1800)"; cap="$(_qh_drain_num "${QUEUED_HEAVY_LIB_DRAIN_MAX_S:-}" 5400)"
  for f in $QH_QUEUE_FILES; do b="$($g rev-parse --verify -q "$head:$f" 2>/dev/null)" || b=none; k="${k:+$k,}${b:0:12}"; done
  if [ "${3:-}" = restart ]; then   # the clock starts again, so the joins draining now join at their next poll
    [ -e "$df" ] && printf '%s %s\n' "$k" "$now" > "$df" 2>/dev/null
    return 0
  fi
  local fg="" fm="" mk=""
  # origin/main's blobs of the same files ($main: _qh_lib_check's, the caller): a give-up holds only until they change,
  # so a later queue merge gets its own drain.
  for f in $QH_QUEUE_FILES; do b="$($g rev-parse --verify -q "${main:-}:$f" 2>/dev/null)" || b=none; mk="${mk:+$mk,}${b:0:12}"; done
  read -r fk ft fg fm _ 2>/dev/null < "$df" || true   # stderr first: a missing file is the first sighting, said nowhere
  case "$ft" in ''|*[!0-9]*) fk="" ;; esac
  # A stamp from the future restarts too, and so does a give-up made against another origin/main.
  if [ "$fk" != "$k" ] || [ "$ft" -gt "$now" ] || { [ "$fg" = gaveup ] && [ "$fm" != "$mk" ]; }; then ft="$now"; fg=""; printf '%s %s\n' "$k" "$ft" > "$df" 2>/dev/null; fi
  age=$((now - ft))
  # A drain that reached its cap for this lib state is not tried again for it (a third field, "gaveup", with origin/main's
  # blobs as the fourth, so a later queue merge clears it): whatever kept the queue busy for 90 min (a stream of runs that
  # never drain, a marker of a reused pid) would otherwise bring it back every 30 min for good. The join goes on as
  # before this change, until the lib moves or origin/main's queue files change.
  if [ "$fg" = gaveup ]; then QH_DRIFT_NOTE="; it has differed for $((age / 60)) min, and a wait outside the queue for it already reached its cap, so joins no longer wait for it (#10865)"; return 0; fi
  QH_DRIFT_NOTE="; it has differed for $((age / 60)) min, and past $((bound / 60)) min joins wait outside the queue until it can move (#10865)"
  [ "$age" -ge "$bound" ] || return 0
  # A light run (one browser check, one test) is short and may take a side turn beside a long holder: it joins as
  # before, and the drain waits for it like any queued run.
  # Never a run that cannot wait for the queue to empty: one inside a turn (it holds the claim the drain waits on, or a
  # queued-heavy.sh above it does, as tools/pre-pr.sh runs), an announced run (the queue holds for it), or one asked
  # to ask once (KOSMOS_NO_WAIT) or to run beside a claim (KOSMOS_IGNORE_MACHINE_CLAIM).
  local nw="" pp="$PPID" i=0 pc
  if [ -n "${QH_INHERITED_MAIN:-}${QH_INHERITED_SIDE:-}" ]; then nw="it runs inside a turn"
  elif [ -n "${KOSMOS_ANNOUNCED_RUN:-}" ]; then nw="it is the announced run"
  elif [ -n "${KOSMOS_NO_WAIT:-}${KOSMOS_IGNORE_MACHINE_CLAIM:-}" ]; then nw="it was asked not to wait"
  # A caller that bounds its own wait (QUEUED_HEAVY_CAP_S, as kosmos-relay's CI step sets; KOSMOS_WAIT_MAX_S) or whose
  # caller is watched (#10196: on under GitHub Actions, or QUEUED_HEAVY_NEEDS_CALLER=1) has a clock the drain would
  # run ahead of, before any of it is read: a CI job would reach its own limit waiting outside the queue.
  elif [ -n "${QUEUED_HEAVY_CAP_S:-}${KOSMOS_WAIT_MAX_S:-}" ]; then nw="its caller bounds its wait"
  elif [ "${QUEUED_HEAVY_NEEDS_CALLER:-}" = 1 ] || { [ "${GITHUB_ACTIONS:-}" = true ] && [ "${QUEUED_HEAVY_NEEDS_CALLER:-}" != 0 ]; }; then nw="its caller is watched"
  elif [ -z "${QH_TEST_NO_ANCESTOR:-}" ]; then   # test seam (reset under the real home, with the others in _qh_lib_check)
    while [ "$i" -lt 40 ] && [ -n "$pp" ] && [ "$pp" -gt 1 ] 2>/dev/null; do
      # The program itself, or a shell's first word (as the scan in _qh_lib_check reads it): a caller's `zsh -c "...
      # queued-heavy.sh ..."` or a grep naming it is not one.
      # The last test: a path with a space, which splits into words; every wrapper re-execs itself with its internal
      # arguments flag (spelled in two parts here, so the #5467 control's copy, which drops that re-exec, stays free of it).
      pc="$(ps -ww -o command= -p "$pp" 2>/dev/null | awk -v nm=queued-heavy.sh -v qa="queued-heavy.sh --queued""-args " '
        function isq(w) { return w == nm || (length(w) > length(nm) && substr(w, length(w) - length(nm)) == "/" nm) }
        isq($1) || ($1 ~ /(^|\/)(ba|z|da|k)?sh$/ && isq($2)) || index($0, qa) == 1 || index($0, "/" qa) > 0 { print "y" }')"
      [ -n "$pc" ] && { nw="a queued-heavy.sh runs above it (pid $pp)"; break; }
      pp="$(ps -o ppid= -p "$pp" 2>/dev/null | tr -d ' ')"; i=$((i + 1))
    done
  fi
  if [ -n "$nw" ]; then QH_DRIFT_NOTE="; it has differed for $((age / 60)) min; this run does not wait for the lib to move ($nw) (#10865)"; return 0; fi
  if [ -n "$QH_DRAIN_T0" ] && [ $((now - QH_DRAIN_T0)) -ge "$cap" ]; then
    printf '%s %s gaveup %s\n' "$k" "$ft" "$mk" > "$df" 2>/dev/null
    QH_DRIFT_NOTE="; this run waited $(( (now - QH_DRAIN_T0) / 60 )) min outside the queue for it to empty and it never did, so no join waits for this lib state again and the waiting runs join (#10865)"
    return 0
  fi
  if [ -z "$QH_DRAIN_T0" ]; then
    # Registered only when the file holds this run's start time: an empty one (a ps that failed) would make this run
    # read as a live queued run to every other drain waiter, so it would hold them all to the cap.
    rf="$(_qh_marker_dir_raw)/qh-drain.$$"
    _qh_pid_start "$$" > "$rf" 2>/dev/null
    b="$(sed -n 1p "$rf" 2>/dev/null)"
    if [ -z "$b" ] || [ "$b" != "$(_qh_pid_start "$$")" ]; then
      rm -f "$rf"; QH_DRIFT_NOTE="$QH_DRIFT_NOTE; this run could not register to wait outside the queue, so it joins"; return 0
    fi
    QH_DRAIN_T0="$now"
    # A signal can come mid-poll, the lib lock held: it goes too (only while still this run's). Not in _qh_drain_end,
    # which also runs on the way to the lib load, under the lock.
    trap '_qh_drain_end; _qh_lib_unlock; exit 130' INT; trap '_qh_drain_end; _qh_lib_unlock; exit 143' TERM; trap '_qh_drain_end; _qh_lib_unlock; exit 129' HUP
  fi
  QH_DRAIN=1
  if [ -z "$QH_DRAIN_SAID" ] || [ $((now - QH_DRAIN_SAID)) -ge 600 ]; then
    QH_DRAIN_SAID="$now"
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') lib $LIB_CHECKOUT at ${head:0:9} has differed from origin/main for $((age / 60)) min and the queue was never quiet ($why): this run waits OUTSIDE the queue, $(( (now - QH_DRAIN_T0) / 60 )) min so far, for the runs already in it to finish; then the lib moves and it joins (#10865; at most $((cap / 60)) min; see: queued-heavy.sh --status)"
  fi
  return 0
}
# Ends a drain: the registration goes, and the signal traps it set (none are set before this point otherwise).
_qh_drain_end() {
  [ -n "$QH_DRAIN_SLEEP" ] && kill "$QH_DRAIN_SLEEP" 2>/dev/null; QH_DRAIN_SLEEP=""
  [ -n "$QH_DRAIN_T0" ] || return 0; rm -f "$(_qh_marker_dir_raw)/qh-drain.$$"; trap - INT TERM HUP; QH_DRAIN_T0=""; return 0; }
# #10676: the INSTALLED copy brings itself up to origin/main's tools/queued-heavy.sh. Nothing else ever updated it, so
# merged queue fixes reached no agent until someone reinstalled it by hand. Run under the lib lock, right after
# _qh_lib_check, only when this run IS the installed copy, the lib is the default shared checkout, the lib's queue
# files (QH_QUEUE_FILES) on disk match origin/main's, the installed path is a plain file whose content is a version
# origin/main once had, and origin/main's copy differs and parses under /bin/bash (the bash it re-executes under).
# A file beside the copy, queued-heavy.sh.hold, stops it: put an older copy back and create that file to keep it.
_qh_self_update() {
  local inst="$HOME/.cache/claude-handoffs/queued-heavy.sh" g=_qh_libgit main ib mb tmp bk mode why="" said said_t hist="" hc=""
  [ -f "$inst" ] && [ "$inst" -ef "${BASH_SOURCE[0]}" ] || return 0   # only the installed copy, run as itself
  [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ -z "$QH_LIB_FALLBACK" ] && [ -e "$LIB_CHECKOUT/.git" ] || return 0
  main="$($g rev-parse --verify -q refs/remotes/origin/main 2>/dev/null)" || return 0
  mb="$($g rev-parse --verify -q "$main:tools/queued-heavy.sh" 2>/dev/null)" || return 0   # main has no copy: nothing to take
  ib="$($g hash-object --no-filters -- "$inst" 2>/dev/null)" || return 0
  [ "$ib" = "$mb" ] && return 0   # already origin/main's: the common case, said nowhere
  said="$HOME/.cache/claude-handoffs/.queued-heavy-update-said"
  [ "$(cat "$said" 2>/dev/null)" = "$ib $mb history $main" ] && hc=1   # history refusal kept per origin/main commit
  # The queue files are this copy's list AND the new copy's (read from its blob): a newer copy may load a lib file this
  # one does not know, and it must not be installed beside a lib that lacks origin/main's version of it.
  local qf; qf="$($g cat-file blob "$mb" 2>/dev/null | sed -n 's/^QH_QUEUE_FILES="\([^"]*\)".*/\1/p' | head -1)"
  # shellcheck disable=SC2086 # the lists are split into paths on purpose
  if [ -e "$inst.hold" ]; then why="$inst.hold exists"
  elif [ -z "$qf" ]; then why="could not read origin/main's QH_QUEUE_FILES line"
  elif case "$QH_QUEUE_FILES $qf" in *[\*\?\[]*) true ;; *) false ;; esac; then why="a QH_QUEUE_FILES list holds a glob character"
  elif ! $g diff --quiet "$main" -- $QH_QUEUE_FILES $qf >/dev/null 2>&1; then
    why="its lib $LIB_CHECKOUT does not have origin/main's queue files"
  elif [ -L "$inst" ]; then why="it is a link"
  elif [ -n "$hc" ] || ! $g log --no-abbrev --raw -m --full-history --format= "$main" -- tools/queued-heavy.sh 2>/dev/null | awk '{ print $4 }' | grep -qx "$ib"; then
    hist=yes; why="its content (blob ${ib:0:9}) is no version origin/main ever had, so it was installed from elsewhere on purpose"
  fi
  if [ -z "$why" ]; then
    tmp="$inst.new.$$"; bk="$inst.bak.$$"; rm -f "$tmp" "$bk"
    if ! $g cat-file blob "$mb" > "$tmp" 2>/dev/null; then why="could not write $tmp"
    elif [ "$($g hash-object --no-filters -- "$tmp" 2>/dev/null)" != "$mb" ]; then why="the copy written was not origin/main's"
    elif ! /bin/bash -n "$tmp" 2>/dev/null; then why="origin/main's copy does not parse (bash -n)"
    else
      mode="$(perl -e 'printf "%o", (stat shift)[2] & 07777' "$inst" 2>/dev/null)"
      case "$mode" in ''|*[!0-7]*) mode="$(stat -c %a "$inst" 2>/dev/null)" ;; esac   # GNU first: BSD refuses -c
      case "$mode" in ''|*[!0-7]*) mode="$(stat -f %Lp "$inst" 2>/dev/null)" ;; esac
      # The old copy is kept as .bak through a new file and mv, because cp cannot write over a read-only .bak.
      if case "$mode" in ''|*[!0-7]*) true ;; *) false ;; esac; then why="could not read its file mode"
      elif ! chmod "$mode" "$tmp" 2>/dev/null; then why="could not set mode $mode on $tmp"
      elif ! cp -p "$inst" "$bk" 2>/dev/null; then why="could not keep the old copy as $inst.bak"
      elif [ "$($g hash-object --no-filters -- "$bk" 2>/dev/null)" != "$ib" ]; then why="it changed while being updated"
      elif ! mv -f "$bk" "$inst.bak" 2>/dev/null; then why="could not keep the old copy as $inst.bak"
      elif ! mv -f "$tmp" "$inst" 2>/dev/null; then why="mv over it failed"
      else
        rm -f "$said"
        echo "QUEUED-HEAVY $(date '+%H:%M:%S') installed copy $inst updated to origin/main ${main:0:9} (blob ${ib:0:9} -> ${mb:0:9}); the next run starts the new copy (#10676; back, and kept back, with: mv -f '$inst.bak' '$inst' && touch '$inst.hold')"
        return 0
      fi
    fi
    rm -f "$tmp" "$bk"
  fi
  # Every join tries again; only the line is limited, to once per 10 min for the same pair of versions.
  if [ "$(cat "$said" 2>/dev/null)" = "$ib $mb${hist:+ history $main}" ]; then
    said_t="$(perl -e 'print time - (stat shift)[9]' "$said" 2>/dev/null)"
    [ -n "$said_t" ] && [ "$said_t" -ge 0 ] && [ "$said_t" -lt 600 ] && return 0   # a stamp from the future is ignored
  fi
  printf '%s\n' "$ib $mb${hist:+ history $main}" > "$said" 2>/dev/null
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') installed copy $inst DIFFERS from origin/main ${main:0:9}; not updated ($why) (#10676)"
}
# Removes the lib lock only while it is still this run's (a joiner may have taken it over).
_qh_lib_unlock() { [ -n "$QH_LIB_LOCK" ] && [ "$(cat "$QH_LIB_LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$QH_LIB_LOCK"; return 0; }
mkdir -p "$(_qh_marker_dir_raw)" 2>/dev/null
if ! command -v git >/dev/null 2>&1; then
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') git is not installed, so the lib is loaded unchecked (#5923)"
elif [ ! -w "$(_qh_marker_dir_raw)" ]; then
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') the marker dir $(_qh_marker_dir_raw) is not writable, so the lib is loaded unchecked (#5923)"
else
  # #10865: a run that must drain (_qh_drift) gives the lock up, waits a poll, and takes it again to check once more.
  while :; do
  QH_DRAIN=""
  QH_LIB_LOCK="$(_qh_marker_dir_raw)/queued-heavy-lib.lock"
  _qh_i=0; _qh_empty=0; _qh_gone=""
  # As _qh_take's lock: a dead holder's lock is taken over, and so is one with no pid for 20 CONSECUTIVE reads (a new
  # holder between its mkdir and its pid write is never taken over). A holder also records its command line; a live
  # pid running another command is a reused pid, and its lock is taken over too. Past 600 reads (about 5 min) this run
  # gives up the lock and loads the lib unchecked.
  until _qh_mkdir_excl "$QH_LIB_LOCK"; do
    _qh_op="$(cat "$QH_LIB_LOCK/pid" 2>/dev/null)"
    if [ -n "$_qh_op" ]; then _qh_empty=0
      # A reused pid is a live one whose command (read, so not empty) differs from the one recorded.
      _qh_oc="$(ps -ww -o command= -p "$_qh_op" 2>/dev/null)"
      if ! kill -0 "$_qh_op" 2>/dev/null \
         || { [ -s "$QH_LIB_LOCK/cmd" ] && [ -n "$_qh_oc" ] && [ "$_qh_oc" != "$(cat "$QH_LIB_LOCK/cmd" 2>/dev/null)" ]; }; then
        # Only if it is still that holder's lock (another joiner may have just taken it over), and no git it started is
        # still checking out (a dead holder's git keeps writing in its own group).
        # Also not while the lib's index.lock exists: a running checkout holds it once git has started, which covers
        # the instant between git creating it and its pid reaching the lock. Not covered: a holder KILLed after the
        # fork and before git creates index.lock (tens of ms; the accepted wrapper-KILL residual, iteration 24). A lock
        # left by a git that was itself killed blocks until the 5-minute give-up below, as it blocks every git anyway.
        # The gitpid is removed once git exits, and a live pid running another command than the one recorded
        # (gitcmd) is a reused pid, not that git (iteration 23): so a dead holder's long-gone git cannot hold the
        # lock for good by its number landing on an unrelated process. gitcmd is written before gitpid (iteration 24),
        # so a pid is never on record without its command.
        _qh_gp="$(cat "$QH_LIB_LOCK/gitpid" 2>/dev/null)"
        _qh_gl=no
        if [ -n "$_qh_gp" ] && kill -0 "$_qh_gp" 2>/dev/null; then
          _qh_gl=yes
          _qh_gc="$(cat "$QH_LIB_LOCK/gitcmd" 2>/dev/null)"
          [ -n "$_qh_gc" ] && [ "$(ps -ww -o command= -p "$_qh_gp" 2>/dev/null)" != "$_qh_gc" ] && _qh_gl=no
        fi
        _qh_gd="$(_qh_libgit rev-parse --absolute-git-dir 2>/dev/null)"
        if [ "$_qh_gl" = no ] && { [ -z "$_qh_gd" ] || [ ! -e "$_qh_gd/index.lock" ]; }; then
          [ "$(cat "$QH_LIB_LOCK/pid" 2>/dev/null)" = "$_qh_op" ] && rm -rf "$QH_LIB_LOCK"
        fi
      fi
    else
      # Counted per lock dir (its inode): a new holder's fresh dir restarts the count, so its mkdir-to-pid gap is safe.
      _qh_ino="$(ls -di "$QH_LIB_LOCK" 2>/dev/null)"; _qh_ino="${_qh_ino%% *}"
      [ "$_qh_ino" = "${_qh_lastino:-}" ] || _qh_empty=0
      _qh_lastino="$_qh_ino"; _qh_empty=$((_qh_empty + 1))
      if [ "$_qh_empty" -ge 20 ]; then
        _qh_ino2="$(ls -di "$QH_LIB_LOCK" 2>/dev/null)"
        [ "${_qh_ino2%% *}" = "$_qh_ino" ] && [ ! -s "$QH_LIB_LOCK/pid" ] && rm -rf "$QH_LIB_LOCK"   # still that pid-less dir
        _qh_empty=0
      fi
    fi
    _qh_i=$((_qh_i + 1)); [ "$_qh_i" -ge 600 ] && { QH_LIB_LOCK=""; break; }
    [ -d "${QH_LIB_LOCK%/*}" ] || { QH_LIB_LOCK=""; _qh_gone=1; break; }   # the marker dir itself is gone: no lock can be taken, so stop at once
    sleep 0.5
  done
  if [ -n "$QH_LIB_LOCK" ]; then
    ps -ww -o command= -p "$$" > "$QH_LIB_LOCK/cmd" 2>/dev/null
    echo "$$" > "$QH_LIB_LOCK/pid"
    _qh_lib_check
    [ -n "$QH_DRAIN" ] || _qh_self_update   # #10676: after the lib check, so it sees where the lib now is (#10865: not each drain poll)
  elif [ -n "${_qh_gone:-}" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the queue marker dir went away while waiting for the lib check's lock; loading the lib unchecked (#5923)"
  else
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the lib check's lock stayed taken for 5 min (holder pid ${_qh_op:-?}); loading the lib unchecked, possibly in the middle of a move (#5923)"
  fi
  [ -n "$QH_DRAIN" ] || break
  _qh_lib_unlock; QH_LIB_LOCK=""
  _qh_poll="$(_qh_drain_num "${QUEUED_HEAVY_LIB_DRAIN_POLL_S:-}" 15)"; [ "$_qh_poll" -ge 1 ] || _qh_poll=1   # never a busy loop on the lock
  # Off this run's output (a caller reading it until EOF would wait for the sleep), and stopped with the run.
  sleep "$_qh_poll" </dev/null >/dev/null 2>&1 & QH_DRAIN_SLEEP=$!; wait "$QH_DRAIN_SLEEP" 2>/dev/null; QH_DRAIN_SLEEP=""   # in the background, so a TERM is acted on at once
  done
  _qh_drain_end
  unset _qh_i _qh_op _qh_oc _qh_empty _qh_ino _qh_ino2 _qh_lastino _qh_gp _qh_gl _qh_gc _qh_gd _qh_gone _qh_poll
fi
. "$LIB_CHECKOUT/tools/lib/cut-guard.sh" || {
  _qh_lib_unlock
  echo "QUEUED-HEAVY: could not load cut-guard.sh from $LIB_CHECKOUT (set QUEUED_HEAVY_LIB to a checkout of origin/main)" >&2
  # #5446: the main-checkout fallback was tried and that checkout has no lib either (it predates it).
  [ -n "$QH_MAIN_TRIED" ] && echo "QUEUED-HEAVY: this repo's main checkout $QH_MAIN_TRIED has none either; if it is on main, bring it up to date with: git -C '$QH_MAIN_TRIED' pull --ff-only" >&2
  # #5923: the default folder is a git checkout, so the #5446 fallback was not tried (a move there must not hand a run another lib).
  [ -z "${QUEUED_HEAVY_LIB:-}" ] && [ -z "$QH_LIB_FALLBACK" ] && [ -e "$LIB_CHECKOUT/.git" ] && echo "QUEUED-HEAVY: $LIB_CHECKOUT is a git checkout, so the fallback to this repo's own checkout is off for it (#5923); bring it up to date with: git -C '$LIB_CHECKOUT' fetch -q origin && git -C '$LIB_CHECKOUT' checkout --detach origin/main" >&2
  exit 3; }
_qh_lib_unlock   # #5923: loaded, so a move by the next joiner can no longer reach this run
# The functions called unguarded: every run's, then the side lane's (it is offered only when kosmos_light_side_clear exists).
_qh_need="$QH_NEED_BASE"
declare -F kosmos_light_side_clear >/dev/null && _qh_need="$_qh_need kosmos_light_side_take kosmos_publish_light_side_pgid kosmos_release_light_side"
for _qh_fn in $_qh_need; do
  declare -F "$_qh_fn" >/dev/null || {
    echo "QUEUED-HEAVY: cut-guard.sh in $LIB_CHECKOUT has no $_qh_fn (an old checkout? set QUEUED_HEAVY_LIB to a checkout of origin/main)" >&2
    # #5446: the main checkout nothing updates; say the one command that brings it current.
    [ -n "$QH_LIB_FALLBACK" ] && echo "QUEUED-HEAVY: that is this repo's main checkout, older than this script; if it is on main, bring it up to date with: git -C '$LIB_CHECKOUT' pull --ff-only (or set QUEUED_HEAVY_LIB)" >&2
    exit 3; }
done
# Review 12: started inside an ordinary turn that already holds the box (it inherited that turn's claim cookie). It
# used to take its "turn" at once (the claim read as its own) and then RELEASE the parent's claim at its end, so the
# box read free under the parent's still-running command. It runs now, under the parent's turn, and claims nothing.
if [ -n "$QH_INHERITED_MAIN" ]; then
  if command -v kosmos_holds_machine_claim >/dev/null && kosmos_holds_machine_claim; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') $WHAT runs now, inside the turn that already holds the box (it claims and releases nothing)"
    # Review 13: the same clean command environment an ordinary turn gives (no queue controls, no side labels).
    unset ${KOSMOS_WAIT_CONTROL_VARS:-KOSMOS_NO_WAIT} KOSMOS_SIDE_CAPABLE KOSMOS_SIDE_AWARE QH_TEST_LOSE_TAKES QH_TEST_LOST_PAUSE_S QH_TEST_PS QH_TEST_PS_NAME QH_TEST_CWD QH_TEST_MOVE_FAIL QH_TEST_RESTORE_FAIL QH_CALLER_NOTE QUEUED_HEAVY_NEEDS_CALLER QH_TEST_CALLER_BLIND QH_TEST_CALLER_START QH_TEST_GONE_BLIND QH_TEST_NO_ANCESTOR KOSMOS_WAIT_SLEEP 2>/dev/null
    exec "$@"
  fi
  unset KOSMOS_MACHINE_CLAIM_COOKIE   # a cookie whose claim is gone names nothing; this run takes its own
fi
if [ -n "$QH_INHERITED_SIDE" ] && command -v kosmos_holds_light_side >/dev/null \
   && KOSMOS_LIGHT_SIDE_COOKIE="$QH_INHERITED_SIDE" kosmos_holds_light_side; then
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') REFUSED: $WHAT was started inside a light run's side turn; run it directly there, or queue it after (#4911)"
  exit 2
fi
CLAIM_MIN="${QUEUED_HEAVY_CLAIM_MIN:-30}"
RENEW_SEC="${QUEUED_HEAVY_RENEW_SEC:-600}"
MAX_RENEWALS="${QUEUED_HEAVY_MAX_RENEWALS:-12}"
case "$CLAIM_MIN" in ''|*[!0-9]*) CLAIM_MIN=30 ;; esac
case "$RENEW_SEC" in ''|*[!0-9]*) RENEW_SEC=600 ;; esac
case "$MAX_RENEWALS" in ''|*[!0-9]*) MAX_RENEWALS=12 ;; esac
STOP_GRACE_S="${QUEUED_HEAVY_STOP_GRACE_S:-60}"   # kosmos#9118: TERM to KILL, for a main turn's command group
case "$STOP_GRACE_S" in ''|*[!0-9]*) STOP_GRACE_S=60 ;; esac
while [ "${#STOP_GRACE_S}" -gt 1 ] && [ "${STOP_GRACE_S#0}" != "$STOP_GRACE_S" ]; do STOP_GRACE_S="${STOP_GRACE_S#0}"; done   # review 3: 00060 is 60
case "$STOP_GRACE_S" in ?????*) STOP_GRACE_S=600 ;; esac   # #9118 review 2: five digits or more is past the clamp (and no overflow)
STOP_GRACE_S=$((10#$STOP_GRACE_S))   # #9118 review 1: 08 and 09 are not octal errors (an error inside the EXIT trap ended it part way)
[ "$STOP_GRACE_S" -le 600 ] || STOP_GRACE_S=600
# #9118 review 6: the renewer is stopped before the grace, so the claim must outlive it: at most one renewal period
# has passed since the last renewal, so the claim has at least CLAIM_MIN*60 - RENEW_SEC seconds left. A longer grace
# would let the claim lapse while the command is still being stopped, and another run start beside it.
_qh_glim=$(( 10#$CLAIM_MIN * 60 - 10#$RENEW_SEC )); [ "$_qh_glim" -ge 1 ] || _qh_glim=1   # review 7: 10#, so 08 stays a number
[ "$STOP_GRACE_S" -le "$_qh_glim" ] || STOP_GRACE_S=$_qh_glim
# kosmos#12042: true (and says so) while a release cut that is not this run's own is live and has shown it within one
# claim length. The cut is read only from its marker (_kosmos_marker_other_live: the pid alive, running the command the
# marker recorded, the cookie not this run's KOSMOS_RUN_COOKIE_CUT, which a run the cut started inherits). release.sh
# touches its marker at every step and renewal (_cut_marker_touch). The window is the cut's claim length
# (KOSMOS_MACHINE_CLAIM_MINUTES, as the cut claims) plus KOSMOS_CUT_FRESH_MARGIN_MIN (default 60): review 2 found that a
# window of the claim alone goes stale at the same moment as the claim, so it would not cover the very case of the card
# (a step that outruns its renewals), nor a renewal late after a sleep (the renewer counts slept slices, not wall time).
# So a step up to an hour past its renewals is covered, and a hung cut frees the queue 90 minutes after its last
# renewal (unless its marker's mtime cannot be read: _qh_mtime then answers "now", which holds, the safe side). The
# claim length read is this process's KOSMOS_MACHINE_CLAIM_MINUTES; the cut's is the same unless one of them sets it.
# A step-8 rerun (release-step8-rerun.sh) marks itself a cut and touches its marker at each of its steps, so it holds
# the queue the same way. Only the first other live cut marker is read; two live cuts need an override, as release.sh
# and the rerun each refuse a second. No process-name arm: it has no bound, and it would see a real cut from a test's
# private dir.
_qh_cut_fresh() {
  local found pid f age win cm mm
  cm="${KOSMOS_MACHINE_CLAIM_MINUTES:-30}"; case "$cm" in ''|*[!0-9]*|?????*) cm=30 ;; esac
  mm="${KOSMOS_CUT_FRESH_MARGIN_MIN:-60}"; case "$mm" in ''|*[!0-9]*|?????*) mm=60 ;; esac
  command -v _kosmos_marker_other_live >/dev/null 2>&1 || return 1
  found="$(_kosmos_marker_other_live cut keep 2>/dev/null)"   # keep: never delete a cut's marker on a 30 s poll (review 4)
  pid="${found##*pid }"; pid="${pid%%)*}"
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  f="$(_kosmos_marker_dir)/cut.$pid"
  age=$(( $(date +%s) - $(_qh_mtime "$f") )); win=$(( (10#$cm + 10#$mm) * 60 ))
  [ "$age" -le "$win" ] || return 1
  echo "QUEUED-HEAVY: a release cut is running on this Mac (pid $pid) and holds no machine claim just now; $WHAT waits for it (kosmos#12042). It holds the queue until $((10#$cm + 10#$mm)) min after its last renewal or step (${age} s ago); KOSMOS_IGNORE_MACHINE_CLAIM=1 runs anyway." >&2
  return 0
}
_qh_clear() {
  kosmos_refuse_if_machine_claimed "$WHAT" || return 1
  # kosmos#10628: nor while a cut or promote is announced (unless this run is it, by KOSMOS_ANNOUNCED_RUN).
  if command -v kosmos_refuse_if_release_announced >/dev/null 2>&1; then
    kosmos_refuse_if_release_announced "$WHAT" || return 1
  fi
  # #4911: no main turn starts beside a light run's side turn, whatever its class: a light one would make two light
  # runs, and a heavy one never passed the side turn's gate (two Playwright runs, say). A side turn ends in minutes.
  if command -v kosmos_refuse_if_light_side_live >/dev/null; then
    kosmos_refuse_if_light_side_live "$WHAT" || return 1
  fi
  kosmos_refuse_if_suite_live "$WHAT" "" || return 1
  kosmos_refuse_if_harness_live "$WHAT" "" || return 1
  # kosmos#12042: nor while a release cut runs with no live claim (its claim can lapse inside a long step, or across a
  # sleep). The claim check above covers the rest of the cut. A run started inside the cut's own environment carries its
  # cookie and is not held by it; no cut path reaches here today (run-tests.sh has its own wait), so that is defence.
  # KOSMOS_IGNORE_MACHINE_CLAIM, the claim's own override, passes this too (review 2), as its refusal says it does.
  [ -n "${KOSMOS_IGNORE_MACHINE_CLAIM:-}" ] || ! _qh_cut_fresh || return 1
  # kosmos#6756: nor beside a relay pre-push build (the queue's bound applies). A light turn is not held back: a light
  # run beside a heavy one is what a side turn already allows.
  if [ "${KOSMOS_QUEUE_CLASS:-heavy}" != light ] && command -v kosmos_refuse_if_prepush_build_live >/dev/null 2>&1; then
    kosmos_refuse_if_prepush_build_live "$WHAT" || return 1
  fi
  return 0
}
# kosmos#10196: a waiter whose CALLER has gone must not take the turn. A relay CI job on Mortals was cancelled at its
# 60 minute limit while its waiter queued behind a cut; the runner stopped the step's shell, not this process, which
# lived on under pid 1 and took the machine claim an hour later for a job that no longer existed (the next cut could
# not claim the machine). So, when asked, this run notes the process that started it (pid and start time) and leaves
# the queue, running nothing, once that process is gone.
# ON under GitHub Actions (GITHUB_ACTIONS=true: a step's shell never outlives its job on purpose), or with
# QUEUED_HEAVY_NEEDS_CALLER=1. OFF otherwise, and with QUEUED_HEAVY_NEEDS_CALLER=0: agents start waiters whose caller
# is meant to go away (a detached run, a tool call that returns), and those must keep their place.
# kosmos#10906: the RUN too, on the main lane. A relay CI run cancelled on GitHub while its command ran left this
# script, its watcher and the command's whole process tree alive under pid 1, holding the turn for 27 minutes (Liu Kang
# ended it by hand). So the main turn's watcher (below) asks the same question every 5 s while the command runs, and a
# gone caller ends the run through this script's own TERM: the EXIT trap stops the command's group (with its grace) and
# releases the claim and the label, as a TERM from anyone would. A side turn is not covered (capped at SIDE_MIN anyway).
# "Gone" is proven, never assumed: the pid answers "No such process", or it is alive with ANOTHER start time (reused).
# A read that fails says nothing, and the run waits on. A run started by pid 1 has no caller to watch.
QH_CALLER=""; QH_CALLER_START=""
case "${QUEUED_HEAVY_NEEDS_CALLER:-}" in
  1) _qh_nc=1 ;; 0) _qh_nc=0 ;;
  *) _qh_nc=0; [ "${GITHUB_ACTIONS:-}" = true ] && _qh_nc=1 ;;
esac
_qh_cn="${QH_CALLER_NOTE#*|}"   # "<parent>|<its start time>", as noted at the very top
if [ "$_qh_nc" = 1 ] && [ "${_qh_cn%%|*}" -gt 1 ] 2>/dev/null; then
  QH_CALLER="${_qh_cn%%|*}"; QH_CALLER_START="${_qh_cn#*|}"   # an empty start time: it could not be read then
  # Test seam, never set in production: the start time to hold the caller to, so a REUSED pid (alive, another start)
  # can be shown without racing for one.
  [ -n "$QH_CALLER" ] && [ -n "${QH_TEST_CALLER_START:-}" ] && QH_CALLER_START="$QH_TEST_CALLER_START"
fi
unset _qh_nc _qh_cn
# Four proofs, any one is enough. Test seam QH_TEST_GONE_BLIND, a list of proofs to skip (nsp, zombie, start, parent),
# so each can be shown alone; any other value skips nothing.
_qh_caller_gone() {
  [ -n "$QH_CALLER" ] || return 1
  local e now b=",${QH_TEST_GONE_BLIND:-},"
  # 1. The pid answers "No such process".
  e="$(LC_ALL=C kill -0 "$QH_CALLER" 2>&1)" || { case "$b$e" in *,nsp,*) ;; *"No such process"*) return 0 ;; esac; }
  # Alive, or a pid this user may not signal (reused by another user's process).
  # 2. It is a zombie (review 1, as _qgone reads one).
  case "$b" in *,zombie,*) ;; *) case "$(ps -o stat= -p "$QH_CALLER" 2>/dev/null)" in Z*) return 0 ;; esac ;; esac
  # 3. Its start time is no longer the one noted (a reused pid).
  now="$(_qh_pid_start "$QH_CALLER")"
  case "$b" in *,start,*) ;; *) [ -n "$now" ] && [ -n "$QH_CALLER_START" ] && [ "$now" != "$QH_CALLER_START" ] && return 0 ;; esac
  # 4. Review 3: this process now has ANOTHER parent, so the one noted has died (a process is handed on only then).
  #    This also catches a caller whose pid was reused before its start time could be read, or within the same second.
  now="$(ps -o ppid= -p $$ 2>/dev/null)"; now="${now//[!0-9]/}"
  case "$b" in *,parent,*) ;; *) [ -n "$now" ] && [ "$now" != "$QH_CALLER" ] && return 0 ;; esac
  return 1
}
# Leaves by a plain exit, always from the script's own shell (never a subshell), so the EXIT trap below runs: the
# label, the queue place, a claim just taken. 129: its caller hung up. Six looks:
#   - poll: on every poll of the library's wait. That wait runs its CHECK inside a command substitution, where an
#     exit would end only that subshell, but it runs its SLEEP in this shell; so the look rides the sleep (review 2:
#     the first version signalled itself from the check, which a TERM ignored by the starter would have defeated).
#   - cap, cut, side: before each sleep this script takes on its own, outside the library's wait. A capped run whose
#     wait gave up early; every pass past the cap behind a cut (review 3: the card's run, capped at 900 s behind a
#     cut, spent its last 45 minutes there); a side-lane run that lost its take.
#   - take: before the take's lock. after: once more after the wait loop (a run going BESIDE a holder never takes).
# It watches the DIRECT parent only (review 2). A CI step that starts this run through a wrapper that ends at once
# (a subshell with &, nohup sh -c) must say QUEUED_HEAVY_NEEDS_CALLER=0, or the run reads as orphaned on its first
# poll; a wrapper that outlives the step's shell (timeout) hides a dead step. The relay's deploy/ci-queued.sh execs
# this script from the step's own shell, which is the case this is built for.
# The line's write cannot end the run before the exit does (review 2: stderr may be a pipe whose reader went with the
# cancelled job; a SIGPIPE there would skip the EXIT trap).
# Test seam QH_TEST_CALLER_BLIND, a list of looks to skip (poll, cap, cut, side, take, after: the wait's sleep, the
# capped wait's own sleep, a pass behind a cut, the side lane's sleep, the take, the last look), so each can be shown
# alone; any other value skips nothing.
_qh_leave_if_orphan() {
  case ",${QH_TEST_CALLER_BLIND:-}," in *",$1,"*) return 0 ;; esac
  _qh_caller_gone || return 0
  trap '' PIPE
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') the process that started this run (pid $QH_CALLER) has gone while it waited; leaving the queue, nothing was run (kosmos#10196): $WHAT" >&2 2>/dev/null || true
  _qh_slot_release 2>/dev/null   # a beside slot this run took (review 4); the EXIT trap does not know of it
  exit 129
}
# The wait's sleep, with the look before it. The sleep it wraps is the one the wait would have used.
# The command never inherits it: KOSMOS_WAIT_SLEEP is one of the wait's settings unset before the command starts.
QH_WAIT_SLEEP_WAS="${KOSMOS_WAIT_SLEEP-}"
case "$QH_WAIT_SLEEP_WAS" in _qh_poll_sleep) QH_WAIT_SLEEP_WAS="" ;; esac   # never itself (review 5: an inherited name would recurse)
_qh_poll_sleep() { _qh_leave_if_orphan poll; "${QH_WAIT_SLEEP_WAS:-sleep}" "$@"; }
# Not exported (review 6): a child started during the wait has no such function. A library older than
# KOSMOS_WAIT_SLEEP never calls it; the orphan then keeps its place until one of the other looks runs (the take's,
# when the box frees; the cap's and the cut's for a capped run).
# A run already handed to a subreaper before it started (Linux) notes the subreaper, which lives: never judged gone.
if [ -n "$QH_CALLER" ]; then KOSMOS_WAIT_SLEEP=_qh_poll_sleep; export -n KOSMOS_WAIT_SLEEP; fi
echo "QUEUED-HEAVY $(date '+%H:%M:%S') waiting for a turn: $WHAT (class ${KOSMOS_QUEUE_CLASS:-heavy})"
# kosmos#9118 item 1: this run's label, for --withdraw. Removed on every exit: here while it waits (a TERM ends the wait
# through this trap, which also takes this run's place out of the queue), and in _qh_end once it holds the turn.
# Review 1: the trap first, then the file (a TERM between them left a stale label). The trap also releases a claim this
# run had just taken (a TERM inside _qh_take, before _qh_end's trap replaces this one); both releases free only a claim
# carrying this run's own cookie, so they are no-ops for a run that never claimed.
QH_LABEL="$(_qh_marker_dir_raw)/qh-label.$$"
trap '[ -n "$QH_LABEL" ] && rm -f "$QH_LABEL"; [ "$(cat "$(_qh_marker_dir_raw)/queued-heavy-take.lock/pid" 2>/dev/null)" = "$$" ] && rm -rf "$(_qh_marker_dir_raw)/queued-heavy-take.lock"; type kosmos_unmark_suite_waiting >/dev/null 2>&1 && kosmos_unmark_suite_waiting; type kosmos_release_machine >/dev/null 2>&1 && kosmos_release_machine; type kosmos_release_light_side >/dev/null 2>&1 && kosmos_release_light_side' EXIT
_qh_label() { [ -n "$QH_LABEL" ] && { printf '%s\n%s\n%s\n%s\n' "$WHAT" "$1" "$(_qh_pid_start $$)" "$STOP_GRACE_S" > "$QH_LABEL.tmp"; } 2>/dev/null && mv -f "$QH_LABEL.tmp" "$QH_LABEL" 2>/dev/null; }   # line 4: this run's grace (review 3)
_qh_label waiting || QH_LABEL=""
# The claim line is labelled "release ${V}" by the library; say plainly that this is not a cut.
# #4911: a light turn says so in its label, so a light run asking for a side turn never starts beside it.
if [ "${KOSMOS_QUEUE_CLASS:-}" = light ]; then export V="(not a cut) queued one-off [light]: $WHAT"; else export V="(not a cut) queued one-off: $WHAT"; fi
# #4911 (Splinter 20:40): an ordinary turn is not a release. With a lib that knows KOSMOS_CLAIM_LABEL the claim reads
# "queued run (not a cut): <what>" (kept: "(not a cut)" and "[light]" are what a side turn reads); an older lib keeps
# the V label above. NOT exported, so a command this runs (a cut) never inherits it for its own claim.
if [ "${KOSMOS_QUEUE_CLASS:-}" = light ]; then KOSMOS_CLAIM_LABEL="queued run (not a cut) [light]: $WHAT"; else KOSMOS_CLAIM_LABEL="queued run (not a cut): $WHAT"; fi
export -n KOSMOS_CLAIM_LABEL 2>/dev/null
export KOSMOS_SIDE_LABEL="$WHAT"
# #4911: a light run may take a SIDE turn beside a heavy holder (kosmos_light_side_clear in the lib says when).
# KOSMOS_SIDE_LANE=0, or a lib without the side turn, gives the old one-at-a-time queue.
SIDE_ARGS=()
# A side turn is CAPPED: its command is STOPPED after QUEUED_HEAVY_SIDE_MIN (default 10, at most 15) minutes, and its
# claim (not renewed) lasts two minutes longer, so it never lapses under a live run (review 2: a lapse let a second
# light run in beside one still running). The cap sits inside the 20-minute bound of the page layer, install harness
# and cut that wait for a side turn. A run that needs longer is not light: queue it without --light.
SIDE_MIN="${QUEUED_HEAVY_SIDE_MIN:-10}"
case "$SIDE_MIN" in ''|*[!0-9]*) SIDE_MIN=10 ;; esac
SIDE_MIN=$((10#$SIDE_MIN))   # review 4: 08 and 09 are not octal errors
[ "$SIDE_MIN" -ge 1 ] || SIDE_MIN=1
[ "$SIDE_MIN" -le 15 ] || SIDE_MIN=15
# Review 6: a command that runs tools/browser-checks.sh never takes a side turn. A heavy holder's page layer from a
# branch older than #4911 refuses on sight beside it (before the side turn could yield), turning the holder red. It
# takes an ordinary turn instead. `node docs/browser-checks/x.js` is unaffected (no older guard can see it, and the
# side turn yields to the holder's page layer).
# Round 6 (Sonnet): nor a command through tools/run-tests.sh (or `yarn test`): run-tests.sh refuses inside a side turn,
# so the same one-file run passed as a main turn and exited 2 as a side turn, by queue state alone. A command that
# reaches either through a wrapper script is not seen by this match (the plan names it).
QH_RUNS_BC=0
# Round 9: one rule over every WORD of every argument, so the same spellings are caught as separate arguments and
# inside one (sh -c 'npm t', 'yarn -s test a', 'npm run-script test', 'yarn  test', 'yarn run release 1.2.3'). After
# a package manager word, a later test / test:* / t / release / release:* word on the same command marks it; ; && ||
# and | end the command. Over-matching only sends a run to an ordinary turn, the safe side.
_qh_scan() {
  local w pm=0 words
  # Round 10: ; & | glued to a word (`yarn test; echo`, `cd /x&&yarn test`) become their own words first.
  words="$(printf '%s' "$*" | sed 's/[;&|]/ ; /g' | tr '(){}<>"$`'"'" '          ')"   # round 11: and ( ) { } < > quotes $ ` too
  set -f
  local prev=""
  for w in $words; do
    case "$prev" in */node) prev=node ;; esac
    case "$w" in
      *browser-checks.sh*|*run-tests.sh*|*test-install*|*release.sh*) QH_RUNS_BC=1 ;;   # round 19: test-install-gate-control.sh too
      yarn|*/yarn|yarnpkg|*/yarnpkg|npm|*/npm|pnpm|*/pnpm) pm=1 ;;
      bun|*/bun|deno|*/deno|npm-run-all|*/npm-run-all|run-s|*/run-s|run-p|*/run-p) pm=1 ;;   # round 16 (Opus): other script runners
      yarn@*|*/yarn@*|npm@*|pnpm@*|yarn.cmd|*/yarn.cmd|npm.cmd|*/npm.cmd|pnpm.cmd|*/pnpm.cmd|yarn.js|*/yarn.js|yarn-*.cjs|*/yarn-*.cjs) pm=1 ;;   # round 17 (Sonnet): corepack's yarn@1, Windows shims, a yarn release run by node
      --run|--run=*) [ "$prev" = node ] && pm=1 ;;                                           # and node --run <script> (round 18: --run=x)
      *npm-cli.js|*npx-cli.js|*pnpm.cjs) pm=1 ;;                                              # round 18 (Opus): npm run by node
      ';') pm=0 ;;
      test|test:*|t|tst|it|cit|sit|install-test|install-ci-test|clean-install-test|release|release:*) [ "$pm" = 1 ] && QH_RUNS_BC=1 ;;   # round 12: npm's test aliases
    esac
    prev="$w"
  done
  set +f
}
for _a in "$@"; do _qh_scan "$_a"; done
_qh_scan "$*"
[ "$QH_RUNS_BC" = 1 ] && [ "${KOSMOS_QUEUE_CLASS:-}" = light ] && echo "QUEUED-HEAVY $(date '+%H:%M:%S') $WHAT runs a page layer, a suite, an install harness or a cut, so it takes an ordinary turn, not a side turn (#4911)"
if [ "${KOSMOS_QUEUE_CLASS:-}" = light ] && [ "$QH_RUNS_BC" = 0 ] && [ "${KOSMOS_SIDE_LANE:-1}" != 0 ] && command -v kosmos_light_side_clear >/dev/null; then
  SIDE_ARGS=(--side kosmos_light_side_clear)
  export KOSMOS_SIDE_CAPABLE=1   # marker line 6: this waiter asks for side turns
fi
# #4609 (Renet, 2026-09-30): "clear" and "claimed" are ONE step, under a lock. The wait above ends by leaving the
# queue; the claim came after it. In between, the next waiter saw nobody ahead and no claim, and passed too: two
# light runs got one turn at 16:31:53 and refused each other. Now the last check and the claim happen together under
# a mkdir lock, and a run that finds the box taken goes back to waiting.
# The take lock (also held to break a dead beside slot, kosmos#9139 review 6). Returns once this script holds it.
_qh_take_lock() {   # <lock dir>
  local lock="$1" i=0 op
  mkdir -p "$(_kosmos_marker_dir)" 2>/dev/null
  until _qh_mkdir_excl "$lock"; do
    op="$(cat "$lock/pid" 2>/dev/null)"
    # A holder that died does not keep the lock; nor does one that never wrote its pid. That one is judged on
    # CONSECUTIVE empty reads only (about 10 s), so a new holder between its mkdir and its pid write is never taken
    # over on a count left by an earlier holder (Splinter's review).
    if [ -n "$op" ]; then i=0; kill -0 "$op" 2>/dev/null || rm -rf "$lock"
    else i=$((i + 1)); if [ "$i" -ge 20 ]; then rm -rf "$lock"; i=0; fi; fi
    sleep 0.5
  done
  echo "$$" > "$lock/pid"
}
_qh_take() {
  _qh_leave_if_orphan take   # kosmos#10196: before the lock, so an orphan never holds it
  local lock ; lock="$(_kosmos_marker_dir)/queued-heavy-take.lock"
  _qh_take_lock "$lock"
  local rc=1
  if [ "${KOSMOS_WAIT_LANE:-main}" = side ]; then
    # Asked again under the lock (the wait asked outside it, and a main-lane light take holds this lock too), then
    # the side claim. Only a won take drops the queue marker; a lost one leaves it, and the next wait resumes that place.
    kosmos_light_side_take "$WHAT" "$((SIDE_MIN + 2))" && rc=0
  # #5332: the main lane's wait kept this run's queue place (KOSMOS_WAIT_KEEP_MARK), so the ORDER is asked here, under
  # the lock, with every earlier waiter still marked: a later joiner can no longer pass while this run is between its
  # wait and its claim. Asked only while this run HOLDS a marker: one with none (cleared on its first pass, or a lib
  # older than #5332 that unmarked anyway) would read every live waiter as ahead and lose every take (review 1).
  elif { [ ! -e "$(_kosmos_suite_waiter_file "$$")" ] || kosmos_refuse_if_earlier_suite_waiter "$WHAT" 2>/dev/null; } \
       && _qh_clear >/dev/null 2>&1; then
    kosmos_claim_machine "$CLAIM_MIN" && rc=0
  fi
  rm -rf "$lock"
  # Test seam (#5064): QH_TEST_LOSE_TAKES=N makes the first N takes lose, so a lost take can be proven without racing.
  # Main lane only: a side take holds a side claim that kosmos_release_machine does not release (review, #5064).
  if [ "$rc" = 0 ] && [ "${KOSMOS_WAIT_LANE:-main}" != side ] && [ "${QH_TEST_LOSE_TAKES:-0}" -gt 0 ] 2>/dev/null; then
    QH_TEST_LOSE_TAKES=$((QH_TEST_LOSE_TAKES - 1)); kosmos_release_machine 2>/dev/null || true; rc=1
  fi
  # The place is given up only once the take is won (a lost one keeps it, and the next wait resumes it).
  [ "$rc" = 0 ] && [ "${KOSMOS_WAIT_LANE:-main}" != side ] && kosmos_unmark_suite_waiting
  return "$rc"
}
# #5064: this run's place in the queue is its join time (taken here, within a few seconds of the library's own).
# A MAIN-lane wait that found the box clear used to drop the run's marker before the take; if the take then lost, the
# next wait wrote a NEW marker stamped now, sending the oldest waiter to the back (Kitty's ick 5031 full, 15:28:59
# 2026-10-02: first in line, then 21 ahead, its clock restarted). Since #5332 the wait keeps the marker through the take
# (KOSMOS_WAIT_KEEP_MARK), so a lost take still holds it. The re-mark below only restores the join time for a run that
# had no marker (it cleared on its first pass, or a lib older than #5332 unmarked it): it cannot stop a later joiner
# passing in the gap before it (perturbed with the kept marker removed and the re-mark left in: the #5064 arm went red
# in one of two runs, a race, which is why the kept marker exists and why no arm can pin that variant).
# kosmos#9139: QUEUED_HEAVY_CAP_S=<seconds> caps the wait for a MAIN turn (relay CI on Mortals sets 900). When the cap
# runs out, the run first looks again for a free turn; then, while a release cut's claim holds the machine, it keeps
# waiting (a cut holds Mortals for about two hours, and a suite beside one slows the cut's own steps: Baron); otherwise
# it runs BESIDE the holder, with no claim and no renewer, says so, and notes its start and end with
# kosmos_note_beside_run, so the holder's red run-tests.sh summary names it (a red in that window reads as contention,
# not as the change: PigeonPete). Unset, empty or not a number: no cap, the queue as before. A --light run ignores
# it, even one sent to an ordinary turn, and so does KOSMOS_NO_WAIT=1 (it still refuses at once, review 2).
# LIMIT, stated (review 7): "never beside a release cut" is checked when a run goes beside, not while it runs. A beside
# run holds no claim and no marker any gate reads (only the holder's run-tests.sh summary reads its note), so once the
# ordinary holder ends, a cut, or the next main turn, can start while the beside run is still going. No worse than
# before this cap (relay CI ran outside the queue entirely); making a live slot read busy is a change of its own.
# Review 2: the cap is a DEADLINE from when the run joined, not a fresh wait each time: each wait gets what is left,
# and past it one lost take (an earlier waiter took the free turn) sends the run beside. The cut wait has NO bound of
# its own: the caller's own timeout ends it (relay CI's job limit). Across a cut the run may keep its join time or
# take a new one, whichever the wait that ends it gives; neither moves it ahead of a waiter that joined earlier.
QH_CAP_S="${QUEUED_HEAVY_CAP_S:-}"
case "$QH_CAP_S" in ''|*[!0-9]*) QH_CAP_S="" ;; esac
while [ "${#QH_CAP_S}" -gt 1 ] && [ "${QH_CAP_S#0}" != "$QH_CAP_S" ]; do QH_CAP_S="${QH_CAP_S#0}"; done   # review 6: 000900 is 900, not a day
case "$QH_CAP_S" in ??????*) QH_CAP_S=86400 ;; esac   # review 4: six digits or more is a day (no 64-bit overflow)
[ -n "$QH_CAP_S" ] && QH_CAP_S=$((10#$QH_CAP_S))
[ "${KOSMOS_QUEUE_CLASS:-heavy}" = light ] && QH_CAP_S=""
[ "${KOSMOS_NO_WAIT:-0}" = 1 ] && QH_CAP_S=""
if [ -n "$QH_CAP_S" ] && ! command -v kosmos_machine_claim_status >/dev/null 2>&1; then   # review 1: or a cut reads as free
  echo "QUEUED-HEAVY: this lib has no kosmos_machine_claim_status, so QUEUED_HEAVY_CAP_S is ignored (the queue as before)" >&2
  QH_CAP_S=""
fi
QH_CAP_END=""; QH_CAP_TRIED=0
if [ -n "$QH_CAP_S" ]; then
  QH_CAP_END=$(( $(date +%s) + QH_CAP_S ))
  export KOSMOS_WAIT_QUEUE_CEIL_S="$QH_CAP_S"
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') waits at most ${QH_CAP_S}s for an ordinary holder, then runs beside it; a release cut is waited out (QUEUED_HEAVY_CAP_S, kosmos#9139): $WHAT"
fi
# Review 1: a cut with no claim (or a lapsed one) counts too when deciding to go BESIDE: kosmos_refuse_if_cut_live sees
# the cut's own process. Since kosmos#12042 an ordinary TAKE asks too, of the cut's marker only (_qh_cut_fresh).
_qh_cut_holds() {
  case "$(kosmos_machine_claim_status 2>/dev/null)" in *"reserved for a release"*) return 0 ;; esac
  if command -v kosmos_refuse_if_cut_live >/dev/null 2>&1; then kosmos_refuse_if_cut_live "$WHAT" >/dev/null 2>&1 || return 0; fi
  return 1
}
# Review 1: a free turn found after the cap is taken IN ORDER: the wait dropped this run's place when it gave up, and
# _qh_take checks earlier waiters only for a run that holds one, so the place (its join time) is put back first.
_qh_free_now() {
  _qh_clear >/dev/null 2>&1 || return 1
  [ -e "$(_kosmos_suite_waiter_file "$$")" ] || kosmos_mark_suite_waiting "$QH_JOINED"
  return 0
}
# Review 3: a beside run goes through the SAME run code as a main turn (its own process group, the #9118 TERM
# forwarding and grace, the watcher for a killed wrapper, the bg/fg label --withdraw reads, the END line), with no take,
# no claim and no renewer. It used to run its command in the foreground here, so --withdraw or a TERM did nothing until
# the command ended, and the command's exit code was lost (the class #9118 fixed for main turns).
QH_BESIDE=""; QH_BESIDE_ID=""; QH_SLOT=""; QH_HOLD_PASSES=0
# Review 5 (round 5): ONE beside run at a time. Two capped runs both went beside one holder (reproduced: three heavy runs
# on the box). A check of the beside log cannot do it (the start is noted later), so a beside run takes a SLOT, an mkdir
# lock naming this script's pid, held to its end. A slot whose holder is gone is broken only while a second read still
# names that holder (a dead holder cannot release); one with no pid only past 300 s, judged again after that read.
_qh_slot_dir() { printf '%s/queued-heavy-beside.slot' "$(_qh_marker_dir_raw)"; }
_qh_mtime() { local m; m="$(stat -c %Y "$1" 2>/dev/null)" || m="$(stat -f %m "$1" 2>/dev/null)" || m=""; case "$m" in ''|*[!0-9]*) date +%s ;; *) printf '%s' "$m" ;; esac; }
# Review 6: the slot file is "<wrapper pid> [<command's process group>]": the group is added once the command starts,
# so a SIGKILLed wrapper's slot stays held while its command still runs (until the watcher has stopped it). Not covered,
# stated: a beside run started from a terminal (QH_FG) runs its command in the foreground and records no group.
# Review 7: each number is checked with its START TIME too (pstart, gstart, written before the number they describe), so a
# slot left by a run killed with its watcher (a CI cancel, a reboot) cannot be held for ever by an unrelated process that
# was later given the same pid or group number (reproduced: every capped run waited past its cap). A start that cannot be
# read (no file yet, or ps fails) keeps the number counted, the safe side. LIMITS, stated (review 8): a zombie wrapper
# reads live until its parent reaps it, and the gaps between reading a slot and removing it (a release, a break) are
# builtin-wide, not closed by a rename.
# Review 8: gone means kill says "No such process" and nothing else. EPERM (a waiter in a sandbox, or another user) is a
# LIVE process, as _qh_wrapper_gone and the lib's _kosmos_pid_gone read it; reading it as gone broke a live slot.
_qh_gone() {   # <pid>: 0 only when no such process exists
  local e; e="$(LC_ALL=C kill -0 -- "$1" 2>&1)" && return 1
  case "$e" in *"No such process"*) return 0 ;; *) return 1 ;; esac
}
_qh_slot_live() {   # <slot dir>: 0 while its holder (or its command) lives, or it is under 300 s old with no pid
  local h g st now
  { read -r h g < "$1/pid"; } 2>/dev/null || h=""   # review 8: a slot with no pid file yet says nothing on stderr
  case "$h" in ''|*[!0-9]*) [ $(( $(date +%s) - $(_qh_mtime "$1") )) -le 300 ]; return ;; esac
  if ! _qh_gone "$h"; then
    st="$(cat "$1/pstart" 2>/dev/null)"; now="$(_qh_pid_start "$h")"
    { [ -z "$st" ] || [ -z "$now" ] || [ "$now" = "$st" ]; } && return 0
  fi
  case "$g" in ''|*[!0-9]*) return 1 ;; esac
  # Review 8: the command counts only while its LEADER (pid g, the command itself) lives with the recorded start. A group
  # whose leader is gone is either this run's leftovers, which its watcher stops, or an unrelated group that took the
  # number after its own leader exited (reproduced: such a group held the slot for ever).
  _qh_gone "$g" && return 1
  st="$(cat "$1/gstart" 2>/dev/null)"; now="$(_qh_pid_start "$g")"
  [ -z "$st" ] || [ -z "$now" ] || [ "$now" = "$st" ]
}
_qh_slot_held() {   # 0 when a live run holds the beside slot; a dead holder's slot is broken here
  local d l; d="$(_qh_slot_dir)"; [ -d "$d" ] || return 1
  _qh_slot_live "$d" && return 0
  # Review 6: broken only UNDER THE TAKE LOCK, judged again there. Two waiters that both judged it dead used to race: one
  # broke it and took a new slot, then the other's rm removed that live one and it took the slot too (reproduced).
  l="$(_kosmos_marker_dir)/queued-heavy-take.lock"; _qh_take_lock "$l"
  if [ -d "$d" ] && ! _qh_slot_live "$d"; then rm -f "$d/pid" "$d/pstart" "$d/gstart" 2>/dev/null; rmdir "$d" 2>/dev/null || true; fi
  rm -rf "$l"
  [ -d "$d" ]   # broken (or released meanwhile): free; taken again by another run meanwhile: held
}
_qh_slot_take() {
  local d; d="$(_qh_slot_dir)"
  _qh_mkdir_excl "$d" || return 1
  { _qh_pid_start "$$" > "$d/pstart"; } 2>/dev/null || true   # review 7: before the pid it describes
  # A write that fails leaves a dir with no pid, which reads live for 300 s and then is broken (it holds beside runs
  # back for that long, the safe side); this run does not go beside on it.
  { echo "$$" > "$d/pid"; } 2>/dev/null || return 1
  QH_SLOT="$d"; return 0
}
_qh_slot_release() {   # only a slot that still names this script ($$ is this script's pid in the watcher too)
  local h=""; [ -n "${QH_SLOT:-}" ] && { read -r h _ < "$QH_SLOT/pid"; } 2>/dev/null
  if [ -n "${QH_SLOT:-}" ] && [ "$h" = "$$" ]; then
    rm -f "$QH_SLOT/pid" "$QH_SLOT/pstart" "$QH_SLOT/gstart" 2>/dev/null; rmdir "$QH_SLOT" 2>/dev/null || true
  fi
  return 0
}
_qh_go_beside() { _qh_slot_take || return 1; QH_BESIDE=1; return 0; }
# What holds a beside run back (printed), or 1 when nothing does.
_qh_beside_blocker() {
  if _qh_cut_holds; then echo "a release cut holds the machine"; return 0; fi
  # kosmos#10628 review 3: a capped run must not go beside an announced promote or cut either; it waits past its cap,
  # in its place, as it does behind a cut's claim. The announced run's own steps and the claim holder are not held.
  if command -v kosmos_refuse_if_release_announced >/dev/null 2>&1 \
    && ! kosmos_refuse_if_release_announced "this run" 2>/dev/null; then
    echo "a promote or cut is announced on this machine"; return 0
  fi
  if _qh_slot_held; then echo "another run is already beside the holder"; return 0; fi
  return 1
}
# The wait gave up. With no cap, as before: refused. With a cap: a free turn now (in order), the cut waited out, or
# beside. Review 1: the cut re-wait sleeps between passes and does not honour KOSMOS_NO_WAIT, so a wait that gives up
# at once (a cap of 0, or KOSMOS_NO_WAIT=1) cannot spin beside a cut for its two hours.
_qh_after_bound() {
  if [ -z "$QH_CAP_S" ]; then echo "QUEUED-HEAVY $(date '+%H:%M:%S') REFUSED (the queue's bound ran out): $WHAT"; exit 4; fi
  # A wait that gave up early (KOSMOS_WAIT_MAX_S below the cap): wait out what is left of the deadline. Review 7: one poll
  # first, since a wait of KOSMOS_WAIT_MAX_S=0 gives up before it sleeps (reproduced: 113 rounds in 10 s).
  if [ $(( QH_CAP_END - $(date +%s) )) -gt 0 ]; then
    _qh_ev="${KOSMOS_WAIT_EVERY_S:-30}"; case "$_qh_ev" in ''|*[!0-9]*|0) _qh_ev=30 ;; esac
    [ "$_qh_ev" -gt $(( QH_CAP_END - $(date +%s) )) ] && _qh_ev=$(( QH_CAP_END - $(date +%s) ))
    _qh_leave_if_orphan cap
    [ "$_qh_ev" -gt 0 ] && sleep "$_qh_ev"
    return 1
  fi
  export KOSMOS_WAIT_QUEUE_CEIL_S=0
  # Past the deadline: one free turn is taken in order; a lost take after that goes beside (review 2: it used to start
  # a fresh cap each time, so "at most Ns" did not hold behind a waiter that never took).
  if [ "$QH_CAP_TRIED" = 0 ] && _qh_free_now; then QH_CAP_TRIED=1; return 0; fi
  _qh_cut_or_beside "$@"
}
# Past the deadline with no turn: a cut is waited out (sleeping between passes); then a free turn, or beside.
_qh_cut_or_beside() {
  local every="${KOSMOS_WAIT_EVERY_S:-30}" waited=0 why
  case "$every" in ''|*[!0-9]*|0) every=30 ;; esac
  while why="$(_qh_beside_blocker)"; do
    _qh_leave_if_orphan cut   # kosmos#10196
    waited=1; QH_HOLD_PASSES=$((QH_HOLD_PASSES + 1))
    # Review 3: said on the first pass and every tenth, not on every pass of a two-hour cut. Review 5: the count is kept
    # across calls (a local restarted at 1 on every return here, so every pass printed "pass 1").
    [ $(( (QH_HOLD_PASSES - 1) % 10 )) = 0 ] && echo "QUEUED-HEAVY $(date '+%H:%M:%S') the cap (${QH_CAP_S}s) ran out while $why; waiting past the cap (pass $QH_HOLD_PASSES, kosmos#9139): $WHAT"
    # Review 5: every pass after the first SLEEPS first. A free turn taken below can be lost to an earlier waiter, and
    # that came straight back here with no sleep anywhere in the cycle (reproduced: 22 loops in 12 s beside a cut).
    [ "$QH_HOLD_PASSES" -gt 1 ] && sleep "$every"
    # Review 4: no kosmos_wait_until_clear here. With a ceiling of 0 it gave up at once and dropped this run's place
    # every pass, so a run that joined DURING the cut took the turn when it ended and this one went beside it; and each
    # pass printed the lib's refusal. The place (its join time) is kept instead, and a free turn is tried quietly, in
    # order (_qh_take checks earlier waiters against the kept place).
    [ -e "$(_kosmos_suite_waiter_file "$$")" ] || kosmos_mark_suite_waiting "$QH_JOINED"
    _qh_free_now && return 0
  done
  # Review 1: the cut may have ended between the last check and the loop's test. Review 2: only after a cut was waited
  # out; a free box with no cut here is the one this run just lost a take on, and taking it again would only lose again.
  [ "$waited" = 1 ] && _qh_free_now && return 0
  _qh_go_beside && return 0
  # Review 6: a slot that cannot be made (an unwritable marker dir, a full disk) and is not held sends this back with
  # no sleep anywhere in the cycle; one poll here, as a lost slot race costs the same.
  _qh_leave_if_orphan cut   # kosmos#10196, review 7: this cycle sleeps here and nowhere in the library
  sleep "$every"; return 1
}
QH_JOINED="$(date +%s)"
export KOSMOS_WAIT_KEEP_MARK=1   # #5332, see _qh_take. Read only by a main-lane wait (a side wait returns first; the renewer never waits).
# kosmos#9139 review 2: `&&`, so a capped wait that _qh_after_bound sends round again does not take. Without a cap the
# two forms are the same (_qh_after_bound exits 4 there, or returns 0).
until { { kosmos_wait_until_clear "$WHAT" --suite-queue ${SIDE_ARGS[@]+"${SIDE_ARGS[@]}"} _qh_clear || _qh_after_bound "$@"; } && { [ -n "$QH_BESIDE" ] || _qh_take; }; }; do
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') did not get the turn (another run took it, or is ahead in the queue); waiting again: $WHAT"
  # kosmos#9139 review 2: with a cap, the next wait gets only what is left of it. Review 3: no pause here (it cost the
  # run its place for one poll and overshot the deadline); the wait polls on its own, and past the deadline
  # QH_CAP_TRIED, not a pause, is what stops a second take of the same free box.
  if [ -n "$QH_CAP_S" ] && [ "${KOSMOS_WAIT_LANE:-main}" != side ]; then
    _qh_left=$(( QH_CAP_END - $(date +%s) )); [ "$_qh_left" -gt 0 ] || _qh_left=0
    export KOSMOS_WAIT_QUEUE_CEIL_S="$_qh_left"
    # Past the deadline the next wait has a ceiling of 0, so it gives up at once and _qh_after_bound decides (a cut
    # waited out, or beside). That holds when only the TAKE lost (an earlier waiter on a free box) too: the wait sees
    # the waiter ahead and gives up. Review 2's 169-take spin was _qh_cut_or_beside retaking that same free box; review
    # 5's was the same cycle beside a claimless cut, closed by the sleep at the top of each later pass there.
  fi
  # Only when the place is gone (review 3): a lost take that kept its marker needs no re-mark.
  if [ "${KOSMOS_WAIT_LANE:-main}" != side ] && [ ! -e "$(_kosmos_suite_waiter_file "$$")" ]; then
    kosmos_mark_suite_waiting "$QH_JOINED"
    # Said as an attempt: an unwritable marker dir keeps no place (review 1). A lib without the marker functions is
    # refused at load (_qh_need), so it never gets here.
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') re-marked its place in the queue (joined $(date -r "$QH_JOINED" '+%H:%M:%S')) (#5064): $WHAT"
  fi
  # Test seam (#5332): QH_TEST_LOST_PAUSE_S pauses each main-lane lost take here, after any re-mark, so a later joiner's
  # polls land while the loser holds only the place it kept (none, in the test's copy that removes both ways).
  if [ "${KOSMOS_WAIT_LANE:-main}" != side ] && [ "${QH_TEST_LOST_PAUSE_S:-0}" -gt 0 ] 2>/dev/null; then sleep "$QH_TEST_LOST_PAUSE_S"; fi
  # A side wait returns before any sleep, so a take that keeps losing (say, a marker dir it cannot write) would spin.
  # Side lane only: a main-lane loser keeps its place (its marker, or the re-mark above), and a pause there only lets
  # a later joiner past it.
  if [ "${KOSMOS_WAIT_LANE:-main}" = side ]; then _qh_leave_if_orphan side; sleep "${KOSMOS_WAIT_EVERY_S:-30}"; fi
done
_qh_leave_if_orphan after   # kosmos#10196: the last look before the command starts (a run going BESIDE a holder never took)
if [ -n "$QH_BESIDE" ]; then   # kosmos#9139: no claim was taken; leave the queue, say so, note the start
  kosmos_unmark_suite_waiting
  unset QUEUED_HEAVY_CAP_S   # a queued-heavy inside a beside run has no claim to inherit, and would wait the cap again
fi
RENEWER=""
QH_STOPPED=""
QH_DESC=""
CMD=""
CAPPER=""
LANE="${KOSMOS_WAIT_LANE:-main}"
# Round 16 (Opus): a side command's descendant that leaves its process group (Playwright starts each browser detached,
# in its own session) outlives the group kill and would run on after the release. The capper notes, every poll, each
# descendant that leads its own group ("pid command" in QH_DESC); the stop and _qh_end kill those groups, but only a
# pid whose command is still the one noted (a recycled pid is not ours). One started and orphaned between two polls is
# not seen (the limit, stated).
# #4977 review 3: the wrapper is GONE (ESRCH), not merely unsignalable (EPERM in a sandbox): only then may its capper
# remove the temp files (removing the stop file under a live wrapper would read a stop as a pass).
# Review 4: a killed wrapper its parent has not reaped yet is a zombie, and macOS `kill -0` succeeds on one, so a
# zombie (ps state Z) is gone too.
_qh_wrapper_gone() {
  local e; e="$(LC_ALL=C kill -0 "$1" 2>&1)" || { case "$e" in *"No such process"*) return 0 ;; *) return 1 ;; esac; }   # C: the words, as cut-guard.sh's _kosmos_pid_gone
  case "$(ps -o stat= -p "$1" 2>/dev/null)" in Z*) return 0 ;; *) return 1 ;; esac
}
_qh_note_desc() {
  [ -n "${QH_DESC:-}" ] || return 0
  local q kids all="" p c g
  q="$1"
  while [ -n "$q" ]; do
    kids=""
    for p in $q; do kids="$kids $(pgrep -P "$p" 2>/dev/null | tr '\n' ' ')"; done
    all="$all $kids"; q="$(printf '%s' "$kids" | tr -s ' ')"; q="${q# }"; q="${q% }"
  done
  for p in $all; do
    g="$(ps -o pgid= -p "$p" 2>/dev/null | tr -d ' ')"
    [ "$g" = "$p" ] || continue
    c="$(ps -ww -o command= -p "$p" 2>/dev/null)"; [ -n "$c" ] || continue
    grep -qxF "$p $c" "$QH_DESC" 2>/dev/null || printf '%s %s\n' "$p" "$c" >> "$QH_DESC"
  done
}
_qh_kill_desc() {
  [ -n "${QH_DESC:-}" ] && [ -f "$QH_DESC" ] || return 0
  local p c
  while IFS=' ' read -r p c; do
    case "$p" in ''|*[!0-9]*) continue ;; esac
    [ "$(ps -ww -o command= -p "$p" 2>/dev/null)" = "$c" ] || continue
    kill -KILL -- "-$p" 2>/dev/null
  done < "$QH_DESC"
}
# #5331: stop the capper and reap it WITHOUT ever blocking. Once the group kill missed it (one fitting explanation: it was
# not a group leader) and the unbounded `wait` after it held a side turn's claim, and the canary that ran it, for
# 1 h 43 min. A KILL to its own pid lands even on a stopped process, and it is waited on only once it has died (a zombie
# or gone), so a capper that somehow lives is left behind rather than blocking the release. Its own pid and its children
# are signalled only while it is still this script's child (a parent-pid match, not a command-line check): one that
# exited and was reaped may have its pid reused by someone else's process. The capper first, then the children seen
# before it died, so it cannot fork a new sleep in between.
_qh_child() { [ "$(ps -o ppid= -p "$1" 2>/dev/null | tr -d ' ')" = "$$" ]; }
_qh_stop_capper() {
  [ -n "$CAPPER" ] || return 0
  kill -KILL -- "-$CAPPER" 2>/dev/null
  if _qh_child "$CAPPER"; then
    local kids; kids="$(pgrep -P "$CAPPER" 2>/dev/null | tr '\n' ' ')"
    kill -KILL "$CAPPER" 2>/dev/null
    [ -n "${kids// /}" ] && kill -KILL $kids 2>/dev/null
  fi
  local i=0
  while [ "$i" -lt 40 ]; do
    _qh_child "$CAPPER" || { CAPPER=""; return 0; }   # gone and reaped already
    case "$(ps -o stat= -p "$CAPPER" 2>/dev/null)" in ''|Z*) wait "$CAPPER" 2>/dev/null; CAPPER=""; return 0 ;; esac
    sleep 0.25; i=$((i + 1))
  done
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') the turn's capper or watcher (pid $CAPPER) did not stop; left behind so the claim is released"
  CAPPER=""
}
_qh_end() {
  # Review 4: a second signal during cleanup must not abandon it (the command would run on unclaimed); round 9: nor a
  # reader that has gone (SIGPIPE at an echo below); #9118 review 5: ALRM, USR1, USR2 too (each is fatal through here).
  trap '' TERM INT HUP PIPE ALRM USR1 USR2
  [ -n "${QH_STOPPED:-}" ] && rm -f "$QH_STOPPED"
  # Stop the renewer and WAIT for it before releasing, so a renewal in flight cannot re-create the claim after
  # the release.
  if [ -n "$RENEWER" ]; then kill "$RENEWER" 2>/dev/null; wait "$RENEWER" 2>/dev/null; fi
  # A side command runs in its own process group, so a signal to this script does not reach it: stop whatever is
  # left of that group BEFORE the release (round 3), or it runs on uncapped and unclaimed. This also ends grandchildren
  # that outlived the command (one that ignored the cap's TERM) and stayed in its group; one that left the group (its
  # own session, as Playwright starts a browser) is ended by _qh_kill_desc, if the capper saw it.
  # kosmos#9118: a MAIN command runs in its own group too now, so the same stop applies to it, with a longer grace
  # (QUEUED_HEAVY_STOP_GRACE_S, default 60 s): run-tests.sh does its own cleanup on a TERM (its EXIT trap stops its
  # shards and runs the leak guard, which can take tens of seconds), and a KILL before that ends would strand the
  # shards that cleanup stops, which are in process groups of their own.
  # #9118 review 1: for a main turn, only when this script ends BEFORE its command did (QH_DONE unset). A command that
  # ended on its own keeps what it left in its group running, as a main turn always has. Review 3: keyed on that, not
  # on which signal arrived: an ALRM (a perl alarm deadline), USR1 or USR2 also ends bash (QUIT does not: non-interactive bash ignores it) through this trap, and keyed on
  # TERM/INT/HUP alone it released the claim, left the command running and then stopped the watcher that would have.
  # kosmos#10906: the watcher writes QH_ORPHAN before it TERMs this script for a gone caller; said once, here, whether or
  # not the command's group is still there to stop (review 1).
  [ -n "${QH_ORPHAN:-}" ] && [ -s "$QH_ORPHAN" ] && echo "QUEUED-HEAVY $(date '+%H:%M:%S') the process that started this run (pid $QH_CALLER) has gone while its command ran; stopping it and releasing the turn (kosmos#10906): $WHAT"
  if [ -n "$CMD" ] && { [ "$LANE" = side ] || [ -z "$QH_DONE" ]; } && kill -0 -- "-$CMD" 2>/dev/null; then
    _g=20; [ "$LANE" = side ] || _g=$(( STOP_GRACE_S * 2 ))
    [ "$LANE" = side ] || echo "QUEUED-HEAVY $(date '+%H:%M:%S') STOPPING: $WHAT (this script is ending before its command did); TERM to its process group, KILL after ${STOP_GRACE_S}s"
    kill -TERM -- "-$CMD" 2>/dev/null
    # Review 7: a clock deadline, not a count of 0.5 s turns (under load each turn runs long, past the grace promised).
    _end=$(( $(date +%s) + _g / 2 )); while kill -0 -- "-$CMD" 2>/dev/null && [ "$(date +%s)" -lt "$_end" ]; do sleep 0.5; done
    kill -KILL -- "-$CMD" 2>/dev/null
  fi
  [ "$LANE" = side ] && _qh_kill_desc   # round 16 (Opus): what left the group (Playwright's detached browsers), before the release
  # Round 18 (Opus): the capper LAST, so a KILL of this script during the grace above still leaves the capper to see it
  # gone and finish the stop (it watches this pid). Round 10: KILL, not TERM: the capper holds nothing to clean up (the
  # command group is stopped above), and a TERM into its trap-reset subshell made bash 3.2 warn on most side turns.
  _qh_stop_capper
  # Review 4: the stop file too, once the capper is gone (a yield in the window before could write it again).
  rm -f ${QH_STOPPED:+"$QH_STOPPED"} ${QH_DESC:+"$QH_DESC"} ${QH_ORPHAN:+"$QH_ORPHAN"}
  if [ "$LANE" = side ]; then kosmos_release_light_side; else kosmos_release_machine; fi   # a beside run holds no cookie: frees nothing
  [ -n "${QH_LABEL:-}" ] && rm -f "$QH_LABEL"   # #9118 item 1: the label goes with the claim
  if [ -n "${QH_BESIDE_ID:-}" ]; then   # kosmos#9139: after the command group is stopped, so the end is the real end
    command -v kosmos_note_beside_run >/dev/null 2>&1 && kosmos_note_beside_run end "$QH_BESIDE_ID"
    _qh_slot_release
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') ran beside the queue; no claim to release"
  else
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') claim released"
  fi
}
trap _qh_end EXIT
# A signal exits through the EXIT trap, so a killed script still stops its command (in its own process group, out of
# the signal's reach) and releases its claim. kosmos#9118: a main turn too, now that its command also runs in the
# background with a `wait` the trap interrupts (review 3 kept main turns out while the command ran in the foreground,
# where bash runs a trap only after the command ends). Before, a TERM to a main turn's wrapper ended bash and left the
# command running unclaimed: on 11-25 two killed validations left their run-tests.sh suites running for about 70
# minutes (52 processes). A SIGKILL of this script (or a KILL to its caller's process group), which no trap sees, is
# covered by the main turn's watcher below, within about 5 s. Review 7: the cost is that the claim reads free
# meanwhile (its holder is dead) while the watcher stops the command through its grace, so another run can start
# beside that cleanup. Before #9118 a KILL to the caller's group ended the command at once; now it gets its TERM
# cleanup instead, which for run-tests.sh is what stops its shards.
# #9118 review 1: NOT when this script has a terminal on stdin, stdout or stderr (a person running it by hand). There
# the command stays in the foreground as before: a background command that reads or sets the terminal (sudo, ssh, a
# pager) is stopped by the system and `wait` never returns, and Ctrl-C and Ctrl-Z already reach a foreground command.
# #9118 review 2: a controlling terminal counts too (stdio redirected from a terminal, as `cmd </dev/null >log 2>&1`):
# a background command that opens /dev/tty (an ssh or git prompt, sudo) is stopped the same way. An agent's shell has
# none, so it takes the background path.
QH_FG=""; QH_PEND=""; QH_DONE=""
# Review 3: the /dev/tty probe in a SUBSHELL: in posix mode (POSIXLY_CORRECT) a failed redirection on `:` ends the shell.
[ "$LANE" != side ] && { [ -t 0 ] || [ -t 1 ] || [ -t 2 ] || ( : </dev/tty ) 2>/dev/null; } && QH_FG=1
if [ -n "$QH_FG" ]; then _qh_label fg; else _qh_label bg; fi   # #9118 item 1: --withdraw refuses a foreground holder
# #9118 A2 review 2: in the foreground a TERM or HUP must not end this script while the command runs (bash with no trap
# dies at once and releases the claim; the command runs on unclaimed). With a trap, bash runs it only after the
# foreground command ends, so the claim is held for as long as the command runs. Covers a --withdraw that read
# "waiting" just before this run took its turn, and any other TERM. Ctrl-C (INT) reaches the command itself.
# Review 3: the trap only RECORDS it (an `exit` there replaced the command's own rc with 143 and skipped the END line):
# the command runs to its end, its rc is kept, and the end says a signal came. A group-wide HUP or TERM (a terminal
# hanging up) also ends the renewer, which shares this group in the foreground: the claim then lapses CLAIM_MIN later.
QH_FGSIG=""
# Review 5: ALRM, USR1 and USR2 too: untrapped they also end bash at once (a perl alarm wrapper on a terminal).
[ -n "$QH_FG" ] && { trap 'QH_FGSIG=TERM' TERM; trap 'QH_FGSIG=HUP' HUP; trap 'QH_FGSIG=ALRM' ALRM; trap 'QH_FGSIG=USR1' USR1; trap 'QH_FGSIG=USR2' USR2; }
[ -n "$QH_FG" ] || { trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP; }
if [ "$LANE" = side ]; then
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') SIDE TURN: running $WHAT beside the heavy holder (#4911; stopped if it runs past ${SIDE_MIN} min)"
elif [ -n "$QH_BESIDE" ]; then
  # Review 4: the start is noted here, after `trap _qh_end EXIT`, so every exit from now on writes the end too.
  QH_BESIDE_ID="queued-heavy-$$-$(date +%s)"
  command -v kosmos_note_beside_run >/dev/null 2>&1 && kosmos_note_beside_run start "$QH_BESIDE_ID" "$WHAT" \
    || echo "QUEUED-HEAVY: this lib has no kosmos_note_beside_run, so the holder's summary will not name this run" >&2
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') RUNNING BESIDE the queue: the cap (${QH_CAP_S}s) ran out and no release cut holds the machine, so this shares the box with whatever holds it; no claim is taken (kosmos#9139): $WHAT"
else
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') TURN: running $WHAT (machine claimed, renewed every ${RENEW_SEC}s while it runs)"
fi
# kosmos#9246: the run's name as text the board accepts in a label (engine/heavyjobs.js normalizeLabel): what it
# refuses (the C1 controls, U+061C, U+200B/E/F, U+2028/9, the direction marks U+202A-E and U+2066-9, the BOM) and the
# spaces it trims or collapses (NBSP, U+1680, U+2000-200A, U+202F, U+205F, U+3000) become plain spaces, so the empty
# and leading - checks below see them and the likeliest refusal no longer hides behind "asked the board". Matched as
# UTF-8 bytes, so a C locale (a tmux run-shell or launchd job) does it too and bash 3.2 needs no \u; each is a whole
# sequence from its lead byte, and a UTF-8 lead byte never appears inside another character, so no valid letter is
# cut. Then the ASCII controls. tools/test-queued-heavy-4977.sh checks every such character against normalizeLabel
# itself. (An emoji that takes a name past 80 UTF-16 units can still be refused.)
_qh_board_text() {
  local t="$1" q
  for q in \
    $'\xc2\x80' $'\xc2\x81' $'\xc2\x82' $'\xc2\x83' $'\xc2\x84' $'\xc2\x85' $'\xc2\x86' $'\xc2\x87' $'\xc2\x88' \
    $'\xc2\x89' $'\xc2\x8a' $'\xc2\x8b' $'\xc2\x8c' $'\xc2\x8d' $'\xc2\x8e' $'\xc2\x8f' $'\xc2\x90' $'\xc2\x91' \
    $'\xc2\x92' $'\xc2\x93' $'\xc2\x94' $'\xc2\x95' $'\xc2\x96' $'\xc2\x97' $'\xc2\x98' $'\xc2\x99' $'\xc2\x9a' \
    $'\xc2\x9b' $'\xc2\x9c' $'\xc2\x9d' $'\xc2\x9e' $'\xc2\x9f' $'\xd8\x9c' $'\xe2\x80\x8b' $'\xe2\x80\x8e' \
    $'\xe2\x80\x8f' $'\xe2\x80\xa8' $'\xe2\x80\xa9' $'\xe2\x80\xaa' $'\xe2\x80\xab' $'\xe2\x80\xac' $'\xe2\x80\xad' \
    $'\xe2\x80\xae' $'\xe2\x81\xa6' $'\xe2\x81\xa7' $'\xe2\x81\xa8' $'\xe2\x81\xa9' $'\xef\xbb\xbf' $'\xc2\xa0' \
    $'\xe1\x9a\x80' $'\xe2\x80\x80' $'\xe2\x80\x81' $'\xe2\x80\x82' $'\xe2\x80\x83' $'\xe2\x80\x84' $'\xe2\x80\x85' \
    $'\xe2\x80\x86' $'\xe2\x80\x87' $'\xe2\x80\x88' $'\xe2\x80\x89' $'\xe2\x80\x8a' $'\xe2\x80\xaf' $'\xe2\x81\x9f' \
    $'\xe3\x80\x80'; do
    t="${t//"$q"/ }"
  done
  printf '%s' "${t//[[:cntrl:]]/ }"
}
# kosmos#9217: say on the board that a heavy job runs on this computer (`kosmos heavy start`), tied to this script's own
# process, so the board's line clears itself when this script's process is gone (no end call in _qh_end): a zombie
# wrapper counts as alive until reaped, and a call that lands after the script exited is refused unless the number was
# already reused (then the 12 h ceiling bounds it). A heavy run only: a --light run is not announced, whichever lane it
# gets, unless it was made an ordinary turn because it runs a suite, a page layer, an install harness or a cut
# (QH_RUNS_BC). Best-effort and detached: the run starts at once and never waits on the board (a busy one is given 2 s,
# KOSMOS_BUSY_WAIT), and the call's own output and exit status are discarded. One line says whether the board was asked,
# so a run whose PATH has no kosmos (a tmux run-shell or launchd job) shows it; it cannot tell a refusal from success
# (nor a kosmos too old to have the verb), since nothing waits to hear.
# On or off: QUEUED_HEAVY_ANNOUNCE=1 turns it on and any other value off. Unset (or empty), it is on only when the run markers are the real ones
# (KOSMOS_RUN_MARKER_DIR unset, or set to the real folder): every test points them at a private folder, so a test's queued-heavy never writes to a
# real board, run by tools/run-tests.sh or on its own. The label is the run's own name, cut to 80 characters (bash's
# count: a name with non-ASCII letters can be cut mid-letter under a C locale, or refused when it holds an emoji).
# kosmos#9978: a main turn holding its own claim is labelled by cut-guard's _kosmos_claim_board instead: the name
# cut to fit beside " (held at least until HH:MM TZ)", 80 in all (about 48 characters of name).
# kosmos#9246: a caller that names the real folder itself (a launchd job, a pinning wrapper) is on the real markers
# too, so it announces: the folder is compared with the real one as physical paths (so a trailing slash, `..` or a
# symlink does not matter); this script made the folder near its start (mkdir -p "$(_qh_marker_dir_raw)"), so it
# normally exists; where that failed (it says so, except when it has no git), only the exact spelling or unset announces.
# Any other folder is a private one, and stays quiet as before. "Real" is $HOME's folder, as queued-heavy itself uses:
# a sandbox HOME that names its own folder explicitly counts as real too (as unset markers under a sandbox HOME
# already did), so a test still sets QUEUED_HEAVY_ANNOUNCE=0, as run-tests.sh and test-queued-heavy-4977.sh do.
_qh_real_markers() {
  local m="${KOSMOS_RUN_MARKER_DIR:-}" real="${HOME:-/tmp}/.cache/kosmos-run-markers" pm pr
  [ -z "$m" ] && return 0
  [ "$m" = "$real" ] && return 0
  pm=$(CDPATH= cd -P -- "$m" 2>/dev/null && pwd -P) || return 1
  pr=$(CDPATH= cd -P -- "$real" 2>/dev/null && pwd -P) || return 1
  [ -n "$pm" ] && [ "$pm" = "$pr" ]
}
qh_announce="${QUEUED_HEAVY_ANNOUNCE:-}"
[ -n "$qh_announce" ] || { _qh_real_markers && qh_announce=1 || qh_announce=0; }
[ "$qh_announce" = 1 ] || qh_announce=0
# LANE != side is defensive: a side turn is a --light run with QH_RUNS_BC=0, which the class test already leaves out.
if [ "$LANE" != side ] && { [ "${KOSMOS_QUEUE_CLASS:-heavy}" != light ] || [ "$QH_RUNS_BC" = 1 ]; } \
  && [ "$qh_announce" = 1 ]; then
  # The label goes into the argv of the detached call (and its node child), where #5467 took the run's name OUT of argv:
  # a check that matches a script path in argv (heavy-gate.sh's script_of, a cut wrapper's pgrep) must never read a
  # name like "cut tools/release.sh" as a live run. So no word of it can be a script path: / and .sh are broken up, and
  # so are the hyphenated script names an unanchored pgrep -f might look for (run-tests, browser-checks, test-install).
  # A plain word such as "release" is left as it is: breaking it would garble ordinary names.
  qh_label="$(_qh_board_text "$WHAT")"
  qh_label="${qh_label//\// }"; qh_label="${qh_label//.sh/ sh}"; qh_label="${qh_label//run-tests/run tests}"
  qh_label="${qh_label//browser-checks/browser checks}"; qh_label="${qh_label//test-install/test install}"
  qh_label="${qh_label:0:80}"
  qh_lead="${qh_label#"${qh_label%%[![:space:]]*}"}"
  if [ -z "$qh_lead" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the board was not told about this run: its name leaves no usable label"
  elif [ "${qh_lead#-}" != "$qh_lead" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the board was not told about this run: a name starting with - cannot be a label"
  elif [ -z "${KOSMOS_AGENT_TOKEN:-}" ] && [ -z "${TMUX_PANE:-}" ]; then
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the board was not told about this run: nothing here names the agent (no agent token or tmux pane)"
  elif command -v kosmos >/dev/null 2>&1; then
    # kosmos#9978: with a lib that has it, the label says until when the machine is held at least (the claim's expiry),
    # and every renewal of the claim (the renewer below, a subshell, sees this unexported variable) says it again with
    # the new time. A beside run holds no claim of this run's, so it is shown as before, with no time.
    qh_exp=""
    if type _kosmos_claim_board >/dev/null 2>&1; then
      qh_cur="$(_kosmos_machine_claim_active 2>/dev/null || true)"
      [ -n "$qh_cur" ] && [ "$(printf '%s' "$qh_cur" | awk '{print $1}')" = "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ] \
        && qh_exp="$(printf '%s' "$qh_cur" | awk '{print $3}')"
    fi
    if [ -n "$qh_exp" ]; then
      KOSMOS_CLAIM_BOARD_LABEL="$qh_label"; export -n KOSMOS_CLAIM_BOARD_LABEL 2>/dev/null
      _kosmos_claim_board "$$" "$qh_exp"
    else
      ( KOSMOS_BUSY_WAIT=2 kosmos heavy start "$qh_label" --pid "$$" </dev/null >/dev/null 2>&1 & )
    fi
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') asked the board to show this run as a heavy job (kosmos heavy start, kosmos#9217; best-effort: it can still refuse, and nothing here waits to hear)"
  else
    echo "QUEUED-HEAVY $(date '+%H:%M:%S') the board was not told about this run: no kosmos command on this PATH"
  fi
fi
if [ "$LANE" != side ] && [ -z "$QH_BESIDE" ]; then
(
  # The renewer (a main turn only: a side turn is capped, above). $$ here is still the main script's pid, so the claim keeps naming the main script as its holder.
  trap - EXIT
  sp=""
  trap '[ -n "$sp" ] && kill "$sp" 2>/dev/null; exit 0' TERM INT HUP   # #9118 review 1: HUP too (it inherited "exit 129" and left its sleep)
  n=0
  while [ "$n" -lt "$MAX_RENEWALS" ]; do
    sleep "$RENEW_SEC" & sp=$!
    wait "$sp"; sp=""
    _qh_wrapper_gone "$$" && exit 0   # #4977 review 5: a zombie wrapper too (kill -0 succeeds on one), or it renews for hours
    # Round 11: a renewal keeps the label the claim carries (a cut run through this turn relabels it "release <v>").
    KOSMOS_CLAIM_KEEP_LABEL=1 kosmos_claim_machine "$CLAIM_MIN"
    n=$((n + 1))
  done
  echo "QUEUED-HEAVY $(date '+%H:%M:%S') STOPPED RENEWING after $n renewals (the claim lapses in ${CLAIM_MIN} min; the command is still running): $WHAT"
  # kosmos#9978 (review 1): the board's last "held at least until" would outlive the claim, so say it once more with
  # no time: the run is still shown (it still runs), but nothing says the machine is held. Review 4: not while a claim
  # under this run's cookie is still live (the machine IS held, as the label says): the claim this renewal wrote, or one
  # the command keeps renewing under the same cookie (review 5: a cut run through this turn renews it at every step,
  # past this renewer's cap). So it looks again every 30 s at most, and also for the wrapper (gone, nothing is said).
  # Normally the last timed call went out a claim length earlier; when the claim is gone sooner (released, or another
  # cookie took the box just after the last renewal), a 3 s pause first lets that detached call land before this one
  # (review 6: it takes about 2 s, KOSMOS_BUSY_WAIT plus node starting).
  # Review 7: and while it waits, a claim the command has pushed further on is said again with its new time, so the board
  # stays current past this renewer's cap (the command's own renewals tell the board nothing: it has no words).
  if [ -n "${_KOSMOS_CLAIM_BOARD_WORDS:-}" ] && command -v kosmos >/dev/null 2>&1; then
    _qh_said=""
    while :; do
      _qh_cl="$(_kosmos_machine_claim_active 2>/dev/null || true)"
      [ -n "$_qh_cl" ] && [ "$(printf '%s' "$_qh_cl" | awk '{print $1}')" = "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ] || break
      _qh_ce="$(printf '%s' "$_qh_cl" | awk '{print $3}')"
      if [ -z "$_qh_said" ]; then _qh_said="$_qh_ce"
      elif [ "$_qh_ce" -gt "$_qh_said" ] 2>/dev/null; then _kosmos_claim_board "$$" "$_qh_ce"; _qh_said="$_qh_ce"; fi
      _qh_left=$(( _qh_ce - $(date +%s) ))
      [ "$_qh_left" -ge 1 ] || _qh_left=1
      [ "$_qh_left" -le 30 ] || _qh_left=30
      sleep "$_qh_left" & sp=$!
      wait "$sp"; sp=""
      _qh_wrapper_gone "$$" && exit 0
    done
    sleep 3 & sp=$!
    wait "$sp"; sp=""
    _qh_wrapper_gone "$$" && exit 0
    ( KOSMOS_BUSY_WAIT=2 kosmos heavy start "$_KOSMOS_CLAIM_BOARD_WORDS" --pid "$$" </dev/null >/dev/null 2>&1 & )
  fi
) &
RENEWER=$!   # the renewer's own pid (review 2: `[ ] || ( ) &` gave the pid of the list around it, and killing that left the
             # renewer running, so a renewal could re-create the claim after the release)
fi
# Review 4: the queue's own wait settings were for THIS script's wait; the command (a page layer, say) must wait on a
# side turn on its own terms, not inherit KOSMOS_NO_WAIT and refuse beside one. The lib names them.
unset ${KOSMOS_WAIT_CONTROL_VARS:-KOSMOS_NO_WAIT} 2>/dev/null
# kosmos#10906 review 1: the two caller seams, kept (unexported) for the run's watcher before the line below unsets them.
QH_RUN_CALLER_BLIND="${QH_TEST_CALLER_BLIND:-}"; QH_RUN_GONE_BLIND="${QH_TEST_GONE_BLIND:-}"
unset KOSMOS_WAIT_KEEP_MARK KOSMOS_SIDE_CAPABLE KOSMOS_SIDE_AWARE QH_TEST_LOSE_TAKES QH_TEST_LOST_PAUSE_S QH_TEST_PS QH_TEST_PS_NAME QH_TEST_CWD QH_TEST_MOVE_FAIL QH_TEST_RESTORE_FAIL QH_CALLER_NOTE QUEUED_HEAVY_NEEDS_CALLER QH_TEST_CALLER_BLIND QH_TEST_CALLER_START QH_TEST_GONE_BLIND QH_TEST_NO_ANCESTOR KOSMOS_WAIT_SLEEP   # review 5: a command that queues on its own must not claim to be one of these
if [ "$LANE" = side ]; then
  # Round 20 (Opus): the stop file and the descendants list exist BEFORE the command starts, so a full disk refuses the
  # turn before anything ran, and a stop is recorded by WRITING to a file that exists (an empty file: not stopped).
  QH_STOPPED="$(mktemp "${TMPDIR:-/tmp}/qh-stopped.XXXXXXXXXX" 2>/dev/null || mktemp /tmp/qh-stopped.XXXXXXXXXX)" || QH_STOPPED=""   # #4977: under TMPDIR (macOS `mktemp -t` ignores it)
  if [ -z "${QH_STOPPED:-}" ]; then echo "QUEUED-HEAVY $(date '+%H:%M:%S') SIDE TURN NOT STARTED (nothing ran): no temporary file could be made (a full disk?); queue $WHAT again"; exit 75; fi
  QH_DESC="$(mktemp "${TMPDIR:-/tmp}/qh-desc.XXXXXXXXXX" 2>/dev/null || mktemp /tmp/qh-desc.XXXXXXXXXX)" || QH_DESC=""   # review 3: a stale TMPDIR falls back to /tmp
  # The command in its own process group (job control on for this one start), so the cap stops all of it.
  # stdin: the command keeps this script's, as a main turn does (review 10: `printf ... | queued-heavy.sh --light x sh`
  # ran nothing and ended green as a side turn). Only a TERMINAL is swapped for /dev/null: a background job that reads
  # a tty is stopped.
  # #9118 review 5: a TERM, INT or HUP between the fork and CMD=$! is recorded and acted on once CMD is set, as in a main
  # turn (a TERM there found CMD empty, so the side command ran on uncapped and unclaimed).
  trap 'QH_PEND=143' TERM; trap 'QH_PEND=130' INT; trap 'QH_PEND=129' HUP
  trap 'QH_PEND=$((128 + $(kill -l ALRM)))' ALRM; trap 'QH_PEND=$((128 + $(kill -l USR1)))' USR1; trap 'QH_PEND=$((128 + $(kill -l USR2)))' USR2   # review 6: as the main lane
  if [ -t 0 ]; then set -m; "$@" </dev/null & CMD=$!; set +m
  else set -m; "$@" & CMD=$!; set +m; fi
  trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP; trap - ALRM USR1 USR2
  [ -n "$QH_PEND" ] && exit "$QH_PEND"
  kosmos_publish_light_side_pgid "$CMD"       # review 5: a holder's page layer can tell this run's browser run apart
  # The capper runs in its OWN process group too, and is stopped by group: killing only the subshell could orphan the
  # sleep it had just forked. It polls every QUEUED_HEAVY_SIDE_POLL_S (5) seconds, short, so even an orphaned poll ends
  # at once. It stops the command at the cap, or EARLIER when kosmos_light_side_intruder says a browser run that is not
  # this side turn's has started (review 5: a heavy holder's page layer that starts after the side turn did, which an
  # older browser-checks.sh would run beside it). The light run takes the red, never the holder.
  POLL="${QUEUED_HEAVY_SIDE_POLL_S:-5}"; case "$POLL" in ''|*[!0-9]*|0) POLL=5 ;; esac
  [ "$POLL" -gt 60 ] && POLL=60   # round 18 (Sonnet): a long poll would outlive the side claim (SIDE_MIN + 2 min) before its first look
  set -m
  ( trap - EXIT TERM INT HUP; trap '' PIPE   # review 10: not the script's own signal traps (bash 3.2 warned)
    end=$(( $(date +%s) + SIDE_MIN * 60 )); why=""
    while [ "$(date +%s)" -lt "$end" ]; do
      sleep "$POLL" </dev/null >/dev/null 2>&1
      kill -0 "$CMD" 2>/dev/null || { _qh_wrapper_gone "$$" && rm -f "$QH_STOPPED" "$QH_DESC"; exit 0; }
      # Round 18 (Opus): the wrapper itself was killed (SIGKILL: no EXIT trap ran, and its side claim self-cleans by its
      # dead pid), so nothing holds the box for this command: stop it now, not at the cap. $$ is the wrapper's pid here.
      # #4977 review 5: "self-cleans" holds once the wrapper is REAPED; a zombie wrapper's claim still reads live to the
      # lib's liveness check (cut-guard.sh, kill -0) until its parent reaps it, at most the claim's own expiry. The
      # command is stopped either way; the lib's zombie gap is #4977 item 1's file, changed after #4911 merges.
      _qh_wrapper_gone "$$" && { why="the queued-heavy.sh that started it was killed"; break; }   # #4977 review 4: a zombie too
      _qh_note_desc "$CMD"
      if command -v kosmos_light_side_intruder >/dev/null && why="$(kosmos_light_side_intruder "$CMD")"; then break; fi
      why=""
    done
    kill -0 "$CMD" 2>/dev/null || { _qh_wrapper_gone "$$" && rm -f "$QH_STOPPED" "$QH_DESC"; exit 0; }
    # The stop file carries WHY (the script says it after the command has gone, so the line cannot be lost with this
    # capper, and it exits 75, try again later, not 143). Round 9: STOP FIRST, then record nothing that can block.
    # Said first, a reader that had gone (`| head`) killed the capper with SIGPIPE at the echo and the command ran on
    # past the yield and the cap (reproduced); SIGPIPE is ignored here anyway.
    printf '%s\n' "${why:-cap}" > "$QH_STOPPED" 2>/dev/null
    # Round 18 (Opus): the stop stands only if there was a group to stop (it had finished on its own otherwise).
    kill -TERM -- "-$CMD" 2>/dev/null || : > "$QH_STOPPED"
    sleep 10 </dev/null >/dev/null 2>&1; kill -KILL -- "-$CMD" 2>/dev/null; _qh_kill_desc
    # #4977 review 2: a KILLed wrapper never reaches _qh_end, so its two temp files would stay in $TMPDIR for good
    # (review 3: on every capper exit, and only when the wrapper is really gone).
    _qh_wrapper_gone "$$" && rm -f "$QH_STOPPED" "$QH_DESC" ) &
  CAPPER=$!; set +m
  wait "$CMD"; rc=$?
  _qh_stop_capper
  # Round 6 (Sonnet): a yield or a cap exits 75 (EX_TEMPFAIL: try again later), so a caller can tell it from a red.
  # Round 18 (Opus): a recorded stop is 75 WHATEVER the command exits with. A command that traps TERM and exits 0 was
  # stopped part way and is not a pass (round 16 had kept rc 0 here). The capper records a stop only when it signalled a
  # live group, so a command that had already finished keeps its own rc; one that finished in the same instant costs a
  # safe re-run, never a false green.
  if [ -s "$QH_STOPPED" ]; then   # round 20: a written (non-empty) file is a recorded stop
    _why="$(cat "$QH_STOPPED" 2>/dev/null)"; rm -f "$QH_STOPPED"; rc=75
    if [ "$_why" = cap ] || [ -z "$_why" ]; then
      echo "QUEUED-HEAVY $(date '+%H:%M:%S') SIDE TURN CAPPED: $WHAT ran past ${SIDE_MIN} min and is stopped; a run this long is not light, queue it without --light. If it edits files (a perturbation), check its worktree: it was stopped mid-run"
    else
      echo "QUEUED-HEAVY $(date '+%H:%M:%S') SIDE TURN YIELDED: $WHAT is stopped because $_why. A side turn gives way to the heavy holder; queue it again. If it edits files (a perturbation), check its worktree: it was stopped mid-run"
    fi
  fi
elif [ -n "$QH_FG" ]; then
  "$@"; rc=$?   # a terminal: in the foreground, as before #9118 (see QH_FG above)
  [ -n "$QH_FGSIG" ] && echo "QUEUED-HEAVY $(date '+%H:%M:%S') a $QH_FGSIG came while $WHAT ran in the foreground; it ran to its end (#9118)"
else
  # kosmos#9118: the command in its own process group, as a side turn's is, so a signal to this script can stop all of
  # it (_qh_end). stdin is kept (no terminal here: QH_FG). An INT to this script reaches the command as a TERM.
  # Review 2: a signal between the fork and CMD=$! would find CMD empty and stop nothing, so for that moment the traps
  # only RECORD it, and it is acted on once CMD is set. Not `trap ''`: an ignored signal stays ignored in the command.
  # Review 4: ALRM, USR1 and USR2 too, which would otherwise end bash in that moment with CMD empty; afterwards they are
  # back to their default (fatal, through the EXIT trap, which stops the command because QH_DONE is unset).
  trap 'QH_PEND=143' TERM; trap 'QH_PEND=130' INT; trap 'QH_PEND=129' HUP
  trap 'QH_PEND=$((128 + $(kill -l ALRM)))' ALRM; trap 'QH_PEND=$((128 + $(kill -l USR1)))' USR1; trap 'QH_PEND=$((128 + $(kill -l USR2)))' USR2   # review 5: the system's own numbers
  set -m; "$@" & CMD=$!
  trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP; trap - ALRM USR1 USR2
  [ -n "$QH_PEND" ] && { set +m; exit "$QH_PEND"; }
  [ -n "${QH_SLOT:-}" ] && { _qh_pid_start "$CMD" > "$QH_SLOT/gstart"; printf '%s %s\n' "$$" "$CMD" > "$QH_SLOT/pid"; } 2>/dev/null   # review 6: and its group (review 7: with its start, first)
  # The watcher, in its own process group too (so a KILL to this script's group does not reach it), stopped by
  # _qh_stop_capper like a side turn's capper. Every 5 s: once the command's GROUP has gone it exits; once THIS script
  # is gone (SIGKILLed, so no trap ran) it stops the command's group as _qh_end would, and exits. $$ is this script's
  # pid here. Review 2: the GROUP, not the leader: a leader that exits on a TERM while a member still cleans up would
  # end the watch, and a KILL of this script during the grace would then leave that member running unclaimed.
  # kosmos#10906: the file the watcher marks before it TERMs this script for a gone caller (only with the watch on).
  QH_ORPHAN=""
  [ -n "$QH_CALLER" ] && { QH_ORPHAN="$(mktemp "${TMPDIR:-/tmp}/qh-orphan.XXXXXXXXXX" 2>/dev/null || mktemp /tmp/qh-orphan.XXXXXXXXXX)" || QH_ORPHAN=""; }
  ( trap - EXIT TERM INT HUP; trap '' PIPE
    told=""; QH_TEST_GONE_BLIND="$QH_RUN_GONE_BLIND"   # review 1: _qh_caller_gone reads its seam by that name
    while kill -0 -- "-$CMD" 2>/dev/null; do
      sleep 5 </dev/null >/dev/null 2>&1
      # kosmos#10906: the caller gone while the command runs (a CI run cancelled on GitHub: the runner's worker goes and
      # this script is handed to pid 1). One TERM to this script, whose trap exits through _qh_end: the command's group
      # stopped with its grace, the claim and the label released. Once only (_qh_end ignores further TERMs anyway); the
      # loop goes on, so a KILL of this script during that grace is still caught by the look below.
      if [ -z "$told" ] && [ -n "$QH_CALLER" ] && case ",$QH_RUN_CALLER_BLIND," in *,run,*) false ;; *) _qh_caller_gone ;; esac; then
        told=1
        [ -n "$QH_ORPHAN" ] && printf 'gone\n' > "$QH_ORPHAN" 2>/dev/null
        kill -TERM "$$" 2>/dev/null
      fi
      # Review 3: if this script was KILLed during its own grace, this TERMs again and gives a second full grace, and the
      # claim reads free meanwhile (its holder is dead). Review 5: that second TERM can cut a command's cleanup short if
      # the cleanup does not itself ignore TERM (run-tests.sh's does, after its first step).
      if _qh_wrapper_gone "$$"; then
        kill -TERM -- "-$CMD" 2>/dev/null; end=$(( $(date +%s) + STOP_GRACE_S ))   # review 7: a clock deadline
        while kill -0 -- "-$CMD" 2>/dev/null && [ "$(date +%s)" -lt "$end" ]; do sleep 0.5; done
        kill -KILL -- "-$CMD" 2>/dev/null
        # kosmos#9139 review 4: a beside run's end, which the killed wrapper could not write.
        [ -n "$QH_BESIDE_ID" ] && command -v kosmos_note_beside_run >/dev/null 2>&1 && kosmos_note_beside_run end "$QH_BESIDE_ID"
        _qh_slot_release   # review 5: the killed wrapper's slot (it names the wrapper's pid, which is $$ here too)
        [ -n "$QH_ORPHAN" ] && rm -f "$QH_ORPHAN"   # kosmos#10906 review 1: the killed wrapper never reaches _qh_end
        exit 0
      fi
    done
    # kosmos#10906 review 2: a wrapper KILLed in the same moment its command's group ended leaves the loop here; a live
    # wrapper still reads the file in _qh_end, so it goes only when the wrapper is really gone.
    [ -n "$QH_ORPHAN" ] && _qh_wrapper_gone "$$" && rm -f "$QH_ORPHAN" ) </dev/null >/dev/null 2>&1 &
  CAPPER=$!; set +m
  disown "$CAPPER" 2>/dev/null   # review 2: bash would print a "Killed: 9" job report for it in every main turn's log
  wait "$CMD"; rc=$?; QH_DONE=1   # the command ended on its own (a trapped signal exits from inside the wait instead)
  # kosmos#10906 review 1: the watcher's TERM for a gone caller can land in the instant after the command ended (before
  # QH_DONE=1 above, the next statement, is checked). _qh_end then stops only what is still in the group, as for any
  # TERM there; the rc may read 143 instead of the command's. Accepted: that caller is gone and reads no rc.
  _qh_stop_capper
fi
if [ -n "$QH_BESIDE" ]; then echo "QUEUED-HEAVY $(date '+%H:%M:%S') END (ran beside the queue) rc=$rc: $WHAT"
else echo "QUEUED-HEAVY $(date '+%H:%M:%S') END rc=$rc: $WHAT"; fi
exit $rc
