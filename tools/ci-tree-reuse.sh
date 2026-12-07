#!/usr/bin/env bash
# kosmos#9526: may this push to main reuse the green verdict of the pull request run that tested this exact tree?
#
# Usage: tools/ci-tree-reuse.sh <main sha>
# Prints the database id of the run whose verdict can be reused, on stdout, or nothing.
# Says why on stderr. Always exits 0: any doubt prints nothing, and nothing means "run the suite".
#
# Reusable only when ALL of these hold:
#   - this commit is the one a single merged pull request put at main's head;
#   - a successful `test.yml` pull_request run exists at that pull request's final head, whose suite jobs RAN and passed
#     on its first attempt, with no red run or rerun at that head (not itself a reuse), created at most KOSMOS_REUSE_MAX_AGE_S seconds ago (default 21600, six hours);
#   - that run's checkout says which main it merged the head into, and that commit is in this main's history;
#   - merging the head into that main gives EXACTLY this commit's tree. So the same files, the workflow and its tests
#     included, have already passed. A push whose main moved between the run and the merge has another tree: it runs;
#   - the change adds no id of a commit that only the pull request's branch had. A rebase merge rewrites those, so a test
#     that replays one (browser-checks-pr-select-4119 does, by sha) would pass in the PR's clone and not in main's.
#   - that run had a `suite (shell macOS)` job (kosmos#9889: a pull request that changed only files the macOS
#     shell job does not open runs without one, and main's run is then the one that runs it);
#
# Why the same tree is enough: the branch's browser-check gates compare with main, so they ask more of the pull_request
# run. What equal trees do not cover is history, which a few tests read (a commit by sha, two files' last commits,
# origin/main's page); the rule on commit ids above is for the one of those a merge can change. What is lost is a second
# sample of the same files, which is how a flaky test shows.
# Measured 2026-11-30: main pushes were 27% of the day's node minutes, and 14 of 45 merges had a tree already tested.
#
# The tested tree is worked out again here, not read. GitHub's own merge of a pull request and git merge-tree gave the
# same tree for all 10 recent ones compared (2026-11-30).
#
# Weakest premise: the base is read from the run's own log (the line actions/checkout prints). A pull request of this
# repo could print a false one; it could as easily edit the workflow. This is not a security boundary, as #5488 is not.

set -u
SHA="${1:-}"
MAX_AGE="${KOSMOS_REUSE_MAX_AGE_S:-21600}"
REPO_NAME="${GH_REPO:-}"
say() { printf 'ci-tree-reuse: %s\n' "$*" >&2; }
sha40() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }

if ! sha40 "$SHA"; then say "no main sha given: run the suite"; exit 0; fi
case "$REPO_NAME" in */*) ;; *) say "GH_REPO is not set: run the suite"; exit 0 ;; esac
case "$MAX_AGE" in ''|*[!0-9]*) say "KOSMOS_REUSE_MAX_AGE_S is not a number: run the suite"; exit 0 ;; esac

heads="$(gh api "repos/$REPO_NAME/commits/$SHA/pulls" \
  --jq '.[] | select(.merged_at != null and .merge_commit_sha == "'"$SHA"'" and .base.ref == "main" and .head.repo.full_name == .base.repo.full_name) | .head.sha' 2>/dev/null)" \
  || { say "could not ask which pull request this is: run the suite"; exit 0; }
if ! sha40 "$heads"; then say "not the head of exactly one merged pull request of this repo: run the suite"; exit 0; fi
HEAD_SHA="$heads"

runs="$(gh run list --workflow test.yml --commit "$HEAD_SHA" --event pull_request \
  --limit 30 --json databaseId,headSha,createdAt,attempt,conclusion \
  --jq '[.[] | select(.headSha == "'"$HEAD_SHA"'" and .conclusion != "cancelled")]
        | if any(.[]; .conclusion != "success" or .attempt != 1) then empty else .[] end | "\(.databaseId) \((now - (.createdAt | fromdateiso8601)) | floor)"' 2>/dev/null)"
if [ -z "$runs" ]; then say "no pull request run at $HEAD_SHA, or one that is not green on its first attempt: run the suite"; exit 0; fi
read -r id age <<EOF
$runs
EOF
case "$id" in ''|*[!0-9]*) say "unexpected run id '$id': run the suite"; exit 0 ;; esac
case "$age" in ''|*[!0-9]*) say "unexpected age '$age' for run $id: run the suite"; exit 0 ;; esac
if [ "$age" -gt "$MAX_AGE" ]; then say "the green run $id is ${age}s old (over ${MAX_AGE}s): run the suite"; exit 0; fi

jobs="$(gh run view "$id" --json jobs --jq '.jobs[] | "\(.databaseId) \(.conclusion) \(.name)"' 2>/dev/null)" \
  || { say "could not read run $id's jobs: run the suite"; exit 0; }
scope_id=""; suites=0; mac_shell=0
while read -r jid concl name; do
  case "$name" in
    scope) scope_id="$jid" ;;
    # kosmos#10135: a pull request run split by KOSMOS_CI_NODE_SPLIT ran most node files on ubuntu and only the listed
    # ones on a Mac. Main's run is the full Mac run for that tree, so such a verdict is never reused.
    "suite (node linux"*|"suite (node macOS"*) say "run $id split the node files between ubuntu and a Mac (kosmos#10135): run the suite"; exit 0 ;;
    "suite ("*) suites=$((suites + 1)); case "$name" in "suite (shell macOS)") mac_shell=1 ;; esac; if [ "$concl" != success ]; then say "run $id's '$name' is $concl: run the suite"; exit 0; fi ;;
  esac
done <<EOF
$jobs
EOF
if [ "$suites" -lt 2 ]; then say "run $id did not run the suite itself: run the suite"; exit 0; fi
# kosmos#9889: a pull request that changed only files the macOS shell job does not open ran without `suite (shell macOS)`
# (tools/ci-no-mac-shell.sh). Main's run is the one that runs that job on the merged tree, so a verdict without it is
# never reused.
if [ "$mac_shell" != 1 ]; then say "run $id ran no 'suite (shell macOS)' job (kosmos#9889): run the suite"; exit 0; fi
case "$scope_id" in ''|*[!0-9]*) say "run $id has no scope job to read the merged base from: run the suite"; exit 0 ;; esac

# The read and the parse are told apart (kosmos#9526, 12-01): the first main push after this merged said "does not say
# one base" for a log that does say it, because the read failed inside the runner and its error went to /dev/null.
# A failed read now names itself and gh's first error line, so a decline says which of the two it was.
logerr="$(mktemp "${TMPDIR:-/tmp}/ci-tree-reuse-err.XXXXXXXXXX" 2>/dev/null)" || logerr=/dev/null
# kosmos#9526 (12-01, main run 46720385258): the runner's gh refuses a log that carries colour codes ("the response contains
# terminal escape sequences; pass --allow-escape-sequences to output it anyway"), and the scope log always does. An older
# gh has neither the check nor the flag, and would fail on it, so the flag is passed only when gh's own error asks for it.
readlog() { gh api "repos/$REPO_NAME/actions/jobs/$scope_id/logs" "$@" 2>"$logerr"; }
log="$(readlog)"; rc=$?
if [ "$rc" -ne 0 ] && grep -qF -- '--allow-escape-sequences' "$logerr" 2>/dev/null; then log="$(readlog --allow-escape-sequences)"; rc=$?; fi
if [ "$rc" -ne 0 ]; then
  # gh's first error line, cut and without control bytes (a colour code in an error must not reach the CI log).
  why="$(grep -m1 . "$logerr" 2>/dev/null | sed -E $'s/\033\\[[0-9;]*[A-Za-z]//g' | tr -d '\000-\037\177' | cut -c1-200)"
  if [ "$logerr" = /dev/null ]; then why="the error text could not be kept, so the read was not retried with --allow-escape-sequences"
  else rm -f "$logerr"; fi
  say "could not read run $id's scope log (job $scope_id): ${why:-no error text}: run the suite"; exit 0
fi
[ "$logerr" = /dev/null ] || rm -f "$logerr"
if [ -z "$log" ]; then say "run $id's scope log (job $scope_id) came back empty: run the suite"; exit 0; fi
base="$(printf '%s\n' "$log" | sed -nE "s/.*Merge $HEAD_SHA into ([0-9a-f]{40}).*/\1/p" | sort -u)"
if ! sha40 "$base"; then say "run $id's log does not say one base it merged: run the suite"; exit 0; fi
if ! git merge-base --is-ancestor "$base" "$SHA" 2>/dev/null; then say "$base is not in this main's history: run the suite"; exit 0; fi

# Not through a lazy fetch, which negotiates nothing and can download the head's whole history again.
GIT_NO_LAZY_FETCH=1 git cat-file -e "${HEAD_SHA}^{commit}" 2>/dev/null || git fetch -q --no-tags origin "$HEAD_SHA" 2>/dev/null \
  || { say "could not get $HEAD_SHA: run the suite"; exit 0; }
tested="$(git merge-tree --write-tree "$base" "$HEAD_SHA" 2>/dev/null)" \
  || { say "could not merge $HEAD_SHA into $base: run the suite"; exit 0; }
now_tree="$(git rev-parse "${SHA}^{tree}" 2>/dev/null)" || { say "could not read this commit's tree: run the suite"; exit 0; }
if ! sha40 "$tested" || [ "$tested" != "$now_tree" ]; then
  say "run $id tested another tree (main moved since): run the suite"; exit 0
fi

# Not the plan files: a proof names its commits, and no test replays one from there (#5488).
added="$(git diff --no-color --unified=0 "$base" "$SHA" -- . ':!.claude/plans' 2>/dev/null)" || { say "could not read the change: run the suite"; exit 0; }
while IFS= read -r c; do
  [ -n "$c" ] || continue
  # Every object the id could mean: a short one can name several, and any of them counts.
  for full in $(git rev-parse --disambiguate="$c" 2>/dev/null); do
    if git merge-base --is-ancestor "$full" "$HEAD_SHA" 2>/dev/null && ! git merge-base --is-ancestor "$full" "$SHA" 2>/dev/null; then
      say "the change names $c, a commit only the pull request's branch had: run the suite"; exit 0
    fi
  done
done <<EOF
$(printf '%s\n' "$added" | sed -n 's/^+//p' | grep -oE '[0-9a-f]{7,40}' | sort -u)
EOF

say "run $id (${age}s old) tested this exact tree: reusing its verdict"
printf '%s\n' "$id"
