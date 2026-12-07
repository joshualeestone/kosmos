#!/usr/bin/env bash
# kosmos#9889: may this pull request's run leave out `suite (shell macOS)`, the one suite job that always takes a
# hosted Mac?
#
# Usage: tools/ci-no-mac-shell.sh <base ref> <head sha>
# Prints `skip` on stdout when the job can be left out, or nothing. Says why on stderr. Always exits 0: any doubt
# prints nothing, and nothing means the job runs.
#
# Why: measured 2026-12-06 (numbers on the card), the five hosted Macs were busy for 392 of 395 minutes and a job
# waited a median of 126 minutes for one. A pull request that changed two What's New files waited 4 h 54 min for
# this one job, and the release cut waited on that pull request.
#
# `skip` only when EVERY path the pull request changes (base...head, both sides of a rename) is one of the files
# NAMED below, with a plain-file mode on both sides, and none of them holds the word the LaunchAgents guard reserves.
# Files are named, never matched by extension: a list or data file is safe only when no command in the macOS shell
# job reads it, and that was read file by file (see the plan), not assumed.
#
# What the macOS shell job runs: the commands in tools/shell-macos-only.txt and every syntax-only check. Read on
# 2026-12-06, each of the 30 listed tests builds its own fixtures under a temp folder; the one that searches the
# whole tree is tools/test-launchagent-leak-guard-3011.sh (a `git grep` for the prefix that guard reserves, which leaves .claude/plans/
# out), hence the reserved-word check. The syntax checks read shell files, and none is named here.
#   - .claude/plans/<plain name>.md : a plan or proof file (the same rule as tools/ci-plans-only-reuse.sh)
#   - release/whats-new-pool.json, web/whats-new.json : read by node tests and the release tools, by no macOS shell
#     test (tools/test-release-detached.sh writes a pool of its own)
#   - tools/node-macos-only.txt : read by the node part (tools/node-shard.js), which still runs
# Adding a name here is a claim about what those tests read: read them again first.
#
# Every other suite job still runs, so the node tests that read these files still judge the change, and the push run
# on main after the merge runs the macOS shell job on the merged tree: tools/ci-tree-reuse.sh never reuses the verdict
# of a run that had no such job.
# Weakest premise: the list is a reading of the tests as they were. A new macOS-only test that reads one of these
# files makes it wrong, and nothing here would notice until main's run.

set -u
BASE="${1:-}"; HEAD="${2:-}"
say() { printf 'ci-no-mac-shell: %s\n' "$*" >&2; }
if [ -z "$BASE" ] || [ -z "$HEAD" ]; then say "no base ref or head sha given: the job runs"; exit 0; fi
for rev in "$BASE" "$HEAD"; do
  if ! git cat-file -e "${rev}^{commit}" 2>/dev/null; then say "$rev is not a commit in this clone: the job runs"; exit 0; fi
done
if ! mb="$(git merge-base --all "$BASE" "$HEAD" 2>/dev/null)" || [ -z "$mb" ]; then say "no merge base of $BASE and $HEAD: the job runs"; exit 0; fi
# Two merge bases (a criss-cross history): a diff from either one could leave out a file the other side changed.
case "$mb" in *"
"*) say "more than one merge base of $BASE and $HEAD: the job runs"; exit 0 ;; esac
if ! changed="$(git diff --no-renames --raw "$mb" "$HEAD" 2>/dev/null)"; then say "could not diff $mb..$HEAD: the job runs"; exit 0; fi
if [ -z "$changed" ]; then say "the pull request changes nothing: the job runs"; exit 0; fi

TAB="$(printf '\t')"
files=""
while IFS= read -r line; do
  # --raw: ":<old mode> <new mode> <old blob> <new blob> <status>\t<path>". Plain file (100644) or absent on each side.
  f="${line#*$TAB}"; meta="${line%%$TAB*}"; meta="${meta#:}"
  om="${meta%% *}"; rest="${meta#* }"; nm="${rest%% *}"
  case "$om:$nm" in
    100644:100644|000000:100644|100644:000000) ;;
    *) say "$f is not a plain file on both sides (mode $om to $nm): the job runs"; exit 0 ;;
  esac
  case "$f" in
    release/whats-new-pool.json|web/whats-new.json|tools/node-macos-only.txt) ;;
    .claude/plans/*)
      name="${f#.claude/plans/}"
      if [[ ! "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.md$ ]]; then say "$f is not a plain plan file: the job runs"; exit 0; fi ;;
    *) say "$f is not one of the named files: the job runs"; exit 0 ;;
  esac
  # A deleted file has nothing to search.
  [ "$nm" = 000000 ] || files="$files$f
"
done <<EOF
$changed
EOF

# The word the LaunchAgents guard reserves (tools/lib/launchagent-leak-guard.sh spells it). It is put together here in
# two pieces, because that guard's own test counts every tracked file that spells it, this one included.
RESERVED='zz-live''check'
# Each changed file is searched on its own, at the head. Its test leaves .claude/plans/ out, so only the other names matter.
# git grep: 0 = found, 1 = not found, anything else = it could not search, which must not read as clean.
while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in .claude/plans/*) continue ;; esac
  git grep -q -F "$RESERVED" "$HEAD" -- "$f" 2>/dev/null; rc=$?
  if [ "$rc" = 0 ]; then say "$f holds the word the LaunchAgents guard reserves: the job runs"; exit 0; fi
  if [ "$rc" != 1 ]; then say "could not search $f (git grep exit $rc): the job runs"; exit 0; fi
done <<EOF
$files
EOF

say "every changed file is a named plan, list or data file: suite (shell macOS) is left out"
printf 'skip\n'
