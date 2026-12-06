#!/bin/sh
# test-release-bump-archive-10232.sh -- kosmos#10232. A cut from a pin behind main cannot push its
# version commit to main, so release.sh keeps it on the remote as refs/tags/archive/<version>-app-commit.
# This extracts the shipped push sub-block from release.sh (the technique of test-release-bump-body-615.sh)
# and drives it against real local repositories, so a change to those bytes is caught here.
# The full cut is not runnable in a test; this proves the block: where the commit ends up, what is said,
# and that nothing is forced.
set -u

HERE="$(cd "$(dirname "$0")/.." && pwd)"
RELEASE="$HERE/tools/release.sh"
[ -f "$RELEASE" ] || { echo "FAIL: cannot find $RELEASE" >&2; exit 1; }

# From the push to main, up to (not including) the unindented `fi` that closes the whole bump block.
BLOCK="$(awk '
  /^  if git -C "\$REPO" push -q origin HEAD 2>\/dev\/null; then$/ { f=1 }
  f && /^fi$/ { exit }
  f { print }
' "$RELEASE")"
case "$BLOCK" in
  *'archive/$V-app-commit'*) : ;;
  *) echo "FAIL: could not extract the bump push sub-block (anchor drift?)" >&2; exit 1 ;;
esac
case "$BLOCK" in
  *'COULD NOT PUSH THE BUMP. The release continues'*) : ;;
  *) echo "FAIL: the extracted block is missing the plain warning (truncated?)" >&2; exit 1 ;;
esac

PASS=0; FAIL=0
chk() { desc="$1"; shift; if "$@"; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL: $desc" >&2; fi; }
has() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }
hasnt() { case "$1" in *"$2"*) return 1 ;; *) return 0 ;; esac; }

T="$(mktemp -d "${TMPDIR:-/tmp}/relarch.XXXXXX")"
trap 'rm -rf "$T"' EXIT
# The person's own git settings (signing, hooks, a default branch name) stay out of the throwaway repositories.
GIT_CONFIG_GLOBAL=/dev/null; GIT_CONFIG_NOSYSTEM=1; export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM
V=0.9.07
TAG="refs/tags/archive/$V-app-commit"

# One arm: a bare remote whose main is at "base" (+ one more commit when $1 = moved), and a cut machine
# checkout on main at base plus the version commit, as release.sh reaches the block.
# Leaves: $ORIGIN, $R, $BUMP (the version commit), $REMOTE_MAIN (the remote's main before the block).
arm() {
  name="$1"; shape="$2"
  ORIGIN="$T/$name-origin.git"; R="$T/$name-cut"; O="$T/$name-other"
  git init -q --bare "$ORIGIN"
  git init -q "$R"; git -C "$R" config user.email t@t; git -C "$R" config user.name t
  git -C "$R" checkout -q -b main 2>/dev/null || true
  printf '{\n  "version": "0.9.06"\n}\n' > "$R/package.json"
  git -C "$R" add -A; git -C "$R" commit -q -m "base"
  git -C "$R" remote add origin "$ORIGIN"
  git -C "$R" push -q origin main
  if [ "$shape" = moved ]; then
    git clone -q "$ORIGIN" "$O" 2>/dev/null; git -C "$O" config user.email t@t; git -C "$O" config user.name t
    git -C "$O" checkout -q main
    printf 'later\n' > "$O/later.txt"; git -C "$O" add -A; git -C "$O" commit -q -m "merged after the pin"
    git -C "$O" push -q origin main
  fi
  printf '{\n  "version": "%s"\n}\n' "$V" > "$R/package.json"
  git -C "$R" add -A; git -C "$R" commit -q -m "v0907 -- version"
  BUMP="$(git -C "$R" rev-parse HEAD)"
  REMOTE_MAIN="$(git -C "$ORIGIN" rev-parse refs/heads/main)"
}
run() { OUT="$(bash -c 'set -euo pipefail; REPO="$1"; V="$2"; eval "$3"' _ "$R" "$V" "$BLOCK" 2>&1)"; RC=$?; }
# The same, with a git that cannot say what HEAD is (every other call is the real git).
run_no_head() { OUT="$(bash -c 'set -euo pipefail; git() { case "$*" in *"rev-parse HEAD"*) return 1 ;; esac; command git "$@"; }; REPO="$1"; V="$2"; eval "$3"' _ "$R" "$V" "$BLOCK" 2>&1)"; RC=$?; }
remote_tag() { git -C "$ORIGIN" rev-parse -q --verify "$TAG" 2>/dev/null || true; }

# 1. THE CASE: the remote's main moved after the pin. The bump cannot go to main; it is kept as the tag.
arm pinned moved; run
chk "pinned: the block does not stop the cut (rc 0)" test "$RC" = 0
chk "pinned: the remote's tag is the version commit" test "$(remote_tag)" = "$BUMP"
chk "pinned: the remote's main did not move" test "$(git -C "$ORIGIN" rev-parse refs/heads/main)" = "$REMOTE_MAIN"
chk "pinned: it says main does not hold the commit" has "$OUT" "Main does NOT hold this release's commit"
chk "pinned: it names the tag and the commit" has "$OUT" "archive/$V-app-commit ($BUMP)"
chk "pinned: it does not say the commit is on this machine only" hasnt "$OUT" "only this machine has"
chk "pinned: nobody is sent to a longer name that does not exist" hasnt "$OUT" "give them the longer name"
chk "pinned: one tag is made, not two" test "$(git -C "$ORIGIN" for-each-ref refs/tags | grep -c .)" = 1
chk "pinned: it says the next cut here refuses until main is put back" has "$OUT" "the next cut here refuses"
chk "pinned: the cut machine's main does still hold the commit, as the line says" test "$(git -C "$R" rev-parse main)" = "$BUMP"

# 2. CONTROL, the ordinary cut: the push to main works, and no tag is made.
arm plain still; run
chk "plain: rc 0" test "$RC" = 0
chk "plain: the remote's main is the version commit" test "$(git -C "$ORIGIN" rev-parse refs/heads/main)" = "$BUMP"
chk "plain: no archive tag is made, under either name" test -z "$(git -C "$ORIGIN" for-each-ref refs/tags)"
chk "plain: it says pushed" has "$OUT" "pushed it"
chk "plain: no warning" hasnt "$OUT" "COULD NOT PUSH"

# 3. A tag of that name already names ANOTHER commit (an earlier cut of this version): never replaced, and
#    this cut's commit is kept under the second name, which ends in its own first twelve characters.
arm taken moved
git -C "$ORIGIN" update-ref "$TAG" "$REMOTE_MAIN"
run
LONG="$TAG-$(printf '%s' "$BUMP" | cut -c1-12)"
chk "taken: rc 0" test "$RC" = 0
chk "taken: the remote's first tag is left as it was" test "$(remote_tag)" = "$REMOTE_MAIN"
chk "taken: the second name holds this cut's commit" test "$(git -C "$ORIGIN" rev-parse -q --verify "$LONG" 2>/dev/null || true)" = "$BUMP"
chk "taken: it says kept, under the longer name" has "$OUT" "${LONG#refs/tags/} ($BUMP)"
chk "taken: it names the earlier commit the first tag holds" has "$OUT" "names an earlier commit of this version ($REMOTE_MAIN)"
chk "taken: it says whoever fetches the plain name must be given the longer one" has "$OUT" "gets that earlier commit: give them the longer name."
chk "taken: it does not say the commit is on this machine only" hasnt "$OUT" "only this machine has"

# 3b. BOTH names are taken by other commits: nothing is replaced, and the plain warning says so.
arm taken2 moved
LONG="$TAG-$(printf '%s' "$BUMP" | cut -c1-12)"
git -C "$ORIGIN" update-ref "$TAG" "$REMOTE_MAIN"
BASE="$(git -C "$ORIGIN" rev-parse "refs/heads/main~1")"
git -C "$ORIGIN" update-ref "$LONG" "$BASE"
run
chk "taken2: rc 0" test "$RC" = 0
chk "taken2: the two tags hold different commits (so the sentence below can only be naming the first)" test "$BASE" != "$REMOTE_MAIN"
chk "taken2: the first tag is left as it was" test "$(remote_tag)" = "$REMOTE_MAIN"
chk "taken2: the second tag is left as it was" test "$(git -C "$ORIGIN" rev-parse -q --verify "$LONG")" = "$BASE"
chk "taken2: the plain warning is given" has "$OUT" "only this machine has"
chk "taken2: it names the commit the first tag holds" has "$OUT" "names another commit ($REMOTE_MAIN)"
chk "taken2: it does not claim the commit is kept" hasnt "$OUT" "It is kept on the remote"

# 4. The tag already names THIS commit (the block run a second time): said as kept, nothing changes.
arm again moved; run; run
chk "again: rc 0" test "$RC" = 0
chk "again: the tag is still the version commit" test "$(remote_tag)" = "$BUMP"
chk "again: it says kept" has "$OUT" "It is kept on the remote"

# 5. The remote cannot be reached at all: the plain warning, no claim, and the cut goes on.
arm gone moved
git -C "$R" remote set-url origin "$T/no-such-remote.git"
run
chk "gone: rc 0 (a failed read must not stop the cut under set -e and pipefail)" test "$RC" = 0
chk "gone: the plain warning is given" has "$OUT" "only this machine has"
chk "gone: it does not claim the commit is kept" hasnt "$OUT" "It is kept on the remote"
chk "gone: it names no other commit" hasnt "$OUT" "names another commit"

# 6. HEAD cannot be read: nothing is pushed. (An empty source in the refspec would DELETE the remote's tag.)
arm nohead moved
git -C "$ORIGIN" update-ref "$TAG" "$REMOTE_MAIN"
run_no_head
chk "nohead: rc 0" test "$RC" = 0
chk "nohead: the remote's tag is still there, as it was" test "$(remote_tag)" = "$REMOTE_MAIN"
chk "nohead: the plain warning is given" has "$OUT" "only this machine has"
chk "nohead: it does not claim the commit is kept" hasnt "$OUT" "It is kept on the remote"

# 7. An ANNOTATED tag of that name on this same commit (pushed by hand earlier): read by its commit, so kept.
arm annot moved
git -C "$R" tag -a -m "by hand" "archive/$V-app-commit" "$BUMP"
git -C "$R" push -q origin "$TAG"
git -C "$R" tag -d "archive/$V-app-commit" >/dev/null
TAGOBJ="$(remote_tag)"
run
chk "annot: the control holds (the remote's tag is a tag object, not the commit)" test "$TAGOBJ" != "$BUMP"
chk "annot: the remote's tag is left as it was" test "$(remote_tag)" = "$TAGOBJ"
chk "annot: it says kept, naming the commit" has "$OUT" "archive/$V-app-commit ($BUMP)"
chk "annot: it does not say the tag names another commit" hasnt "$OUT" "names another commit"

# THE NEXT CUT, step 1: the refusal on a diverged main. It reads nothing from the remote; it prints the check to run.
GUARD="$(awk '
  /^if git -C "\$REPO" rev-parse --verify --quiet origin\/main >\/dev\/null 2>&1; then$/ { f=1 }
  f { print }
  f && /^fi$/ { exit }
' "$RELEASE")"
case "$GUARD" in
  *'local main has commits origin/main does not'*'refs/tags/archive/'*) : ;;
  *) echo "FAIL: could not extract the diverged-main refusal (anchor drift?)" >&2; exit 1 ;;
esac
guard() { OUT="$(bash -c 'set -euo pipefail; REPO="$1"; eval "$2"; echo GUARD-LET-IT-THROUGH' _ "$R" "$GUARD" 2>&1)"; RC=$?; }

# 8. One stranded commit that is a version bump: the refusal prints the check to run, with this commit's id, as the
#    other choice beside the old recipe. It reads nothing from the remote itself.
arm next moved; run
git -C "$R" fetch -q origin
git -C "$R" remote set-url origin "$T/no-such-remote.git"   # the refusal must not need the remote
guard
chk "next: the cut is refused (rc 1)" test "$RC" = 1
chk "next: nothing ran past the refusal" hasnt "$OUT" "GUARD-LET-IT-THROUGH"
chk "next: the old recipe is still there, for a bump that belongs on main" has "$OUT" "that belongs on main:"
chk "next: the other choice is offered, saying the line above is wrong for it" has "$OUT" "the line above is wrong for it"
chk "next: it prints the check with this commit's id" has "$OUT" "ls-remote origin 'refs/tags/archive/*' | grep $BUMP"
chk "next: it says what to do when nothing is printed" has "$OUT" "Do not reset. Keep it first, then check again:"
KEEP="push origin $BUMP:refs/tags/archive/stranded-bump-$(printf '%s' "$BUMP" | cut -c1-12)"
chk "next: it prints the whole command that keeps it, with a full commit id as the source" has "$OUT" "$KEEP"
chk "next: it says a tag does not tell the two kinds of cut apart, and which line to use when unsure" has "$OUT" "If you do not know the cut was made behind main, use the line above."
chk "next: it says a git error is not an answer" has "$OUT" "An error from git is not an answer"
git -C "$R" remote set-url origin "$ORIGIN"
# the printed keep command, run by hand on a commit no tag holds, makes the printed check find it
git -C "$R" push -q origin ":refs/tags/archive/$V-app-commit"
chk "next: (fixture) with the tag gone the printed check prints nothing" test "$(git -C "$R" ls-remote origin 'refs/tags/archive/*' | grep -c "$BUMP")" = 0
# shellcheck disable=SC2086
git -C "$R" $KEEP -q
chk "next: the printed check, run by hand, finds the kept commit" test "$(git -C "$R" ls-remote origin 'refs/tags/archive/*' | grep -c "$BUMP")" = 1

# 9. CONTROL: one stranded commit that is NOT a version bump: the reset-only choice is not offered.
arm lost moved
git -C "$R" commit -q --amend -m "a fix somebody made here"
git -C "$R" fetch -q origin
guard
chk "lost: the cut is refused (rc 1)" test "$RC" = 1
chk "lost: the old recipe is printed" has "$OUT" "that belongs on main:"
chk "lost: the reset-only choice is not offered" hasnt "$OUT" "the line above is wrong for it"

# 10. Two stranded commits, the older one a bump: the reset would drop the other, so the choice is not offered.
arm two moved; run
printf 'more\n' > "$R/more.txt"; git -C "$R" add -A; git -C "$R" commit -q -m "v0908 -- version"
git -C "$R" fetch -q origin
guard
chk "two: the cut is refused (rc 1)" test "$RC" = 1
chk "two: the reset-only choice is not offered" hasnt "$OUT" "the line above is wrong for it"
chk "two: both commits are listed as only here" has "$OUT" "v0908 -- version"

# 11. CONTROL: a main that has not diverged passes the guard.
arm level still
git -C "$R" reset -q --hard HEAD~1; git -C "$R" fetch -q origin
guard
chk "level: the guard lets a level main through (rc 0)" test "$RC" = 0
chk "level: and the script goes on" has "$OUT" "GUARD-LET-IT-THROUGH"

echo "test-release-bump-archive-10232: $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ] && [ "$PASS" = 63 ]
