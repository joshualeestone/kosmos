#!/usr/bin/env bash
# Behavioural test for the #2760 P1 gated-steps region of tools/release.sh -- the
# restructure that lets the node suite (step 3) OVERLAP the headless render checks
# (step 3b) at low priority, opt-in via KOSMOS_CUT_PARALLEL=1.
#
# WHY THIS EXISTS: the restructure touches the single most safety-critical region
# of the cut -- the two gates that refuse to ship a red suite or a red page. The
# load-bearing invariant is that BOTH gates still RUN and still ABORT on red in
# BOTH the serial (default) and the parallel (opt-in) path. A bash -n cannot see
# that; a grep cannot see that; only running the region can. So this test extracts
# the region VERBATIM from release.sh (between the `#2760-P1 ... region START/END`
# markers, so it tracks the real bytes and cannot drift to a stale copy) and drives
# it under stubs for every red/green combination in both modes.
#
# It asserts the dangerous direction: a real red MUST abort. A test that only
# checked the green path would pass even if a red slipped through.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$HERE/.." && pwd)"
GUARD="$REPO_ROOT/tools/lib/cut-load-guard.sh"
PFL="$REPO_ROOT/tools/lib/page-failed-list.sh"   # kosmos#9785: the region's page-red abort reads the failed list with it
SHT="$REPO_ROOT/tools/lib/shell-tally.sh"   # kosmos#9878: step 3 prints the shell part's count with it
RELEASE="$REPO_ROOT/tools/release.sh"

fails=0
ok()  { echo "  PASS  $1"; }
bad() { echo "  FAIL  $1"; fails=$((fails + 1)); }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/test-cut-parallel-region.XXXXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# --- extract the region between the markers (fail LOUD if absent: a vacuous
#     extraction must never read as a pass) ---
REGION="$WORK/region.sh"
awk '
  /#2760-P1 gated-steps region START/ { grab=1; next }
  /#2760-P1 gated-steps region END/   { grab=0 }
  grab { print }
' "$RELEASE" > "$REGION"
region_lines="$(wc -l < "$REGION" | tr -d ' ')"
if [ "${region_lines:-0}" -lt 20 ]; then
  bad "region extraction: got $region_lines lines between the markers (expected the full gated-steps block). The START/END markers in tools/release.sh are missing or renamed -- this test cannot run."
  echo "FAILS: $fails"; exit 1
fi
ok "extracted the gated-steps region from release.sh ($region_lines lines, by marker)"
# kosmos#7363: the region runs its suite through cut_suite_env and its isolation rerun after cut_suite_unset, both defined
# earlier in release.sh (outside the markers). Lifted verbatim too, not stubbed, so the wrap runs here as it does in a cut.
HELPERS="$WORK/helpers.sh"
sed -n '/^# kosmos#7363 cut_suite helpers START/,/^# kosmos#7363 cut_suite helpers END$/p' "$REPO_ROOT/tools/release.sh" > "$HELPERS"
_hl="$(wc -l < "$HELPERS" | tr -d ' ')"
if [ "${_hl:-0}" -lt 5 ] || [ "$_hl" -gt 40 ] || ! grep -q '^# kosmos#7363 cut_suite helpers END$' "$HELPERS"; then
  bad "the cut_suite helpers block in release.sh is missing or unbounded (${_hl:-0} lines): the region calls them"; echo "FAILS: $fails"; exit 1
fi
if grep -q '^cut_suite_env() {$' "$HELPERS" && grep -q '^cut_suite_unset() {$' "$HELPERS"; then
  ok "lifted cut_suite_env and cut_suite_unset from release.sh (kosmos#7363)"
else
  bad "could not lift cut_suite_env and cut_suite_unset from release.sh: the region calls them"; echo "FAILS: $fails"; exit 1
fi

# #4534 (sibling of #4458): a parallel cut runs this suite INSIDE its own environment, with
# KOSMOS_CUT_PARALLEL=1 exported, and run() below keeps the caller's environment, so the SERIAL arms
# took the parallel branch and the 0.7.08 cut aborted at its own step 3. Every KOSMOS_ variable the guard
# and the region read is cleared here, listed FROM those files so a variable they gain later is cleared
# too. Each arm then sets exactly what it tests.
_region_vars="$(cat "$GUARD" "$REGION" | grep -vE '^[[:space:]]*#' | grep -oE '\$\{?KOSMOS_[A-Z_0-9]+' | tr -d '${' | sort -u)"
case " $(printf '%s ' $_region_vars)" in
  *" KOSMOS_CUT_PARALLEL "*) ok "listed the KOSMOS_ variables the guard and region read, KOSMOS_CUT_PARALLEL among them" ;;
  *) bad "could not list KOSMOS_CUT_PARALLEL among the variables the guard and region read; nothing is known to be cleared"; echo "FAILS: $fails"; exit 1 ;;
esac
for _v in $_region_vars; do unset "$_v"; done
# sanity: the region must still contain both gates' commands and both abort lines,
# or the extraction grabbed the wrong span.
grep -q 'yarn test' "$REGION"                     && ok "region contains the suite run (yarn test)"        || bad "region missing the suite run"
grep -q 'browser-checks.sh' "$REGION"             && ok "region contains the page run (browser-checks.sh)" || bad "region missing the page run"
grep -q 'the suite is genuinely red' "$REGION"    && ok "region contains the suite-red abort"              || bad "region missing the suite-red abort"
grep -q 'the page checks are red' "$REGION"        && ok "region contains the page-red abort"               || bad "region missing the page-red abort"
grep -q 'nice -n' "$REGION"                        && ok "region backgrounds the suite at low priority (nice)" || bad "region missing nice (low-priority suite)"
grep -q 'kosmos_cut_parallel_ok' "$REGION"         && ok "region gates the overlap on kosmos_cut_parallel_ok"  || bad "region missing the parallel gate"

# CLAUDE.md Convention #5 ("two derivations of one fact"): the page-gate invocation is
# duplicated byte-for-byte between the parallel branch and the serial branch (the SUITE
# invocation is deliberately NOT -- the parallel one adds `nice`). A comment asserts the two
# are "the SAME command", but a comment is not enforcement: a future edit to one branch (an
# added env var, a changed strict-version flag) could silently drift from the other with
# nothing catching it. Pin them equal here -- Convention #5's sanctioned "a test that pins
# duplicates equal" -- matching on the `>"$_page_log"` redirect so prose mentions of
# browser-checks.sh in comments cannot satisfy it.
pg_count=$(grep -c 'bash tools/browser-checks.sh >"$_page_log"' "$RELEASE")
[ "$pg_count" -eq 2 ] \
  && ok "page-gate invocation appears exactly twice in release.sh (parallel + serial branch)" \
  || bad "expected exactly 2 page-gate invocations in release.sh, found $pg_count -- a branch gained or lost one"
pg_distinct=$(grep 'bash tools/browser-checks.sh >"$_page_log"' "$RELEASE" | sed 's/^[[:space:]]*//' | sort -u | grep -c .)
[ "$pg_distinct" -eq 1 ] \
  && ok "the parallel and serial page-gate invocations are byte-identical (modulo indent)" \
  || bad "the parallel and serial page-gate invocations have DRIFTED ($pg_distinct distinct forms) -- Convention #5: keep them identical"

# --- drive the region under stubs ---
# $1 desc  $2 extra-env (space-separated VAR=val)  $3 expect (0=completes / 1=aborts)
#   optional $4 = a label the run's STEP output MUST contain (branch-taken proof)
run() {
  local desc="$1" extraenv="$2" expect="$3" wantstep="${4:-}" notwant="${5:-}"
  local repo bin out rc got
  repo="$(mktemp -d "$WORK/repo.XXXXXX")"; bin="$(mktemp -d "$WORK/bin.XXXXXX")"
  local fhome; fhome="$(mktemp -d "$WORK/home.XXXXXX")"
  mkdir -p "$repo/tools" "$fhome/.claude/logs"
  # kosmos#10327: a recording kosmos where this computer's would be under HOME. release.sh posts a final red through it;
  # WANT_POSTS below counts what reached it. The real one is never on this path: HOME is this temp folder. Like the real
  # one, it refuses a caller that carries an agent's identity, and every run below carries one, as a cut from an
  # agent's session does.
  mkdir -p "$fhome/.local/share/kosmos/bin"
  printf '%s\n' '#!/usr/bin/env bash' '[ -z "${KOSMOS_AGENT_TOKEN:-}${KOSMOS_AGENT_SESSION:-}${TMUX_PANE:-}" ] || { echo "kosmos notice is for a job on this computer" >&2; exit 2; }' 'd="$(cd "$(dirname "$0")/../../../.." && pwd)"; mkdir -p "$d/posted"; { printf "ARGS:"; printf " %s" "$@"; printf "\n"; cat; } > "$(mktemp "$d/posted/p.XXXXXX")"' > "$fhome/.local/share/kosmos/bin/kosmos"
  chmod +x "$fhome/.local/share/kosmos/bin/kosmos"
  # the page gate stub: print a PASS line the region greps for, then (kosmos#9785) the runner's FAILED-LIST line when
  # PAGE_LIST is set, then exit PAGE_EXIT.
  # PAGE_REFUSE prints a 🛑 refusal and stops before any check or summary, as the runner does with no Playwright.
  printf '%s\n' '[ -z "${PAGE_REFUSE:-}" ] || { echo "🛑 stub refusal: no Playwright"; exit 2; }; echo "PASS stub-page-check"; [ -z "${PAGE_BLOCK_STOP:-}" ] || for f in "$TMPDIR"/tmp.*; do case "${f##*/}" in *.*.*) continue ;; esac; [ -f "$f" ] && mkdir "$f.watch-stop" && echo "$f.watch-stop" >> "$HOME/blocked"; done; [ -z "${PAGE_FIRST:-}" ] || echo "FAIL  $PAGE_FIRST (first attempt)"; [ -z "${PAGE_NOW:-}" ] || printf "%s\n" "$PAGE_NOW" | tr "|" "\n" | sed "s/^/FAILED-NOW:  /"; [ -z "${PAGE_SLOW:-}" ] || { sleep "$PAGE_SLOW"; echo "$(date -u +%FT%TZ) page_stub_end" >> "$HOME/.claude/logs/cut-suite-runs.log"; }; [ -z "${PAGE_LIST:-}" ] || echo "FAILED-LIST:  $PAGE_LIST"; exit "${PAGE_EXIT:-0}"' > "$repo/tools/browser-checks.sh"
  # PAGE_SLOW=<s> keeps the page layer running after its FAILED-NOW lines, then marks its own end in the record, so an
  # arm can show the watch spoke DURING the run. PAGE_BLOCK_STOP puts a folder where the stop file would go, for
  # every log under TMPDIR (in that arm the region's bare mktemp is pointed there, see below: on macOS it ignores
  # TMPDIR), and names each folder in $HOME/blocked so run() can count and remove them.
  # kosmos#10327: PAGE_NOW (a|b) prints the runner's "FAILED-NOW:  <entry>" line per final failure; PAGE_FIRST prints a
  # first-attempt FAIL line only, which is not final and must not be said.
  # the suite stub: print the tally lines the region greps for, then exit YARN_EXIT.
  {
    printf '%s\n' '#!/usr/bin/env bash'
    printf '%s\n' 'echo "ℹ tests 1"; echo "ℹ pass 1"; echo "ℹ fail 0"; [ -n "${SHELL_NONE:-}" ] || { echo "shell-shard 1/1: 3 of 3 test:shell commands"; if [ -n "${SHELL_KILLED:-}" ]; then :; elif [ -n "${SHELL_RED:-}" ]; then echo "shell-shard 1/1: FAILED (exit 1): bash tools/y.sh (its own output is between its [2/3] start and time lines)"; else echo "shell-shard 1/1: all 3 passed"; fi; }; exit "${YARN_EXIT:-0}"'
  } > "$bin/yarn"; chmod +x "$bin/yarn"
  # kosmos#9878: the shell part's due count is asked of shell-shard.js (list 1 1); this stand-in lists three commands.
  printf '%s\n' 'if (process.argv[2] === "list") console.log("a\nb\nc");' > "$repo/tools/shell-shard.js"

  # TMPDIR="$WORK" (#6799): the region's bare `mktemp` logs land in $TMPDIR, which is /tmp on Linux, and the region
  # leaves removing them to release.sh's own exit; inside $WORK the trap above removes them (run-tests.sh's #4273 leak
  # guard caught 7 left behind on ubuntu-latest).
  out="$(cd "$repo" && env -u KOSMOS_PAGE_RED_NOTICE KOSMOS_AGENT_TOKEN=test-agent-token KOSMOS_AGENT_SESSION=test-agent TMUX_PANE=%99 PATH="$bin:$PATH" HOME="$fhome" TMPDIR="$WORK" REPO="$repo" V="9.9.9" $extraenv bash -c '
    set -euo pipefail
    . "'"$GUARD"'"
    . "'"$HELPERS"'"
    . "'"$PFL"'"
    . "'"$SHT"'"
    # kosmos#9785: the suite-red abort names the failing files from the failures report; stubbed like the verdict.
    kosmos_failures_report_read(){ if [ -n "${REPORT_BAD:-}" ]; then echo "bad stub report unreadable"; elif [ -n "${REPORT_ZERO:-}" ]; then echo "ok 0"; else printf "ok 1\nstub-red.test.js\n"; fi; }
    kosmos_red_gates_read(){ echo "red stub-leak-guard"; }
    step(){ echo "STEP: $1" >&2; }
    # kosmos#9878: SHELL_RERUN writes what the rerun guard writes when the shell part first runs there (#9713): two
    # attempts that each printed a pass line (the first went red after its shard), so only the last one adds up to 3.
    kosmos_isolation_rerun_verdict(){ [ -z "${SHELL_RERUN:-}" ] || printf "=== shell part, attempt 1/2 ===\nshell-shard 1/1: all 3 passed\nrun-tests: the leak guard was red after a green shard\n=== shell part, attempt 2/2 ===\nshell-shard 1/1: all 3 passed\n" > "$1.shell-part.log"; [ -z "${WHOLE_GATE:-}" ] || echo "  whole suite: PASSED alone on attempt 1/1 -> contention, not a defect. Dismissed."; return "${RERUN_RC:-0}"; }
    source "'"$REGION"'"
    echo "REGION-COMPLETED-OK"
  ' 2>&1)"; rc=$?
  [ "$rc" -eq 0 ] && got=0 || got=1

  if [ "$got" = "$expect" ]; then
    ok "$desc"
  else
    bad "$desc (rc=$rc, expected-abort=$expect)"; printf '%s\n' "$out" | sed 's/^/         | /'
  fi
  if [ -n "$wantstep" ]; then
    # A case match, not a pipe into grep -q (kosmos#10327): under pipefail the early reader made this arm red by
    # itself on a loaded machine (8 to 10 arms a run at load 48, main's own copy included), with "Broken pipe".
    case "$out" in *"$wantstep"*) ok "  ^ took the expected branch ($wantstep)" ;; *) bad "  ^ wrong branch: STEP output did not contain [$wantstep]" ;; esac
  fi
  # kosmos#9878: optional $5, a line the run must NOT print (the control for a line that only some shapes earn).
  if [ -n "$notwant" ]; then
    # A case match, not a pipe into grep -q: under pipefail an early reader can make the pipe fail (#8195).
    case "$out" in *"$notwant"*) bad "  ^ printed what it must not: [$notwant]" ;; *) ok "  ^ and did not print [$notwant]" ;; esac
  fi
  # kosmos#10327: WANT_REC, a line the cut's record must hold after this run; WANT_ORDER="a<<b", a must print before b.
  if [ -n "${WANT_REC:-}" ]; then
    if grep -qF -- "$WANT_REC" "$fhome/.claude/logs/cut-suite-runs.log" 2>/dev/null; then ok "  ^ the record of cuts holds [$WANT_REC]"; else bad "  ^ the record of cuts does not hold [$WANT_REC]"; fi
  fi
  if [ -n "${WANT_REC_ORDER:-}" ]; then
    local ra="${WANT_REC_ORDER%%<<*}" rb="${WANT_REC_ORDER#*<<}" rla rlb rec="$fhome/.claude/logs/cut-suite-runs.log"
    rla="$(awk -v s="$ra" 'index($0, s) && !n { n = NR } END { print n }' "$rec" 2>/dev/null)"; rlb="$(awk -v s="$rb" 'index($0, s) && !n { n = NR } END { print n }' "$rec" 2>/dev/null)"
    if [ -n "$rla" ] && [ -n "$rlb" ] && [ "$rla" -lt "$rlb" ]; then ok "  ^ the record holds [$ra] before [$rb]"; else bad "  ^ record order: [$ra] at line ${rla:-none}, [$rb] at line ${rlb:-none}"; fi
  fi
  # kosmos#10327: WANT_POSTS, how many posts reached the recording kosmos (they are sent detached, so wait briefly).
  if [ -n "${WANT_POSTS:-}" ]; then
    local np=0 w=0
    while :; do np="$(grep -h '^ARGS:' "$fhome"/posted/p.* 2>/dev/null | wc -l | tr -d ' ')"; np="${np:-0}"; [ "$np" -lt "$WANT_POSTS" ] && [ "$w" -lt 30 ] || break; sleep 0.1; w=$((w + 1)); done
    [ "$WANT_POSTS" -gt 0 ] || sleep 1
    np="$(grep -h '^ARGS:' "$fhome"/posted/p.* 2>/dev/null | wc -l | tr -d ' ')"; np="${np:-0}"
    if [ "$np" -eq "$WANT_POSTS" ]; then ok "  ^ $np post(s) reached this computer's kosmos"; else bad "  ^ $np post(s) reached kosmos, wanted $WANT_POSTS"; fi
    if [ "$WANT_POSTS" -gt 0 ]; then
      if grep -hqxF 'ARGS: notice --from page-red-watch --stdin fleetreleases' "$fhome"/posted/p.* 2>/dev/null; then ok "  ^ as a notice from page-red-watch, to Fleet Releases"; else bad "  ^ the post's words: $(cat "$fhome"/posted/p.* 2>/dev/null | head -1)"; fi
    fi
  fi
  if [ -n "${WANT_ORDER:-}" ]; then
    local a="${WANT_ORDER%%<<*}" b="${WANT_ORDER#*<<}" la lb
    la="$(awk -v s="$a" 'index($0, s) && !n { n = NR } END { print n }' <<< "$out")"; lb="$(awk -v s="$b" 'index($0, s) && !n { n = NR } END { print n }' <<< "$out")"
    if [ -n "$la" ] && [ -n "$lb" ] && [ "$la" -lt "$lb" ]; then ok "  ^ [$a] is printed before [$b]"; else bad "  ^ order: [$a] at line ${la:-none}, [$b] at line ${lb:-none}"; fi
  fi
  BLOCKED=0
  if [ -s "$fhome/blocked" ]; then
    while IFS= read -r _b; do case "$_b" in */tmp.*.watch-stop) rmdir "$_b" 2>/dev/null && BLOCKED=$((BLOCKED + 1)) ;; esac; done < "$fhome/blocked"
  fi
  rm -rf "$repo" "$bin" "$fhome"
}

echo "--- SERIAL mode (flag off -> current behaviour, unchanged) ---"
run "serial: green suite + green page -> completes"                 ""                                   0 "STEP: == 3. "
run "serial: REAL red suite (rerun stays red) -> ABORTS"            "YARN_EXIT=1 RERUN_RC=1"              1
run "serial: red suite dismissed as contention -> completes"        "YARN_EXIT=1 RERUN_RC=0 PAGE_EXIT=0"  0
run "serial: green suite + RED page -> ABORTS"                      "YARN_EXIT=0 PAGE_EXIT=1"             1
run "serial: page COULD-NOT-RUN (127) -> ABORTS"                    "YARN_EXIT=0 PAGE_EXIT=127"           1
# kosmos#9785: the aborts name what failed, from the runner's own lists, and say so when a list cannot be read.
run "serial: RED page names every check in its FAILED-LIST"         "YARN_EXIT=0 PAGE_EXIT=1 PAGE_LIST=chk-a|chk-b|chk-c" 1 "3 failed, from the runner's FAILED-LIST"
run "serial: RED page names a check that printed no FAIL line"      "YARN_EXIT=0 PAGE_EXIT=1 PAGE_LIST=chk-a|chk-b|chk-c" 1 "  red  chk-c"
run "serial: RED page with no FAILED-LIST says it cannot read it"   "YARN_EXIT=0 PAGE_EXIT=1"             1 "WHICH checks failed cannot be read"
run "serial: RED suite names its failing files"                     "YARN_EXIT=1 RERUN_RC=1"              1 "  failing in the first pass  stub-red.test.js"
run "serial: page REFUSED to start: its 🛑 line reaches the cut log" "YARN_EXIT=0 PAGE_EXIT=2 PAGE_REFUSE=1" 1 "🛑 stub refusal: no Playwright"
run "serial: page REFUSED to start: no guessed cause, the reader's"  "YARN_EXIT=0 PAGE_EXIT=2 PAGE_REFUSE=1" 1 "printed no summary (it refused to start or was cut short"
run "serial: RED suite with no failing node file says where to look" "YARN_EXIT=1 RERUN_RC=1 REPORT_ZERO=1" 1 "no failing test file was named: the red is node's own exit (no test named), a later stage of the suite, or a leak guard (leak guards: red stub-leak-guard)"
run "serial: RED suite with an unreadable report says so"           "YARN_EXIT=1 RERUN_RC=1 REPORT_BAD=1" 1 "which test files failed cannot be read: stub report unreadable (the isolation rerun below decides"
# kosmos#9878: step 3 prints the shell part's own count beside the node tally, read from the suite's output; with no
# shard pass line in it, it says so (the control: the count is read, not printed regardless).
run "serial: the shell part's count is in the cut log"               ""                                   0 "shell part: all 3 of 3 test:shell commands passed (1 shard)"
run "serial: no shell pass line is said, not counted (control)"      "SHELL_NONE=1"                       0 "shell part: did not start: no shard line in the suite output (3 test:shell commands were due)"
run "serial: node red names why the first run has no shell line"      "YARN_EXIT=1 RERUN_RC=0 PAGE_EXIT=0 SHELL_NONE=1" 0 "(the suite exited 1 before test:shell started: a red node part, or a run that could not start, stops the suite there; the rerun below decides)"
run "serial: a red shell shard is named, with no node-red note"       "YARN_EXIT=1 RERUN_RC=1 SHELL_RED=1"  1 "shell part: red in this run: shard 1/1 (exit 1): bash tools/y.sh (its own output is between its [2/3] start and time lines)" "stops the suite there"
run "serial: a shell part killed after it started gets no node note"  "YARN_EXIT=1 RERUN_RC=1 SHELL_KILLED=1" 1 "shell part: started, but no shard printed its pass line, so it did not finish (3 test:shell commands were due)" "stops the suite there"
run "serial: the whole-gate rerun says it keeps no shell count"        "YARN_EXIT=1 RERUN_RC=0 PAGE_EXIT=0 SHELL_NONE=1 WHOLE_GATE=1" 0 "(isolation rerun) shell part: no count from the whole-suite rerun (it keeps no output); its exit 0 covers test:shell with the node part"

echo "--- PARALLEL mode (opt-in + quiet box -> overlap) ---"
# Pin BOTH cores and max-load so the parallel arms take the overlap branch on ANY host,
# CI included. Without KOSMOS_CUT_PARALLEL_MIN_CORES=1 these arms depend on the host having
# >= 8 cores (the default min); CI runs on macos-latest (3-4 cores), where the decision
# returns SERIAL, the "== 3+3b." branch assertion fails, AND the parallel-mode abort proofs
# silently never run -- defeating this test's whole purpose. FAKE_LOAD=0.1 < MAX_LOAD=5
# keeps the load arm host-independent too. (The unit tests in test-cut-load-guard.sh pin
# MIN_CORES=1 on every decision case for exactly this reason.)
P="KOSMOS_CUT_PARALLEL=1 KOSMOS_FAKE_LOAD=0.1 KOSMOS_CUT_PARALLEL_MIN_CORES=1 KOSMOS_CUT_PARALLEL_MAX_LOAD=5"
run "parallel: green suite + green page -> completes"               "$P"                                  0 "STEP: == 3+3b."
run "parallel: REAL red suite (rerun stays red) -> ABORTS"          "$P YARN_EXIT=1 RERUN_RC=1 PAGE_EXIT=0" 1
run "parallel: red suite dismissed as contention -> completes"      "$P YARN_EXIT=1 RERUN_RC=0 PAGE_EXIT=0" 0
run "parallel: green suite + RED page -> ABORTS"                    "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0" 1
run "parallel: page COULD-NOT-RUN (127) -> ABORTS"                  "$P YARN_EXIT=0 PAGE_EXIT=127 RERUN_RC=0" 1
run "parallel: RED page names every check in its FAILED-LIST"       "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_LIST=chk-a|chk-b" 1 "2 failed, from the runner's FAILED-LIST"
run "parallel: RED page with no FAILED-LIST says it cannot read it" "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0" 1 "WHICH checks failed cannot be read"
run "parallel: the shell part's count is in the cut log"             "$P"                                  0 "shell part: all 3 of 3 test:shell commands passed (1 shard)"
run "parallel: node red dismissed, the shell part's own run is counted" "$P YARN_EXIT=1 RERUN_RC=0 PAGE_EXIT=0 SHELL_NONE=1 SHELL_RERUN=1" 0 "(isolation rerun) shell part: all 3 of 3 test:shell commands passed (1 shard)"

# kosmos#10327: while the suite runs beside it, a page check that has failed for good is said at once and recorded,
# before the suite's own tally is read; the verdict is unchanged. Controls: a green page layer says nothing, a
# first-attempt FAIL line says nothing, and the serial path (page layer after the suite) has no early word to give.
echo "--- kosmos#10327: the early word on a red page layer ---"
grep -qF 'kosmos_page_red_watch "$_page_log" "$V" "$_page_watch_stop"' "$REGION" && ok "region starts the page-red watch beside the page layer" || bad "region does not start kosmos_page_red_watch"
WANT_REC="version=9.9.9 page_red_now=chk-a" WANT_ORDER="ALREADY RED<<ℹ tests 1" \
run "parallel: a final red is said at once, and the cut still ABORTS"  "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_NOW=chk-a|chk-b PAGE_LIST=chk-a|chk-b" 1 "the page layer is ALREADY RED"
WANT_REC="version=9.9.9 page_red_now=chk-b" WANT_POSTS=2 \
run "parallel: every final red is said, the second too"               "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_NOW=chk-a|chk-b PAGE_LIST=chk-a|chk-b" 1 "): chk-b. It failed for good"
run "parallel: a final red said, then the full list as before"        "$P YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_NOW=chk-a|chk-b PAGE_LIST=chk-a|chk-b" 1 "2 failed, from the runner's FAILED-LIST"
WANT_POSTS=0 \
run "parallel: KOSMOS_PAGE_RED_NOTICE set empty posts nothing, and still says it" "$P KOSMOS_PAGE_RED_NOTICE= YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_NOW=chk-a PAGE_LIST=chk-a" 1 "the page layer is ALREADY RED"
run "parallel: the early word does not make a green exit red"         "$P YARN_EXIT=0 PAGE_EXIT=0 RERUN_RC=0 PAGE_NOW=chk-a" 0 "the page layer is ALREADY RED"
run "parallel: a green page layer says nothing early (control)"       "$P"                                  0 "" "ALREADY RED"
run "parallel: a first-attempt FAIL is not final and is not said"     "$P PAGE_FIRST=chk-a"                 0 "" "ALREADY RED"
# Said DURING the run, not at its end: the page layer goes on for 8 s after its final red and then marks its own end.
WANT_REC_ORDER="page_red_now=chk-a<<page_stub_end" \
run "parallel: the red is recorded while the page layer still runs"   "$P KOSMOS_CUT_PAGE_WATCH_SECS=1 YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_NOW=chk-a PAGE_SLOW=8 PAGE_LIST=chk-a" 1 "the page layer is ALREADY RED"
# A stop file that cannot be written neither ends the cut nor hangs it.
run "parallel: an unwritable stop file does not end a green cut"      "$P PAGE_BLOCK_STOP=1"                0 "STEP: == 3+3b."
# The arm above is empty if the stand-in blocked nothing: a folder must be where a stop file would have gone.
[ "$BLOCKED" -ge 1 ] && ok "  ^ and a folder did stand where the stop file goes (the arm is not empty)" || bad "  ^ PAGE_BLOCK_STOP blocked $BLOCKED stop files, expected at least 1: the arm above proves nothing"
run "parallel: an unwritable stop file, red page -> ABORTS as before"  "$P PAGE_BLOCK_STOP=1 YARN_EXIT=0 PAGE_EXIT=1 RERUN_RC=0 PAGE_LIST=chk-a" 1 "1 failed, from the runner's FAILED-LIST"
WANT_POSTS=0 \
run "serial: no watch, so no early word (the page layer runs last)"   "YARN_EXIT=0 PAGE_EXIT=1 PAGE_NOW=chk-a PAGE_LIST=chk-a" 1 "" "ALREADY RED"

echo
# kosmos#9878 CONTROL: step 3 reads two strings that tools/lib/cut-rerun-guard.sh writes, and the stubs above copy
# them. If the guard's wording changes, this fails rather than the stubs passing on a string nothing writes.
GUARD="$REPO_ROOT/tools/lib/cut-rerun-guard.sh"
for want in '=== shell part, attempt ' 'whole suite: PASSED alone'; do
  if grep -qF -- "$want" "$GUARD"; then ok "control: cut-rerun-guard.sh still writes [$want]"; else bad "control: cut-rerun-guard.sh no longer writes [$want]"; fi
done
echo "FAILS: $fails"
[ "$fails" -eq 0 ]
