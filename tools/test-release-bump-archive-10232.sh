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
chk "pinned: it says the next cut here refuses until main is put back" has "$OUT" "the next cut here refuses"
chk "pinned: the cut machine's main does still hold the commit, as the line says" test "$(git -C "$R" rev-parse main)" = "$BUMP"

# 2. CONTROL, the ordinary cut: the push to main works, and no tag is made.
arm plain still; run
chk "plain: rc 0" test "$RC" = 0
chk "plain: the remote's main is the version commit" test "$(git -C "$ORIGIN" rev-parse refs/heads/main)" = "$BUMP"
chk "plain: no archive tag is made" test -z "$(remote_tag)"
chk "plain: it says pushed" has "$OUT" "pushed it"
chk "plain: no warning" hasnt "$OUT" "COULD NOT PUSH"

# 3. A tag of that name already names ANOTHER commit (an earlier cut of this version): never replaced.
arm taken moved
git -C "$ORIGIN" update-ref "$TAG" "$REMOTE_MAIN"
run
chk "taken: rc 0" test "$RC" = 0
chk "taken: the remote's tag is left as it was" test "$(remote_tag)" = "$REMOTE_MAIN"
chk "taken: the plain warning is given" has "$OUT" "only this machine has"
chk "taken: it names the commit the tag holds" has "$OUT" "names another commit ($REMOTE_MAIN)"
chk "taken: it does not claim the commit is kept" hasnt "$OUT" "It is kept on the remote"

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

echo "test-release-bump-archive-10232: $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ] && [ "$PASS" = 33 ]
