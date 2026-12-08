#!/bin/bash
# kosmos#10262: queued-heavy.sh refuses to start on a nearly full disk, before it marks a place or claims anything.
# Every arm points QUEUED_HEAVY_LIB at a folder that does not exist, so a run that gets PAST the disk check stops at the
# lib load with exit 3 and never reaches the real queue. That makes 7 (refused here) and 3 (went past) the two answers.
# The floor is moved instead of the disk: a floor no disk can meet refuses, 0 turns the check off.
# RUNNER_ENVIRONMENT is cleared for the arms that expect the check, since a GitHub-hosted runner skips it. HOME and
# KOSMOS_RUN_MARKER_DIR sit inside this test's folder (review 1), so nothing a run does can reach the real marker dir,
# which every agent on the Mac shares. (Measured 12-08: a run past the check writes nothing there before the lib load
# fails, because every queue mark and claim is a lib function. That is also why the 7 in arm 1 against the 3 in arm 2
# shows a refusal comes before any mark: the lib is loaded after the check.)
# Run inside a queued-heavy turn (pre-pr, a validation), this inherits that turn's claim cookie, which makes the check
# skip (arm 3b); the arms below set it only where they mean to.
unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_LIGHT_SIDE_COOKIE
S=$(mktemp -d "${TMPDIR:-/tmp}/qh-diskmin-10262.XXXXXX") || exit 1
trap 'rm -rf "${S:?}"' EXIT
QH="$(cd "$(dirname "$0")" && pwd)/queued-heavy.sh"
NOLIB="$S/no-such-lib"
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); sed 's/^/      | /' "$S/out" | tail -4; fi; }
run() {   # run <RUNNER_ENVIRONMENT value> <floor> : runs the script, records rc in $rc, output in $S/out; the command would touch $S/ran
  rm -f "$S/ran"
  mkdir -p "$S/home" "$S/m"
  RUNNER_ENVIRONMENT="$1" HOME="$S/home" KOSMOS_RUN_MARKER_DIR="$S/m" KOSMOS_DISK_MIN_GB="$2" QUEUED_HEAVY_LIB="$NOLIB" bash "$QH" "diskmin-10262 test" touch "$S/ran" > "$S/out" 2>&1 < /dev/null
  rc=$?
}

# 1. A floor no disk can meet: refused with exit 7, says so, names the override, and the command never ran.
run "" 9999
ok "a floor above the free space refuses with exit 7 (rc=$rc)" '[ "$rc" = 7 ]'
ok "the refusal says it is the disk and that nothing was claimed" 'grep -q "REFUSED: only .* GB free" "$S/out" && grep -q "Nothing was claimed" "$S/out"'
ok "the refusal names the way past it" 'grep -q "KOSMOS_DISK_MIN_GB=0" "$S/out"'
ok "the refusal names the run by its label, not by the command it wraps" 'grep -q "so \"diskmin-10262 test\" would measure" "$S/out" && ! grep -q "so touch would" "$S/out"'
ok "the command did not run" '[ ! -e "$S/ran" ]'

# 2. CONTROL: the same run with the check off goes past it (to the missing lib, exit 3), so arm 1's 7 was the check.
run "" 0
ok "CONTROL: floor 0 goes past the check to the lib load (rc=$rc, want 3)" '[ "$rc" = 3 ]'
ok "CONTROL: and prints no refusal" '! grep -q "REFUSED" "$S/out"'

# 3. On a GitHub-hosted runner the check is skipped even with an impossible floor; a self-hosted one is checked.
run "github-hosted" 9999
ok "on a GitHub-hosted runner an impossible floor is skipped (rc=$rc, want 3)" '[ "$rc" = 3 ]'

# 3b. A run inside a held turn (it inherits the turn's claim cookie) is not checked: its parent was, when it began.
KOSMOS_MACHINE_CLAIM_COOKIE="diskmin-10262-parent" run "" 9999
ok "a run inside a held turn skips the check (rc=$rc, want 3; arm 1 is the same run without the cookie)" '[ "$rc" = 3 ] && ! grep -q "REFUSED" "$S/out"'
ok "and says it skipped the check, and why" 'grep -q "no disk check: diskmin-10262 test was started with a claim cookie" "$S/out"'

# 4. A floor that is not a whole number is refused as a usage error, not read as 0.
run "" "abc"
ok "a floor that is not a number exits 2 (rc=$rc)" '[ "$rc" = 2 ]'
ok "and says what it must be" 'grep -q "must be a whole number" "$S/out"'
run "" "-5"
ok "a negative floor exits 2 (rc=$rc)" '[ "$rc" = 2 ]'
run "self-hosted" 9999
ok "a self-hosted runner is checked (rc=$rc, want 7)" '[ "$rc" = 7 ]'
run "" 00999999999
ok "too many digits is refused as a usage error, not skipped (rc=$rc)" '[ "$rc" = 2 ]'
run "" 08
ok "08 is read as decimal 8, not an octal error that skips the check (rc=$rc, want 3 or 7, never 2)" '{ [ "$rc" = 3 ] || [ "$rc" = 7 ]; } && ! grep -qiE "value too great|invalid number|integer expression" "$S/out"'

# 4b. A stale TMPDIR (a folder since removed) is measured at /tmp, and an impossible floor there is still refused.
_had_t=${TMPDIR+set}; _old_t=${TMPDIR:-}
export TMPDIR="$S/gone"
run "" 9999
if [ "$_had_t" = set ]; then export TMPDIR="$_old_t"; else unset TMPDIR; fi
ok "a removed TMPDIR is measured at /tmp and still refused (rc=$rc, want 7)" '[ "$rc" = 7 ] && grep -q "disk holding /tmp," "$S/out"'

# 5. A df whose output cannot be read: the check says so on stderr and lets the run go on (to the lib load, exit 3).
#    Decided (review 2): failing closed here would stop every agent's run over a measuring fault, which is worse.
mkdir -p "$S/bin"; printf '#!/bin/sh\necho "Filesystem 1024-blocks Used Available Capacity Mounted"\necho "fake - - - - /"\n' > "$S/bin/df"; chmod +x "$S/bin/df"
OLDPATH="$PATH"; PATH="$S/bin:$PATH"; run "" 9999; PATH="$OLDPATH"
ok "an unreadable df goes on with a warning, not a refusal (rc=$rc, want 3)" '[ "$rc" = 3 ] && grep -q "could not read free disk space" "$S/out"'

echo "diskmin-10262: $oks ok, $bads bad"
[ "$bads" -eq 0 ] && [ "$oks" -eq 18 ]
