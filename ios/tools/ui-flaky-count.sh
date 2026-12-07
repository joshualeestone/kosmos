#!/bin/bash
# kosmos#7609: the count ui-sample's retry promises. Over the last N finished ios.yml runs (default 10): how many ran, went red, and how many
# times each test was FLAKY or still failed. A test FLAKY on 3 of 10 is looked at, not left. Usage: ui-flaky-count.sh [N] [job] [all|prs|main]
# job: the ios.yml job's exact name, "ui tests (sample board) 1/2" by default, or "... 2/2" (in two halves since kosmos#9582, so count each);
# "uikit list (sample board) 1/2" or "... 2/2" for the UIKit list (#8221; in two halves since #8453). Runs from before a split have no job of that name.
# kosmos#10311: main skips a tree its pull request already tested (kosmos#9889), so most of main's runs have no UI job
# (7 of 10 on 2026-12-06) while the pull request runs, where the halves now run, were never read. A third word says
# which runs: "all" (the default: the last N runs of ios.yml, main's and pull requests' together), "prs" (pull request
# runs only) or "main" (main's runs only, as before #10311, but finished ones). A run's job list is its latest attempt, each job once. On a pull request a
# red can be that pull request's own fault, so every test is shown with the number of different branches it was seen
# on: a test FLAKY or still red on several branches is the test or the runner, on one branch look at the branch first.
set -u
R=joshualeestone/kosmos; N="${1:-10}"; J="${2:-ui tests (sample board) 1/2}"; W="${3:-all}"; T="$(mktemp)"; trap 'rm -f "$T" "$T.runs"' EXIT
case "$W" in
  all) set -- ;;
  prs) set -- --event pull_request ;;
  main) set -- --branch main ;;
  *) echo "ui-flaky-count: the third word is all, prs or main, not \"$W\"" >&2; exit 2 ;;
esac
ran=0; red=0; none=0; asked=0; nojob=0; apierr=0; skipped=0
# Finished runs only: a queued or running one has no log, and on a busy night the newest N are all such.
# One line a run: its id, then its branch (a tab between; a branch name holds no tab or newline).
gh run list --repo "$R" --workflow ios.yml --status completed ${1+"$@"} --limit "$N" --json databaseId,headBranch --jq '.[] | [.databaseId, .headBranch] | @tsv' > "$T.runs" \
  || { echo "ui-flaky-count: the list of runs could not be read" >&2; exit 1; }
while IFS="$(printf '\t')" read -r id br; do
  case "$id" in ''|*[!0-9]*) continue ;; esac
  asked=$((asked + 1))
  jobs="$(gh api "repos/$R/actions/runs/$id/jobs?per_page=50" --jq '.jobs[]|[.id,.name,(.conclusion // "")]|@tsv')" || { apierr=$((apierr + 1)); continue; }
  job="$(printf '%s\n' "$jobs" | J="$J" awk -F'\t' '$2 == ENVIRON["J"] { print $1; exit }')"
  [ -n "$job" ] || { nojob=$((nojob + 1)); continue; }
  # kosmos#8993: a UI job skipped because uibuild was red has no log at all; counted apart, so it never reads as "no log yet".
  concl="$(printf '%s\n' "$jobs" | J="$J" awk -F'\t' '$2 == ENVIRON["J"] { print $3; exit }')"
  [ "$concl" = skipped ] && { skipped=$((skipped + 1)); continue; }
  out="$(gh api "repos/$R/actions/jobs/$job/logs" 2>/dev/null)" || continue
  # Anchored on the log's timestamp: the step's own script, echoed in the log, also holds these words.
  printf '%s\n' "$out" | grep -q -E '^[^ ]+ (PASS|FAIL)  ui-sample:' || { none=$((none + 1)); continue; }
  ran=$((ran + 1))
  printf '%s\n' "$out" | grep -q -E '^[^ ]+ FAIL  ui-sample:' && red=$((red + 1))
  # Each finding as the log has it, with the run's branch after a tab.
  { printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ FLAKY ([A-Za-z0-9_.]+):.*/FLAKY \1/p'
    printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ STILLRED ([A-Za-z0-9_.]+)$/STILLRED \1/p'
    printf '%s\n' "$out" | sed -n -E 's/^.*UI-NOTE (kosmos#[0-9]+).*/NOTE \1/p'; } | BR="$br" awk '{ print $0 "\t" ENVIRON["BR"] }' >> "$T"
done < "$T.runs"
echo "$W: asked $N, read $asked: $ran with a verdict, $red red; $none with no verdict (cancelled or timed out); the rest are counted below or had a log that could not be read"
[ "$skipped" -gt 0 ] && echo "$skipped of $asked runs skipped \"$J\" (not tested in that run: uibuild did not succeed, kosmos#8993)"
[ "$nojob" -gt 0 ] && echo "$nojob of $asked runs had no job named \"$J\" (a run from before a split, or one whose halves never started and so may not be listed by name: uibuild did not succeed or did not run, or main skipped a tree its pull request run had tested, kosmos#9889)"
[ "$apierr" -gt 0 ] && echo "$apierr of $asked runs: their job list could not be read"
# "<times> <FLAKY|STILLRED|NOTE> <what> (on <n> branches)", most often first.
awk -F'\t' '{ n[$1]++; if (!seen[$1 FS $2]++) b[$1]++ } END { for (k in n) printf "%4d %s (on %d branch%s)\n", n[k], k, b[k], (b[k] == 1 ? "" : "es") }' "$T" | sort -k1,1nr -k2
