#!/bin/bash
# kosmos#9636: KOSMOS_TEST_CUT_HOME=1 makes tools/run-tests.sh run in a cut's home, as tools/release.sh's step 3 does:
# AGENT_WORKFORCE_HOME exported as ONE empty folder beside the run's temp root (not inside it), a home already exported
# (a cut's own) kept, an invalid value refused, and the folder removed when the run ends. And test.yml turns it on for
# the node shards of a pull request only, so main's own run is the plain arm. The 0.8.41 cut was lost to three node
# tests red only in a cut's home, and nothing before the cut ran them that way.
# The block is lifted from run-tests.sh between its markers and RUN here, not grepped: a check of the words would pass
# on a block that set the variable and never exported it.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
RT="$HERE/run-tests.sh"
WF="$HERE/../.github/workflows/test.yml"
fails=0
pass() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fails=1; }
T="$(mktemp -d "${TMPDIR:-/tmp}/test-cuthome-9636.XXXXXX")"
trap 'rm -rf "$T"' EXIT

sed -n '/^  # kosmos#9636 cut-home START/,/^  # kosmos#9636 cut-home END$/p' "$RT" > "$T/block.sh"
_n="$(wc -l < "$T/block.sh" | tr -d ' ')"
if [ "${_n:-0}" -lt 8 ] || [ "$_n" -gt 30 ] || ! grep -q 'cut-home END$' "$T/block.sh"; then
  bad "the cut-home block in run-tests.sh is missing or unbounded (${_n:-0} lines)"; echo "test-run-tests-cuthome-9636: 1 failure(s)"; exit 1
fi
pass "the cut-home block is in run-tests.sh between its markers ($_n lines)"

# Runs the block as run-tests.sh would, with the run root at $T/kt<n>, then prints what a test would see.
cat > "$T/run.sh" <<'RUN'
set -u
KOSMOS_RUN_TMPDIR="$1"; mkdir -p "$KOSMOS_RUN_TMPDIR"
. "$2"
printf 'home=%s\n' "${AGENT_WORKFORCE_HOME-<unset>}"
printf 'exported=%s\n' "$(bash -c 'printf %s "${AGENT_WORKFORCE_HOME-<unset>}"')"
printf 'cuthome=%s\n' "${_rt_cut_home-}"
RUN
run() { env -u AGENT_WORKFORCE_HOME "$@" bash "$T/run.sh" "$T/kt1" "$T/block.sh" > "$T/out" 2> "$T/err"; echo $?; }
val() { sed -n "s/^$1=//p" "$T/out"; }

rc="$(run KOSMOS_TEST_CUT_HOME=0)"
[ "$rc" = 0 ] && [ "$(val exported)" = "<unset>" ] && pass "CONTROL: =0 leaves AGENT_WORKFORCE_HOME unset" || bad "=0 changed the home (rc $rc): $(cat "$T/out" "$T/err")"
rc="$(run)"
[ "$rc" = 0 ] && [ "$(val exported)" = "<unset>" ] && pass "CONTROL: unset leaves it unset (the default is the plain arm)" || bad "unset changed the home (rc $rc)"

rm -rf "$T/kt1-cuthome"; mkdir -p "$T/kt1-cuthome"; : > "$T/kt1-cuthome/left-over"   # a stale one is emptied
rc="$(run KOSMOS_TEST_CUT_HOME=1)"
h="$(val exported)"
[ "$rc" = 0 ] && [ "$h" = "$T/kt1-cuthome" ] && pass "=1 exports AGENT_WORKFORCE_HOME to a child, beside the run root: $h" || bad "=1 gave rc $rc, child saw '$h': $(cat "$T/err")"
case "$h" in "$T/kt1/"*) bad "the home is INSIDE the run root (the leak checks would see it; a cut's is outside)" ;; *) pass "the home is outside the run root, as a cut's is" ;; esac
[ -d "$h" ] && [ -z "$(ls -A "$h")" ] && pass "the home starts empty (a stale folder of the same name is emptied)" || bad "the home is not an empty folder: $(ls -A "$h" 2>&1)"
grep -q "in a cut's home (#9636)" "$T/err" && pass "the run says it is in a cut's home" || bad "no line says the run is in a cut's home"

rc="$(env AGENT_WORKFORCE_HOME="$T/cuts-own" KOSMOS_TEST_CUT_HOME=1 bash "$T/run.sh" "$T/kt2" "$T/block.sh" > "$T/out" 2> "$T/err"; echo $?)"
[ "$rc" = 0 ] && [ "$(val exported)" = "$T/cuts-own" ] && [ -z "$(val cuthome)" ] && [ ! -e "$T/kt2-cuthome" ] \
  && pass "a home already exported (a cut's own) is kept, and nothing is made or marked for removal" || bad "an exported home was replaced (rc $rc): $(cat "$T/out")"

rc="$(run KOSMOS_TEST_CUT_HOME=)"
[ "$rc" = 0 ] && [ "$(val exported)" = "<unset>" ] && pass "an empty value is off, as KOSMOS_SHELL_CUT_ENV's is" || bad "an empty value changed the home (rc $rc)"
for v in yes 2 " 1"; do
  rc="$(run KOSMOS_TEST_CUT_HOME="$v")"
  [ "$rc" = 2 ] && grep -q 'KOSMOS_TEST_CUT_HOME must be 0 or 1' "$T/err" && pass "KOSMOS_TEST_CUT_HOME='$v' is refused (2)" || bad "'$v' was not refused (rc $rc)"
done

# The run's exit trap removes the home it made, and only when it made one.
trap_line="$(grep -n "rm -rf \"\$KOSMOS_RUN_TMPDIR\"; \[ -n \"\${_rt_cut_home:-}\" \] && rm -rf \"\$_rt_cut_home\"' EXIT" "$RT" | head -1)"
[ -n "$trap_line" ] && pass "run-tests.sh's exit trap removes the cut home it made (line ${trap_line%%:*})" || bad "the exit trap no longer removes _rt_cut_home"
# With no run root, a run asked for the home refuses rather than testing without it.
grep -q 'KOSMOS_TEST_CUT_HOME needs the per-run temp dir' "$RT" && pass "with no run root, a run asked for the home refuses" || bad "the no-run-root refusal is gone"

# The workflow: node shards of a pull request only; main's run is the plain arm; the first line names the arm.
if command -v ruby >/dev/null 2>&1; then
  if ruby -ryaml -e '
    y = YAML.load_file(ARGV[0]); st = y["jobs"].fetch("suite")["steps"].find { |x| x["env"].is_a?(Hash) && x["env"].key?("KOSMOS_TEST_CUT_HOME") }
    raise "no suite step sets KOSMOS_TEST_CUT_HOME" unless st
    want = "${{ matrix.part == '"'"'node'"'"' && github.event_name == '"'"'pull_request'"'"' && '"'"'1'"'"' || '"'"'0'"'"' }}"
    raise "KOSMOS_TEST_CUT_HOME is not node-on-pull-request only: #{st["env"]["KOSMOS_TEST_CUT_HOME"]}" unless st["env"]["KOSMOS_TEST_CUT_HOME"] == want
    first = st["run"].lines.map(&:strip).reject { |l| l.empty? || l.start_with?("#") }
    raise "the step does not name its arm before the suite starts" unless first[0].include?("arm: CUT HOME") && first[1].include?("arm: plain") && first.index { |l| l.include?("tools/run-tests.sh") } > 1
  ' "$WF" 2> "$T/rb.err"; then
    pass "test.yml: the node shards of a pull request run in a cut's home, main's run plain, and the first line names the arm"
  else bad "test.yml wiring: $(head -2 "$T/rb.err")"; fi
else echo "skip  test.yml wiring: no ruby to parse YAML"; fi

if [ "$fails" -eq 0 ]; then echo "test-run-tests-cuthome-9636: 0 failures"; exit 0; fi
echo "test-run-tests-cuthome-9636: 1 or more failure(s)"; exit 1
