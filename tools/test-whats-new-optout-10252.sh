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
chk "no list: says no reason was given" has "$OUT" "No reason was given at the cut."
OUT="$(KOSMOS_CUT_NO_WHATS_NEW_WHY="$(printf 'one\ntwo')" kosmos_whats_new_last_line "$T/none" 9.9.01)"
chk "a reason on two lines is printed on one" test "$(printf '%s\n' "$OUT" | grep -c .)" = 1
chk "...with both halves" has "$OUT" "one two"

# 5. The check cannot run (no tool in the tree): not known, in capitals, never "shows".
mkdir -p "$T/broken/web"; printf '%s\n' "$LIST" > "$T/broken/web/whats-new.json"
OUT="$(kosmos_whats_new_last_line "$T/broken" 9.9.01)"
chk "check cannot run: says it is not known" has "$OUT" "WHETHER THIS RELEASE SHOWS A WHAT'S NEW WINDOW IS NOT KNOWN"
chk "check cannot run: does not say it shows" hasnt "$OUT" "What's New: 9.9.01 shows"
chk "check cannot run: does not say it ships with none" hasnt "$OUT" "SHIPS WITH NO"
chk "check cannot run, no opt-out: does not speak of an opt-out" hasnt "$OUT" "opted out"
OUT="$(KOSMOS_CUT_NO_WHATS_NEW=1 KOSMOS_CUT_NO_WHATS_NEW_WHY="a fix for one screen" kosmos_whats_new_last_line "$T/broken" 9.9.01)"
chk "check cannot run, with a reason: still not known" has "$OUT" "IS NOT KNOWN: the highlights check could not run on what shipped"
chk "...and it says the cut opted out and why" has "$OUT" "This cut opted out of What's New. Reason given at the cut: a fix for one screen"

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
chk "release-step8-rerun.sh: the call is the last thing that runs before its finish mark (comments only between)" \
  test "$(awk '/^kosmos_whats_new_last_line "\$BUILD" "\$V" /{f=1; next} f && /^[[:space:]]*#/{next} f{print; exit}' "$S8")" = "_RERUN_FINISHED=1"
chk "release-step8-rerun.sh: nothing after its finish mark prints" test -z "$(awk '/^_RERUN_FINISHED=1$/{f=1; next} f && /^[[:space:]]*(echo|printf) /' "$S8")"
RERUN_SAYS="$(sed -n 's/^kosmos_whats_new_last_line "\$BUILD" "\$V" "\(.*\)" || true   # kosmos#10252.*$/\1/p' "$S8")"
chk "release-step8-rerun.sh: it passes its own words for a reason it was not given" test -n "$RERUN_SAYS"
OUT="$(kosmos_whats_new_last_line "$T/none" 9.9.01 "$RERUN_SAYS")"
chk "a rerun with no reason in its environment does not say none was given" hasnt "$OUT" "No reason was given"
chk "...nor call its own words the reason" hasnt "$OUT" "Reason given at the cut:"
chk "...it says the reason was not passed to it, and where the cut's log has it" has "$OUT" "was not passed to this rerun; the cut's own log has it, at step 1b-ii."
# ...and that is true: release.sh prints the reason at step 1b-ii, right after it announces the opt-out.
chk "release.sh: the reason is printed at step 1b-ii, where the opt-out is announced" \
  test "$(awk '/^  whats_new_optout_note "\$REPO"$/{getline; print; exit}' "$R" | grep -c '^  kosmos_whats_new_optout_reason_line')" = 1
OUT="$(KOSMOS_CUT_NO_WHATS_NEW_WHY="$(printf 'a fix with `ticks` and $HOME\nline two')" kosmos_whats_new_optout_reason_line)"
chk "the reason line prints the reason as given, on one line" test "$OUT" = "KOSMOS_CUT_NO_WHATS_NEW=1, the reason given: a fix with \`ticks\` and \$HOME line two"

# 8. The trap itself, run: release.sh's full EXIT trap with stand-ins for what it calls. A finished cut's LAST line of
#    output is the What's New line, after the wall-time lines; a failed or unfinished cut prints no such line.
trap_run() {  # <finished 0|1> <exit code> : prints what the trap prints
  TRAPLINE="$TRAP" LIB="$HERE/lib/whats-new-optout.sh" bash -c '
    cut_record_done() { echo "   (cut wall-time total: 5s)"; }
    release_site_restore() { :; }; release_thaw() { [ -d "$2" ] && echo thawed >> "$THAWLOG"; return 0; }
    . "$LIB"
    BUILD="$1"; V=9.9.01; DEPLOYED=1; SITE=x; MAIN_REPO=x; BUILD_ROOT="$2"; _pair_had=; _ptr_had=; _staging_ptr_had=; _linux_pair_had=
    _REL_FINISHED=0
    eval "$TRAPLINE"
    echo "the cut body"
    _REL_FINISHED="$3"
    exit "$4"
  ' _ "$T/shows" "$T/trap-build-root.$1.$2" "$1" "$2" 2>/dev/null
}
export THAWLOG="$T/thaw.log"; : > "$THAWLOG"
OUT="$(trap_run 1 0)"; RC=$?
chk "trap, finished cut: exits 0" test "$RC" = 0
chk "trap, finished cut: the LAST line printed is the What's New line" has "$(printf '%s\n' "$OUT" | tail -n 1)" "What's New: 9.9.01 shows"
chk "trap, finished cut: it comes after the wall-time line" test "$(printf '%s\n' "$OUT" | tail -n 2 | head -n 1)" = "   (cut wall-time total: 5s)"
chk "trap, finished cut: the frozen tree was still there when it was read (thawed after)" test "$(grep -c thawed "$THAWLOG")" = 1
chk "trap: the tree it reads is not removed by the trap in this harness (fixture intact)" test -f "$T/shows/web/whats-new.json"
OUT="$(trap_run 1 7)"; RC=$?
chk "trap, failed cut: keeps its exit code" test "$RC" = 7
chk "trap, failed cut: no What's New line" hasnt "$OUT" "What's New"
OUT="$(trap_run 0 0)"; RC=$?
chk "trap, a cut that stopped early with exit 0: recorded as failed (rc 1)" test "$RC" = 1
chk "trap, a cut that stopped early: no What's New line" eval '! has "$OUT" "What'"'"'s New" && ! has "$OUT" "WHAT'"'"'S NEW"'
chk "release.sh: the reason is asked for before the cut marks itself" \
  test "$(awk '/^if kosmos_whats_new_optout_reason_missing; then$/{print "reason"} /^kosmos_mark_run /{print "mark"}' "$R" | head -n 1)" = reason
chk "release.sh: and it does mark itself somewhere after (the anchor above is real)" \
  test "$(grep -c '^kosmos_mark_run ' "$R")" -ge 1

echo "test-whats-new-optout-10252: $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ] && [ "$PASS" = 50 ]
