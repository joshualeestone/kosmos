#!/bin/bash
# kosmos#7609: the count ui-sample's retry promises. Over the last N finished ios.yml runs (default 10): how many ran, went red, and how many
# times each test was FLAKY, still failed, or was RELAUNCHED (kosmos#10478: the app did not launch, then passed on a new simulator). A test FLAKY on 3 of 10 is looked at, not left. Usage: ui-flaky-count.sh [N] [job|all-ui] [all|prs|main] [every|latest]
# job: the ios.yml job's exact name, "ui tests (sample board) 1/2" by default, or "... 2/2" (in two halves since kosmos#9582, so count each);
# "uikit list (sample board) 1/2" or "... 2/2" for the UIKit list (#8221; in two halves since #8453). Runs from before a split have no job of that name.
# kosmos#10311: main skips a tree its pull request already tested (kosmos#9889), so most of main's runs have no UI job
# (7 of 10 on 2026-12-06) while the pull request runs, where the halves now run, were never read. A third word says
# which runs: "all" (the default: the last N runs of ios.yml, main's and pull requests' together), "prs" (pull request
# runs only) or "main" (main's runs only, as before #10311, but finished ones). Which attempts it reads is the fourth word (below). On a pull request a
# red can be that pull request's own fault, so every test is shown with the number of different branches it was seen
# on: a test FLAKY or still red on several branches is the test or the runner, on one branch look at the branch first.
# kosmos#10311, the recount: a run's latest attempt hides a job that failed and was then rerun green, and the tests are
# spread over four jobs. So a fourth word says which attempts: "every" (the default: every job that ran, each once) or
# "latest" (the latest attempt's jobs only, as before). GitHub lists a job carried into a rerun again under a new id
# with the same start time, so a job is counted once by its name and start time, and one that never got a runner is not
# counted. The job word "all-ui" reads the four UI jobs together ("ui tests ..." and "uikit list ..." halves).
# A job whose simulator never started is a red with no test named.
set -u
R=joshualeestone/kosmos; N="${1:-10}"; J="${2:-ui tests (sample board) 1/2}"; W="${3:-all}"; A="${4:-every}"; T="$(mktemp)"; trap 'rm -f "$T" "$T.runs"' EXIT
case "$A" in
  every|latest) ;;
  *) echo "ui-flaky-count: the fourth word is every or latest, not \"$A\"" >&2; exit 2 ;;
esac
case "$W" in
  all) set -- ;;
  prs) set -- --event pull_request ;;
  main) set -- --branch main ;;
  *) echo "ui-flaky-count: the third word is all, prs or main, not \"$W\"" >&2; exit 2 ;;
esac
ran=0; red=0; none=0; asked=0; nojob=0; apierr=0; skipped=0; neverran=0; jobsread=0
# Finished runs only: a queued or running one has no log, and on a busy night the newest N are all such.
# One line a run: its id, then its branch (a tab between; a branch name holds no tab or newline).
gh run list --repo "$R" --workflow ios.yml --status completed ${1+"$@"} --limit "$N" --json databaseId,headBranch --jq '.[] | [.databaseId, .headBranch] | @tsv' > "$T.runs" \
  || { echo "ui-flaky-count: the list of runs could not be read" >&2; exit 1; }
while IFS="$(printf '\t')" read -r id br; do
  case "$id" in ''|*[!0-9]*) continue ;; esac
  asked=$((asked + 1))
  # One line a job: id, name, conclusion, runner, start time, attempt. An empty field is "-": `read` with a tab IFS
  # folds two tabs into one, so an empty field would shift the next one into its place. Every page is read (a run with
  # several attempts can list more than 100 jobs). Oldest attempt first, so a job carried into a rerun is read once, by
  # its first id (measured 2026-12-07: both ids serve the same log); a job with no start time never ran and is kept by its own id.
  jobs="$(gh api --paginate "repos/$R/actions/runs/$id/jobs?filter=$( [ "$A" = every ] && echo all || echo latest )&per_page=100" \
    --jq 'def f: (. // "" | tostring) | if . == "" then "-" else . end; .jobs[]|[.id,.name,(.conclusion|f),(.runner_name|f),(.started_at|f),(.run_attempt // 1)]|@tsv')" || { apierr=$((apierr + 1)); continue; }
  mine="$(printf '%s\n' "$jobs" | J="$J" awk -F'\t' 'NF >= 3 && (ENVIRON["J"] == "all-ui" ? ($2 ~ /^(ui tests|uikit list) \(sample board\) [12]\/2$/) : ($2 == ENVIRON["J"]))' \
    | sort -t "$(printf '\t')" -k6,6n -k1,1n | awk -F'\t' '!seen[$2 FS ($5 == "-" ? "id" $1 : $5)]++')"
  [ -n "$mine" ] || { nojob=$((nojob + 1)); continue; }
  while IFS="$(printf '\t')" read -r job _name concl runner started _att; do
    # kosmos#8993: a UI job skipped because uibuild was red has no log at all; counted apart, so it never reads as "no log yet".
    [ "$concl" = skipped ] && { skipped=$((skipped + 1)); continue; }
    # Cancelled in the queue: it never had a runner, so it never ran a test.
    { [ "$runner" = - ] || [ "$started" = - ]; } && { neverran=$((neverran + 1)); continue; }
    jobsread=$((jobsread + 1))
    out="$(gh api "repos/$R/actions/jobs/$job/logs" 2>/dev/null)" || continue
    # Anchored on the log's timestamp: the step's own script, echoed in the log, also holds these words.
    printf '%s\n' "$out" | grep -q -E '^[^ ]+ (PASS|FAIL)  ui-sample:' || { none=$((none + 1)); continue; }
    ran=$((ran + 1))
    printf '%s\n' "$out" | grep -q -E '^[^ ]+ FAIL  ui-sample:' && red=$((red + 1))
    # Each finding as the log has it, with the run's branch after a tab.
    { printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ FLAKY ([A-Za-z0-9_.]+):.*/FLAKY \1/p'
      printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ STILLRED ([A-Za-z0-9_.]+)$/STILLRED \1/p'
      # kosmos#10478: a test that passed only after the app was given a new simulator (a launch timeout, not a flaky check).
      printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ RELAUNCHED ([A-Za-z0-9_.]+):.*/RELAUNCHED \1/p'
      printf '%s\n' "$out" | sed -n -E 's/^.*UI-NOTE (kosmos#[0-9]+).*/NOTE \1/p'; } | BR="$br" awk '{ print $0 "\t" ENVIRON["BR"] }' >> "$T"
  done <<< "$mine"
done < "$T.runs"
JL="$J"; NJ="no job named \"$J\""; [ "$J" = all-ui ] && { JL="the four UI jobs"; NJ="none of the four UI jobs"; }
echo "$W, $A attempt: asked $N, read $((asked - apierr)) runs; $jobsread jobs that ran: $ran with a verdict, $red red; $none with no verdict (cancelled, timed out, stopped early, or a failed build); the rest had a log that could not be read"
[ "$neverran" -gt 0 ] && echo "$neverran jobs never started (cancelled in the queue) and are not counted"
[ "$skipped" -gt 0 ] && echo "$skipped jobs in $asked runs skipped \"$JL\" (not tested in that run: uibuild did not succeed, kosmos#8993)"
[ "$nojob" -gt 0 ] && echo "$nojob of $asked runs had $NJ (a run from before a split, or one whose halves never started and so may not be listed by name: uibuild did not succeed or did not run, or main skipped a tree its pull request run had tested, kosmos#9889)"
[ "$apierr" -gt 0 ] && echo "$apierr of $asked runs: their job list could not be read"
# "<times> <FLAKY|STILLRED|RELAUNCHED|NOTE> <what> (on <n> branches)", most often first.
awk -F'\t' '{ n[$1]++; if (!seen[$1 FS $2]++) b[$1]++ } END { for (k in n) printf "%4d %s (on %d branch%s)\n", n[k], k, b[k], (b[k] == 1 ? "" : "es") }' "$T" | sort -k1,1nr -k2
