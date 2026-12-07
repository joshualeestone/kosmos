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
# One line, always: a value from the pull request (a branch field, a hash) must never start a line of its own, or it
# could be read as a workflow command (::error, ::add-mask, ::stop-commands) by the job that prints this.
no() { printf 'proof check: %s\n' "$*" | tr '\r\n' '  ' | sed 's/ *$//'; echo; exit 1; }

[ -n "$dir" ] && [ -n "$base" ] && [ -n "$head" ] && [ -n "$branch" ] || no "usage: proof-check-10355.sh <repo dir> <base ref> <head sha> <branch>"
git -C "$dir" cat-file -e "${head}^{commit}" 2>/dev/null || no "cannot find the pull request's head commit $head (is the history fetched?)"
mb=$(git -C "$dir" merge-base "$base" "$head" 2>/dev/null) || no "cannot find where $head forked from $base (a shallow clone cannot: fetch full history)"

proof=".claude/plans/${branch}-pre-challenge.md"
# The proof is read into a file, not a variable: command substitution drops trailing blank lines, which the gate
# counts in a body's length (review 3).
tmp=$(mktemp) && pf=$(mktemp) || no "cannot make a temporary file"
trap 'rm -f "$tmp" "$pf"' EXIT
git -C "$dir" show "${head}:${proof}" > "$pf" 2>/dev/null || no "no review proof: $proof is not in the pull request. Run the review loop on this branch; it writes the proof."

# The proof is judged by the gate's own rules (pre-challenge-gate.sh in claude-setup): its front matter starts at the
# first line that is exactly --- and ends at the next, and every line of a field is returned (extract_field). Then,
# as the gate: a branch field naming this branch, a method of challenge-loop (or pre-challenge with an explicit
# override), a body of at least 15 lines carrying review markers, and the diff hash. A field on more than one line
# is refused here by name (the gate would refuse it as a mismatch). What it does NOT prove: that a review happened.
field() { awk -v key="$1" '/^---$/{if(f){exit}; f=1; next} f && $0 ~ "^"key":"{sub("^"key":[[:space:]]*",""); sub(/[[:space:]]*$/,""); print}' "$pf"; }
want=$(field diff_hash)
[ -n "$want" ] || no "the proof $proof has no diff_hash in its front matter"
one() { [ "$(printf '%s\n' "$2" | wc -l | tr -d ' ')" = 1 ] || no "the proof $proof has more than one $1 line; it must have exactly one"; }
one diff_hash "$want"
named=$(field branch)
[ -n "$named" ] || no "the proof $proof has no branch field"
one branch "$named"
[ "$named" = "$branch" ] || no "the proof $proof names branch '$named', not this pull request's branch '$branch'"
method=$(field method)
override=$(field explicit_override | tr '[:upper:]' '[:lower:]')
case "$method" in
  challenge-loop) ;;
  pre-challenge) case "$override" in true|yes) ;; *) no "the proof $proof has method pre-challenge with no explicit_override: true" ;; esac ;;
  *) no "the proof $proof has method '$method'; the gate accepts challenge-loop (or pre-challenge with an explicit override)" ;;
esac
lines=$(awk 'BEGIN{f=0; body=0} /^---$/{if(f){body=1; next} f=1; next} body{count++} END{print count+0}' "$pf")
[ "$lines" -ge 15 ] || no "the proof $proof has $lines lines of review after its front matter; the gate asks for at least 15"
awk 'BEGIN{f=0; body=0} /^---$/{if(f){body=1; next} f=1; next} body{print}' "$pf" \
  | grep -qE '\[(BLOCKER|WARNING|CONVENTION|NIT|STRENGTH)\]|No issues found|#### Iteration|### Final Ledger' \
  || no "the proof $proof has no review markers in its body (a rated finding, No issues found, an iteration or a final ledger)"

if command -v sha256sum >/dev/null 2>&1; then sum() { sha256sum | awk '{print $1}'; }
else sum() { shasum -a 256 | awk '{print $1}'; }; fi

# The diff goes to a file, not into a variable: command substitution drops NUL bytes (kosmos#1890).
hash_with() {  # $1: "" (git's own spelling), a length 7..16, or full
  local -a o=() d=()
  case "$1" in "") ;; full) d=(--full-index) ;; *) o=(-c "core.abbrev=$1") ;; esac
  git -C "$dir" --attr-source="$head" ${o[@]+"${o[@]}"} diff ${d[@]+"${d[@]}"} "${mb}...${head}" -- ":!${proof}" > "$tmp" 2>/dev/null || return 1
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
