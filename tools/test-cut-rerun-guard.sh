#!/usr/bin/env bash
# Test for tools/lib/cut-rerun-guard.sh (#2006): the cut's isolation-rerun
# discriminator. It re-runs a failing test FILE alone and dismisses ONLY a file
# that goes green alone (contention makes false reds, never false greens), so
# the controls below prove it does NOT dismiss a file that stays red, and does
# NOT dismiss a failure it cannot isolate.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
. "$REPO/tools/lib/cut-rerun-guard.sh"
# kosmos#9713: once every failing node file is dismissed, the guard runs the suite's shell part (which node's red kept
# from running) and goes on only on a green. Every dismissal arm below expects that part green, so the seam is set
# here; the #9713 arms near the end set it themselves. Without this the arms would run the real shell part.
export KOSMOS_SHELL_RERUN_CMD=true
# kosmos#10331: has <text> <plain string>. A case match, not printf | grep -q: under pipefail the early reader made
# these arms red by themselves on a loaded machine (9 arms of main's own copy at a load of 77, 12-07).
has() { case "$1" in *"$2"*) return 0 ;; esac; return 1; }
# The route helper sits up here because arms above its old place use it too (kosmos#10331).
route_of() { kosmos_isolation_rerun_route "$1" "$2"; }

fails=0
ok()  { echo "  PASS  $1"; }
bad() { echo "  FAIL  $1"; fails=$((fails + 1)); }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/test-cut-rerun-guard.XXXXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# A scratch repo with one file that passes alone and one that fails alone.
cat > "$WORK/pass.test.js" <<'EOF2'
const { test } = require('node:test'); const a = require('node:assert');
test('passes alone', () => { a.equal(1, 1); });
EOF2
cat > "$WORK/fail.test.js" <<'EOF2'
const { test } = require('node:test'); const a = require('node:assert');
test('fails alone', () => { a.equal(1, 2); });
EOF2

# kosmos#9703: the guard reads which files failed from the report the cut's suite writes beside its log
# (<log>.failures.json, by test-support/failing-files-reporter.js), never from the log's wording. Each fixture is a log
# with NO node wording in it plus a report. report <log> <fails> <unattributed> [file...]: the files are given relative
# to $WORK and written absolute, as node's events name them.
report() {
  local log="$1" n="$2" u="$3" f list="" sep=""
  shift 3
  : > "$log"
  for f in "$@"; do list="$list$sep\"$WORK/$f\""; sep=","; done
  printf '{"complete":true,"fails":%s,"files":[%s],"unattributed":%s,"summary":{"failed":%s,"cancelled":0}}\n' "$n" "$list" "$u" "$n" > "$log.failures.json"
  printf 'checked\n' > "$log.failures.json.gates"   # kosmos#9708: both leak guards ran and neither was red
}

# --- kosmos_failures_report_read: reading the report ---
log_pass="$WORK/log-pass"
report "$log_pass" 1 0 pass.test.js
got="$(kosmos_failures_report_read "$log_pass" "$WORK")"
[ "$got" = "ok 1
pass.test.js" ] && ok "reads the fail count and the failing file, relative to the repo" \
  || bad "report read got [$got], expected [ok 1 / pass.test.js]"
# The control that the log's wording is no longer read: a log full of node's spec wording and NO report must abort.
log_wordsonly="$WORK/log-wordsonly"
{ echo "test at pass.test.js:2:1"; printf '\xe2\x84\xb9 fail 1\n'; } > "$log_wordsonly"
got="$(kosmos_failures_report_read "$log_wordsonly" "$WORK")"
case "$got" in "bad there is no failures report"*) ok "a log with node's spec wording but no report reads as no report (the wording is not read)" ;;
  *) bad "a log with only spec wording read as [$got]" ;; esac

log_none="$WORK/log-none"
{ echo "a shell test failed"; echo "not ok 3 - something"; } > "$log_none"

# --- CONTENTION: a file that passes alone is dismissed -> verdict 0 ---
if out="$(kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "a file that passes alone (the report accounts for it) -> verdict 0 (contention dismissed)" \
  || bad "contention case: rc=$rc, expected 0"
has "$out" "Dismissed" && ok "narration says the file was dismissed (re-ran and why)" \
  || bad "narration missing 'Dismissed'"
has "$out" "The cut proceeds" && ok "narration says the cut proceeds" \
  || bad "narration missing the proceed line"

# --- CONTROL (dangerous answer): a file that stays red alone must NOT be dismissed -> verdict 1 ---
log_fail="$WORK/log-fail"
report "$log_fail" 1 0 fail.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_fail" "$WORK" 2)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "a file red in isolation across all attempts -> verdict 1 (abort), NOT dismissed" \
  || bad "real-red case: rc=$rc, expected 1"
has "$out" "real failure" && ok "narration names it a real failure" \
  || bad "narration missing 'real failure'"

# --- #2006 POST-NODE EXTENSION: a fail-0 red (the report counts 0) is NOT an isolable node
# file. A tally of 0 is not proof node passed (node can exit non-zero with `ℹ fail 0`
# and no 'test at' line), so the guard re-runs the WHOLE `yarn test` gate alone and
# dismisses ONLY on a green -- reproducing a real red in any stage (node, shell, or
# the browser-check gate). All of these drive the KOSMOS_SUITE_RERUN_CMD seam so the
# assertion never runs a real suite, and set SLEEP=0 so retries do not pause.
# A stray 'test at' line is present to prove this branch never reads the node file
# list. ---
export KOSMOS_SUITE_RERUN_SLEEP=0
unset KOSMOS_SUITE_RERUN_MAX   # #5907: the arms below set it themselves; an inherited one would change their counts
log_shellred="$WORK/log-shellred"
report "$log_shellred" 0 0
{ echo "test at pass.test.js:2:1"; echo "some later stage then failed"; } > "$log_shellred"

# CONTROL (dangerous answer): a gate that STAYS red alone must NOT be dismissed.
if out="$(KOSMOS_SUITE_RERUN_CMD=false kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "fail-0 + a gate that stays red alone -> verdict 1 (abort), even past a stray 'test at'" \
  || bad "fail-0 gate-red case: rc=$rc, expected 1"
has "$out" "a real failure, not contention" && ok "narration names it a real failure" \
  || bad "narration missing 'a real failure, not contention'"

# CONTENTION: a gate that passes alone IS dismissed (the whole point of the extension).
if out="$(KOSMOS_SUITE_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "fail-0 + a gate that passes alone -> verdict 0 (contention dismissed)" \
  || bad "fail-0 gate-contention case: rc=$rc, expected 0"
has "$out" "Dismissed" && ok "narration says the gate was dismissed" \
  || bad "narration missing 'Dismissed'"
has "$out" "The cut proceeds" && ok "narration says the cut proceeds" \
  || bad "narration missing the proceed line"

# TRANSIENT contention: red on attempt 1, green on attempt 2 -> dismissed (the retry is what
# lets an unrelated live page layer clear). A per-scratch counter script flips on the 2nd run.
flip="$WORK/flip.sh"; cnt="$WORK/flip.count"; : > "$cnt"
cat > "$flip" <<EOF
#!/bin/sh
n=\$(wc -l < "$cnt" 2>/dev/null | tr -d ' '); echo x >> "$cnt"
[ "\$n" -ge 1 ] && exit 0 || exit 1
EOF
chmod +x "$flip"
if out="$(KOSMOS_SUITE_RERUN_MAX=3 KOSMOS_SUITE_RERUN_CMD="sh $flip" kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 3)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "fail-0 + gate red on attempt 1, green on attempt 2 -> verdict 0 (transient contention dismissed)" \
  || bad "fail-0 gate-transient case: rc=$rc, expected 0"
has "$out" "attempt 2/3 -> contention" && ok "narration shows it dismissed on the 2nd attempt" \
  || bad "narration missing the attempt-2 dismissal"
# #5907: the whole-suite path has its own budget, default 1, whatever the caller's max (release.sh passes none, so 3).
: > "$cnt"
if out="$(env -u KOSMOS_SUITE_RERUN_MAX KOSMOS_SUITE_RERUN_CMD="sh $flip" bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3"' _ "$REPO" "$log_shellred" "$WORK")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ "$(wc -l < "$cnt" | tr -d ' ')" = 1 ] && has "$out" "re-cut with KOSMOS_SUITE_RERUN_MAX=3 set to allow up to 3" && ok "by default the whole suite is re-run ONCE, whatever the file-by-file max (one red attempt, then abort, naming the override)" \
  || bad "default whole-suite budget: rc=$rc runs=$(wc -l < "$cnt" | tr -d ' ') out=$out"
for badmax in 0 abc 007 6 1000 99999999999999999999; do
  : > "$cnt"
  if out="$(KOSMOS_SUITE_RERUN_MAX="$badmax" KOSMOS_SUITE_RERUN_CMD="sh $flip" kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 3)"; then rc=0; else rc=$?; fi
  { [ "$rc" -eq 1 ] && [ "$(wc -l < "$cnt" | tr -d ' ')" = 1 ] && has "$out" "budget '$badmax' is not a whole number from 1 to 5"; } \
    && ok "KOSMOS_SUITE_RERUN_MAX=$badmax runs the suite once and says so (never 'across all 0 attempts')" \
    || bad "bad budget $badmax: rc=$rc runs=$(wc -l < "$cnt" | tr -d ' ') out=$out"
done
: > "$cnt"
if out="$(KOSMOS_SUITE_RERUN_MAX=5 KOSMOS_SUITE_RERUN_CMD="sh $flip" kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 0 ] && [ "$(wc -l < "$cnt" | tr -d ' ')" = 2 ] && ! has "$out" "not a whole number"; } \
  && ok "KOSMOS_SUITE_RERUN_MAX=5 is accepted (the top of the range): a second attempt runs and dismisses" \
  || bad "budget 5: rc=$rc runs=$(wc -l < "$cnt" | tr -d ' ') out=$out"
if out="$(KOSMOS_SUITE_RERUN_MAX=3 KOSMOS_SUITE_RERUN_CMD=false kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 1 ] && has "$out" "across all 3 attempts" && ! has "$out" "re-cut with KOSMOS_SUITE_RERUN_MAX=3 set"; } \
  && ok "an abort at a budget of 3 or more does not tell the person to set 3" \
  || bad "budget 3 abort: rc=$rc out=$out"

# The rerun runs IN $repo: a command that greps a repo-local file must see it. Prove cd works.
echo "sentinel" > "$WORK/repo-marker"
if out="$(KOSMOS_SUITE_RERUN_CMD='grep -q sentinel repo-marker' kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "the whole-suite rerun runs INSIDE \$repo (a repo-relative command sees the tree)" \
  || bad "whole-suite rerun cwd: rc=$rc, expected 0 (grep of a repo-local file should pass)"

# ERREXIT (dismiss path): a DIRECT caller under set -euo pipefail (release.sh's context, minus
# its if-wrapper) must reach the rerun loop and dismiss without aborting at any bare-list step.
export REPO WORK log_shellred
eset3_out="$(bash -c 'set -euo pipefail; export KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_CMD=true; . "$REPO/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 2' 2>&1)"; eset3_rc=$?
if [ "$eset3_rc" -eq 0 ] && has "$eset3_out" "Dismissed"; then
  ok "as a DIRECT caller under set -euo pipefail, the fail-0 rerun reaches the loop and dismisses (errexit-safe)"
else
  bad "errexit-safety (dismiss path): rc=$eset3_rc out=[$eset3_out]"
fi

# ERREXIT (multi-attempt abort path): CMD=false with max 2 EXERCISES the increment
# (attempt=$((attempt+1))) AND the inter-attempt sleep-guard `if [...] && [...]; then`
# under active set -e -- the exact lines the dismiss-on-attempt-1 case never reaches.
# A bare `&&` list or a `((...))` that returned non-zero here would abort before the
# verdict; the correct behavior is a clean return 1 (the loop exhausts and aborts).
eset4_out="$(bash -c 'set -euo pipefail; export KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_CMD=false KOSMOS_SUITE_RERUN_MAX=2; . "$REPO/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 2' 2>&1)"; eset4_rc=$?
if [ "$eset4_rc" -eq 1 ] && has "$eset4_out" "across all 2 attempts" && has "$eset4_out" "re-cut with KOSMOS_SUITE_RERUN_MAX=3 set"; then
  ok "as a DIRECT caller under set -euo pipefail, the multi-attempt abort path exercises the increment + sleep-guard and returns 1 cleanly (errexit-safe)"
else
  bad "errexit-safety (multi-attempt abort path): rc=$eset4_rc out=[$eset4_out]"
fi
unset KOSMOS_SUITE_RERUN_SLEEP

# --- COMPLETENESS (kosmos#9703): a report that cannot prove every failure is a re-runnable .test.js -> verdict 1 ---
# Each arm also lists pass.test.js, which passes alone: a guard that skipped the check would dismiss on it.
abort_arm() {   # abort_arm <name> <log> <narration that must appear>
  if out="$(kosmos_isolation_rerun_verdict "$2" "$WORK" 1)"; then rc=0; else rc=$?; fi
  # case, not printf | grep -q: under pipefail an early reader can fail a pipeline because it matched (#8195).
  case "$rc:$out" in 1:*"$3"*"cannot be proven complete"*) true ;; *) false ;; esac \
    && ok "$1 -> verdict 1 (abort, not dismissed)" || bad "$1: rc=$rc, expected 1 naming [$3]: $out"
}
log_unattr="$WORK/log-unattr"; report "$log_unattr" 2 1 pass.test.js
abort_arm "a failure that names no file beside a dismissable one" "$log_unattr" "1 failing test(s) name no file"
# A failure registered from a helper names the helper, not a .test.js: it cannot be re-run alone.
log_helper="$WORK/log-helper"; report "$log_helper" 2 0 pass.test.js engine/helper.js
abort_arm "a failure on a non-.test.js path (helper) beside a dismissable .test.js" "$log_helper" "is not a .test.js file under"
log_outside="$WORK/log-outside"; report "$log_outside" 2 0 pass.test.js ../elsewhere.test.js
abort_arm "a failing .test.js OUTSIDE the repo beside a dismissable one" "$log_outside" "is not a .test.js file under"
log_nofile="$WORK/log-nofile"; report "$log_nofile" 1 0
abort_arm "fail 1 but no file named" "$log_nofile" "names no file"
log_half="$WORK/log-half"; : > "$log_half"; printf '{"complete":false,"fails":1,"files":["%s"],"unattributed":0}\n' "$WORK/pass.test.js" > "$log_half.failures.json"
abort_arm "a report not marked complete" "$log_half" "is incomplete or not in the reporter's shape"
log_garbled="$WORK/log-garbled"; : > "$log_garbled"; printf '{"complete":true,"fails":1,"fi' > "$log_garbled.failures.json"
abort_arm "a cut-off report (not JSON)" "$log_garbled" "is not JSON"
# The report's count must equal node's own root summary (failed + cancelled), or a failure node counted without an
# event naming its file would go unaccounted.
log_sum="$WORK/log-sum"; : > "$log_sum"; printf '{"complete":true,"fails":1,"files":["%s"],"unattributed":0,"summary":{"failed":1,"cancelled":1}}\n' "$WORK/pass.test.js" > "$log_sum.failures.json"
abort_arm "a report counting fewer failures than node's summary" "$log_sum" "but node's own summary counts 1 failed and 1 cancelled"
log_nosum="$WORK/log-nosum"; : > "$log_nosum"; printf '{"complete":true,"fails":1,"files":["%s"],"unattributed":0}\n' "$WORK/pass.test.js" > "$log_nosum.failures.json"
abort_arm "a report with no node summary" "$log_nosum" "node's own summary counts nothing"
log_strfail="$WORK/log-strfail"; : > "$log_strfail"; printf '{"complete":true,"fails":"1","files":["%s"],"unattributed":0}\n' "$WORK/pass.test.js" > "$log_strfail.failures.json"
abort_arm "a fail count that is not a number" "$log_strfail" "is incomplete or not in the reporter's shape"

# --- DEDUP: one file with MULTIPLE failing tests: the count is per test, the list per file ---
log_multi="$WORK/log-multi"; report "$log_multi" 3 0 pass.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_multi" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && case "$out" in *"1 node test file(s) (3 failing test(s))"*) true ;; *) false ;; esac \
  && ok "one file with 3 failing tests passes alone -> verdict 0 (dismissed), narrating both counts" \
  || bad "multi-test-single-file case: rc=$rc, expected 0: $out"

# --- END TO END with the real reporter (kosmos#9703): node --test writes the report, the guard reads it. The file
# fails under the suite only (SUITE_RED=1), as a contended file does, and its failure is INSIDE a group: spec prints
# no "test at" line for the group, so the old text parse counted fewer lines than "fail N" and always aborted. ---
mkdir -p "$WORK/e2e"
cat > "$WORK/e2e/flaky.test.js" <<'EOF2'
const { test } = require('node:test'); const a = require('node:assert');
test('group', async (t) => { await t.test('inner', () => { a.equal(process.env.SUITE_RED === '1', false); }); });
EOF2
cat > "$WORK/e2e/broken.test.js" <<'EOF2'
const { test } = require('node:test'); const a = require('node:assert');
test('group', async (t) => { await t.test('inner', () => { a.equal(1, 2); }); });
EOF2
cat > "$WORK/e2e/flakysuite.test.js" <<'EOF2'
const { describe, it } = require('node:test'); const a = require('node:assert');
describe('suite', () => { it('inner', () => { a.equal(process.env.SUITE_RED === '1', false); }); });
EOF2
cat > "$WORK/e2e/suitebody.test.js" <<'EOF2'
const { describe } = require('node:test');
describe('suite', () => { throw new Error('a real failure no test is counted for'); });
EOF2
e2e() {   # e2e <log> <file...>: run the files as a suite with the reporter, as run-tests.sh does for the cut
  local log="$1"; shift
  # NODE_TEST_CONTEXT unset: when this file runs inside a node --test, a nested one with it set runs nothing.
  ( unset NODE_TEST_CONTEXT; cd "$WORK/e2e" && SUITE_RED=1 node --test --test-reporter=spec --test-reporter-destination=stdout \
      "--test-reporter=$REPO/test-support/failing-files-reporter.js" "--test-reporter-destination=$log.failures.json" "$@" ) > "$log" 2>&1
  printf 'checked\n' > "$log.failures.json.gates"   # kosmos#9708: run-tests.sh writes this after its leak guards
}
log_e2e="$WORK/log-e2e"; e2e "$log_e2e" flaky.test.js
got="$(kosmos_failures_report_read "$log_e2e" "$WORK/e2e")"
[ "$got" = "ok 2
flaky.test.js" ] && ok "the real reporter's report reads as 2 failures (the group and its test) in flaky.test.js" \
  || bad "real report read as [$got]: $(cat "$log_e2e.failures.json" 2>&1)"
if out="$(kosmos_isolation_rerun_verdict "$log_e2e" "$WORK/e2e" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "a failure inside a group that passes alone -> verdict 0 (dismissed; the text parse always aborted this)" \
  || bad "end-to-end contention: rc=$rc, expected 0: $out"
log_e2e2="$WORK/log-e2e2"; e2e "$log_e2e2" flaky.test.js broken.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_e2e2" "$WORK/e2e" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 1 ] && case "$out" in *"broken.test.js: red in isolation"*) true ;; *) false ;; esac; } \
  && ok "CONTROL: the same run with a file that stays red alone -> verdict 1 (abort, naming it)" \
  || bad "end-to-end real red: rc=$rc, expected 1: $out"
# describe(): node emits a test:fail for the suite too, but counts only its test, so the report must still match.
log_e2e3="$WORK/log-e2e3"; e2e "$log_e2e3" flakysuite.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_e2e3" "$WORK/e2e" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "a contended failure inside describe() that passes alone -> verdict 0 (dismissed)" \
  || bad "end-to-end describe contention: rc=$rc, expected 0: $out"
# A suite whose body throws counts as no failing test at all, yet it is real; beside a contended file it must still
# be re-run alone (and stay red), never left out while the contended one is dismissed.
log_e2e4="$WORK/log-e2e4"; e2e "$log_e2e4" flaky.test.js suitebody.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_e2e4" "$WORK/e2e" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 1 ] && case "$out" in *"suitebody.test.js: red in isolation"*) true ;; *) false ;; esac; } \
  && ok "CONTROL: a suite-body failure (no test counted) beside a contended file -> verdict 1 (abort, naming it)" \
  || bad "end-to-end suite-body real red: rc=$rc, expected 1: $out"
# The same suite-body failure ALONE: 0 failing tests, one file named. It must take the file-by-file path (the file stays
# red alone), not the whole-gate rerun, which is stubbed to pass here so taking that path would visibly dismiss.
log_e2e5="$WORK/log-e2e5"; e2e "$log_e2e5" suitebody.test.js
if out="$(KOSMOS_SUITE_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_e2e5" "$WORK/e2e" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 1 ] && case "$out" in *"suitebody.test.js: red in isolation"*) true ;; *) false ;; esac; } \
  && ok "a suite-body failure alone (0 failing tests, a file named) is re-run by file -> verdict 1, not the whole-gate path" \
  || bad "suite-body alone: rc=$rc, expected 1 by file: $out"

# --- COMPLETENESS: no report at all (the suite was killed before node finished) -> verdict 1 ---
log_notally="$WORK/log-notally"
{ echo "test at pass.test.js:2:1"; echo "  killed before node finished"; printf '\xe2\x84\xb9 fail 1\n'; } > "$log_notally"   # node wording, and no report
if out="$(kosmos_isolation_rerun_verdict "$log_notally" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "no report (suite killed), even with node's wording in the log -> verdict 1 (cannot prove completeness, abort)" \
  || bad "no-report case: rc=$rc, expected 1"

# --- ERREXIT regression guard: as a DIRECT caller under set -euo pipefail (release.sh's
# context, but WITHOUT its if-wrapper that suspends errexit), the no-report path must RETURN
# and narrate, not abort at the fail_count assignment. Runs in a fresh set -e shell. ---
export REPO WORK log_notally
eset_out="$(bash -c 'set -euo pipefail; . "$REPO/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$log_notally" "$WORK" 1' 2>&1)"; eset_rc=$?
if [ "$eset_rc" -eq 1 ] && has "$eset_out" "cannot be proven complete"; then
  ok "as a DIRECT caller under set -euo pipefail, no report returns 1 and narrates (errexit-safe, early branch)"
else
  bad "errexit-safety: a direct set -e caller aborted before narrating -- rc=$eset_rc out=[$eset_out]"
fi

# Deeper errexit coverage: a CONTENTION log reaches the while-read loop, the rerun for-loop,
# and the node --test rerun under active set -e, then dismisses. Guards those paths too.
export log_pass
eset2_out="$(bash -c 'set -euo pipefail; . "$REPO/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1' 2>&1)"; eset2_rc=$?
if [ "$eset2_rc" -eq 0 ] && has "$eset2_out" "Dismissed"; then
  ok "as a DIRECT caller under set -euo pipefail, a contention log reaches the rerun loop and dismisses (errexit-safe, deep)"
else
  bad "errexit-safety (deep): rc=$eset2_rc out=[$eset2_out]"
fi

# --- SAFE FALLBACK: a red log with no failures report (a stage before node failed) cannot be isolated -> verdict 1 ---
if out="$(kosmos_isolation_rerun_verdict "$log_none" "$WORK" 1)"; then rc=0; else rc=$?; fi
{ [ "$rc" -eq 1 ] && case "$out" in *"there is no failures report"*) true ;; *) false ;; esac; } \
  && ok "a red log with no failures report -> verdict 1 (not auto-dismissed), naming the missing report" \
  || bad "no-report red log: rc=$rc, expected 1 naming the missing report: $out"

# --- SAFE FALLBACK: a named-but-missing file cannot be isolated -> verdict 1 ---
log_missing="$WORK/log-missing"
report "$log_missing" 1 0 ghost.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_missing" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "a named-but-missing file -> verdict 1 (cannot isolate, abort)" \
  || bad "missing-file case: rc=$rc, expected 1"
has "$out" "NOT FOUND" && ok "narration says NOT FOUND" \
  || bad "narration missing 'NOT FOUND'"

# --- MIXED: one dismissable + one real -> verdict 1 (a real failure among contention still aborts) ---
log_mixed="$WORK/log-mixed"
report "$log_mixed" 2 0 pass.test.js fail.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_mixed" "$WORK" 2)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "mixed (a real failure alongside a dismissable one) -> verdict 1 (abort)" \
  || bad "mixed case: rc=$rc, expected 1"

# --- kosmos#9713: after a dismissed node red, the shell part runs, and the cut goes on only on its green ---
# DANGEROUS ANSWER: every node file passes alone but the shell part (never run in the suite) is red -> abort.
if out="$(KOSMOS_SHELL_RERUN_CMD=false kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"shell part: red"*"the cut aborts"*) true ;; *) false ;; esac \
  && ok "#9713 node files dismissed but the shell part red -> verdict 1 (abort)" || bad "#9713 shell-red not aborted (rc=$rc): $out"
# The same file with the shell part green is dismissed (the control: the abort above is the shell part's doing).
if out="$(KOSMOS_SHELL_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && case "$out" in *"shell part: green"*"The cut proceeds"*) true ;; *) false ;; esac \
  && ok "#9713 node files dismissed and the shell part green -> verdict 0" || bad "#9713 shell-green not dismissed (rc=$rc): $out"
# The shell part runs in the repo the cut gave (a command that only passes there).
if out="$(KOSMOS_SHELL_RERUN_CMD='test -f pass.test.js' kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "#9713 the shell part runs in the cut's repo" || bad "#9713 shell part not run in the repo (rc=$rc): $out"
# A file that stays red aborts BEFORE the shell part (its 20+ minutes are not spent on a cut that is already lost).
marker="$WORK/shell-ran"
if out="$(KOSMOS_SHELL_RERUN_CMD="touch $marker" kosmos_isolation_rerun_verdict "$log_fail" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ ! -e "$marker" ] && ok "#9713 a node file red alone aborts without running the shell part" \
  || bad "#9713 shell part ran after a real node red (rc=$rc, marker $( [ -e "$marker" ] && echo present || echo absent))"
# The whole-gate path (node named no file) already re-runs the shell part inside yarn test; it does not run it twice.
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_CMD=true KOSMOS_SHELL_RERUN_CMD=false kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && ok "#9713 the whole-gate path does not run the shell part separately" || bad "#9713 whole-gate path ran the shell part (rc=$rc): $out"
# KOSMOS_SUITE_RERUN_MAX is the attempt budget: red then green dismisses with 2 attempts, aborts with 1.
sflip="$WORK/shell-flip.sh"; scount="$WORK/shell-flip.count"
printf '%s\n' "n=\$(cat \"$scount\" 2>/dev/null || echo 0); n=\$((n + 1)); echo \"\$n\" > \"$scount\"; printf 'checked\\n' > \"\$KOSMOS_TEST_FAILURES_REPORT.gates\"; [ \"\$n\" -ge 2 ]" > "$sflip"
# kosmos#10331: stand-ins for a red shell part. Each counts its runs in \$scount and writes the leak record a real
# run-tests.sh writes beside the report path it is given: clean, a red guard, or cut short (no "checked" line).
sredclean="$WORK/shell-red-clean.sh"; sredleak="$WORK/shell-red-leak.sh"; sredshort="$WORK/shell-red-short.sh"
printf '%s\n' "echo x >> \"$scount\"; printf 'checked\\n' > \"\$KOSMOS_TEST_FAILURES_REPORT.gates\"; exit 1" > "$sredclean"
printf '%s\n' "echo x >> \"$scount\"; printf 'checked\\nred #4273 the suite left a process behind\\n' > \"\$KOSMOS_TEST_FAILURES_REPORT.gates\"; exit 1" > "$sredleak"
printf '%s\n' "echo x >> \"$scount\"; printf 'red #4273 x\\n' > \"\$KOSMOS_TEST_FAILURES_REPORT.gates\"; exit 1" > "$sredshort"
snorec="$WORK/shell-red-norecord.sh"
printf '%s\n' "echo x >> \"$scount\"; exit 1" > "$snorec"
: > "$scount"
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_MAX=2 KOSMOS_SHELL_RERUN_CMD="sh $sflip" kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && case "$out" in *"green on attempt 2/2"*) true ;; *) false ;; esac \
  && ok "#9713 KOSMOS_SUITE_RERUN_MAX=2 gives the shell part a second attempt" || bad "#9713 second attempt not taken (rc=$rc): $out"
: > "$scount"
if out="$(env -u KOSMOS_SUITE_RERUN_MAX KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SHELL_RERUN_CMD="sh $sflip" bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_pass" "$WORK")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && case "$out" in *"red on attempt 1/2"*"leak guards were clean"*"green on attempt 2/2"*"The cut proceeds"*) true ;; *) false ;; esac \
  && ok "#10331 with no budget set, a red shell part with clean leak guards gets one more run, and a green there proceeds" || bad "#10331 default second run not taken (rc=$rc): $out"
[ "$(route_of "$out" "$rc")" = files_then_shell_second_run ] && ok "#10331 route: green only on the second run -> files_then_shell_second_run" || bad "#10331 route second run: $(route_of "$out" "$rc")"
# DANGEROUS ANSWER: a red that stays red on the second run still aborts, after exactly two runs.
: > "$scount"
if out="$(env -u KOSMOS_SUITE_RERUN_MAX KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SHELL_RERUN_CMD="sh $sredclean" bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_pass" "$WORK")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ "$(wc -l < "$scount" | tr -d ' ')" = 2 ] && case "$out" in *"red on attempt 2/2"*"no green in 2 attempt"*"the cut aborts"*) true ;; *) false ;; esac \
  && ok "#10331 a shell part red on both runs aborts, after exactly 2 runs" || bad "#10331 red twice (rc=$rc, runs=$(wc -l < "$scount" | tr -d ' ')): $out"
[ "$(route_of "$out" "$rc")" = shell_part_red ] && ok "#10331 route: red twice -> shell_part_red" || bad "#10331 route red twice: $(route_of "$out" "$rc")"
# DANGEROUS ANSWER: a leak is state on the machine, not load. A red leak guard in the first run gets NO second run.
: > "$scount"
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_MAX=2 KOSMOS_SHELL_RERUN_CMD="sh $sredleak" kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ "$(wc -l < "$scount" | tr -d ' ')" = 1 ] && case "$out" in *"a leak guard was red in that run (#4273 the suite left a process behind)"*"no second run"*"the cut aborts"*) true ;; *) false ;; esac \
  && ok "#10331 a red leak guard in the first run gets no second run, even with a budget of 2, and is named" || bad "#10331 leak (rc=$rc, runs=$(wc -l < "$scount" | tr -d ' ')): $out"
# A leak record that is missing, or cut short, cannot rule a leak out: no second run either.
for s in "$snorec" "$sredshort"; do
  : > "$scount"
  if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SHELL_RERUN_CMD="sh $s" kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
  [ "$rc" -eq 1 ] && [ "$(wc -l < "$scount" | tr -d ' ')" = 1 ] && case "$out" in *"a leak cannot be ruled out"*"no second run"*) true ;; *) false ;; esac \
    && ok "#10331 ${s##*/}: a leak record that cannot be read gets no second run" || bad "#10331 ${s##*/} (rc=$rc, runs=$(wc -l < "$scount" | tr -d ' ')): $out"
done
# Nothing of a run's leak record is left beside the suite log, green or red.
left="$(ls "$WORK" | grep -c 'attempt[0-9]*\.failures\.json' || true)"
[ "$left" = 0 ] && ok "#10331 no per-run report or leak record is left behind" || bad "#10331 $left per-run report files left in $WORK"
# The record the second run depends on is written by run-tests.sh in a shell-only run (pinned in source: a real
# shell-only run is a suite's length, so it is not run here).
{ grep -qF 'if [ "$KOSMOS_TEST_PART" = shell ] && [ -n "$_la_guard_before" ] && [ "${TMPDIR:-}" = "$KOSMOS_RUN_TMPDIR" ] && [ -n "$_tl_labels_before" ] && [ "$_rt_gates_blind" = 0 ]; then _rt_shell_gates_armed=1; fi' "$REPO/tools/run-tests.sh" \
  && grep -qF 'if [ -n "$_RT_FAILURES_REPORT" ] && { [ -f "$_RT_FAILURES_REPORT" ] || [ "$_rt_shell_gates_armed" = 1 ]; }; then' "$REPO/tools/run-tests.sh"; } \
  && ok "#10331 run-tests.sh writes its leak record in a shell-only run too" || bad "#10331 run-tests.sh no longer writes the leak record in a shell-only run: every red shell part would then read as 'cannot be ruled out'"
# The DEFAULT command (no seam) runs run-tests.sh in the repo with only the shell part asked for, said on purpose.
stub="$WORK/stub"; mkdir -p "$stub/tools"; cp "$WORK/pass.test.js" "$stub/pass.test.js"
# The stub's shell-shard lists 3 commands for `list 1 1`, so the proof the guard wants is "all 3 passed".
printf '%s\n' "if (process.argv[2] === 'list') console.log('a\\nb\\nc');" > "$stub/tools/shell-shard.js"
printf '%s\n' 'echo "${KOSMOS_TEST_PART:-unset} ${KOSMOS_TEST_PART_LOCAL:-unset} ${KOSMOS_SHELL_PARALLEL:-unset} $#" > "$(dirname "$0")/../seen"' 'echo "shell-shard 1/1: all 3 passed"' > "$stub/tools/run-tests.sh"
log_stub="$WORK/log-stub"; report "$log_stub" 1 0 stub/pass.test.js
if out="$(env -u KOSMOS_SHELL_RERUN_CMD KOSMOS_SHELL_PARALLEL=4 bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && [ "$(cat "$stub/seen" 2>/dev/null)" = "shell 1 1 0" ] \
  && ok "#9713 the default shell-part command is run-tests.sh with KOSMOS_TEST_PART=shell KOSMOS_TEST_PART_LOCAL=1 KOSMOS_SHELL_PARALLEL=1, no arguments" \
  || bad "#9713 default command wrong (rc=$rc, saw [$(cat "$stub/seen" 2>/dev/null)]): $out"
# The shell part's output is kept beside the suite log, since the suite log has none of it, and the abort names it.
log_out="$WORK/log-out"; report "$log_out" 1 0 pass.test.js
if out="$(KOSMOS_SHELL_RERUN_CMD='echo shell-said-this; false' kosmos_isolation_rerun_verdict "$log_out" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && grep -q '^shell-said-this$' "$log_out.shell-part.log" 2>/dev/null \
  && case "$out" in *"$log_out.shell-part.log"*) true ;; *) false ;; esac \
  && ok "#9713 the shell part's output is kept in <log>.shell-part.log and the abort names it" \
  || bad "#9713 shell-part output not kept or not named (rc=$rc, log: $(cat "$log_out.shell-part.log" 2>&1)): $out"
# The real command's exit 0 is not enough: without shell-shard's "all N passed" line it is red (a run that skipped the
# shell part, or ran an empty one, also exits 0). The stub above printed it; this one exits 0 without it.
printf '%s\n' 'echo "shell-shard 1/1: all 0 of nothing"; exit 0' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"cannot be shown to have run"*) true ;; *) false ;; esac \
  && ok "#9713 the real command exiting 0 with no 'all N passed' line is red" || bad "#9713 exit 0 without proof dismissed (rc=$rc): $out"
printf '%s\n' 'exit 127' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"exit 127: a program could not be run"*) true ;; *) false ;; esac \
  && ok "#9713 exit 127 is red and says a program could not be run" || bad "#9713 exit 127 (rc=$rc): $out"
# DANGEROUS ANSWER: shell-shard green but a leak guard or browser-check gate after it red. The proof line is present
# and the exit is non-zero: the exit status must win.
printf '%s\n' 'echo "shell-shard 1/1: all 3 passed"; echo "run-tests: #4273 LEAK"; exit 1' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "#9713 the proof line beside a red exit (a gate after shell-shard) is red" || bad "#9713 proof beside red exit dismissed (rc=$rc): $out"
# A summary with the wrong count (a nested run inside a shell test prints its own) is not the proof.
printf '%s\n' 'echo "shell-shard 1/1: all 2 passed"; exit 0' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"all 3 passed"*) true ;; *) false ;; esac \
  && ok "#9713 'all 2 passed' when shell-shard lists 3 is red" || bad "#9713 wrong-count proof dismissed (rc=$rc): $out"
# Only this attempt's bytes count: a proof line already in the log from an earlier write does not.
printf '%s\n' 'exit 0' > "$stub/tools/run-tests.sh"
echo "shell-shard 1/1: all 3 passed" > "$log_stub.shell-part.log"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && ok "#9713 a proof line from before this attempt does not count" || bad "#9713 stale proof dismissed (rc=$rc): $out"
# An EMPTY seam runs the real command, so it is held to the proof too.
if out="$(KOSMOS_SHELL_RERUN_CMD= bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"cannot be shown to have run"*) true ;; *) false ;; esac \
  && ok "#9713 an empty KOSMOS_SHELL_RERUN_CMD runs the real command and still needs the proof" || bad "#9713 empty seam skipped the proof (rc=$rc): $out"
# No count, no pass: a shell-shard that lists nothing aborts before running the part.
printf '%s\n' 'echo "shell-shard 1/1: all 3 passed"' > "$stub/tools/run-tests.sh"
printf '%s\n' 'process.exit(1);' > "$stub/tools/shell-shard.js"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"could not count its commands"*) true ;; *) false ;; esac \
  && ok "#9713 a shell-shard list that fails aborts" || bad "#9713 uncountable list (rc=$rc): $out"
# The route the audit line records, from REAL verdict output for each route.
if out="$(KOSMOS_SHELL_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$(route_of "$out" "$rc")" = files_then_shell ] && ok "#9713 route: node files dismissed, shell part green -> files_then_shell" || bad "#9713 route green: $(route_of "$out" "$rc")"
if out="$(KOSMOS_SHELL_RERUN_CMD=false kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$(route_of "$out" "$rc")" = shell_part_red ] && ok "#9713 route: shell part red -> shell_part_red" || bad "#9713 route red: $(route_of "$out" "$rc")"
printf '%s\n' 'process.exit(1);' > "$stub/tools/shell-shard.js"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$(route_of "$out" "$rc")" = shell_part_not_started ] && ok "#9713 route: a shell part that could not even start (no count) -> shell_part_not_started" || bad "#9713 route no-count: $(route_of "$out" "$rc")"
# A run-tests.sh that stops before shell-shard starts (its queue wait refused behind a foreign claim) is "did not start",
# not a red verdict on the part; one where shell-shard started and something failed is red.
printf '%s\n' "if (process.argv[2] === 'list') console.log('a\\nb\\nc');" > "$stub/tools/shell-shard.js"
printf '%s\n' 'echo "run-tests: refusing: the machine is held by someone else"; exit 1' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD KOSMOS_SUITE_RERUN_SLEEP=0 bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ "$(route_of "$out" "$rc")" = shell_part_not_started ] && case "$out" in *"did not start on attempt 1/2"*"tried again only with KOSMOS_SUITE_RERUN_MAX=2"*) true ;; *) false ;; esac && case "$out" in *"attempt 2/2"*) false ;; *) true ;; esac \
  && ok "#9713 a run-tests.sh that refuses before shell-shard starts -> 'did not start', NOT tried again by default (#10331), route shell_part_not_started" || bad "#9713 refusal (rc=$rc, route $(route_of "$out" "$rc")): $out"
# kosmos#10331: with 2 asked for, a run that did not start is tried again, and a green then is the plain route: the
# second-run route is only for a red with clean leak guards.
: > "$stub/tries"
printf '%s\n' 'echo x >> "$(dirname "$0")/../tries"; if [ "$(wc -l < "$(dirname "$0")/../tries" | tr -d " ")" -lt 2 ]; then echo "run-tests: refusing: the machine is held by someone else"; exit 1; fi; echo "shell-shard 1/1: 3 of 3 test:shell commands"; echo "shell-shard 1/1: all 3 passed"' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_MAX=2 bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 0 ] && [ "$(route_of "$out" "$rc")" = files_then_shell ] && case "$out" in *"did not start on attempt 1/2"*"green on attempt 2/2"*) true ;; *) false ;; esac \
  && ok "#10331 with 2 asked, a run that did not start is tried again; green then is route files_then_shell, not the second-run route" || bad "#10331 not-started retry (rc=$rc, route $(route_of "$out" "$rc")): $out"
# Review round 6: a red first run with clean leak guards, then a second run that does not start. The abort must not say
# "no shell test ran in this cut" (one did, and was red) nor point at KOSMOS_SUITE_RERUN_MAX=2 (2 is already the limit).
: > "$stub/tries"
printf '%s\n' 'echo x >> "$(dirname "$0")/../tries"; if [ "$(wc -l < "$(dirname "$0")/../tries" | tr -d " ")" -ge 2 ]; then echo "run-tests: refusing: the machine is held by someone else"; exit 1; fi; printf "checked\n" > "$KOSMOS_TEST_FAILURES_REPORT.gates"; echo "shell-shard 1/1: 3 of 3 test:shell commands"; exit 1' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD -u KOSMOS_SUITE_RERUN_MAX KOSMOS_SUITE_RERUN_SLEEP=0 bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
if [ "$rc" -eq 1 ] && [ "$(route_of "$out" "$rc")" = shell_part_red ] && has "$out" "red on attempt 1/2" && has "$out" "did not start on attempt 2/2" && has "$out" "no green in 2 attempt" && ! has "$out" "no shell test ran in this cut" && ! has "$out" "tried again only with"; then ok "#10331 red, then a second run that does not start: the abort does not claim nothing ran, nor point at the budget"; else bad "#10331 red then not started (rc=$rc): $out"; fi
# A budget that cannot be read says what it is read as, and no longer says "once".
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_MAX=abc KOSMOS_SHELL_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
if has "$out" "it is read as 1" && ! has "$out" "running the shell part once"; then ok "#10331 an unreadable budget is said truthfully"; else bad "#10331 unreadable budget wording: $out"; fi
printf '%s\n' 'echo "shell-shard 1/1: 3 of 3 test:shell commands"; exit 1' > "$stub/tools/run-tests.sh"
if out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c '. "$1/tools/lib/cut-rerun-guard.sh"; kosmos_isolation_rerun_verdict "$2" "$3" 1' _ "$REPO" "$log_stub" "$stub")"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && [ "$(route_of "$out" "$rc")" = shell_part_red ] && ok "#9713 a shell-shard that started and failed -> red, route shell_part_red" || bad "#9713 started red (rc=$rc, route $(route_of "$out" "$rc")): $out"
if out="$(kosmos_isolation_rerun_verdict "$log_fail" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$(route_of "$out" "$rc")" = node_files ] && ok "#9713 route: a node file red alone -> node_files" || bad "#9713 route node red: $(route_of "$out" "$rc")"
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_shellred" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$(route_of "$out" "$rc")" = whole_gate ] && ok "#9713 route: no file named -> whole_gate" || bad "#9713 route whole gate: $(route_of "$out" "$rc")"
# More than 2 attempts would outlast the cut's renewals for this stretch (one took 49 min), so the budget is held to 2.
: > "$scount"
if out="$(KOSMOS_SUITE_RERUN_SLEEP=0 KOSMOS_SUITE_RERUN_MAX=5 KOSMOS_SHELL_RERUN_CMD="sh $sredclean" kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1)"; then rc=0; else rc=$?; fi
[ "$rc" -eq 1 ] && case "$out" in *"at most 2 times"*"red on attempt 2/2"*) true ;; *) false ;; esac && case "$out" in *"attempt 3/"*) false ;; *) true ;; esac \
  && ok "#9713 KOSMOS_SUITE_RERUN_MAX=5 is held to 2 shell-part attempts" || bad "#9713 budget not held to 2 (rc=$rc): $out"
# Errexit-safe: under release.sh's set -euo pipefail a red shell part returns 1, it does not kill the caller.
export log_pass
eset5_out="$(KOSMOS_SHELL_RERUN_CMD=false bash -c 'set -euo pipefail; . "$REPO/tools/lib/cut-rerun-guard.sh"; if kosmos_isolation_rerun_verdict "$log_pass" "$WORK" 1; then echo V=0; else echo V=1; fi' 2>&1)"
case "$eset5_out" in *"shell part: red"*"V=1"*) ok "#9713 a red shell part returns 1 under set -euo pipefail" ;; *) bad "#9713 errexit: $eset5_out" ;; esac

# --- #5932: release.sh refuses a cut with the rerun seam exported, before the bump (step 2) ---
R="$REPO/tools/release.sh"
# Anchored on the guard's if line in ANY expansion form, so a mutant that weakens the test (+x to :+x) is still found
# and judged by the arms below rather than by a missing anchor.
g5932="$(grep -n '^if \[ -n "\${KOSMOS_SUITE_RERUN_CMD[^}]*}" \]; then$' "$R" | head -1 | cut -d: -f1)"
bump="$(grep -n '^step "== 2\. ' "$R" | head -1 | cut -d: -f1)"
use="$(grep -n 'kosmos_isolation_rerun_verdict "\$_suite_log"' "$R" | head -1 | cut -d: -f1)"
[ -n "$g5932" ] && [ -n "$bump" ] && [ -n "$use" ] && [ "$g5932" -lt "$bump" ] && [ "$bump" -lt "$use" ] \
  && ok "release.sh refuses KOSMOS_SUITE_RERUN_CMD before the bump and before the rerun uses it ($g5932 < $bump < $use)" \
  || bad "#5932 guard missing or misplaced (guard=$g5932 bump=$bump use=$use)"
# Never run release.sh from line 1: with no anchor the arms below are skipped, not run against the wrong code.
if [ -n "$g5932" ]; then
G5932_SRC="$(sed -n "${g5932},\$p" "$R" | sed '/^fi$/q')"
case "$G5932_SRC" in *fi) ok "#5932 guard extracted whole, through its fi" ;; *) bad "#5932 guard has no fi line to extract through" ;; esac
out="$(KOSMOS_SUITE_RERUN_CMD=true bash -c "$G5932_SRC" 2>&1)"; rc=$?
[ "$rc" = 1 ] && case "$out" in *"KOSMOS_SUITE_RERUN_CMD is set"*) true ;; *) false ;; esac \
  && ok "#5932 an exported KOSMOS_SUITE_RERUN_CMD=true refuses the cut" || bad "#5932 not refused (rc=$rc): $out"
out="$(KOSMOS_SUITE_RERUN_CMD= bash -c "$G5932_SRC" 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok "#5932 an EMPTY export refuses too" || bad "#5932 an empty export passed (rc=$rc): $out"
out="$(env -u KOSMOS_SUITE_RERUN_CMD KOSMOS_SUITE_RERUN_MAX=3 KOSMOS_SUITE_RERUN_SLEEP=1 bash -c "$G5932_SRC" 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "#5932 KOSMOS_SUITE_RERUN_SLEEP, and _MAX (#5907's rerunbudget branch adds it), alone are allowed" || bad "#5932 refused MAX/SLEEP (rc=$rc): $out"
out="$(env -u KOSMOS_SUITE_RERUN_CMD bash -c "$G5932_SRC" 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "#5932 a clean environment passes (control)" || bad "#5932 refused a clean env (rc=$rc): $out"
else
  bad "#5932 no guard line to extract; its four behaviour arms were skipped"
fi

# --- kosmos#9713: release.sh's own wiring for the shell part (the parallel-region test stubs the verdict, so it cannot) ---
use9713="$(grep -n 'kosmos_isolation_rerun_verdict "\$_suite_log"' "$R" | head -1 | cut -d: -f1)"
abort9713="$(awk -v u="$use9713" 'NR > u && /^    exit 1$/ { print NR; exit }' "$R")"
rm9713="$(grep -n '^rm -f "\$_suite_log" "\$_suite_log.failures.json" "\$_suite_log.shell-part.log"$' "$R" | head -1 | cut -d: -f1)"
[ -n "$use9713" ] && [ -n "$abort9713" ] && [ -n "$rm9713" ] && [ "$abort9713" -lt "$rm9713" ] \
  && ok "#9713 release.sh removes the shell-part log only after the abort exit (kept on an abort, removed when the cut goes on)" \
  || bad "#9713 shell-part log removal missing or before the abort (use=$use9713 abort=$abort9713 rm=$rm9713)"
renew9713="$(awk -v u="$use9713" 'NR < u && /^  _cut_renew_restart_if_ours \|\| true$/ { n = NR } END { print n }' "$R")"
[ -n "$renew9713" ] && [ $((use9713 - renew9713)) -le 2 ] \
  && ok "#9713 release.sh restarts the claim renewer (if the claim is ours) just before the rerun ($renew9713, rerun $use9713)" \
  || bad "#9713 no renewer restart right before the rerun (renew=$renew9713 use=$use9713); its behaviour is tested in test-cut-claim-renew-5134.sh"
grep -q '^  _rr_route="$(kosmos_isolation_rerun_route "$_rr_out" "$_rr_rc")"' "$R" && grep -q 'route=%s' "$R" \
  && ok "#9713 the cut-suite-runs audit line takes its route from kosmos_isolation_rerun_route" || bad "#9713 audit route not wired"

# --- kosmos#9713: release.sh refuses KOSMOS_SHELL_RERUN_CMD the same way, before the bump ---
g9713="$(grep -n '^if \[ -n "\${KOSMOS_SHELL_RERUN_CMD[^}]*}" \]; then$' "$R" | head -1 | cut -d: -f1)"
[ -n "$g9713" ] && [ -n "$bump" ] && [ "$g9713" -lt "$bump" ] \
  && ok "#9713 release.sh refuses KOSMOS_SHELL_RERUN_CMD before the bump ($g9713 < $bump)" \
  || bad "#9713 guard missing or misplaced (guard=$g9713 bump=$bump)"
if [ -n "$g9713" ]; then
G9713_SRC="$(sed -n "${g9713},\$p" "$R" | sed '/^fi$/q')"
out="$(KOSMOS_SHELL_RERUN_CMD=true bash -c "$G9713_SRC" 2>&1)"; rc=$?
[ "$rc" = 1 ] && case "$out" in *"KOSMOS_SHELL_RERUN_CMD is set"*) true ;; *) false ;; esac \
  && ok "#9713 an exported KOSMOS_SHELL_RERUN_CMD=true refuses the cut" || bad "#9713 not refused (rc=$rc): $out"
out="$(KOSMOS_SHELL_RERUN_CMD= bash -c "$G9713_SRC" 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok "#9713 an EMPTY export refuses too" || bad "#9713 an empty export passed (rc=$rc): $out"
out="$(env -u KOSMOS_SHELL_RERUN_CMD bash -c "$G9713_SRC" 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "#9713 a clean environment passes (control)" || bad "#9713 refused a clean env (rc=$rc): $out"
else
  bad "#9713 no guard line to extract; its behaviour arms were skipped"
fi

# --- kosmos#9708: a red leak guard (run-tests.sh runs them after node, whatever node's verdict) is never dismissed ---
# The record's reader.
log_g="$WORK/log-gates"; report "$log_g" 1 0 pass.test.js
got="$(kosmos_red_gates_read "$log_g")"; [ "$got" = clean ] && ok "#9708 a record with only 'checked' reads clean" || bad "#9708 clean record read as [$got]"
printf 'checked\nred #3011 a LaunchAgent plist leaked\nred #4273 a leak\n' > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; [ "$got" = "red #3011 a LaunchAgent plist leaked; #4273 a leak" ] && ok "#9708 every red gate is named, in one line" || bad "#9708 red record read as [$got]"
printf 'red #3011 a LaunchAgent plist leaked\n' > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "unchecked "*) ok "#9708 a record without its 'checked' line reads as unchecked, not clean" ;; *) bad "#9708 headless record read as [$got]" ;; esac
printf 'checked\nsomething else\n' > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "unchecked "*) ok "#9708 a line it does not understand reads as unchecked" ;; *) bad "#9708 odd record read as [$got]" ;; esac
: > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "unchecked "*) ok "#9708 an empty record reads as unchecked" ;; *) bad "#9708 empty record read as [$got]" ;; esac
printf 'checked\nred\n' > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "red "*) ok "#9708 a red line with no name still reads as red" ;; *) bad "#9708 nameless red read as [$got]" ;; esac
printf '\nchecked\n' > "$log_g.failures.json.gates"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "unchecked "*) ok "#9708 'checked' must be the first line, not after a blank one" ;; *) bad "#9708 late checked read as [$got]" ;; esac
mv "$log_g.failures.json.gates" "$log_g.failures.json.moved"
got="$(kosmos_red_gates_read "$log_g")"; case "$got" in "unchecked "*) ok "#9708 no record reads as unchecked" ;; *) bad "#9708 missing record read as [$got]" ;; esac

# The verdict. The node file passes alone, so without the leak record this red would be dismissed (the control).
log_l="$WORK/log-leak"; report "$log_l" 1 0 pass.test.js
if out="$(kosmos_isolation_rerun_verdict "$log_l" "$WORK" 1)"; then rc=0; else rc=$?; fi
case "$rc:$out" in 0:*"re-running each ALONE"*) ok "#9708 CONTROL: the same red with a clean leak record is re-run and dismissed" ;; *) bad "#9708 control: rc=$rc: $out" ;; esac
printf 'checked\nred #3011 a LaunchAgent plist leaked\n' > "$log_l.failures.json.gates"
if out="$(kosmos_isolation_rerun_verdict "$log_l" "$WORK" 1)"; then rc=0; else rc=$?; fi
case "$rc:$out" in 1:*"a leak guard was red in this suite (#3011 a LaunchAgent plist leaked)"*) ok "#9708 a node red beside a red #3011 aborts, though the node file passes alone" ;;
  *) bad "#9708 node red + #3011: rc=$rc: $out" ;; esac
case "$out" in *"re-running each ALONE"*) bad "#9708 the node files were re-run before the leak abort" ;; *) ok "#9708 nothing is re-run once a leak guard was red" ;; esac
# A fail-0 red with a red #4273 aborts before the whole-suite rerun, which here would go green.
log_z="$WORK/log-leak0"; report "$log_z" 0 0
printf 'checked\nred #4273 the suite left a process behind\n' > "$log_z.failures.json.gates"
if out="$(KOSMOS_SUITE_RERUN_CMD=true kosmos_isolation_rerun_verdict "$log_z" "$WORK" 1)"; then rc=0; else rc=$?; fi
case "$rc:$out" in 1:*"#4273 the suite left a process behind"*) ok "#9708 a fail-0 red beside a red #4273 aborts, not re-run as a whole suite" ;;
  *) bad "#9708 fail-0 + #4273: rc=$rc: $out" ;; esac
# No record at all (a run cut off after node wrote its report, before the guards) aborts.
mv "$log_l.failures.json.gates" "$log_l.failures.json.moved"
if out="$(kosmos_isolation_rerun_verdict "$log_l" "$WORK" 1)"; then rc=0; else rc=$?; fi
case "$rc:$out" in 1:*"a leak cannot be ruled out"*) ok "#9708 a red with no leak record aborts" ;; *) bad "#9708 no record: rc=$rc: $out" ;; esac

echo ""
if [ "$fails" -eq 0 ]; then
  echo "test-cut-rerun-guard: ALL PASS"
  exit 0
else
  echo "test-cut-rerun-guard: $fails FAILED"
  exit 1
fi
