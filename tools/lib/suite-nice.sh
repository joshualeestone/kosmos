# tools/lib/suite-nice.sh: run a full suite below the live board (kosmos#9486). Sourced by tools/run-tests.sh.
#
# On 2026-11-30 this Mac's board was starved for up to 58 s at a time while suites and hand-run checks shared it, and
# the person using it from another computer was locked out. Nothing was prioritised: the board and every test process
# ran at nice 0. A suite is work that can take longer; a person waiting on a screen is not.
#
# kosmos_suite_nice: puts THIS process at nice 10, so everything the suite starts inherits it. Not `taskpolicy -b`, which
# also throttles disk and network and would turn timing tests red. `renice 10 -p`, the absolute form on macOS and Linux
# both (`renice -n` is an increment on one and absolute on the other). Never on hosted CI, whose machine is the suite's
# own (CI read as run-tests.sh reads it, #7247); never raises a priority; never fails the run, whatever is missing or
# refused (no renice on Windows). KOSMOS_SUITE_NICE=0 turns it off.
kosmos_suite_nice() {
  [ "${KOSMOS_SUITE_NICE:-1}" = 0 ] && return 0
  case "${CI:-}" in ''|false|FALSE|False|0) ;; *) return 0 ;; esac
  command -v renice >/dev/null 2>&1 || return 0
  local now
  now="$(ps -o nice= -p "$$" 2>/dev/null | tr -d '[:space:]' || true)"
  case "$now" in ''|*[!0-9-]*) return 0 ;; esac
  [ "$now" -ge 10 ] && return 0
  renice 10 -p "$$" >/dev/null 2>&1 || true
  return 0
}
