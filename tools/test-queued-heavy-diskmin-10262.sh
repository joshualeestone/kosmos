#!/bin/bash
# kosmos#10262: queued-heavy.sh refuses to start on a nearly full disk, before it marks a place or claims anything.
# Every arm points QUEUED_HEAVY_LIB at a folder that does not exist, so a run that gets PAST the disk check stops at the
# lib load with exit 3 and never reaches the real queue. That makes 7 (refused here) and 3 (went past) the two answers.
# The floor is moved instead of the disk: a floor no disk can meet refuses, 0 turns the check off.
# CI is cleared for the arms that expect the check, because the script skips it under CI.
S=$(mktemp -d "${TMPDIR:-/tmp}/qh-diskmin-10262.XXXXXX") || exit 1
trap 'rm -rf "${S:?}"' EXIT
QH="$(cd "$(dirname "$0")" && pwd)/queued-heavy.sh"
NOLIB="$S/no-such-lib"
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); sed 's/^/      | /' "$S/out" | tail -4; fi; }
run() {   # run <CI value> <floor> : runs the script, records rc in $rc, output in $S/out; the command would touch $S/ran
  rm -f "$S/ran"
  CI="$1" KOSMOS_DISK_MIN_GB="$2" QUEUED_HEAVY_LIB="$NOLIB" bash "$QH" "diskmin-10262 test" touch "$S/ran" > "$S/out" 2>&1 < /dev/null
  rc=$?
}

# 1. A floor no disk can meet: refused with exit 7, says so, names the override, and the command never ran.
run "" 999999999
ok "a floor above the free space refuses with exit 7 (rc=$rc)" '[ "$rc" = 7 ]'
ok "the refusal says it is the disk and that nothing was claimed" 'grep -q "REFUSED: only .* GB free" "$S/out" && grep -q "Nothing was claimed" "$S/out"'
ok "the refusal names the way past it" 'grep -q "KOSMOS_DISK_MIN_GB=0" "$S/out"'
ok "the command did not run" '[ ! -e "$S/ran" ]'

# 2. CONTROL: the same run with the check off goes past it (to the missing lib, exit 3), so arm 1's 7 was the check.
run "" 0
ok "CONTROL: floor 0 goes past the check to the lib load (rc=$rc, want 3)" '[ "$rc" = 3 ]'
ok "CONTROL: and prints no refusal" '! grep -q "REFUSED" "$S/out"'

# 3. Under CI the check is skipped even with an impossible floor.
run "true" 999999999
ok "under CI an impossible floor is skipped (rc=$rc, want 3)" '[ "$rc" = 3 ]'

# 4. A floor that is not a whole number is refused as a usage error, not read as 0.
run "" "abc"
ok "a floor that is not a number exits 2 (rc=$rc)" '[ "$rc" = 2 ]'
ok "and says what it must be" 'grep -q "must be a whole number" "$S/out"'
run "" "-5"
ok "a negative floor exits 2 (rc=$rc)" '[ "$rc" = 2 ]'

echo "diskmin-10262: $oks ok, $bads bad"
[ "$bads" -eq 0 ] && [ "$oks" -eq 10 ]
