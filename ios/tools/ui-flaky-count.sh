#!/bin/bash
# kosmos#7609: the count ui-sample's retry promises. Over main's last N ios.yml runs (default 10): how many ran, went red, and how many
# times each test was FLAKY, still failed, or was RELAUNCHED (kosmos#10478: the app did not launch, then passed on a new simulator). A test FLAKY on 3 of 10 is looked at, not left. Usage: ui-flaky-count.sh [N] [job]
# job: the ios.yml job's exact name, "ui tests (sample board) 1/2" by default, or "... 2/2" (in two halves since kosmos#9582, so count each);
# "uikit list (sample board) 1/2" or "... 2/2" for the UIKit list (#8221; in two halves since #8453). Runs from before a split have no job of that name.
set -u
R=joshualeestone/kosmos; N="${1:-10}"; J="${2:-ui tests (sample board) 1/2}"; T="$(mktemp)"; trap 'rm -f "$T"' EXIT
ran=0; red=0; none=0; asked=0; nojob=0; apierr=0; skipped=0
for id in $(gh run list --repo "$R" --workflow ios.yml --branch main --limit "$N" --json databaseId --jq '.[].databaseId'); do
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
  printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ FLAKY ([A-Za-z0-9_.]+):.*/FLAKY \1/p' >> "$T"
  printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ STILLRED ([A-Za-z0-9_.]+)$/STILLRED \1/p' >> "$T"
  # kosmos#10478: a test that passed only after the app was given a new simulator (a launch timeout, not a flaky check).
  printf '%s\n' "$out" | sed -n -E 's/^[^ ]+ RELAUNCHED ([A-Za-z0-9_.]+):.*/RELAUNCHED \1/p' >> "$T"
  printf '%s\n' "$out" | sed -n -E 's/^.*UI-NOTE (kosmos#[0-9]+).*/NOTE \1/p' >> "$T"
done
echo "main: asked $N, read $asked: $ran with a verdict, $red red; $none with no verdict (cancelled or timed out); the rest had no log yet"
[ "$skipped" -gt 0 ] && echo "$skipped of $asked runs skipped \"$J\" (not tested in that run: uibuild did not succeed, kosmos#8993)"
[ "$nojob" -gt 0 ] && echo "$nojob of $asked runs had no job named \"$J\" (a run from before a split, or one whose halves never started and so may not be listed by name: uibuild did not succeed or did not run, or main skipped a tree its pull request run had tested, kosmos#9889)"
[ "$apierr" -gt 0 ] && echo "$apierr of $asked runs: their job list could not be read"
sort "$T" | uniq -c | sort -rn
