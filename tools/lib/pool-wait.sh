# tools/lib/pool-wait.sh: does the merge pool have heads waiting? (kosmos#10368)
#
# Sourced by tools/run-tests.sh (fail-open: a lib that does not load leaves the run as it was). The pool's probe
# (yarn test:pre-pr on a head rebased onto main, 3 to 7 minutes) takes an ordinary queue turn, so a whole suite that
# holds the Mac for about 50 minutes holds every merge behind it (30 and 35 minutes on 2026-12-07, with nobody queued
# ahead of the probe). The pool says it is waiting in <marker dir>/merge-pool-waiting, three lines its owner's
# tooling rewrites every 60 s and deletes when the pool ends (nothing in this repo writes it):
#   line 1: the epoch it was written
#   line 2: the merge pool's pid
#   line 3: the number of heads waiting (listed, and not red on the listed head)
# It counts only while all three hold: the pid is alive, the write is at most KOSMOS_POOL_WAIT_FRESH_S seconds old
# (default 300, five of the writer's 60 s rewrites), and the count is above 0. Anything else (no file, junk, a dead
# pid, an old write) reads as no pool, so a pool that stopped or crashed never holds anyone back. A write stamped
# more than 60 s in the future reads as no pool too, so a skewed clock or a corrupt line cannot keep it live.
# Limits: "alive" is kill -0, so a recycled pid reads as alive (bounded by the freshness window), and a pool running as
# another user reads as dead (fail-open).
# Until the writer runs there is no file and nothing is refused.
# A release cut's own suite is never refused: tools/release.sh exports KOSMOS_RELEASE_CUT_PID, and that pid counts
# while its process still runs tools/release.sh (so a recycled pid, or a child that outlived its cut, does not).

# kosmos_pool_waiting: prints the number of heads waiting and succeeds when the pool's marker is live.
kosmos_pool_waiting() {
  local f now ts pid n fresh="${KOSMOS_POOL_WAIT_FRESH_S:-300}"
  case "$fresh" in ''|*[!0-9]*) fresh=300 ;; esac
  [ "${#fresh}" -le 7 ] || fresh=300
  # The same dir as _kosmos_marker_dir in cut-guard.sh (keep the two identical); written here so this lib stands alone.
  f="${KOSMOS_RUN_MARKER_DIR:-${HOME:-/tmp}/.cache/kosmos-run-markers}/merge-pool-waiting"
  [ -f "$f" ] || return 1
  ts="$(sed -n 1p "$f" 2>/dev/null)"; pid="$(sed -n 2p "$f" 2>/dev/null)"; n="$(sed -n 3p "$f" 2>/dev/null)"
  case "$ts" in ''|*[!0-9]*) return 1 ;; esac
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  case "$n" in ''|*[!0-9]*) return 1 ;; esac
  # Bounded lengths, so no field can overflow bash's arithmetic into a wrong answer.
  [ "${#ts}" -le 12 ] && [ "${#pid}" -le 10 ] && [ "${#n}" -le 6 ] || return 1
  [ "$((10#$n))" -gt 0 ] || return 1
  now="$(date +%s)"
  [ $((now - 10#$ts)) -le "$((10#$fresh))" ] || return 1
  [ $((10#$ts - now)) -le 60 ] || return 1   # a write from the future is not live
  [ "$((10#$pid))" -gt 1 ] || return 1   # kill -0 0 signals our own group and would read as alive
  kill -0 "$((10#$pid))" 2>/dev/null || return 1
  printf '%s' "$((10#$n))"
}

# kosmos_pool_wait_applies <only> <part> <class> <repo> <argv0> <pid>: succeeds when a run of tools/run-tests.sh is one
# the pool check is for: a whole suite (not --only, not a CI part or shard, not a CI job), not started by a test, and
# not the main canary. The canary counts only when it was started by absolute path on a commit already on
# origin/main (the queue's
# _kosmos_canary_genuine in cut-guard.sh also requires "bash" in front; a run cannot see that, so this is a little
# wider). A run that only names itself canary is asked. Known residual: the canary is a whole suite too, and it waits
# first in the queue (#5272), so while it runs the probe still waits behind it; it is kept because main's own canary
# is the one whole suite the fleet relies on locally.
kosmos_pool_wait_applies() {
  [ "$1" = 0 ] && [ "$2" = all ] || return 1
  # A CI job is never refused: CI decides its own runs (kosmos-relay's runner is on this Mac).
  [ "${GITHUB_ACTIONS:-}" = true ] && return 1
  if command -v _kosmos_pid_is_test_fixture >/dev/null 2>&1 && _kosmos_pid_is_test_fixture "$6" "$5" 2>/dev/null; then
    return 1
  fi
  if [ "$3" = canary ]; then
    case "$5" in /*) git -C "$4" merge-base --is-ancestor HEAD refs/remotes/origin/main 2>/dev/null && return 1 ;; esac
  fi
  return 0
}

# _kosmos_pool_wait_is_release_cmd <command line> [any-folder]: succeeds when the command RUNS tools/release.sh: it
# starts with that script, or a shell (bash, sh, zsh, dash) does with the script as its first word after the shell's
# options (the word after -o, -O, --rcfile or --init-file is that option's value; a -c string counts by its first
# word), optionally behind caffeinate, nice, nohup, time, env or taskpolicy with their options and VAR=value words. A
# command that only names the path among its arguments is not a cut. With any-folder, a script named release.sh in
# any folder counts (for a pid release.sh exported itself, which may have been started from inside tools/).
# It reads ps text, which joins argv with spaces, so an absolute path holding a space is read by joining words until
# they name the script. Known limits, all on the side of not refusing: only six wrappers are known; joining stops at a
# word that names a file on disk (tested against this shell's folder, not the inspected process's) or that starts with
# / or -, so a first word that is no file here lets the next word join it (bash /a/b.sh sub/tools/release.sh, or a
# deleted binary such as /opt/gone x/tools/release.sh, reads as a cut).
_kosmos_pool_wait_is_release_cmd() {
  local -a w
  local i=0 cand vals any="${2:-}"
  read -r -a w <<<"$1"
  [ "${#w[@]}" -gt 0 ] || return 1
  while [ "$i" -lt "${#w[@]}" ]; do
    case "${w[$i]##*/}" in
      caffeinate|nice|nohup|time|env|taskpolicy)
        # The options that take a value, per wrapper; every other option, and a VAR=value word, is one word.
        case "${w[$i]##*/}" in
          caffeinate) vals=" -t -w " ;; nice) vals=" -n " ;; env) vals=" -u -C -S -P " ;;
          taskpolicy) vals=" -c -t -l -p -d -g " ;; *) vals=" " ;;
        esac
        i=$((i + 1))
        while [ "$i" -lt "${#w[@]}" ]; do
          case "${w[$i]}" in
            -*) case "$vals" in *" ${w[$i]} "*) i=$((i + 2)) ;; *) i=$((i + 1)) ;; esac ;;
            *=*) i=$((i + 1)) ;;
            *) break ;;
          esac
        done ;;
      *) break ;;
    esac
  done
  [ "$i" -lt "${#w[@]}" ] || return 1
  case "${w[$i]##*/}" in
    bash|sh|zsh|dash)
      i=$((i + 1))
      while [ "$i" -lt "${#w[@]}" ]; do
        case "${w[$i]}" in
          --rcfile|--init-file|-*o|-*O|+*o|+*O) i=$((i + 2)) ;;
          -*|+*) i=$((i + 1)) ;;
          *) break ;;
        esac
      done ;;
  esac
  cand=""
  while [ "$i" -lt "${#w[@]}" ]; do
    # A later word that starts with / or - begins a new argument, not the rest of a spaced path.
    case "$cand" in ?*) case "${w[$i]}" in /*|-*) return 1 ;; esac ;; esac
    cand="${cand:+$cand }${w[$i]}"
    case "$cand" in
      /*/tools/release.sh) return 0 ;;
      *" "*) ;;
      tools/release.sh|*/tools/release.sh) return 0 ;;
      release.sh|*/release.sh) [ -n "$any" ] && return 0 ;;
    esac
    [ -f "$cand" ] && return 1
    i=$((i + 1))
  done
  return 1
}

# _kosmos_pool_wait_cut_holds: succeeds when this run belongs to a release cut: it holds a claim labelled release,
# KOSMOS_RELEASE_CUT_PID names a live process running tools/release.sh, or tools/release.sh is one of its ancestors (a
# cut whose claim did not land, or whose rerun found another cookie on it, is still a cut; refusing its suite would
# abort the cut after the version bump). An ordinary queued turn (queued-heavy.sh) holds a claim too, labelled "queued
# run (not a cut): ...", and is asked.
_kosmos_pool_wait_cut_holds() {
  local active label p cmd hops=0
  if command -v kosmos_holds_machine_claim >/dev/null 2>&1 && kosmos_holds_machine_claim \
    && command -v _kosmos_machine_claim_active >/dev/null 2>&1; then
    active="$(_kosmos_machine_claim_active)"
    label="$(printf '%s' "$active" | awk '{$1=$2=$3=$4=""; sub(/^ +/,""); print}')"
    case "$label" in
      "release (not a cut)"*) ;;   # the pre-#4911 label of an ordinary queued turn
      release*) return 0 ;;
    esac
  fi
  # tools/release.sh exports its own pid to everything it starts: a run is inside a cut while that pid still runs it.
  case "${KOSMOS_RELEASE_CUT_PID:-}" in
    ''|*[!0-9]*|??????????*) ;;   # unset, not a number, or too long: not a cut pid
    *)
      if [ "$KOSMOS_RELEASE_CUT_PID" -gt 1 ] && kill -0 "$KOSMOS_RELEASE_CUT_PID" 2>/dev/null \
        && _kosmos_pool_wait_is_release_cmd \
        "$(ps -o command= -p "$KOSMOS_RELEASE_CUT_PID" 2>/dev/null)" any-folder; then
        return 0
      fi ;;
  esac
  p=$$
  # KOSMOS_POOL_WAIT_WALK_STOP (a pid, not inspected) is a test seam: this file's tests run inside a cut's own suite,
  # so their walk must end at the test before it reaches the real release.sh above it.
  while [ "$hops" -lt 40 ] && [ "${p:-0}" -gt 1 ] 2>/dev/null && [ "$p" != "${KOSMOS_POOL_WAIT_WALK_STOP:-}" ]; do
    cmd="$(ps -o command= -p "$p" 2>/dev/null)" || break
    _kosmos_pool_wait_is_release_cmd "$cmd" && return 0
    p="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"
    hops=$((hops + 1))
  done
  return 1
}

# kosmos_refuse_whole_suite_if_pool_waiting <when>: returns 1 with the refusal on stderr when the pool is waiting,
# 0 otherwise. A suite refuses rather than waits: a waiting suite stays in the queue ahead of a probe queued after it,
# so the probe would wait behind it. KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs anyway and says so. A release cut's own
# suite is not refused (see _kosmos_pool_wait_cut_holds).
kosmos_refuse_whole_suite_if_pool_waiting() {
  local n
  n="$(kosmos_pool_waiting)" || return 0   # the cheap read first: no marker, nothing more to ask
  _kosmos_pool_wait_cut_holds && return 0
  if [ "${KOSMOS_FULL_SUITE_DESPITE_POOL:-0}" = 1 ]; then
    [ -n "${_kosmos_pool_override_said:-}" ] && return 0   # said once per run, not at both checks
    _kosmos_pool_override_said=1
    echo "run-tests: the merge pool has $n head(s) waiting, and KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs the whole" \
      "suite anyway (kosmos#10368)" >&2
    return 0
  fi
  echo "run-tests: refusing the whole suite ${1:-now}: the merge pool has $n head(s) waiting, and its probe would wait behind this run for about 50 minutes (kosmos#10368). CI runs the whole suite on every pull request. Run yarn test:pre-pr, or tools/run-tests.sh --only <file>..., instead; KOSMOS_FULL_SUITE_DESPITE_POOL=1 runs it anyway." >&2
  return 1
}
