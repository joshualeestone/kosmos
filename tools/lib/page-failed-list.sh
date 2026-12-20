#!/usr/bin/env bash
# kosmos#9785: which page checks failed, read from tools/browser-checks.sh's own summary line, never counted by
# searching for a per-check phrase.
#
# Why: the 0.8.43 cut 2 failed four page checks. Its log said only "the page checks are red", and the cutter found
# the failures by searching the full output for "failed twice", capped by head. Only two of the four print that
# phrase (a board that did not boot, a seed copy and an allowlist miss each add to the list without it), so the fix
# covered two, and the next cut would have stopped on the other two about two hours later.
#
# The runner prints its list twice when it is red: "FAILED:  a b c" for people, and "FAILED-LIST:  a|b|c" for
# machines (#2518). Entries can hold spaces ("regress-a-night (server did not boot)"), so only the second can be
# split, and it is the only line read here.
#
# Usage, sourced (release.sh) or run (a cut's wrapper, a monitor):
#   . tools/lib/page-failed-list.sh; kosmos_page_failed_list <browser-checks output>
#   bash tools/lib/page-failed-list.sh <browser-checks output>
# Exit 0: the failed checks, one per line on stdout.
# Exit 1: the runner's last summary says every check that ran passed; nothing on stdout.
# Exit 2: the list cannot be read (no FAILED-LIST line, an empty one, or no such file); the reason on stderr and
#         nothing on stdout. A red run with no list is "cannot read", never zero failures: a run killed before its
#         summary, or a runner whose summary changed, must not read as a short list.
# kosmos#10327: say a red page layer while the cut is still running. The 0.8.51 cut's page layer was red on two
# checks in its first minutes; the cut ran the suite beside it and stopped 2 h 19 min later, and until then the
# red sat in a log on the gate machine that nobody was shown (0.8.49 lost 2 h 05 min the same way the night before).
#
#   kosmos_page_red_watch <browser-checks output> <version> <stop file> [seconds between reads] [record file] [owner pid]
#
# Run in the background beside the page layer. For each "FAILED-NOW:  <entry>" line the runner writes (one per
# final failure, see bc_say_new_failures in tools/browser-checks.sh) it prints one line, once, and appends one to the
# record of cuts. It ends after the stop file appears, with one last read so nothing written just before is missed.
# It stops nothing and decides nothing: the cut's verdict is still the runner's exit and its FAILED-LIST.
# It also ends, within a second, once its owner is gone (by default the shell that started it: in a background
# function $$ is still that shell). A cut that dies or is killed during the overlap never writes the stop file, and
# a watch left behind would hold the cut's output open for whoever reads it through a pipe.
# kosmos#10327 (Baron's proposal, 12-19): with KOSMOS_PAGE_RED_NOTICE set to a command that reads a post on stdin,
# each line is also posted there once (release.sh sets this computer's `kosmos notice ... fleetreleases`), so the
# release owner hears of it within a minute whatever their own watch looks for. Unset, nothing is posted: a test or a
# monitor that sources this file never posts unless it asks to. Best effort, detached, never waited on.
kosmos_page_red_watch() {
  local log="${1:-}" v="${2:-}" stop="${3:-}" every="${4:-20}" rec="${5:-$HOME/.claude/logs/cut-suite-runs.log}"
  local owner="${6:-$$}" said=0 last=0 n line entry i
  # A bad interval must not end the watch without a word, and a zero one must not make it read without pause.
  case "$every" in ''|*[!0-9]*) every=20 ;; esac
  [ "$every" -ge 1 ] 2>/dev/null || every=20
  [ -n "$log" ] && [ -n "$stop" ] || { echo "page-red-watch: an output file and a stop file are required" >&2; return 2; }
  while :; do
    _kosmos_page_watch_owner_gone "$owner" && return 0
    [ ! -e "$stop" ] || last=1
    if [ -r "$log" ]; then
      n=0
      while IFS= read -r line; do
        n=$((n + 1)); [ "$n" -gt "$said" ] || continue
        entry="${line#FAILED-NOW:  }"
        echo "‼️ the page layer is ALREADY RED ($(date '+%H:%M')): $entry. It failed for good; this cut will stop on it when the suite beside it ends. Start on it now; the full list comes then."
        # In braces: a redirect that fails complains before a 2>/dev/null written after it takes effect.
        { printf '%s version=%s page_red_now=%s\n' "$(date -u +%FT%TZ)" "$v" "$(printf '%s' "$entry" | tr '[:space:]' '_')" >> "$rec"; } 2>/dev/null || true
        _kosmos_page_red_notice "$v" "$entry"
      done < <(grep '^FAILED-NOW:  ' "$log" 2>/dev/null || true)
      [ "$n" -le "$said" ] || said=$n
    fi
    [ "$last" = 0 ] || return 0
    # In one-second slices, so the cut is not held for a whole interval once the page layer has returned.
    i=0; while [ "$i" -lt "$every" ] && [ ! -e "$stop" ]; do _kosmos_page_watch_owner_gone "$owner" && return 0; sleep 1; i=$((i + 1)); done
  done
}

# One post per final failure, to KOSMOS_PAGE_RED_NOTICE (a command and its words, split on spaces; see above). Its
# first word must be an absolute path to a program that runs: anything else posts nothing. Detached and silent, so a
# slow or broken poster can neither hold the cut nor its output open.
_kosmos_page_red_notice() {
  local cmd="${KOSMOS_PAGE_RED_NOTICE:-}" text
  [ -n "$cmd" ] || return 0
  local -a words
  # Split on spaces only, so no glob in the command is expanded.
  read -r -a words <<< "$cmd"
  case "${words[0]:-}" in /*) ;; *) return 0 ;; esac
  [ -x "${words[0]}" ] || return 0
  text="the ${1:-unknown} cut's page layer is already red: $2. It failed for good, so the cut will stop on it when the suite beside it ends. Start on it now."
  # The cut is a job, and its notice is written in Kosmos's voice. A cut run from an agent's session carries that
  # agent's identity, and kosmos notice refuses any caller that has it (its tripwire for agents that read the help), so
  # the poster alone runs without it. Only stdin, stdout and stderr are its own; it is not waited on.
  ( unset KOSMOS_AGENT_TOKEN KOSMOS_AGENT_SESSION TMUX_PANE; printf '%s\n' "$text" | "${words[@]}" ) </dev/null >/dev/null 2>&1 &
  return 0
}

# Gone means no such process, or one that has exited and not been collected yet. kill -0 alone SUCCEEDS on the
# second kind (measured on this macOS, review round 4), and a cut started by a program that reads its output to the
# end before collecting it stays in that state for as long as the watch holds the output open: each would wait for
# the other for ever. A ps that prints nothing (or is missing) decides nothing; the next kill -0 does.
_kosmos_page_watch_owner_gone() {
  kill -0 "$1" 2>/dev/null || return 0
  case "$(ps -o stat= -p "$1" 2>/dev/null)" in Z*) return 0 ;; esac
  return 1
}

kosmos_page_failed_list() {
  local log="${1:-}" line="" last="" list="" entry n=0 entries=()
  if [ -z "$log" ] || [ ! -r "$log" ]; then
    echo "page-failed-list: cannot read the failed list: no readable output file was given" >&2
    return 2
  fi
  # The runner's LAST summary line decides, whichever kind it is: a log holding two runs reports the later one, and
  # a killed run after a green one has no summary of its own, so the green one cannot speak for it (see below).
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
      FAILED-LIST:*) last=list; list="${line#FAILED-LIST:}" ;;
      "all page checks passed"|"every page check that ran passed"*) last=green ;;
      # A check's result, or a run's own start-up or stop line (🛑 a refusal, ‼️ a warning or the did-NOT-complete
      # banner, ⚠️ a retry, a quarantine or seed note), comes before that run's summary: the runner prints nothing
      # after its summary block. So one seen after a summary is a newer run's, which has no answer until its own
      # summary arrives.
      "PASS "*|"FAIL "*|"SKIP "*|"COULD NOT RUN"*|"🛑"*|"‼️"*|"⚠️"*|"QUARANTINED"*|"quarantined"*|"SEED NOT COPIED"*) last=checks ;;
      "ran:"*) last=ran ;;   # the start of a run's summary block: what follows it is that run's answer
    esac
  done < "$log"
  case "$last" in
    green) return 1 ;;
    list) ;;
    ran)
      echo "page-failed-list: cannot read the failed list: the last run printed its summary but no FAILED-LIST line and no passing line" >&2
      return 2 ;;
    checks)
      echo "page-failed-list: cannot read the failed list: the last run printed no summary (it refused to start or was cut short; its own 🛑 or ‼️ lines in the output say which)" >&2
      return 2 ;;
    *)
      echo "page-failed-list: cannot read the failed list: the runner printed no summary (it refused to start, was cut short, or its summary changed); its own lines in the output say which" >&2
      return 2 ;;
  esac
  # read -a splits on | only, with no glob expansion: an entry holding * ? or [ is printed as written.
  IFS='|' read -r -a entries <<< "$list"
  for entry in ${entries[@]+"${entries[@]}"}; do
    entry="${entry#"${entry%%[![:space:]]*}"}"
    entry="${entry%"${entry##*[![:space:]]}"}"
    [ -n "$entry" ] || continue
    printf '%s\n' "$entry"
    n=$((n + 1))
  done
  if [ "$n" -eq 0 ]; then
    echo "page-failed-list: cannot read the failed list: the FAILED-LIST line names no check" >&2
    return 2
  fi
  return 0
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  kosmos_page_failed_list "$@"
  exit $?
fi
