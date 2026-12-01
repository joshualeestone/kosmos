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
#     on its first attempt (not itself a reuse, and not green only after a rerun), created at most KOSMOS_REUSE_MAX_AGE_S seconds ago (default 21600, six hours);
#   - that run's checkout says which main it merged the head into, and that commit is in this main's history;
#   - merging the head into that main gives EXACTLY this commit's tree. So the same files, the workflow and its tests
#     included, have already passed. A push whose main moved between the run and the merge has another tree: it runs.
#
# Why the same tree is enough: the branch's browser-check gates compare with main, so they ask more of the pull_request
# run; no test reads the GitHub event; and one test reads this repo's own history (tools.win-launcher-signin-6512, the
# order of two files' last commits), which a rebase merge keeps (searched 2026-11-30). What is lost is a second sample of
# the same files, which is how a flaky test shows.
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

runs="$(gh run list --workflow test.yml --commit "$HEAD_SHA" --event pull_request --status success \
  --limit 10 --json databaseId,headSha,createdAt,attempt \
  --jq '.[] | select(.headSha == "'"$HEAD_SHA"'" and .attempt == 1) | "\(.databaseId) \((now - (.createdAt | fromdateiso8601)) | floor)"' 2>/dev/null)"
if [ -z "$runs" ]; then say "no pull request run green on its first attempt at $HEAD_SHA: run the suite"; exit 0; fi
read -r id age <<EOF
$runs
EOF
case "$id" in ''|*[!0-9]*) say "unexpected run id '$id': run the suite"; exit 0 ;; esac
case "$age" in ''|*[!0-9]*) say "unexpected age '$age' for run $id: run the suite"; exit 0 ;; esac
if [ "$age" -gt "$MAX_AGE" ]; then say "the green run $id is ${age}s old (over ${MAX_AGE}s): run the suite"; exit 0; fi

jobs="$(gh run view "$id" --json jobs --jq '.jobs[] | "\(.databaseId) \(.conclusion) \(.name)"' 2>/dev/null)" \
  || { say "could not read run $id's jobs: run the suite"; exit 0; }
scope_id=""; suites=0
while read -r jid concl name; do
  case "$name" in
    scope) scope_id="$jid" ;;
    "suite ("*) suites=$((suites + 1)); if [ "$concl" != success ]; then say "run $id's '$name' is $concl: run the suite"; exit 0; fi ;;
  esac
done <<EOF
$jobs
EOF
if [ "$suites" -lt 2 ]; then say "run $id did not run the suite itself: run the suite"; exit 0; fi
case "$scope_id" in ''|*[!0-9]*) say "run $id has no scope job to read the merged base from: run the suite"; exit 0 ;; esac

base="$(gh api "repos/$REPO_NAME/actions/jobs/$scope_id/logs" 2>/dev/null \
  | sed -nE "s/.*Merge $HEAD_SHA into ([0-9a-f]{40}).*/\1/p" | sort -u)"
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

say "run $id (${age}s old) tested this exact tree: reusing its verdict"
printf '%s\n' "$id"
