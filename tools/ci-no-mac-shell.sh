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
# `skip` only when EVERY path the pull request changes (base...head, both sides of a rename) is one the macOS shell
# job was MEASURED not to open, with a plain-file mode on both sides, and none of them holds the word the LaunchAgents
# guard reserves. Any path not described below runs the job: a new folder, a shell file anywhere, an executable.
#
# The measurement (2026-12-06, main 6ba7b85465, on a Mac; the method, step by step, and the numbers are in
# .claude/plans/macshellrule-9889.md): each command of the macOS shell shard's list
# (`node tools/shell-shard.js list 1 1 mac`) was run on its own, in a plain environment, in a scratch tree with each
# tracked file's access time set to the past, and the files whose access time moved were listed. Controls: nothing
# running for 30 s opened 0 files; one `cat` opened exactly that file.
#   - 29 of the 30 tests of tools/shell-macos-only.txt, and the syntax checks (146 files), opened 202 of 14,228
#     tracked files between them: under tools/, install/, bin/, .githooks/, native-app/main.swift, 24 engine modules,
#     package.json, .github/workflows/test.yml, and one shell file each under android/ and deploy/.
#   - The 30th, tools/test-launchagent-leak-guard-3011.sh, opened 4,795: it searches the whole tree for the prefix
#     that guard reserves (leaving .claude/plans/ out). Hence the reserved-word check here, on every changed file.
# Not measured: the job itself runs that list through tools/run-tests.sh in a cut's shape. run-tests.sh also runs the
# browser-check and surface gates, which judge web/ and docs/browser-checks/; as read, they have no platform arm and
# run in every other suite job too, so leaving this job out does not drop them. A read through a clone (`cp -c`,
# `ditto`) or through git's objects (`git show`, `git grep <rev>`) does not move an access time, and neither does
# listing names; the tests were read for those, and as read none does it to the real tree.
# What that leaves, and is cleared here:
#   - .claude/plans/<plain name>.md : a plan or proof file (the same name rule as tools/ci-plans-only-reuse.sh, which
#     also refuses the goldencard-2519 plans a node test reads; the node jobs still run here, so that does not apply)
#   - release/whats-new-pool.json, web/whats-new.json, tools/node-macos-only.txt : named data and list files
#     (tools/test-release-detached.sh writes a pool of its own)
#   - a node test file: <name>.test.js at the root or in engine/ (the node part runs them)
#   - server.js
#   - anything under web/, ios/, android/, docs/ or test-support/ whose name does not end in .sh (a shell script with
#     no .sh name there IS cleared, and so is a name ending in .SH: tools.no-mac-shell-9889.test.js fails if test:shell ever syntax-checks one)
# NOT cleared, on purpose, though most of it was not opened: every engine module that is not a test (24 were opened,
# through require chains that can grow without a shell test changing), and everything under tools/, install/, bin/.
# Adding to the cleared list is a claim about what those tests open: measure again first (the plan has the steps), then
# change the folder arm below, the lists in tools.no-mac-shell-9889.test.js, the plan, and test.yml's comment.
#
# Every other suite job still runs, so the node tests still judge the change, and the push run on main after the merge
# runs the macOS shell job on the merged tree: tools/ci-tree-reuse.sh never reuses the verdict of a run that had no
# such job.
# Weakest premise: the cleared list is one measurement of the tests as they were. A macOS-only test that starts to
# open a cleared file makes it wrong, and nothing would notice until main's run.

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
  # A path git had to quote (a tab, a quote, a byte outside ASCII) starts with a double quote and matches nothing below.
  case "$f" in
    *.sh) say "$f is a shell file (the job checks the syntax of the ones test:shell lists): the job runs"; exit 0 ;;
    release/whats-new-pool.json|web/whats-new.json|tools/node-macos-only.txt|server.js) ;;
    .claude/plans/*)
      name="${f#.claude/plans/}"
      if [[ ! "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.md$ ]]; then say "$f is not a plain plan file: the job runs"; exit 0; fi ;;
    engine/*.test.js)
      name="${f#engine/}"
      if [[ ! "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.test\.js$ ]]; then say "$f is not a plain test file name: the job runs"; exit 0; fi ;;
    */*)
      case "$f" in
        web/*|ios/*|android/*|docs/*|test-support/*) ;;
        *) say "$f is not a file the macOS shell job was measured not to open: the job runs"; exit 0 ;;
      esac ;;
    *.test.js)
      if [[ ! "$f" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.test\.js$ ]]; then say "$f is not a plain test file name: the job runs"; exit 0; fi ;;
    *) say "$f is not a file the macOS shell job was measured not to open: the job runs"; exit 0 ;;
  esac
  # A deleted file has nothing to search.
  [ "$nm" = 000000 ] || files="$files$f
"
done <<EOF
$changed
EOF

# The word the LaunchAgents guard reserves (tools/lib/launchagent-leak-guard.sh spells it). It is put together here in
# two pieces, because that guard's own test counts every tracked file that spells it, this one included. Its test
# leaves .claude/plans/ out, so only the other files matter. Each changed file is searched on its own, at the head.
# git grep: 0 = found, 1 = not found, anything else = it could not search, which must not read as clean.
RESERVED='zz-live''check'
while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in .claude/plans/*) continue ;; esac
  git grep -q -F "$RESERVED" "$HEAD" -- "$f" 2>/dev/null; rc=$?
  if [ "$rc" = 0 ]; then say "$f holds the word the LaunchAgents guard reserves: the job runs"; exit 0; fi
  if [ "$rc" != 1 ]; then say "could not search $f (git grep exit $rc): the job runs"; exit 0; fi
done <<EOF
$files
EOF

say "every changed file is one the macOS shell job was measured not to open: suite (shell macOS) is left out"
printf 'skip\n'
