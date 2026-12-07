#!/bin/bash
# kosmos#10355: does a pull request carry a review proof for its own diff?
#
#   bash tools/proof-check-10355.sh <repo dir> <base ref> <head sha> <branch>
#
# Exit 0 when .claude/plans/<branch>-pre-challenge.md at <head> holds a diff_hash equal to the hash of
#   git diff <merge-base of base and head>...<head> -- ':!<that proof>'
# the same computation the pre-PR gate makes on the author's computer (hooks/repo/pre-challenge-gate.sh in
# claude-setup), so a proof the gate accepted passes here. Exit 1, with one plain reason, otherwise. Every value
# arrives as an argument and is used as data, never pasted into a command.
#
# The base is the merge-base, not the base branch's tip, so main moving on after the fork changes nothing.
# On a mismatch the ids are also tried at 7 to 16 characters and in full, as the gate does (kosmos#6002): git sizes
# its abbreviation from the repository's object count, which differs between the author's clone and this one.
#
# What it proves and what it does not: that the proof's hash matches this diff. Not that a review happened; that
# is no weaker than the gate on the author's computer, which checks the same file.
set -u
dir=${1:-}; base=${2:-}; head=${3:-}; branch=${4:-}
no() { echo "proof check: $*"; exit 1; }

[ -n "$dir" ] && [ -n "$base" ] && [ -n "$head" ] && [ -n "$branch" ] || no "usage: proof-check-10355.sh <repo dir> <base ref> <head sha> <branch>"
git -C "$dir" cat-file -e "${head}^{commit}" 2>/dev/null || no "cannot find the pull request's head commit $head (is the history fetched?)"
mb=$(git -C "$dir" merge-base "$base" "$head" 2>/dev/null) || no "cannot find where $head forked from $base (a shallow clone cannot: fetch full history)"

proof=".claude/plans/${branch}-pre-challenge.md"
case "$branch" in
  */../*|../*|*/..|..) no "no review proof: the branch name '$branch' is not a name a proof file can have" ;;
esac
body=$(git -C "$dir" show "${head}:${proof}" 2>/dev/null) || no "no review proof: $proof is not in the pull request. Run the review loop on this branch; it writes the proof."

# The front matter is read exactly as the gate reads it (extract_field in pre-challenge-gate.sh): it starts at the
# first line that is exactly ---, ends at the next, and EVERY line of the field is returned. Two diff_hash lines are
# refused here by name (the gate would refuse them as a mismatch), so this check is never looser than the gate.
field() { printf '%s\n' "$body" | awk -v key="$1" '/^---$/{if(f){exit}; f=1; next} f && $0 ~ "^"key":"{sub("^"key":[[:space:]]*",""); sub(/[[:space:]]*$/,""); print}'; }
want=$(field diff_hash)
[ -n "$want" ] || no "the proof $proof has no diff_hash in its front matter"
[ "$(printf '%s\n' "$want" | wc -l | tr -d ' ')" = 1 ] || no "the proof $proof has more than one diff_hash line; it must have exactly one"
named=$(field branch)
[ -z "$named" ] || [ "$named" = "$branch" ] || no "the proof $proof names branch '$named', not this pull request's branch '$branch'"

if command -v sha256sum >/dev/null 2>&1; then sum() { sha256sum | awk '{print $1}'; }
else sum() { shasum -a 256 | awk '{print $1}'; }; fi

# The diff goes to a file, not into a variable: command substitution drops NUL bytes (kosmos#1890).
tmp=$(mktemp) || no "cannot make a temporary file"
trap 'rm -f "$tmp"' EXIT
hash_with() {  # $1: "" (git's own spelling), a length 7..16, or full
  local -a o=() d=()
  case "$1" in "") ;; full) d=(--full-index) ;; *) o=(-c "core.abbrev=$1") ;; esac
  git -C "$dir" ${o[@]+"${o[@]}"} diff ${d[@]+"${d[@]}"} "${mb}...${head}" -- ":!${proof}" > "$tmp" 2>/dev/null || return 1
  sum < "$tmp"
}

got=$(hash_with "") || no "cannot compute the diff of $head against its merge-base ${mb:0:12}"
[ -n "$got" ] || no "cannot compute the diff hash"
if [ "$got" = "$want" ]; then
  echo "proof check: $proof matches the diff of ${head:0:12} against ${mb:0:12} (diff_hash ${want:0:12})"
  exit 0
fi
for ids in 7 8 9 10 11 12 13 14 15 16 full; do
  if [ "$(hash_with "$ids")" = "$want" ]; then
    echo "proof check: $proof matches the diff of ${head:0:12} against ${mb:0:12}, with ids spelled '$ids' (kosmos#6002)"
    exit 0
  fi
done
no "the proof $proof does not match this pull request. Its diff_hash is $want; the diff of ${head:0:12} against ${mb:0:12} hashes to $got. A commit after the review changed the code: run the review loop again so it writes a new proof."
