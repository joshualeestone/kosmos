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
  R="$T/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '_')-$RANDOM"; mkdir -p "$R"
  git init -q -b main "$R"
  printf 'one\n' > "$R/a.txt"; g add a.txt; g commit -q -m base
  g switch -q -c "$1"
  printf 'one\ntwo\n' > "$R/a.txt"; printf 'new\n' > "$R/b.txt"; g add a.txt b.txt; g commit -q -m change
}

# The body a review loop writes: at least 15 lines, with review markers (the gate's two body rules).
BODY='## Review

#### Iteration 1
- [WARNING] a finding, fixed
- [NIT] a wording change, fixed

#### Iteration 2
No issues found

### Final Ledger
| round | findings |
|---|---|
| 1 | 2 |
| 2 | 0 |

Converged.
'

# Write a proof: $1 branch, then optional overrides. key=value replaces (or adds) a front-matter line, key=DROP
# removes it, ids=<n|full> hashes with that id spelling, body=<text> replaces the body. Hashes git diff main...HEAD.
proof() {
  local br=$1; shift
  local f="$R/.claude/plans/${br}-pre-challenge.md" ids="" body="$BODY" h kv k e skip
  local -a extra=() fm
  for kv in "$@"; do
    case "$kv" in ids=*) ids=${kv#ids=} ;; body=*) body=${kv#body=} ;; *) extra+=("$kv") ;; esac
  done
  mkdir -p "$(dirname "$f")"
  case "$ids" in
    "") h=$(g diff "main...HEAD" -- ":!.claude/plans/${br}-pre-challenge.md" | shasum -a 256 | awk '{print $1}') ;;
    full) h=$(g diff --full-index "main...HEAD" -- ":!.claude/plans/${br}-pre-challenge.md" | shasum -a 256 | awk '{print $1}') ;;
    *) h=$(g -c "core.abbrev=$ids" diff "main...HEAD" -- ":!.claude/plans/${br}-pre-challenge.md" | shasum -a 256 | awk '{print $1}') ;;
  esac
  fm=("branch: $br" "method: challenge-loop" "diff_hash: $h")
  {
    echo '---'
    for kv in "${fm[@]}"; do
      k=${kv%%:*}; skip=0
      for e in ${extra[@]+"${extra[@]}"}; do [ "${e%%=*}" = "$k" ] && skip=1; done
      [ "$skip" = 1 ] || echo "$kv"
    done
    for e in ${extra[@]+"${extra[@]}"}; do
      [ "${e#*=}" = DROP ] || printf '%s: %s\n' "${e%%=*}" "${e#*=}"
    done
    echo '---'
    printf '%s' "$body"
  } > "$f"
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

# 3. A change after the proof was written makes it stale.
mkrepo stale; proof stale
printf 'later\n' >> "$R/a.txt"; g add a.txt; g commit -q -m "after the review"
expect "a stale proof" 1 "does not match" "$(verdict stale)"

# 4. A proof for another branch is red.
mkrepo other; proof other "branch=someone-else"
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
mkrepo nohash; proof nohash "diff_hash=DROP"
expect "a proof with no diff_hash" 1 "no diff_hash" "$(verdict nohash)"

# 8. A name with shell syntax is data. The trailing ;# keeps an injected command's own path clean, so the file
#    check below sees it if the name were ever run.
mkrepo inj8; proof inj8
out=$(cd "$T" && bash "$CHECK" "$R" main "$(g rev-parse HEAD)" 'x;touch${IFS}PWNED8;#' 2>&1); rc=$?
expect "a shell-syntax name" 1 "no review proof" "$rc|$out"
[ -e "$T/PWNED8" ] && bad "the branch name ran as a command" || ok

# 9. A head the repository does not have is red, never green.
mkrepo gone; proof gone
out=$(bash "$CHECK" "$R" main 0000000000000000000000000000000000000000 gone 2>&1); rc=$?
expect "an unknown head" 1 "cannot" "$rc|$out"

# 10. A proof written with ids in full (--full-index) passes through the gate's ids fallback, and says so.
mkrepo fullids; proof fullids "ids=full"
expect "ids spelled in full" 0 "spelled 'full'" "$(verdict fullids)"

# 11. And one abbreviated at 12 characters, which a clone with more objects writes.
mkrepo ids12; proof ids12 "ids=12"
expect "ids abbreviated at 12" 0 "spelled '12'" "$(verdict ids12)"

# 12. Two diff_hash lines are refused by name, even when the first one is right.
mkrepo twice; proof twice
sed -i.bak 's/^diff_hash: \(.*\)$/diff_hash: \1\
diff_hash: 0000000000000000000000000000000000000000000000000000000000000000/' "$R/.claude/plans/twice-pre-challenge.md"
rm -f "$R/.claude/plans/twice-pre-challenge.md.bak"; g add .claude/plans; g commit -q -m "second hash"
expect "two diff_hash lines" 1 "more than one diff_hash" "$(verdict twice)"

# 13. A diff_hash only in the body, outside the front matter, does not count.
mkrepo bodyhash; proof bodyhash "diff_hash=DROP"
printf 'diff_hash: %064d\n' 0 >> "$R/.claude/plans/bodyhash-pre-challenge.md"; g add .claude/plans; g commit -q -m "hash in the body"
expect "a diff_hash outside the front matter" 1 "no diff_hash" "$(verdict bodyhash)"

# 14. A branch name with a slash and a dot is an ordinary branch.
mkrepo 'feat/x.y'; proof 'feat/x.y'
expect "a branch name with a slash" 0 "matches" "$(verdict 'feat/x.y')"

# 15. Front matter after a blank first line is read, as the gate reads it.
mkrepo lead; proof lead
f="$R/.claude/plans/lead-pre-challenge.md"; { printf '\n'; cat "$f"; } > "$f.new"; mv "$f.new" "$f"
g add .claude/plans; g commit -q -m "leading blank line"
expect "front matter after a blank line" 0 "matches" "$(verdict lead)"

# 16. A stacked branch: its proof hashes against main (as the gate does), so the stacked base's change is in it.
#     Control: the same proof hashed against the stacked base only is red.
mkrepo stackbase; g switch -q -c stacked; printf 'top\n' > "$R/c.txt"; g add c.txt; g commit -q -m top
proof stacked
expect "a stacked branch, hashed against main" 0 "matches" "$(verdict stacked)"
h=$(g diff "stackbase...HEAD" -- ':!.claude/plans/stacked-pre-challenge.md' | shasum -a 256 | awk '{print $1}')
sed -i.bak "s/^diff_hash: .*/diff_hash: $h/" "$R/.claude/plans/stacked-pre-challenge.md"; rm -f "$R/.claude/plans/stacked-pre-challenge.md.bak"
g add .claude/plans; g commit -q -m "hashed against the stacked base"
expect "a stacked branch, hashed against its stacked base only" 1 "does not match" "$(verdict stacked)"

# 17. A slashless shell-syntax name, run from a folder where the attack would leave a file.
mkrepo inj17; proof inj17
out=$(cd "$T" && bash "$CHECK" "$R" main "$(g rev-parse HEAD)" 'x;touch${IFS}PWNED17;#' 2>&1); rc=$?
expect "a slashless shell-syntax name" 1 "no review proof" "$rc|$out"
[ -e "$T/PWNED17" ] && bad "the slashless name ran as a command" || ok

# 18. The gate's other rules. No branch field:
mkrepo nobranch; proof nobranch "branch=DROP"
expect "no branch field" 1 "no branch field" "$(verdict nobranch)"
# a method the gate does not accept:
mkrepo meth; proof meth "method=vibes"
expect "a method the gate refuses" 1 "has method 'vibes'" "$(verdict meth)"
# pre-challenge without the override, then with it:
mkrepo prech; proof prech "method=pre-challenge"
expect "pre-challenge with no override" 1 "no explicit_override" "$(verdict prech)"
mkrepo prech2; proof prech2 "method=pre-challenge" "explicit_override=true"
expect "pre-challenge with the override" 0 "matches" "$(verdict prech2)"
# a body under 15 lines:
mkrepo short; proof short "body=[WARNING] one line
"
expect "a short body" 1 "at least 15" "$(verdict short)"
# 16 lines with no review markers:
mkrepo nomark; proof nomark "body=$(printf 'line\n%.0s' 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16)"
expect "a body with no markers" 1 "no review markers" "$(verdict nomark)"

# 19. Two branch lines are refused, and the refusal does not print the value (arm 21 tests the flattening itself).
mkrepo cmdinj; proof cmdinj
sed -i.bak 's/^branch: cmdinj$/branch: cmdinj\
branch: ::error title=ok::spoofed/' "$R/.claude/plans/cmdinj-pre-challenge.md"; rm -f "$R/.claude/plans/cmdinj-pre-challenge.md.bak"
g add .claude/plans; g commit -q -m "two branch lines"
v=$(verdict cmdinj)
expect "two branch lines" 1 "more than one branch" "$v"
printf '%s\n' "${v#*|}" | grep -q '^::' && bad "a line of the output starts a workflow command: ${v#*|}" || ok

# 20. The pull request's own .gitattributes decide how its diff is drawn, as in the author's worktree, even though
#     the job's checkout is main (switched to here, so the worktree holds main's attributes, none).
mkrepo attrs; printf 'a.txt -diff\n' > "$R/.gitattributes"; g add .gitattributes; g commit -q -m attrs
proof attrs; hd=$(g rev-parse HEAD); g switch -q main
out=$(bash "$CHECK" "$R" main "$hd" attrs 2>&1); rc=$?
expect "a branch that adds .gitattributes, judged from main's checkout" 0 "matches" "$rc|$out"

# 21. A two-line method is printed in its refusal: still on one line, so it cannot start a workflow command.
mkrepo methinj; proof methinj
sed -i.bak 's/^method: challenge-loop$/method: x\
method: ::error title=ok::spoofed/' "$R/.claude/plans/methinj-pre-challenge.md"; rm -f "$R/.claude/plans/methinj-pre-challenge.md.bak"
g add .claude/plans; g commit -q -m "two method lines"
v=$(verdict methinj)
expect "two method lines" 1 "has method" "$v"
printf '%s\n' "${v#*|}" | grep -q '^::' && bad "a line of the output starts a workflow command: ${v#*|}" || ok

# 22. The body's length is counted as the gate counts it, trailing blank lines included: 14 lines and 3 blank ones.
L14='[WARNING] one'
for i in 2 3 4 5 6 7 8 9 10 11 12 13 14; do L14="$L14
line $i"; done
mkrepo trail; proof trail "body=$L14


"
expect "14 lines and 3 trailing blank lines" 0 "matches" "$(verdict trail)"

# 23. The edge: exactly 15 lines passes, 14 is refused.
mkrepo edge15; proof edge15 "body=$L14
line 15
"
expect "exactly 15 lines" 0 "matches" "$(verdict edge15)"
mkrepo edge14; proof edge14 "body=$L14
"
expect "14 lines" 1 "has 14 lines" "$(verdict edge14)"

echo "proof-check-10355 tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ] && [ "$pass" -eq 34 ] || { echo "expected 34 passes and 0 failures"; exit 1; }
