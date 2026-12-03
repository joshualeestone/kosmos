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
# Exit 1: the output says every check that ran passed; nothing on stdout.
# Exit 2: the list cannot be read (no FAILED-LIST line, an empty one, or no such file); the reason on stderr and
#         nothing on stdout. A red run with no list is "cannot read", never zero failures: a run killed before its
#         summary, or a runner whose summary changed, must not read as a short list.
kosmos_page_failed_list() {
  local log="${1:-}" line="" list="" entry n=0
  if [ -z "$log" ] || [ ! -r "$log" ]; then
    echo "page-failed-list: cannot read the failed list: no readable output file was given" >&2
    return 2
  fi
  # The LAST such line: a log that holds two runs reports the later one.
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      FAILED-LIST:*) list="${line#FAILED-LIST:}"; n=1 ;;
    esac
  done < "$log"
  if [ "$n" -eq 0 ]; then
    if grep -qE '^(all page checks passed|every page check that ran passed)' "$log"; then
      return 1
    fi
    echo "page-failed-list: cannot read the failed list: the output has no FAILED-LIST line (a run cut short, or a summary in another form)" >&2
    return 2
  fi
  n=0
  local IFS='|'
  # shellcheck disable=SC2086 # split on | only, by design
  for entry in $list; do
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
