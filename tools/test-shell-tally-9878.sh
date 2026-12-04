#!/usr/bin/env bash
# kosmos#9878: tools/lib/shell-tally.sh, the shell part's count a cut prints beside the node tally.
# Each case writes a suite output and a stand-in repo whose tools/shell-shard.js lists a known number of commands,
# then checks the one line the helper prints and its exit. Cases that must NOT read as "all" are the point: a missing
# shard, a red shard, no pass line, a pass line quoted inside a longer line, and an unreadable due count.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/lib/shell-tally.sh"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-shell-tally-9878.XXXXXXXXXX")"
trap 'rm -rf "${T:?}"' EXIT
fails=0
ok()  { echo "  PASS  $1"; }
bad() { echo "  FAIL  $1"; fails=$((fails + 1)); }

mkdir -p "$T/repo/tools" "$T/norepo"
# Ten commands due.
printf '%s\n' 'if (process.argv[2] === "list" && process.argv[3] === "1" && process.argv[4] === "1") for (let i = 0; i < 10; i++) console.log("cmd " + i);' > "$T/repo/tools/shell-shard.js"

# $1 desc  $2 suite output (printf format)  $3 expected exit  $4 the exact line expected  [$5 repo]
check() {
  local desc="$1" body="$2" want_rc="$3" want_line="$4" repo="${5:-$T/repo}" out rc=0
  printf "$body" > "$T/log"
  out="$(kosmos_shell_tally "$T/log" "$repo")" || rc=$?
  if [ "$rc" = "$want_rc" ] && [ "$out" = "$want_line" ]; then ok "$desc"
  else bad "$desc"; echo "         got rc=$rc: $out"; echo "        want rc=$want_rc: $want_line"; fi
}

check "one shard, all passed" \
  'ℹ tests 5\nshell-shard 1/1: 10 of 10 test:shell commands\nshell-shard 1/1: all 10 passed\n' \
  0 "shell part: all 10 of 10 test:shell commands passed (1 shard)"
check "four shards at once (a plain local yarn test), their pass lines summed" \
  'shell-shard 1/4: 3 of 10 test:shell commands\nshell-shard 1/4: all 3 passed\nshell-shard 2/4: all 3 passed\nshell-shard 3/4: all 2 passed\nshell-shard 4/4: all 2 passed\nrun-tests: test:shell ran as 4 shards at once in 9 s; all green (#7100)\n' \
  0 "shell part: all 10 of 10 test:shell commands passed (4 shards)"
check "a shard missing its pass line is short, never all" \
  'shell-shard 1/4: all 3 passed\nshell-shard 2/4: all 3 passed\nshell-shard 4/4: all 2 passed\n' \
  1 "shell part: 8 of 10 test:shell commands shown passing (3 pass line(s), shards of 4): not the whole part"
check "a red shard is named" \
  'shell-shard 1/4: all 3 passed\nshell-shard 2/4: FAILED (exit 1): bash tools/test-x.sh (its own output is between its [2/3] start and time lines)\n' \
  1 "shell part: red in this run: shard 2/4 (exit 1): bash tools/test-x.sh (its own output is between its [2/3] start and time lines)"
check "no shard line at all: did not start" \
  'ℹ tests 5\nℹ pass 5\nℹ fail 0\n' \
  1 "shell part: did not start: no shard line in the suite output (10 test:shell commands were due)"
check "a shard that started and printed no pass line: did not finish" \
  'ℹ tests 5\nshell-shard 1/1: 10 of 10 test:shell commands\nshell-shard 1/1 [1/10] start: bash -n x.sh\n' \
  1 "shell part: started, but no shard printed its pass line, so it did not finish (10 test:shell commands were due)"
check "a count with a leading zero is base ten" \
  'shell-shard 1/2: all 08 passed\nshell-shard 2/2: all 02 passed\n' \
  0 "shell part: all 10 of 10 test:shell commands passed (2 shards)"
check "a shard number outside 1..n is no shard of that run" \
  'shell-shard 1/2: all 5 passed\nshell-shard 5/2: all 5 passed\n' \
  1 "shell part: 10 of 10 test:shell commands shown passing (2 pass line(s), shards of 2): not the whole part"
check "a pass line quoted inside a longer line is not counted" \
  '  ok 3 - the guard wants "shell-shard 1/1: all 10 passed"\nshell-shard 1/1: all 10 passed (stub)\n' \
  1 "shell part: did not start: no shard line in the suite output (10 test:shell commands were due)"
check "the same shard twice is not two shards" \
  'shell-shard 1/4: all 3 passed\nshell-shard 1/4: all 3 passed\nshell-shard 3/4: all 2 passed\nshell-shard 4/4: all 2 passed\n' \
  1 "shell part: 10 of 10 test:shell commands shown passing (4 pass line(s), shards of 4): not the whole part"
check "a FAILED word quoted flush-left in a test's output is not a shard's red" \
  'shell-shard 1/1: FAILED is what the stub printed\nshell-shard 1/1: all 10 passed\n' \
  0 "shell part: all 10 of 10 test:shell commands passed (1 shard)"
check "a FAILED line for a shard that printed its pass line is not this run's red" \
  'shell-shard 1/1: 10 of 10 test:shell commands\nshell-shard 1/1: FAILED (exit 1): bash nested.sh (its own output is between its [1/1] start and time lines)\nshell-shard 1/1: all 10 passed\n' \
  0 "shell part: all 10 of 10 test:shell commands passed (1 shard)"
check "a FAILED shard among others that passed is the run's red" \
  'shell-shard 1/2: all 5 passed\nshell-shard 2/2: FAILED (exit 1): bash x.sh (its own output is between its [3/5] start and time lines)\n' \
  1 "shell part: red in this run: shard 2/2 (exit 1): bash x.sh (its own output is between its [3/5] start and time lines)"
check "no FAILED word reaches the cut log for a red shard" \
  'shell-shard 1/1: FAILED (exit 2): bash y.sh (its own output is between its [4/10] start and time lines)\n' \
  1 "shell part: red in this run: shard 1/1 (exit 2): bash y.sh (its own output is between its [4/10] start and time lines)"
check "more passing than due is not all either" \
  'shell-shard 1/1: all 12 passed\n' \
  1 "shell part: 12 of 10 test:shell commands shown passing (1 pass line(s), shards of 1): not the whole part"
check "the due count cannot be read: says so, never all" \
  'shell-shard 1/1: all 10 passed\n' \
  1 "shell part: 10 test:shell commands shown passing in 1 pass line(s); how many were due could not be read (tools/shell-shard.js list 1 1)" "$T/norepo"
out="$(kosmos_shell_tally "$T/nothing-here" "$T/repo")" && rc=0 || rc=$?
[ "$rc" = 1 ] && [ "$out" = "shell part: cannot be read: no readable suite output was given" ] && ok "no suite output: cannot be read" || { bad "no suite output: cannot be read"; echo "         got rc=$rc: $out"; }

# CONTROL: the real shell-shard.js's count, so the stand-in's shape is the real one's.
real="$(cd "$HERE/.." && node tools/shell-shard.js list 1 1 | grep -c .)" || real=""
[ "${real:-0}" -gt 100 ] && ok "control: the real tools/shell-shard.js lists $real test:shell commands for list 1 1" || bad "control: the real tools/shell-shard.js listed '${real:-}' for list 1 1"

echo "FAILS: $fails"
[ "$fails" -eq 0 ]
