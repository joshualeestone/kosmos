# tools/lib/suite-nice.sh: run a full suite below the live board (kosmos#9486). Sourced by tools/run-tests.sh.
#
# On 2026-11-30 this Mac's board was starved for up to 58 s at a time while suites and hand-run checks shared it, and
# the person using it from another computer was locked out. Nothing was prioritised: the board and every test process
# ran at nice 0. A suite is work that can take longer; a person waiting on a screen is not.
#
# kosmos_suite_nice: puts THIS process at nice 10, so everything the suite starts inherits it. Not `taskpolicy -b`, which
# also throttles disk and network and would turn timing tests red. Never on CI (its machine is the suite's own), never
# raises a priority (a suite already lower stays there), never fails the run: no renice (Windows) or a refusal is a no-op.
# KOSMOS_SUITE_NICE=0 turns it off.
kosmos_suite_nice() {
  [ "${KOSMOS_SUITE_NICE:-1}" = 0 ] && return 0
  [ -n "${CI:-}" ] && return 0
  command -v renice >/dev/null 2>&1 || return 0
  local now
  now="$(ps -o nice= -p "$$" 2>/dev/null | tr -d '[:space:]')"
  case "$now" in ''|*[!0-9-]*) return 0 ;; esac
  [ "$now" -ge 10 ] && return 0
  renice -n "$((10 - now))" -p "$$" >/dev/null 2>&1 || true
  return 0
}
