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

# The stand-in matcher, close to the real one (Josh-Brain Tools/fleet/fleet-private-words.sh): whole entries,
# case-folded, a letter or digit on neither side; each text is read raw AND with JSON/C escapes decoded, and a hit's
# line is counted in the copy it was found in, so a literal \n earlier in a text moves the reported line, as it does
# for the real one. One `hit` line per entry per line, never the entry itself.
cat > "$T/matcher.py" <<'PY2'
import sys, re
L = sys.argv[1]
entries = []
for row, line in enumerate(open(L, encoding="utf-8"), 1):
    w = line.strip()
    if w and not w.startswith("#"):
        entries.append((row, re.compile(r"(?<![^\W_])" + re.escape(w.casefold()) + r"(?![^\W_])")))
esc = re.compile(r'\\(u[0-9a-fA-F]{4}|.)', re.S)
def unesc(m):
    c = m.group(1)
    if c[0] == "u" and len(c) == 5: return chr(int(c[1:], 16))
    return {"n": "\n", "t": "\t", "r": "\r"}.get(c, c)
hits = 0
a = sys.argv[2:]
for i in range(0, len(a), 2):
    raw = open(a[i + 1], encoding="utf-8", errors="replace").read()
    seen = set()
    for text in (raw.casefold(), esc.sub(unesc, raw).casefold()):
        for row, rx in entries:
            for m in rx.finditer(text):
                n = text.count("\n", 0, m.start()) + 1
                if (n, row) not in seen:
                    seen.add((n, row)); hits += 1; print(f"hit {a[i]} {n} {row}")
sys.exit(3 if hits else 0)
PY2
cat > "$T/matcher.sh" <<'SH'
#!/bin/bash
[ "${1:-}" = scan ] || exit 2; shift
L="${FLEET_PRIVATE_WORDS:?}"
[ -f "$L" ] || { echo "fleet-private-words: the private word list ($L) is missing" >&2; exit 4; }
[ "$#" -ge 2 ] || exit 2
exec python3 -I "$(dirname "$0")/matcher.py" "$L" "$@"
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
elif grep -q 'refused: the path of a file this push adds or changes holds entry 3' "$T/out"; then ok 'a changed path is refused, without the path'
else bad 'refused, but not as the path: '"$(cat "$T/out")"; fi
noword 'changed path'
git checkout -qb pathline main
mkdir -p "for-$W"; printf '%s inside\n' "$W" > "for-$W/g.txt"; git add -A; git commit -qm 'a change'
hook pathline
if grep -q 'a line added in commit [0-9a-f]*, in a file this message does not name' "$T/out"; then ok 'a hit inside a listed path is reported without the path'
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

# 13. Paths git would quote (a tab, a backslash): the hit is found, and nothing prints the word.
git checkout -qb quoted main
printf 'plain\n' > "$(printf 'q\t%s.txt' "$W")"; printf 'plain\n' > "back\\$W.txt"; git add -A; git commit -qm 'a change'
if hook quoted; then bad 'a quoted path with a listed word was let through'
elif grep -q 'refused: the path of a file this push adds or changes holds entry 3' "$T/out"; then ok 'a path git quotes is read as it is, and refused'
else bad 'a quoted path was refused for another reason: '"$(cat "$T/out")"; fi
noword 'quoted path'
git checkout -qb quotedline main
printf 'the %s demo\n' "$W" > "$(printf 'r\t%s.txt' "$W")"; git add -A; git commit -qm 'a change'
hook quotedline
if grep -q 'in a file this message does not name' "$T/out"; then ok 'a hit inside a quoted listed path is reported without the path'
else bad 'a hit inside a quoted listed path: '"$(cat "$T/out")"; fi
noword 'line inside a quoted path'

# 14. Paths with no added lines are read too: an empty file, a binary file, a pure rename. A rename's content is not
# read again (its twin passes though old.txt holds the word).
for kind in empty binary rename; do
  git checkout -qb "k-$kind" main
  case "$kind" in
    empty) mkdir -p "dir-$W"; : > "dir-$W/.keep" ;;
    binary) printf '\000\001\002' > "pic-$W.png" ;;
    rename) git mv old.txt "moved-$W.txt" ;;
  esac
  git add -A; git commit -qm 'a change'
  if hook "k-$kind"; then bad "a listed word in the path of a $kind file was let through"
  elif grep -q 'refused: the path of a file this push adds or changes' "$T/out"; then ok "the path of a $kind file is read"
  else bad "a $kind file refused for another reason: $(cat "$T/out")"; fi
  noword "$kind path"
done
git checkout -qb k-rename-twin main
git mv old.txt moved.txt; git commit -qm 'a change'
if hook k-rename-twin; then ok 'a pure rename does not read its content again'; else bad 'a pure rename read old content: '"$(cat "$T/out")"; fi

# 15. An annotated tag's message is read; a tag with a clean message passes.
git checkout -q main
git tag -a v-dirty -m "release for the $W demo"; git tag -a v-clean -m 'a clean release'
tagpush() { printf 'refs/tags/%s %s refs/tags/%s %s\n' "$1" "$(git rev-parse "$1")" "$1" "$Z" | bash .githooks/pre-push origin "$T/origin.git" > "$T/out" 2>&1; }
if tagpush v-dirty; then bad 'an annotated tag message with a listed word was let through'
elif grep -q 'refused: the message of a pushed annotated tag holds entry 3' "$T/out"; then ok 'an annotated tag message is read'
else bad 'a tag refused for another reason: '"$(cat "$T/out")"; fi
noword 'tag message'
if tagpush v-clean; then ok 'an annotated tag with a clean message passes'; else bad 'a clean tag was refused: '"$(cat "$T/out")"; fi

# 16. A literal \n earlier in the text moves the matcher's line count; the refusal still names the real place, once.
git checkout -qb escapes main
printf 'say("a\\nb\\nc")\nthe %s demo\n' "$W" > k.txt; git add k.txt; git commit -qm 'a change'
hook escapes
if grep -q 'refused: k.txt, line 2 (added in commit [0-9a-f]*) holds entry 3' "$T/out" && [ "$(grep -c 'refused:' "$T/out")" = 1 ]
then ok 'a hit after a literal \n is placed at its real line, once'
else bad 'a hit after a literal \n was misplaced or repeated: '"$(cat "$T/out")"; fi

# 17. A push to a remote that was never fetched is measured against origin, not the whole history (old.txt, on origin,
# holds the word).
git init -q --bare "$T/other.git"; git remote add other "$T/other.git"
printf 'refs/heads/clean %s refs/heads/clean %s\n' "$(git rev-parse clean)" "$Z" | bash .githooks/pre-push other "$T/other.git" > "$T/out" 2>&1
if [ $? = 0 ]; then ok 'a push to an unfetched remote reads only what origin lacks'; else bad 'a push to an unfetched remote read old history: '"$(cat "$T/out")"; fi

# 18. A literal \n in an earlier path shifts the matcher's path line numbers; a later path that holds the word and
# adds a line with it is still never printed.
git checkout -qb pathshift main
printf 'plain\n' > 'a\nb.txt'; printf 'the %s demo\n' "$W" > "later-$W.txt"; git add -A; git commit -qm 'a change'
hook pathshift
if grep -q 'in a file this message does not name' "$T/out"; then ok 'a shifted path hit still keeps its path out of the refusal'
else bad 'a shifted path hit: '"$(cat "$T/out")"; fi
noword 'shifted path'

# 19. A git read that fails is a warning that the push was NOT checked, never a silent pass.
git checkout -q main
mkdir -p "$T/gitstub"; printf '#!/bin/sh\ncase "$1" in rev-list|log|diff-tree) exit 128 ;; esac\nexec %s "$@"\n' "$(command -v git)" > "$T/gitstub/git"; chmod +x "$T/gitstub/git"
git checkout -qb gitfail main; printf 'the %s demo\n' "$W" > gf.txt; git add gf.txt; git commit -qm 'a change'
printf 'refs/heads/gitfail %s refs/heads/gitfail %s\n' "$(git rev-parse gitfail)" "$Z" | PATH="$T/gitstub:$PATH" bash .githooks/pre-push origin "$T/origin.git" > "$T/out" 2>&1
if [ $? = 0 ] && grep -q 'git could not read what this push sends: this push was NOT checked' "$T/out"; then ok 'a failing git read warns NOT checked'
else bad 'a failing git read: '"$(cat "$T/out")"; fi
noword 'git failure'

# 20. A file that is not UTF-8: a listed word after a bad byte is still found.
git checkout -qb latin1 main
printf 'caf\351\nthe %s demo\n' "$W" > l1.txt; git add l1.txt; git commit -qm 'a change'
if hook latin1; then bad 'a listed word after a non-UTF-8 byte was let through'
elif grep -q 'refused: l1.txt, line 2 (added in commit [0-9a-f]*) holds entry 3' "$T/out"; then ok 'a non-UTF-8 file is read past its bad byte'
else bad 'a non-UTF-8 file refused for another reason: '"$(cat "$T/out")"; fi
noword 'non-UTF-8 file'

# 21. An author name or email is read; the refusal says where without saying whose.
git checkout -qb byname main
printf 'plain\n' > bn.txt; git add bn.txt; GIT_AUTHOR_NAME="Pat $W" git commit -qm 'a change'
if hook byname; then bad 'an author name holding a listed word was let through'
elif grep -q 'refused: an author, committer or tagger name or email in this push holds entry 3' "$T/out"; then ok 'an author name is read'
else bad 'an author name refused for another reason: '"$(cat "$T/out")"; fi
noword 'author name'

# 22. A tag of a tag: the inner tag's message is read too.
git checkout -q main
git tag -a inner-t -m "about the $W demo"; git -c advice.nestedTag=false tag -a outer-t -m 'a clean outer tag' inner-t
if tagpush outer-t; then bad 'an inner tag message with a listed word was let through'
elif grep -q 'refused: the message of a pushed annotated tag holds entry 3' "$T/out"; then ok 'a tag of a tag reads the inner message'
else bad 'a tag of a tag refused for another reason: '"$(cat "$T/out")"; fi
noword 'inner tag'

# 23. A clone with no remote-tracking refs at all warns that the push was NOT checked, rather than reading all of it.
git init -q "$T/fresh"; mkdir -p "$T/fresh/.githooks" "$T/fresh/tools/lib"
cp .githooks/pre-push "$T/fresh/.githooks/"; cp tools/lib/private-words-push.sh "$T/fresh/tools/lib/"
printf 'the %s demo\n' "$W" > "$T/fresh/f.txt"; git -C "$T/fresh" add -A; git -C "$T/fresh" commit -qm 'a change'
git -C "$T/fresh" remote add origin "$T/origin.git"
printf 'refs/heads/main %s refs/heads/main %s\n' "$(git -C "$T/fresh" rev-parse HEAD)" "$Z" | (cd "$T/fresh" && bash .githooks/pre-push origin "$T/origin.git") > "$T/out" 2>&1
if [ $? = 0 ] && grep -q 'no remote-tracking refs to measure the push against: this push was NOT checked' "$T/out"; then ok 'no tracking refs at all warns NOT checked'
else bad 'no tracking refs: '"$(cat "$T/out")"; fi

# 24. A push carrying a merge commit says the merge's own lines are not checked.
git checkout -qb mside main; printf 'side\n' > ms.txt; git add ms.txt; git commit -qm 'a change'
git checkout -qb mmain main; printf 'other\n' > mo.txt; git add mo.txt; git commit -qm 'a change'
git merge -q --no-edit mside >/dev/null 2>&1
if hook mmain && grep -q '1 merge commit(s) in this push: the lines a merge itself writes (its conflict resolution) are not checked' "$T/out"
then ok 'a merge commit is named as not checked'; else bad 'a merge commit: '"$(cat "$T/out")"; fi
if hook mside && ! grep -q 'merge commit' "$T/out"; then ok 'a push with no merge says nothing about merges'; else bad 'a no-merge push: '"$(cat "$T/out")"; fi

# 25. A library that cannot be loaded, and one that stops (a set -u slip), warn NOT checked and let the push go.
cp tools/lib/private-words-push.sh "$T/lib.keep"
printf 'kosmos_private_words_push() {\n' > tools/lib/private-words-push.sh
if hook clean && grep -q 'tools/lib/private-words-push.sh could not be loaded: this push was NOT checked' "$T/out"
then ok 'a library that will not load warns NOT checked'; else bad 'a broken library: '"$(cat "$T/out")"; fi
printf 'kosmos_private_words_push() { cat > /dev/null; echo "$kpwp_not_set"; }\n' > tools/lib/private-words-push.sh
if hook clean && grep -q 'the private word check stopped (1): this push was NOT checked' "$T/out"
then ok 'a check that stops is not a refusal'; else bad 'a stopped check: '"$(cat "$T/out")"; fi
cp "$T/lib.keep" tools/lib/private-words-push.sh

# 26. A place the one-line scan cannot confirm is still refused, without a place.
printf '#!/bin/bash\n[ "${2:-}" = one ] && exit 0\nexec bash %s "$@"\n' "$T/matcher.sh" > "$T/noconfirm.sh"
git checkout -qb noconf main; printf 'the %s demo\n' "$W" > nc.txt; git add nc.txt; git commit -qm 'a change'
FLEET_PRIVATE_WORDS_TOOL="$T/noconfirm.sh" hook noconf
if grep -q 'refused: a line this push adds (its place could not be confirmed) holds entry 3' "$T/out"; then ok 'an unconfirmed place is refused without a place'
else bad 'an unconfirmed place: '"$(cat "$T/out")"; fi
noword 'unconfirmed place'

# 27. A typechange (a file that becomes a link) gives git's two listings different counts: the commit's lines are
# still read, and no path is named.
git checkout -qb tchange main; printf 'x\n' > tc.txt; git add tc.txt; git commit -qm 'a change'
rm tc.txt; ln -s old.txt tc.txt; printf 'the %s demo\n' "$W" > tc2.txt; git add -A; git commit -qm 'a change'
hook tchange
if grep -q 'refused: a line added in commit [0-9a-f]*, in a file this message does not name holds entry 3' "$T/out"
then ok 'a typechange commit refuses without naming a path'; else bad 'a typechange: '"$(cat "$T/out")"; fi
noword 'typechange'

# 28. The hook end to end: a clean push still hands its refs to the browser-check gates.
printf 'kosmos_browser_check_gate() { echo GATE-RAN; }\n' > tools/lib/browser-check-gate.sh
git checkout -qb gated main; mkdir -p web; printf 'x\n' > web/g.txt; git add web/g.txt; git commit -qm 'a change'
KOSMOS_BCG_BASE=main hook gated
if [ $? = 0 ] && grep -q GATE-RAN "$T/out" && ! grep -q 'refused' "$T/out"; then ok 'after the check passes, the gates get the same refs'
else bad 'gates after the check: '"$(cat "$T/out")"; fi
rm -f tools/lib/browser-check-gate.sh

# 12. The scratch folder is removed on every path.
if [ -n "$(ls -A "$T/tmp")" ]; then bad 'a scratch folder was left behind'; else ok 'no scratch folder is left behind'; fi

echo
if [ "$fails" = 0 ]; then echo "PASS: test-prepush-private-words-10866"; exit 0; fi
echo "FAIL: $fails check(s)"; exit 1
