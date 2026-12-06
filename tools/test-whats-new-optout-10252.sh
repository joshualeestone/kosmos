#!/bin/bash
# kosmos#10252: the line a release cut ends on says whether what it shipped shows a "Kosmos has been updated" window,
# and the opt-out needs a reason. Runs tools/lib/whats-new-optout.sh with the real tools/whats-new-check.js against
# small trees. (The refusal's place in release.sh, before the marker, is tested in tools/test-whats-new-early-7349.sh.)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-whats-new-optout-10252.XXXXXX")"
trap 'rm -rf "$T"' EXIT
PASS=0; FAIL=0
chk() { local n="$1"; shift; if "$@"; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL: $n"; fi; }
has() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }
hasnt() { ! has "$1" "$2"; }
unset KOSMOS_CUT_NO_WHATS_NEW KOSMOS_CUT_NO_WHATS_NEW_WHY
. "$HERE/lib/whats-new-optout.sh"

tree() {  # <name> : a tree with the real check and the engine file it needs
  mkdir -p "$T/$1/tools" "$T/$1/web" "$T/$1/engine"
  cp "$HERE/whats-new-check.js" "$T/$1/tools/"; cp "$HERE/../engine/whatsnew.js" "$T/$1/engine/"
}
LIST='{"version":"9.9.01","highlights":[{"title":"Your day, at the top","line":"The Tasks screen opens with what was finished today.","icon":"tasks"}]}'

# 1. The list is for this version: the plain line, no capitals.
tree shows; printf '%s\n' "$LIST" > "$T/shows/web/whats-new.json"
fixture_ok() { node "$T/shows/tools/whats-new-check.js" 9.9.01 "$T/shows/web/whats-new.json" --platform=mac >/dev/null 2>&1; }
chk "fixture: the real check passes this list (or every arm below proves nothing)" fixture_ok
OUT="$(kosmos_whats_new_last_line "$T/shows" 9.9.01)"
chk "shows: says the window shows" has "$OUT" "What's New: 9.9.01 shows the \"Kosmos has been updated\" window"
chk "shows: no capitals warning" hasnt "$OUT" "SHIPS WITH NO"
chk "shows: one line" test "$(printf '%s\n' "$OUT" | grep -c .)" = 1

# 2. The list is for another version (what 0.8.47 to 0.8.50 shipped): capitals, with the reason given.
OUT="$(KOSMOS_CUT_NO_WHATS_NEW=1 KOSMOS_CUT_NO_WHATS_NEW_WHY="a fix for one screen" kosmos_whats_new_last_line "$T/shows" 9.9.02)"
chk "other version: capitals" has "$OUT" "THIS RELEASE SHIPS WITH NO WHAT'S NEW WINDOW"
chk "other version: names the version" has "$OUT" "updates to 9.9.02 on the Mac"
chk "other version: carries the reason" has "$OUT" "Reason given at the cut: a fix for one screen"
chk "other version: does not say it shows" hasnt "$OUT" "shows the"
chk "other version: one line" test "$(printf '%s\n' "$OUT" | grep -c .)" = 1

# 3. The opt-out was set but the list IS for this version: what ships decides, so the plain line.
OUT="$(KOSMOS_CUT_NO_WHATS_NEW=1 KOSMOS_CUT_NO_WHATS_NEW_WHY="x" kosmos_whats_new_last_line "$T/shows" 9.9.01)"
chk "opt-out but a good list: says the window shows" has "$OUT" "What's New: 9.9.01 shows"
chk "opt-out but a good list: no capitals" hasnt "$OUT" "SHIPS WITH NO"

# 4. No list at all, and no reason: capitals, and it says none was given. A reason on several lines stays one line.
tree none
OUT="$(kosmos_whats_new_last_line "$T/none" 9.9.01)"
chk "no list: capitals" has "$OUT" "THIS RELEASE SHIPS WITH NO WHAT'S NEW WINDOW"
chk "no list: says no reason was given" has "$OUT" "Reason given at the cut: none was given"
OUT="$(KOSMOS_CUT_NO_WHATS_NEW_WHY="$(printf 'one\ntwo')" kosmos_whats_new_last_line "$T/none" 9.9.01)"
chk "a reason on two lines is printed on one" test "$(printf '%s\n' "$OUT" | grep -c .)" = 1
chk "...with both halves" has "$OUT" "one two"

# 5. The check cannot run (no tool in the tree): not known, in capitals, never "shows".
mkdir -p "$T/broken/web"; printf '%s\n' "$LIST" > "$T/broken/web/whats-new.json"
OUT="$(kosmos_whats_new_last_line "$T/broken" 9.9.01)"
chk "check cannot run: says it is not known" has "$OUT" "WHETHER THIS RELEASE SHOWS A WHAT'S NEW WINDOW IS NOT KNOWN"
chk "check cannot run: does not say it shows" hasnt "$OUT" "What's New: 9.9.01 shows"
chk "check cannot run: does not say it ships with none" hasnt "$OUT" "SHIPS WITH NO"

# 6. The reason rule.
m() { ( unset KOSMOS_CUT_NO_WHATS_NEW KOSMOS_CUT_NO_WHATS_NEW_WHY; [ "$1" = - ] || export KOSMOS_CUT_NO_WHATS_NEW="$1"; [ "$2" = - ] || export KOSMOS_CUT_NO_WHATS_NEW_WHY="$2"; kosmos_whats_new_optout_reason_missing ); }
chk "opt-out, no reason: missing" m 1 -
chk "opt-out, empty reason: missing" m 1 ""
chk "opt-out, spaces and a tab: missing" m 1 "  $(printf '\t') "
chk "opt-out with a reason: not missing" eval '! m 1 "a fix for one screen"'
chk "no opt-out: not missing" eval '! m - -'
chk "opt-out set to 0: not missing (only 1 opts out)" eval '! m 0 -'

# 7. Wiring: both tools end on the line, read from the tree that shipped, and release.sh refuses before the marker.
R="$HERE/release.sh"; S8="$HERE/release-step8-rerun.sh"
TRAP="$(grep -E "^trap '.*' EXIT\$" "$R" | grep 'release_thaw')"
chk "release.sh: one full EXIT trap (the anchor is real)" test "$(printf '%s\n' "$TRAP" | grep -c .)" = 1
chk "release.sh: the trap prints the line only for a finished cut, right after the wall-time lines" \
  has "$TRAP" 'cut_record_done "$_rc"; [ "$_rc" != 0 ] || kosmos_whats_new_last_line "$BUILD" "$V" || true;'
chk "release.sh: and before the frozen tree is thawed and removed" \
  has "${TRAP#*kosmos_whats_new_last_line}" 'release_thaw "$MAIN_REPO" "$BUILD"; rm -rf "$BUILD_ROOT"'
chk "release.sh: nothing after it in the trap prints" hasnt "${TRAP#*kosmos_whats_new_last_line}" 'echo'
chk "release-step8-rerun.sh: ends on it too" \
  test "$(grep -B3 -n '^_RERUN_FINISHED=1$' "$S8" | grep -c 'kosmos_whats_new_last_line "\$BUILD" "\$V" ')" = 1
OUT="$(kosmos_whats_new_last_line "$T/none" 9.9.01 "not passed to this rerun (the cut's own log has it)")"
chk "a rerun with no reason in its environment does not say none was given" hasnt "$OUT" "none was given"
chk "...it says the reason was not passed to it" has "$OUT" "Reason given at the cut: not passed to this rerun"
chk "release.sh: the reason is asked for before the cut marks itself" \
  test "$(awk '/^if kosmos_whats_new_optout_reason_missing; then$/{print "reason"} /^kosmos_mark_run /{print "mark"}' "$R" | head -n 1)" = reason
chk "release.sh: and it does mark itself somewhere after (the anchor above is real)" \
  test "$(grep -c '^kosmos_mark_run ' "$R")" -ge 1

echo "test-whats-new-optout-10252: $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ] && [ "$PASS" = 33 ]
