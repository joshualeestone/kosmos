#!/usr/bin/env bash
# kosmos#9785: tools/lib/page-failed-list.sh names every failed page check from the runner's FAILED-LIST line, and a
# red run whose list cannot be read says so rather than reporting zero or the subset a phrase search finds.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$HERE/.." && pwd)"
LIB="$REPO_ROOT/tools/lib/page-failed-list.sh"
RUNNER="$REPO_ROOT/tools/browser-checks.sh"

fails=0
ok()  { echo "  PASS  $1"; }
bad() { echo "  FAIL  $1"; fails=$((fails + 1)); }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/test-page-failed-list.XXXXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# The runner's lines, as browser-checks.sh prints them (its log() is printf '%s\n'). The producer is pinned below so
# a change to its summary format reds here, beside the reader, rather than in a cut.
if grep -qF 'log "FAILED-LIST:  $(IFS='"'"'|'"'"'; printf '"'"'%s'"'"' "${FAILED[*]}")"' "$RUNNER"; then
  ok "browser-checks.sh still prints FAILED-LIST as 'FAILED-LIST:  a|b|c', the form this reader reads"
else
  bad "browser-checks.sh no longer prints the FAILED-LIST line this reader reads: update tools/lib/page-failed-list.sh with it"
fi

# The summary lines the reader decides on, pinned for the same reason: a reworded ending would read a green run as
# cannot-read (safe, but it would red a cut's log for nothing).
for pin in 'log "ran:     ' 'log "every page check that ran passed; ' 'log "all page checks passed"' 'RUN_COMPLETED=1'; do
  grep -qF "$pin" "$RUNNER" && ok "browser-checks.sh still prints: $pin" || bad "browser-checks.sh no longer prints [$pin]: update tools/lib/page-failed-list.sh"
done

# The 0.8.43 cut 2 shape: four failures, only two of which printed "failed twice".
FOUR="$WORK/four.log"
cat > "$FOUR" <<'EOF'
PASS  render-home
FAIL  render-streak-6160 (failed twice)
  FAIL  an assertion line inside a check
FAIL  render-dm-phone-718 (failed twice)
ran:     render-home render-streak-6160 render-agent-files-3614 render-dm-phone-718 render-newlook-4470
FAILED:  render-streak-6160 render-agent-files-3614 (server did not boot) render-dm-phone-718 render-newlook-4470
FAILED-LIST:  render-streak-6160|render-agent-files-3614 (server did not boot)|render-dm-phone-718|render-newlook-4470
why, from each check's own output (the full log has the rest):
  render-newlook-4470: expected a dark rail
EOF

out="$(bash "$LIB" "$FOUR" 2>"$WORK/err")"; rc=$?
n="$(printf '%s\n' "$out" | grep -c .)"
phrase="$(grep -c 'failed twice' "$FOUR")"
[ "$rc" -eq 0 ] && ok "four failures: exit 0" || bad "four failures: exit $rc ($(cat "$WORK/err"))"
[ "$n" -eq 4 ] && ok "four failures: reports 4 (a search for 'failed twice' finds $phrase)" || bad "four failures: reported $n, wanted 4: [$out]"
grep -qxF 'render-agent-files-3614 (server did not boot)' <<< "$out" \
  && ok "an entry with spaces is kept whole" || bad "an entry with spaces was split or lost: [$out]"
grep -qxF 'render-newlook-4470' <<< "$out" \
  && ok "a failure that never printed 'failed twice' is named" || bad "render-newlook-4470 missing: [$out]"

# Control: the same red output without the FAILED-LIST line. It must refuse, not answer 0, and not answer the two a
# phrase search would find. FAILED: (the people's form) is kept, so a reader that fell back to it fails this too.
NOLIST="$WORK/nolist.log"
grep -v '^FAILED-LIST:' "$FOUR" > "$NOLIST"
out="$(bash "$LIB" "$NOLIST" 2>"$WORK/err")"; rc=$?
[ "$rc" -eq 2 ] && ok "no FAILED-LIST line: exit 2 (cannot read)" || bad "no FAILED-LIST line: exit $rc, wanted 2"
[ -z "$out" ] && ok "no FAILED-LIST line: nothing on stdout (no partial list)" || bad "no FAILED-LIST line printed a list: [$out]"
grep -q 'cannot read the failed list' "$WORK/err" && ok "no FAILED-LIST line: says it cannot read the list" || bad "no FAILED-LIST line: no reason given"

# A run cut short before its summary (the runner killed mid-flight): also cannot read.
head -3 "$FOUR" > "$WORK/short.log"
bash "$LIB" "$WORK/short.log" >/dev/null 2>&1; rc=$?
[ "$rc" -eq 2 ] && ok "a run cut short: exit 2" || bad "a run cut short: exit $rc, wanted 2"

# An empty list line, and no file at all.
printf 'FAILED-LIST:  \n' > "$WORK/empty.log"
bash "$LIB" "$WORK/empty.log" >/dev/null 2>&1; rc=$?
[ "$rc" -eq 2 ] && ok "an empty FAILED-LIST: exit 2" || bad "an empty FAILED-LIST: exit $rc, wanted 2"
bash "$LIB" "$WORK/no-such.log" >/dev/null 2>&1; rc=$?
[ "$rc" -eq 2 ] && ok "a missing file: exit 2" || bad "a missing file: exit $rc, wanted 2"

# Green: the runner's two passing endings read as passed (exit 1), with nothing listed.
for ending in 'all page checks passed' 'every page check that ran passed; 1 quarantined and did not run (override above)'; do
  printf 'PASS  render-home\n%s\n' "$ending" > "$WORK/green.log"
  out="$(bash "$LIB" "$WORK/green.log" 2>/dev/null)"; rc=$?
  [ "$rc" -eq 1 ] && [ -z "$out" ] && ok "green ('${ending%%;*}'): exit 1, nothing listed" || bad "green ('$ending'): exit $rc, out [$out]"
done

# Two runs in one log: the later list is the answer.
{ printf 'FAILED-LIST:  old-a|old-b\n'; printf 'FAILED-LIST:  new-a\n'; } > "$WORK/two.log"
out="$(bash "$LIB" "$WORK/two.log" 2>/dev/null)"
[ "$out" = "new-a" ] && ok "two lists: the last one is read" || bad "two lists: read [$out], wanted new-a"

# A green run, then a run killed before its summary: the killed run has no answer, and the green one must not speak
# for it. And the reverse: a red run, then a green one, reads as green.
{ printf 'PASS  render-a\nran:     render-a\nall page checks passed\n'; printf 'PASS  render-a\nFAIL  render-b (failed twice)\n'; } > "$WORK/green-then-killed.log"
out="$(bash "$LIB" "$WORK/green-then-killed.log" 2>/dev/null)"; rc=$?
[ "$rc" -eq 2 ] && [ -z "$out" ] && ok "green then a killed run: exit 2, not the green run's pass" || bad "green then a killed run: exit $rc, out [$out]"
{ printf 'PASS  render-a\nran:     render-a\nall page checks passed\n'; printf 'SKIP  render-b (not in KOSMOS_BC_CI_ALLOWLIST)\n'; } > "$WORK/green-then-skip.log"
bash "$LIB" "$WORK/green-then-skip.log" >/dev/null 2>&1; rc=$?
[ "$rc" -eq 2 ] && ok "green then a killed run with only a SKIP line: exit 2" || bad "green then SKIP-only killed run: exit $rc, wanted 2"
{ printf 'FAIL  render-b (failed twice)\nran:     render-b\nFAILED:  render-b\nFAILED-LIST:  render-b\n'; printf 'PASS  render-b\nran:     render-b\nall page checks passed\n'; } > "$WORK/red-then-green.log"
out="$(bash "$LIB" "$WORK/red-then-green.log" 2>/dev/null)"; rc=$?
[ "$rc" -eq 1 ] && [ -z "$out" ] && ok "red then green: exit 1 (the later run)" || bad "red then green: exit $rc, out [$out]"

# A green run, then a run that refused to start (no checks, no summary, only its stop lines): cannot read.
{ printf 'PASS  render-a\nran:     render-a\nall page checks passed\n'; printf '🛑 No Playwright found, so the page layer cannot be checked.\n‼️  browser-checks did NOT complete. This is NOT a pass.\n'; } > "$WORK/green-then-refused.log"
bash "$LIB" "$WORK/green-then-refused.log" >/dev/null 2>&1; rc=$?
[ "$rc" -eq 2 ] && ok "green then a refused run: exit 2" || bad "green then a refused run: exit $rc, wanted 2"

# Entries are printed as written: no glob expansion, whatever directory it runs from.
printf 'FAILED-LIST:  x|*|render-y [webkit]\n' > "$WORK/glob.log"
out="$(cd "$REPO_ROOT/tools/lib" && bash "$LIB" "$WORK/glob.log" 2>/dev/null)"
want="$(printf 'x\n*\nrender-y [webkit]')"
[ "$out" = "$want" ] && ok "glob characters in entries are not expanded" || bad "glob characters expanded: [$out]"

# CRLF line endings read the same.
printf 'FAILED-LIST:  a|b\r\n' > "$WORK/crlf.log"
out="$(bash "$LIB" "$WORK/crlf.log" 2>/dev/null)"
[ "$out" = "$(printf 'a\nb')" ] && ok "CRLF line endings" || bad "CRLF: [$out]"

# The nightly workflow reads the list through this lib too (one reader, kosmos#9785), not its own parser.
WF="$REPO_ROOT/.github/workflows/browser-checks-full.yml"
grep -qF 'bash tools/lib/page-failed-list.sh "$log"' "$WF" && ok "browser-checks-full.yml reads FAILED-LIST through this lib" || bad "browser-checks-full.yml no longer reads FAILED-LIST through this lib"
grep -qE "sed[^|]*FAILED-LIST" "$WF" && bad "browser-checks-full.yml parses FAILED-LIST itself again (a second reader)" || ok "browser-checks-full.yml has no second FAILED-LIST parser"

# Sourced, as release.sh uses it: the function exists and gives the same answer.
out="$(. "$LIB"; kosmos_page_failed_list "$FOUR" | grep -c .)"
[ "$out" = 4 ] && ok "sourced: kosmos_page_failed_list reports 4" || bad "sourced: reported [$out]"

echo "FAILS: $fails"
[ "$fails" -eq 0 ]
