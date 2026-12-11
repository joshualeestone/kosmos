# shellcheck shell=bash
# kosmos#10086 item 3: a release cut prints when each Claude sign-in on the cut machine ends, before anything is built.
#
# WHY: the promote's agent-online gate runs on the cut machine hours after the cut, and on 2026-12-05 (0.8.48) and
# again on 12-07 (0.8.51, 0.8.52) it held because that machine's Claude sign-in had ended. The end dates are readable
# days ahead; nobody should learn them from a held gate. So the cut says them at the start, where the person running
# it can act (sign in again, or plan the hand check).
#
# INFORMATIONAL ONLY, NEVER A REFUSAL (Splinter, 12-07 21:37, condition 2): a sign-in ending is not a reason to stop a
# cut, because the promote has a named hand-check route for exactly that. So cut_signin_dates returns 0 whatever the
# reader does: exit 2 (cannot tell), exit 3 (one ends soon or has ended), any other exit, or a hang, which is stopped
# at the bound. It never stalls the cut: the reader runs in the background and is killed at the bound, and the home
# lookup before it is bounded at 5 s, so the step takes about 100 s at most (5 s lookup, the 90 s bound, about 3 s to
# kill and reap). Without perl there is no bound for the lookup, so it is not done: the home counts as unread and the
# step skips (perl ships with macOS).
#
# ONLY IN A REAL CUT (condition 3): kosmos is public and its Actions logs are public, so account labels and end dates
# must never reach one. cut_signin_dates_skip_reason names why this run is not a real cut, and release.sh then prints
# only that reason, never a date or a label: GITHUB_ACTIONS or CI set, a node --test run (NODE_TEST_CONTEXT, which
# node --test sets in every child, including the release.sh its tests spawn), or a HOME that is not this account's
# own home (every sandbox arm of release.sh's tests sets HOME to a temp folder). release.sh has no dry-run mode.
#
# WHERE THE LINES GO (condition 4): stdout only, which is the cut's own terminal and its local log. Not the release
# manifest, a card or a room. A cut log pasted anywhere public has these lines cut out first.
#
# PRIVACY (Splinter 12-05, pinned by the reader's own test): only tools/release.sh may name the reader, so
# this file never does. release.sh passes the command in.

# Runs a command with a time limit of $1 seconds: perl's alarm survives the exec, so the command itself gets SIGALRM.
# Without perl it does not run at all and returns 1: an unbounded lookup could stall the cut (review 6).
cut_signin_bounded() {
  local secs="$1"; shift
  command -v perl >/dev/null 2>&1 || return 1
  perl -e 'alarm shift; exec { $ARGV[0] } @ARGV or exit 127' "$secs" "$@"
}

# The account's own home from the directory service, never from $HOME (which is what is being checked).
# Empty when it cannot be read, which counts as "not a real cut". Bounded at 5 s: a wedged directory service must not
# stall the cut before the reader's own bound even starts (review 5).
cut_signin_real_home() {
  local u o; u="$(id -un 2>/dev/null)" || return 0
  # Captured first, then read to the end: no reader here stops early (kosmos#8195).
  if [ "$(uname -s)" = Darwin ]; then
    o="$(cut_signin_bounded 5 dscl . -read "/Users/$u" NFSHomeDirectory 2>/dev/null)" || o=""
    printf '%s\n' "$o" | sed -n '1s/^NFSHomeDirectory: //p'
  else
    o="$(cut_signin_bounded 5 getent passwd "$u" 2>/dev/null)" || o=""
    printf '%s\n' "$o" | awk -F: 'NR == 1 { print $6 }'
  fi
}

# Prints why this run must not read the dates and returns 0; returns 1 (printing nothing) in a real cut.
cut_signin_dates_skip_reason() {
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "GITHUB_ACTIONS is set"; return 0; fi
  if [ -n "${CI:-}" ]; then echo "CI is set"; return 0; fi
  if [ -n "${NODE_TEST_CONTEXT:-}" ]; then echo "this is a node --test run"; return 0; fi
  # tools/run-tests.sh exports KOSMOS_TEST_RUN to every test it runs, shell tests included (review 2).
  if [ -n "${KOSMOS_TEST_RUN:-}" ]; then echo "this is a run-tests.sh run"; return 0; fi
  local real; real="$(cut_signin_real_home)"
  if [ -z "$real" ]; then echo "this account's home could not be read"; return 0; fi
  # -ef, not a string compare: release.sh notes HOME can be spelled /System/Volumes/Data/Users/<u> (review 2).
  if ! [ "$real" -ef "${HOME:-/nonexistent}" ]; then echo "HOME is not this account's own home (a sandbox)"; return 0; fi
  return 1
}

# cut_signin_dates <bound seconds> <command...>: run the reader, at most <bound> seconds, print what it said, indented,
# then one line on what it means. Always returns 0.
cut_signin_dates() {
  local bound="$1"; shift
  case "$bound" in ''|*[!0-9]*) bound=90 ;; esac
  local out pid rc start msg grp=0
  out="$(mktemp "${TMPDIR:-/tmp}/cut-signin.XXXXXX" 2>/dev/null)" || { echo "sign-in dates: not read (no temp file). Informational only: the cut goes on."; return 0; }
  # The reader is started in a process group of its own (perl's setpgrp, then exec, so $! is the reader itself and
  # the group id is its pid). A kill at the bound then reaches what the reader started too (`security`, `tmux`), not
  # only node: their own 5 s bounds live in node and die with it. (release.sh runs node through `sh -c ... exec node`, so
  # node keeps that pid too; drop the exec and the group still holds node, but $! is then the shell.) Without perl it runs plainly and only it is killed.
  if command -v perl >/dev/null 2>&1; then
    perl -e 'setpgrp(0, 0); exec { $ARGV[0] } @ARGV or exit 127' "$@" >"$out" 2>&1 </dev/null &
    grp=1
  else
    "$@" >"$out" 2>&1 </dev/null &
  fi
  pid=$!
  # A ^C or TERM to the cut while the reader runs (review 6): the reader is in its own group, so the signal does not
  # reach it. This stops it and removes the temp file. In release.sh this runs in a subshell, whose INT and TERM are
  # reset to the default, so the trap is set here; release.sh's own traps then end the cut as before. The caller's own
  # INT and TERM traps are saved and put back afterwards, so a caller outside a subshell keeps them (review 7).
  # Each kill may find its process already gone, and the cut runs under `set -e`: without `|| true` that ended the
  # trap there, with exit 1 and the temp file left behind (red at random on main, twice in one day).
  local old_int old_term
  old_int="$(trap -p INT)"; old_term="$(trap -p TERM)"
  trap '{ [ "$grp" = 1 ] && kill -TERM -- "-$pid" || true; kill -TERM "$pid" || true; rm -f "$out" || true; } 2>/dev/null; exit 130' INT
  trap '{ [ "$grp" = 1 ] && kill -TERM -- "-$pid" || true; kill -TERM "$pid" || true; rm -f "$out" || true; } 2>/dev/null; exit 143' TERM
  start=$SECONDS
  while kill -0 "$pid" 2>/dev/null && [ $((SECONDS - start)) -lt "$bound" ]; do sleep 0.2; done
  if kill -0 "$pid" 2>/dev/null; then
    # In braces with stderr dropped: bash prints "Terminated: 15 perl ..." for a killed job, which reads as a failure.
    {
      if [ "$grp" = 1 ]; then kill -TERM -- "-$pid" || true; else kill "$pid" || true; fi
      sleep 0.5
      if [ "$grp" = 1 ]; then kill -KILL -- "-$pid" || true; fi
      kill -KILL "$pid" || true
      # wait only once it is gone: a process stuck in the kernel after SIGKILL must not stall the cut (review 2).
      local n=0
      while kill -0 "$pid" && [ "$n" -lt 10 ]; do sleep 0.2; n=$((n + 1)); done
      if ! kill -0 "$pid"; then wait "$pid" || true; fi
    } 2>/dev/null
    rc=timeout
  else
    wait "$pid" 2>/dev/null && rc=0 || rc=$?
  fi
  if [ -n "$old_int" ]; then eval "$old_int"; else trap - INT; fi
  if [ -n "$old_term" ]; then eval "$old_term"; else trap - TERM; fi
  awk 'NR <= 40 { print "  " $0 }' "$out" 2>/dev/null || true   # at most 40 lines, read to the end (kosmos#8195)
  rm -f "$out" 2>/dev/null || true
  case "$rc" in
    0) msg="no Claude sign-in here ends within two days" ;;   # also true when the reader found none (review 7)
    3) msg="a Claude sign-in here ends within two days or has ended, so the promote's agent gate may hold on it: sign in again before the promote, or plan the hand check (#10086)" ;;
    2) msg="a sign-in here could not be read, so this cannot tell" ;;
    timeout) msg="not read within ${bound}s, so the reader was stopped" ;;
    *) msg="the reader exited $rc" ;;
  esac
  echo "sign-in dates: $msg. Informational only: the cut goes on."
  return 0
}
