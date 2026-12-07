#!/bin/bash
# kosmos#10355: tools/proof-check-10355.sh, the CI check that a pull request's review proof matches its own diff.
# Each arm builds a throwaway repository with a "main" and a branch, then asks the check for a verdict.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
CHECK="$HERE/proof-check-10355.sh"
T=$(mktemp -d "${TMPDIR:-/tmp}/proofcheck.XXXXXX")
trap 'rm -rf "${T:?}"' EXIT
pass=0; fail=0
ok() { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); echo "FAIL: $*"; }

g() { git -C "$R" -c user.name=t -c user.email=t@t -c commit.gpgsign=false "$@"; }

# A repository with main at one commit and branch $1 forked from it, holding one change.
mkrepo() {
  R="$T/$1-$RANDOM"; mkdir -p "$R"
  git init -q -b main "$R"
  printf 'one\n' > "$R/a.txt"; g add a.txt; g commit -q -m base
  g switch -q -c "$1"
  printf 'one\ntwo\n' > "$R/a.txt"; printf 'new\n' > "$R/b.txt"; g add a.txt b.txt; g commit -q -m change
}

# Write the proof the way a writer does: hash git diff main...HEAD without the proof, in git's own spelling.
proof() {
  local br=$1 branch_field=${2:-$1} h
  mkdir -p "$(dirname "$R/.claude/plans/${br}-pre-challenge.md")"
  h=$(g diff "main...HEAD" -- ":!.claude/plans/${br}-pre-challenge.md" | shasum -a 256 | awk '{print $1}')
  printf -- '---\nbranch: %s\nmethod: challenge-loop\ndiff_hash: %s\n---\nreviewed\n' "$branch_field" "$h" \
    > "$R/.claude/plans/${br}-pre-challenge.md"
  g add .claude/plans; g commit -q -m proof
}

verdict() {  # $1 branch; prints exit code then output
  local out rc
  out=$(bash "$CHECK" "$R" main "$(g rev-parse HEAD)" "$1" 2>&1); rc=$?
  printf '%s|%s' "$rc" "$out"
}

expect() {  # $1 label, $2 wanted rc, $3 text the output must hold, $4 the verdict
  local rc=${4%%|*} out=${4#*|}
  if [ "$rc" = "$2" ] && printf '%s' "$out" | grep -qF -- "$3"; then ok; else bad "$1: wanted rc $2 and '$3', got rc $rc: $out"; fi
}

# 1. A good proof passes.
mkrepo good; proof good
expect "a matching proof" 0 "matches" "$(verdict good)"

# 2. No proof at all is red.
mkrepo none
expect "no proof" 1 "no review proof" "$(verdict none)"

# 3. A change after the proof was written makes it stale: red, and the reason names both hashes.
mkrepo stale; proof stale
printf 'later\n' >> "$R/a.txt"; g add a.txt; g commit -q -m "after the review"
expect "a stale proof" 1 "does not match" "$(verdict stale)"

# 4. A proof for another branch is red.
mkrepo other; proof other someone-else
expect "a proof naming another branch" 1 "names branch" "$(verdict other)"

# 5. main moving on after the fork does not change the verdict (the base is the merge-base).
mkrepo moved; proof moved
g switch -q main; printf 'z\n' > "$R/z.txt"; g add z.txt; g commit -q -m "main moved"; g switch -q moved
expect "main moved after the fork" 0 "matches" "$(verdict moved)"

# 6. Editing only the proof file after hashing keeps it valid (the proof is outside its own hash).
mkrepo self; proof self
printf 'more notes\n' >> "$R/.claude/plans/self-pre-challenge.md"; g add .claude/plans; g commit -q -m notes
expect "a later edit of the proof alone" 0 "matches" "$(verdict self)"

# 7. A proof with no diff_hash line is red.
mkrepo nohash; proof nohash
sed -i.bak '/^diff_hash:/d' "$R/.claude/plans/nohash-pre-challenge.md"; rm -f "$R/.claude/plans/nohash-pre-challenge.md.bak"
g add .claude/plans; g commit -q -m "drop the hash"
expect "a proof with no diff_hash" 1 "no diff_hash" "$(verdict nohash)"

# 8. A branch name with shell syntax in it is data, not code.
mkrepo 'semi-x'; proof 'semi-x'
expect "control: an ordinary dashed name" 0 "matches" "$(verdict 'semi-x')"
expect "a name that would run code if pasted" 1 "no review proof" "$(verdict 'x;touch '"$T"'/pwned')"
[ -e "$T/pwned" ] && bad "the branch name ran as a command" || ok

# 9. A head the repository does not have is red, never green.
mkrepo gone; proof gone
out=$(bash "$CHECK" "$R" main 0000000000000000000000000000000000000000 gone 2>&1); rc=$?
expect "an unknown head" 1 "cannot" "$rc|$out"

# 10. A proof written with ids in full (--full-index) passes through the gate's ids fallback, and says so.
mkrepo fullids; mkdir -p "$R/.claude/plans"
h=$(g diff --full-index "main...HEAD" -- ':!.claude/plans/fullids-pre-challenge.md' | shasum -a 256 | awk '{print $1}')
printf -- '---\nbranch: fullids\nmethod: challenge-loop\ndiff_hash: %s\n---\n' "$h" > "$R/.claude/plans/fullids-pre-challenge.md"
g add .claude/plans; g commit -q -m proof
expect "ids spelled in full" 0 "spelled 'full'" "$(verdict fullids)"

# 11. Two diff_hash lines are refused by name, even when the first one is right.
mkrepo twice; proof twice
sed -i.bak 's/^diff_hash: \(.*\)$/diff_hash: \1\
diff_hash: 0000000000000000000000000000000000000000000000000000000000000000/' "$R/.claude/plans/twice-pre-challenge.md"
rm -f "$R/.claude/plans/twice-pre-challenge.md.bak"; g add .claude/plans; g commit -q -m "second hash"
expect "two diff_hash lines" 1 "more than one diff_hash" "$(verdict twice)"

# 12. A diff_hash only in the body, outside the front matter, does not count.
mkrepo bodyhash; proof bodyhash
f="$R/.claude/plans/bodyhash-pre-challenge.md"; h=$(sed -n 's/^diff_hash: //p' "$f")
printf -- '---\nbranch: bodyhash\nmethod: challenge-loop\n---\ndiff_hash: %s\n' "$h" > "$f"; g add .claude/plans; g commit -q -m "hash moved to the body"
expect "a diff_hash outside the front matter" 1 "no diff_hash" "$(verdict bodyhash)"

# 13. A branch name with a slash and a dot is an ordinary branch.
mkrepo 'feat/x.y'; proof 'feat/x.y'
expect "a branch name with a slash" 0 "matches" "$(verdict 'feat/x.y')"

# 14. Front matter after a blank first line is read, as the gate reads it.
mkrepo lead; proof lead
f="$R/.claude/plans/lead-pre-challenge.md"; { printf '\n'; cat "$f"; } > "$f.new"; mv "$f.new" "$f"
g add .claude/plans; g commit -q -m "leading blank line"
expect "front matter after a blank line" 0 "matches" "$(verdict lead)"

# 15. A stacked branch: forked from another branch, judged against main as the gate hashes it.
mkrepo stackbase; g switch -q -c stacked; printf 'top\n' > "$R/c.txt"; g add c.txt; g commit -q -m top
proof stacked
expect "a stacked branch against main" 0 "matches" "$(verdict stacked)"

# 16. A name with shell syntax and no slash, run from a folder where the attack would leave a file.
mkrepo inj; proof inj
out=$(cd "$T" && bash "$CHECK" "$R" main "$(g rev-parse HEAD)" 'x;touch${IFS}PWNED16' 2>&1); rc=$?
expect "a shell-syntax name with no slash" 1 "no review proof" "$rc|$out"
[ -e "$T/PWNED16" ] && bad "the slashless name ran as a command" || ok

echo "proof-check-10355 tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ] && [ "$pass" -eq 19 ] || { echo "expected 19 passes and 0 failures"; exit 1; }
