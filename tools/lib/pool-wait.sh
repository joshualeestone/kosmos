# tools/lib/pool-wait.sh: is the merge pool waiting for this Mac? (kosmos#10368)
#
# Sourced by tools/run-tests.sh (fail-open: a lib that does not load leaves the run as it was). The pool's probe
# (yarn test:pre-pr on a head rebased onto main, 3 to 7 minutes) takes an ordinary queue turn, so a whole suite that
# holds the Mac for about 50 minutes holds every merge behind it (30 and 35 minutes on 2026-12-07, with nobody queued
# ahead of the probe). The pool says it is waiting in <marker dir>/merge-pool-waiting, three lines rewritten every
# 60 s by the pool's side loop (Baron's pool-signal.sh) and deleted when the pool ends:
#   line 1: the epoch it was written
#   line 2: the merge pool's pid
#   line 3: the number of heads waiting (listed, and not red on the listed head)
# It counts only while all three hold: the pid is alive, the write is at most KOSMOS_POOL_WAIT_FRESH_S seconds old
# (default 900), and the count is above 0. Anything else (no file, junk, a dead pid, an old write) reads as no pool,
# so a pool that stopped or crashed never holds anyone back.

# kosmos_pool_waiting: prints the number of heads waiting and succeeds when the pool's marker is live.
kosmos_pool_waiting() {
  local f now ts pid n fresh="${KOSMOS_POOL_WAIT_FRESH_S:-900}"
  case "$fresh" in ''|*[!0-9]*) fresh=900 ;; esac
  f="${KOSMOS_RUN_MARKER_DIR:-${HOME:-/tmp}/.cache/kosmos-run-markers}/merge-pool-waiting"
  [ -f "$f" ] || return 1
  ts="$(sed -n 1p "$f" 2>/dev/null)"; pid="$(sed -n 2p "$f" 2>/dev/null)"; n="$(sed -n 3p "$f" 2>/dev/null)"
  case "$ts" in ''|*[!0-9]*) return 1 ;; esac
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  case "$n" in ''|*[!0-9]*) return 1 ;; esac
  [ "$((10#$n))" -gt 0 ] || return 1
  now="$(date +%s)"
  [ $((now - 10#$ts)) -le "$((10#$fresh))" ] || return 1
  kill -0 "$((10#$pid))" 2>/dev/null || return 1
  printf '%s' "$((10#$n))"
}

# kosmos_refuse_whole_suite_if_pool_waiting <when>: returns 1 with the refusal on stderr when the pool is waiting,
# 0 otherwise. A suite refuses rather than waits: a waiting suite stays in the queue ahead of a probe queued after it,
# so the probe would wait behind it. KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs anyway and says so. A release cut's own
# suite (it holds the machine claim) is never refused.
kosmos_refuse_whole_suite_if_pool_waiting() {
  local n
  command -v kosmos_holds_machine_claim >/dev/null 2>&1 && kosmos_holds_machine_claim && return 0
  n="$(kosmos_pool_waiting)" || return 0
  if [ "${KOSMOS_FULL_SUITE_DESPITE_POOL:-0}" = 1 ]; then
    echo "run-tests: the merge pool has $n head(s) waiting, and KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs the whole suite anyway (kosmos#10368)" >&2
    return 0
  fi
  echo "run-tests: refusing the whole suite ${1:-now}: the merge pool has $n head(s) waiting, and its probe would wait behind this run for about 50 minutes (kosmos#10368). CI runs the whole suite on every pull request. Run yarn test:pre-pr, or tools/run-tests.sh --only <file>..., instead; KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs it anyway." >&2
  return 1
}
