#!/bin/bash
# kosmos#10866: .githooks/pre-push refuses a push whose new commits carry an entry of the private word list in an
# added line, a commit message, a changed path or the pushed ref's name, and says where without saying the entry.
# A throwaway repo with an origin, the hook and tools/lib/private-words-push.sh copied in, and a stand-in for the
# fleet's matcher that speaks its interface (`scan NAME FILE ...`, `hit <name> <line> <row>`, exit 0, 3 or 4). The
# list holds one made-up word. Every refusal has a passing twin, and no output ever holds the word.
#   bash tools/test-prepush-private-words-10866.sh
set -u
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
unset GIT_SSH_COMMAND GIT_SSH KOSMOS_BCG_BASE FLEET_PRIVATE_WORDS_OK
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/prepush-privwords-10866.XXXXXXXXXX")"
trap 'chmod -R u+w "$T" 2>/dev/null; rm -rf "$T"' EXIT
mkdir -p "$T/tmp"; export TMPDIR="$T/tmp"    # the hook's scratch folders land here, so step 12 can count them
fails=0
ok() { printf 'OK    %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fails=$((fails + 1)); }

W=zorblax                                   # the listed word; made up, so it can be written here
mkdir -p "$T/private"
printf '# a comment line\nunrelatedentry\n%s\n' "$W" > "$T/private/words"; chmod 600 "$T/private/words"
export FLEET_PRIVATE_WORDS="$T/private/words" FLEET_PRIVATE_WORDS_LOG="$T/log/fleet-private-words.log"

# The stand-in matcher: whole-word, case-folded, one `hit` line per entry per line, never the entry itself.
cat > "$T/matcher.sh" <<'SH'
#!/bin/bash
[ "${1:-}" = scan ] || exit 2; shift
L="${FLEET_PRIVATE_WORDS:?}"
[ -f "$L" ] || { echo "fleet-private-words: the private word list ($L) is missing" >&2; exit 4; }
hits=0
while [ "$#" -ge 2 ]; do
  name=$1; f=$2; shift 2
  [ -r "$f" ] || exit 2
  row=0
  while IFS= read -r w; do
    row=$((row + 1))
    case "$w" in ''|'#'*) continue ;; esac
    while IFS=: read -r ln _; do echo "hit $name $ln $row"; hits=$((hits + 1)); done < <(grep -n -i -w -F -- "$w" "$f")
  done < "$L"
done
[ "$hits" -gt 0 ] && exit 3 || exit 0
SH
export FLEET_PRIVATE_WORDS_TOOL="$T/matcher.sh"

git init -q --bare "$T/origin.git"
git init -q -b main "$T/w"
cd "$T/w" || exit 1
git config user.email t@example.com; git config user.name t
mkdir -p tools/lib .githooks
cp "$REPO/.githooks/pre-push" .githooks/pre-push
cp "$REPO/tools/lib/private-words-push.sh" tools/lib/
printf 'base line\nan old %s line already on origin\n' "$W" > old.txt
git add -A && git commit -qm base
git remote add origin "$T/origin.git"
git push -q --no-verify origin main
git fetch -q origin

Z=0000000000000000000000000000000000000000
# The hook as git calls it: "<local ref> <local sha> <remote ref> <remote sha>" per pushed ref.
hook() {   # hook <local branch> [<remote ref name>] [<remote sha>]
  printf 'refs/heads/%s %s refs/heads/%s %s\n' "$1" "$(git rev-parse "$1")" "${2:-$1}" "${3:-$Z}" \
    | bash .githooks/pre-push origin "$T/origin.git" > "$T/out" 2>&1
}
noword() { if grep -qi "$W" "$T/out"; then bad "$1: the output holds the listed word"; fi; }

# 1. A clean branch passes, quietly.
git checkout -qb clean main
printf 'nothing to see\n' > a.txt; git add a.txt; git commit -qm 'a clean change'
if hook clean && [ ! -s "$T/out" ]; then ok 'a clean push passes with nothing said'
else bad 'a clean push was refused or spoke: '"$(cat "$T/out")"; fi

# 2. An added line with the word is refused, naming the file and line and the row, never the word.
git checkout -qb addedline main
printf 'one\ntwo\nthe %s demo\n' "$W" > b.txt; git add b.txt; git commit -qm 'a change'
if hook addedline; then bad 'an added line with a listed word was let through'
elif grep -q 'refused: b.txt, line 3 (added in commit [0-9a-f]*) holds entry 3 of the private word list' "$T/out"; then ok 'an added line is refused, by file, line and row'
else bad 'refused, but not as file, line and row: '"$(cat "$T/out")"; fi
noword 'added line'
# ...and a word in the same sense but inside a longer word is not an entry (the twin).
git checkout -qb longer main
printf '%sian thing\n' "$W" > c.txt; git add c.txt; git commit -qm 'a change'
if hook longer; then ok 'the word inside a longer word passes'; else bad 'a longer word was refused: '"$(cat "$T/out")"; fi

# 3. A commit message with the word is refused, naming the commit.
git checkout -qb message main
printf 'x\n' > d.txt; git add d.txt; git commit -qm "for the $W demo"
m=$(git rev-parse --short HEAD)
if hook message; then bad 'a commit message with a listed word was let through'
elif grep -q "refused: the message of commit $m holds entry 3" "$T/out"; then ok 'a commit message is refused, naming its commit'
else bad 'refused, but not naming the commit: '"$(cat "$T/out")"; fi
noword 'commit message'

# 4. A branch name with the word is refused, without printing the name.
git checkout -qb "demo-$W" main
printf 'x\n' > e.txt; git add e.txt; git commit -qm 'a change'
if hook "demo-$W"; then bad 'a branch name with a listed word was let through'
elif grep -q 'refused: the name of a pushed branch or tag holds entry 3' "$T/out"; then ok 'a branch name is refused, without its name'
else bad 'refused, but not as the branch name: '"$(cat "$T/out")"; fi
noword 'branch name'

# 5. A changed path with the word is refused, and its added lines are reported without the path.
git checkout -qb path main
mkdir -p "for-$W"; printf 'plain\n' > "for-$W/f.txt"; git add -A; git commit -qm 'a change'
if hook path; then bad 'a path with a listed word was let through'
elif grep -q 'refused: the path of a changed file holds entry 3' "$T/out"; then ok 'a changed path is refused, without the path'
else bad 'refused, but not as the path: '"$(cat "$T/out")"; fi
noword 'changed path'
git checkout -qb pathline main
mkdir -p "for-$W"; printf '%s inside\n' "$W" > "for-$W/g.txt"; git add -A; git commit -qm 'a change'
hook pathline
if grep -q 'a line added in commit [0-9a-f]*, in a file whose path holds a listed entry too' "$T/out"; then ok 'a hit inside a listed path is reported without the path'
else bad 'a hit inside a listed path was not reported without its path: '"$(cat "$T/out")"; fi
noword 'line inside a listed path'

# 6. A word only in a line already on origin is not this push's: an edit beside it passes.
git checkout -qb oldword main
printf 'base line changed\nan old %s line already on origin\n' "$W" > old.txt; git add old.txt; git commit -qm 'a change'
if hook oldword; then ok 'a word already on origin, untouched, passes'; else bad 'a word already on origin was refused: '"$(cat "$T/out")"; fi

# 7. Only the commits this push sends are read: a branch already pushed, with one new clean commit on top, passes
# when the remote sha is given, and its earlier listed commit is not read again.
git checkout -qb pushed main
printf 'the %s demo\n' "$W" > h.txt; git add h.txt; git commit -qm 'a change'
git push -q --no-verify origin pushed; git fetch -q origin
before=$(git rev-parse pushed)
printf 'clean\n' > i.txt; git add i.txt; git commit -qm 'a clean change'
if hook pushed pushed "$before"; then ok 'only the new commits of a branch are read'; else bad 'an already-pushed commit was read again: '"$(cat "$T/out")"; fi

# 8. A wip/ backup push is checked too (this repo is public).
git checkout -qb wipsrc main
printf 'the %s demo\n' "$W" > j.txt; git add j.txt; git commit -qm 'wip'
if hook wipsrc wip/backup; then bad 'a wip/ push with a listed word was let through'; else ok 'a wip/ backup push is checked'; fi

# 9. A delete sends nothing and passes.
if printf '(delete) %s refs/heads/old %s\n' "$Z" "$(git rev-parse main)" | bash .githooks/pre-push origin "$T/origin.git" > "$T/out" 2>&1
then ok 'a delete passes'; else bad 'a delete was refused: '"$(cat "$T/out")"; fi

# 10. The bypass: a reason under 10 characters is not one; a real reason passes and is logged, without the word.
git checkout -q addedline
if FLEET_PRIVATE_WORDS_OK='too short' hook addedline; then bad 'a short reason let the push through'
elif grep -q 'a reason needs at least 10 characters' "$T/out"; then ok 'a reason under 10 characters is refused, and says so'
else bad 'a short reason was refused without saying why: '"$(cat "$T/out")"; fi
if FLEET_PRIVATE_WORDS_OK='the word is a test fixture here' hook addedline \
   && grep -q 'git push: b.txt, line 3 (added in commit [0-9a-f]*), row 3 passed: the word is a test fixture here' "$FLEET_PRIVATE_WORDS_LOG"
then ok 'a real reason lets the push through, and the hit is logged'
else bad 'the bypass did not pass or did not log: '"$(cat "$T/out") / $(cat "$FLEET_PRIVATE_WORDS_LOG" 2>/dev/null)"; fi
if grep -qi "$W" "$FLEET_PRIVATE_WORDS_LOG"; then bad 'the bypass log holds the listed word'; else ok 'the bypass log never holds the word'; fi
if FLEET_PRIVATE_WORDS_OK="for the $W demo, a test" hook addedline && grep -q 'a reason that holds a listed entry; not kept' "$FLEET_PRIVATE_WORDS_LOG" && ! grep -qi "$W" "$FLEET_PRIVATE_WORDS_LOG"
then ok 'a reason that holds the word is not written to the log'; else bad 'a reason holding the word was logged or refused'; fi
# ...and a bypass that cannot be logged is refused.
mkdir -p "$T/ro"; chmod 500 "$T/ro"
if FLEET_PRIVATE_WORDS_LOG="$T/ro/sub/log" FLEET_PRIVATE_WORDS_OK='the word is a test fixture here' hook addedline; then
  bad 'a bypass that could not be logged was let through'
elif grep -q 'could not be written to its log' "$T/out"; then ok 'a bypass that cannot be logged is refused'
else bad 'refused, but not for the log: '"$(cat "$T/out")"; fi

# 11. When the check cannot run, the push goes, with a warning that it was NOT checked.
if FLEET_PRIVATE_WORDS_TOOL="$T/no-such-matcher.sh" hook addedline && grep -q 'is not installed: this push was NOT checked' "$T/out"
then ok 'no matcher: the push goes, NOT checked, and says so'; else bad 'no matcher: '"$(cat "$T/out")"; fi
if FLEET_PRIVATE_WORDS="$T/private/missing" hook addedline && grep -q 'this push was NOT checked' "$T/out"
then ok 'an unusable list: the push goes, NOT checked, and says so'; else bad 'an unusable list: '"$(cat "$T/out")"; fi
noword 'unusable list'
printf '#!/bin/bash\nexit 7\n' > "$T/broken.sh"
if FLEET_PRIVATE_WORDS_TOOL="$T/broken.sh" hook addedline && grep -q 'the private word check failed (7): this push was NOT checked' "$T/out"
then ok 'a failing matcher: the push goes, NOT checked, and says so'; else bad 'a failing matcher: '"$(cat "$T/out")"; fi

# 12. The scratch folder is removed on every path.
if [ -n "$(ls -A "$T/tmp")" ]; then bad 'a scratch folder was left behind'; else ok 'no scratch folder is left behind'; fi

echo
if [ "$fails" = 0 ]; then echo "PASS: test-prepush-private-words-10866"; exit 0; fi
echo "FAIL: $fails check(s)"; exit 1
