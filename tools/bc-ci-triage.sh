#!/usr/bin/env bash
# bc-ci-triage.sh - judge a FULL browser-check run on a CI runner against the checks that
# measurably red on that runner with no defect (#2518).
#
#   bash tools/bc-ci-triage.sh <results-file> [<fragile-list>]
#     <results-file>  written by tools/browser-checks.sh when KOSMOS_BC_RESULTS_FILE is set
#     <fragile-list>  default docs/browser-checks/ci-runner-fragile.txt
#
# WHY. The cut runs every browser check (3b); the PR-time CI job runs only a DOM-state
# allowlist, so a PR can break a check only the cut runs and merge green (#3493 broke
# render-fields and was caught at the 0.6.91 cut). Running the full set on the runner is
# honest only if the reds the RUNNER causes (slow, headless, software-rendered) are told
# apart from reds the PR causes. The fragile list is that measurement: every entry is a
# check that went red on an UNCHANGED tree on this runner, with the run that showed it.
#
# Exit: 0 every red is on the fragile list; 1 a red outside it (the PR's to look at);
# 2 the results cannot be trusted (missing, cut short, or zero checks ran), which is never
# a green. A red here is ADVISORY (kosmos has no required checks, #835).
set -uo pipefail
RESULTS="${1:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FRAGILE="${2:-$HERE/../docs/browser-checks/ci-runner-fragile.txt}"
say() { printf 'bc-ci-triage: %s\n' "$*"; }

[ -n "$RESULTS" ] || { say "usage: bc-ci-triage.sh <results-file> [<fragile-list>]"; exit 2; }
[ -f "$RESULTS" ] || { say "no results file at $RESULTS: browser-checks.sh did not reach its summary, so this is NOT a pass"; exit 2; }
[ "$(head -1 "$RESULTS")" = complete ] || { say "$RESULTS has no 'complete' line: the run was cut short, so this is NOT a pass"; exit 2; }
RAN=$(sed -n 's/^ran \([0-9][0-9]*\)$/\1/p' "$RESULTS")
[ -n "$RAN" ] && [ "$RAN" -gt 0 ] || { say "the run selected no checks (ran '${RAN:-?}'): refusing to report a green from zero checks"; exit 2; }
[ -f "$FRAGILE" ] || { say "no fragile list at $FRAGILE"; exit 2; }

# The fragile list: `<check> <evidence>` per line; # comments and blank lines ignored.
KNOWN=" $(grep -v '^[[:space:]]*#' "$FRAGILE" | awk 'NF { print $1 }' | tr '\n' ' ')"
NEW=(); FRAG=()
while IFS= read -r line; do
  case "$line" in
    'failed '*) c=${line#failed }
      case "$KNOWN" in *" $c "*) FRAG+=("$c") ;; *) NEW+=("$c") ;; esac ;;
  esac
done < "$RESULTS"

say "ran $RAN checks; ${#FRAG[@]} red on the runner-fragile list, ${#NEW[@]} red outside it"
[ "${#FRAG[@]}" -gt 0 ] && say "runner-fragile (red on an unchanged tree too, see $FRAGILE): ${FRAG[*]}"
if [ "${#NEW[@]}" -gt 0 ]; then
  say "RED, not explained by the runner: ${NEW[*]}"
  say "These checks pass on main on this runner, so the change in this PR is the first suspect. Update the check with the behaviour, or fix the behaviour; if you measure one to red on an unchanged tree, add it to the fragile list WITH that run's link."
  exit 1
fi
say "no red outside the runner-fragile list"
exit 0
