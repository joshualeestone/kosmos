#!/bin/bash
# tunnel-handshake-gate.sh - kosmos#4270: a REAL tunnel handshake with the SHIPPED connector.
#
# Why: the Mac cut checks that kosmos-tunnel is current with kosmos-relay main and that it is
# signed; browser checks use fakes. So a build whose remote access is broken (ticket, dial,
# AUTH or serve) passed every gate. On 2026-09-27 Josh's remote board dropped during the
# 0.7.05 update and no tool could say whether the build was at fault. This gate runs the
# connector FROM THE BUILD against the live relay, as a Mac would, with one reserved identity.
#
#   tools/tunnel-handshake-gate.sh --tarball <staged kosmos-<v>-arm64.tar.gz> [--control-tarball <served one>]
#   tools/tunnel-handshake-gate.sh --tunnel <a kosmos-tunnel> [--control-tunnel <a known-good one>]
#
# The identity: the reserved release-gate account (release-gate@gate.invalid), enrolled ONCE
# into --state-dir (default ~/.config/kosmos-release-gate/state). Its code comes from
# `kosmos-coordinator gate-setup-code` on the coordinator box, not from email; see
# kosmos-relay deploy/release-gate.md. It is reused on every run, never piled up.
#
# One ATTEMPT, each step named on failure:
#   ticket     the connector fetches a relay ticket from the coordinator
#   dial-auth  it dials the relay, completes TLS and AUTH ("tunnel up"; a connector with relay #889 prints no such
#              line, so a visit that reaches the connector's session page shows this step too, kosmos#9679)
#   serve      a visitor reaches https://<the gate's address>/ through the relay and gets the
#              connector's own session page (HTTP 200, the Kosmos+ page title), over TLS with the
#              gate's own certificate. Reaching the board BEHIND the page needs an admitted device
#              session and is NOT covered here.
#
# WHO IS AT FAULT is decided by a CONTROL, not by reading log sentences. A failed attempt alone
# cannot tell a broken build from a coordinator mid-deploy (its Caddy answers 502), a relay
# restart the connector's backoff has not yet retried past, a dropped network, or an identity the
# coordinator no longer knows. So when the candidate fails:
#   1. the CONTROL connector (the build users are served now) runs the same attempt with the same
#      identity. If it fails too, the environment or the identity is at fault: CANNOT TELL (2).
#   2. if the control passes, the candidate runs again. Passing now is a PASS, and says it was a
#      retry. Failing again leads to step 3.
#   3. the control runs once more. The first control proved the environment only while it ran; a
#      coordinator deploy or a network drop during the retry must not become a refusal. If it now
#      fails: CANNOT TELL (2). If it passes, the candidate failed twice with the environment proven
#      good before and after: FAIL (1).
# With no control connector a candidate failure is CANNOT TELL (2): nothing separates the causes.
#
# NOT COVERED (a build broken only here still passes): what happens after the first visit
# (keepalives, the reconnect loop, a renewal on reconnect); how the APP launches the connector
# (its flags and env, supervision across an update, the path the 2026-09-27 drop went through);
# first enrolment (the gate reuses an enrolled identity); a copy of the identity on ANOTHER
# machine, which the lock and the stale check cannot see (for a connector that prints no "tunnel up"
# line, kosmos#9679, a visit is the only evidence, so such a copy serving mid-attempt would count); and a leftover connector of an earlier gate
# that ran under ANOTHER temp root AND whose copied state can no longer be read (one whose state
# still names this identity is seen wherever it is; kosmos#4352).
#
# Exit: 0 pass; 1 FAIL (the build is broken: never forceable); 2 CANNOT TELL (hold; forceable
# only after a hand check). Same convention as the #2063 experience gate in promote-channel.sh.
# A staged tarball WITHOUT a connector is the build's defect (every Mac on it would lose remote
# access), so it is FAIL, and it is checked FIRST, before anything about this machine, so no
# machine-side CANNOT TELL (and the --force that would follow it) can carry it. A tarball that
# does not exist is a wrong invocation, CANNOT TELL.
#
# Overrides (for a local proof against a dev relay and coordinator; defaults are the live ones):
#   --state-dir DIR --coordinator URL --relay HOST:PORT --relay-ca FILE
#   --visit-resolve HOST:PORT:IP (curl --resolve) --visitor-ca FILE --timeout SECS (per attempt, the wait for "tunnel up" or a visit that
#     reaches the session page, each such visit up to 5 s, so the wait can run up to 5 s past it; the serve visit has its own 20 s;
#     before each attempt the gate also checks no session page is answering: two visits in a row that do not get it,
#     within 10 tries)
set -u

TUNNEL=""; TARBALL=""; CTUNNEL=""; CTARBALL=""
STATE="${KOSMOS_RELEASE_GATE_STATE:-$HOME/.config/kosmos-release-gate/state}"
COORD="https://login.kosmosplus.com"
RELAY="relay.kosmosplus.com:8443"
RELAY_CA=""; RESOLVE=""; VISITOR_CA=""; TIMEOUT=45

# Every flag takes a value. A flag given LAST with none must refuse, not loop: a failed
# `shift 2` shifts nothing, so the loop would spin on the same word forever.
while [ $# -gt 0 ]; do
  case "$1" in --*) [ $# -ge 2 ] || { echo "tunnel-gate: $1 needs a value" >&2; exit 2; } ;; esac
  case "$1" in
    --tunnel) TUNNEL="${2:-}"; shift 2 ;;
    --tarball) TARBALL="${2:-}"; shift 2 ;;
    --control-tunnel) CTUNNEL="${2:-}"; shift 2 ;;
    --control-tarball) CTARBALL="${2:-}"; shift 2 ;;
    --state-dir) STATE="${2:-}"; shift 2 ;;
    --coordinator) COORD="${2:-}"; shift 2 ;;
    --relay) RELAY="${2:-}"; shift 2 ;;
    --relay-ca) RELAY_CA="${2:-}"; shift 2 ;;
    --visit-resolve) RESOLVE="${2:-}"; shift 2 ;;
    --visitor-ca) VISITOR_CA="${2:-}"; shift 2 ;;
    --timeout) TIMEOUT="${2:-}"; shift 2 ;;
    *) echo "tunnel-gate: unknown argument: $1" >&2; exit 2 ;;
  esac
done

say() { echo "tunnel-gate: $*"; }
cannot() { say "CANNOT TELL: $*"; exit 2; }
fail() { say "FAIL at $1: $2"; exit 1; }

[ -n "$TUNNEL" ] || [ -n "$TARBALL" ] || cannot "no --tarball or --tunnel (pass the staged build)"
[ -n "$TUNNEL" ] && [ -n "$TARBALL" ] && cannot "pass --tarball OR --tunnel, not both"
[ -n "$CTUNNEL" ] && [ -n "$CTARBALL" ] && cannot "pass --control-tarball OR --control-tunnel, not both"
case "$TIMEOUT" in *[!0-9]*|'') cannot "--timeout is not a number of seconds: $TIMEOUT" ;; esac
STATE="${STATE%/}"

WORK=""; PID=""; OWN_LOCK=0; OWN_TAKEOVER=0; LOCK="$STATE.gate-lock"
stop_connector() {
  [ -n "$PID" ] || return 0
  # In one redirected block: bash reports a signalled background job ("Terminated: 15")
  # on stderr, which is noise here, not a finding. Bounded: TERM, 5 s, KILL. #5907: checked every 0.1 s (still 5 s in
  # all), since a connector that has just been sent TERM is nearly always still alive at the first check, and a 0.5 s
  # step cost every stop half a second.
  {
    kill "$PID"
    i=0; while kill -0 "$PID" && [ "$i" -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
    kill -0 "$PID" && kill -9 "$PID"
    wait "$PID"
  } 2>/dev/null
  PID=""
}
cleanup() {
  stop_connector
  [ -n "$WORK" ] && rm -rf "$WORK"
  [ "$OWN_TAKEOVER" = 1 ] && rmdir "$LOCK.takeover" 2>/dev/null
  [ "$OWN_LOCK" = 1 ] && rm -rf "$LOCK"
}
trap cleanup EXIT

WORK="$(mktemp -d "${TMPDIR:-/tmp}/tunnel-gate.XXXXXX")" || cannot "no temp dir"

# THE BUILD FIRST, before anything about this machine (the identity, the lock, the network): a
# staged build with NO connector is a FAIL whatever state the release machine is in, and must
# never be reported as a forceable CANNOT TELL (a --force for a missing identity would carry it).
# "No connector" is decided from the tarball's LISTING, so a failed extraction (a full disk, an
# unwritable temp dir) is the machine's problem (CANNOT TELL), not the build's.
# Only the connector, into the gate's own temp dir: the bytes being judged, nothing else.
# Prints the path; returns 1: no such file, 3: no connector in it, 4: listed but not extracted.
MEMBER=app/bin/kosmos-tunnel
from_tarball() {
  [ -f "$1" ] || return 1
  tar -tzf "$1" 2>/dev/null | grep -qxF "$MEMBER" || return 3
  # A regular file: a symlink or a hardlink there is the build's defect (a dangling link is what
  # every Mac would get), not a failed extraction.
  tar -tvzf "$1" 2>/dev/null | awk -v m="$MEMBER" '$NF==m || $(NF-2)==m {print substr($1,1,1); exit}' | grep -qx -- '-' || return 3
  mkdir -p "$WORK/$2" && tar -xzf "$1" -C "$WORK/$2" "$MEMBER" 2>/dev/null || return 4
  [ -f "$WORK/$2/$MEMBER" ] || return 4
  [ -x "$WORK/$2/$MEMBER" ] || return 3
  printf '%s' "$WORK/$2/$MEMBER"
}
if [ -n "$TARBALL" ]; then
  TUNNEL="$(from_tarball "$TARBALL" cand)"; rc=$?
  case "$rc" in
    1) cannot "no such tarball: $TARBALL" ;;
    3) fail build "$TARBALL has no executable regular-file $MEMBER: every Mac on this build would have no remote access" ;;
    4) cannot "could not extract $MEMBER from $TARBALL here (disk or temp dir), so this run says nothing about the build" ;;
  esac
fi
[ -x "$TUNNEL" ] || cannot "the connector is not an executable file: $TUNNEL"
CONTROL_NOTE=""
if [ -n "$CTARBALL" ]; then
  CTUNNEL="$(from_tarball "$CTARBALL" ctl)" || { CONTROL_NOTE="the control tarball $CTARBALL gave no connector"; CTUNNEL=""; }
elif [ -n "$CTUNNEL" ] && [ ! -x "$CTUNNEL" ]; then
  CONTROL_NOTE="the control connector is not an executable file: $CTUNNEL"; CTUNNEL=""
fi

for f in mac_id mac_key address tls.crt tls.key coordinator_pubkey; do
  [ -s "$STATE/$f" ] || cannot "no enrolled gate identity in $STATE (missing $f). Enrol it once: kosmos-relay deploy/release-gate.md"
done
ADDRESS="$(tr -d ' \n' < "$STATE/address")"
case "$ADDRESS" in *[!A-Za-z0-9.-]*|'') cannot "the gate's address is not a hostname: '$ADDRESS'" ;; esac
if [ -n "$RESOLVE" ]; then
  # HOST:PORT:IP -> https://HOST:PORT/ (a local proof); the HOST must be the gate's own address.
  rhost="${RESOLVE%%:*}"; rport="$(printf '%s' "$RESOLVE" | cut -d: -f2)"
  [ "$rhost" = "$ADDRESS" ] || cannot "--visit-resolve names $rhost, but the gate's address is $ADDRESS"
  URL="https://$rhost:$rport/"
else
  URL="https://$ADDRESS/"
fi

# One gate at a time per identity. mkdir is atomic, so two gates started together cannot both
# pass (a pgrep alone is check-then-act). A lock is HELD while its pid is alive, and also while
# it has no pid yet (its owner is between mkdir and writing it) unless it is over a minute old.
# Taking over a dead owner's lock is itself serialised by a second mkdir, so two gates that both
# see the same dead owner cannot both take it.
lock_age() { echo $(( $(date +%s) - $(stat -f %m "$1" 2>/dev/null || date +%s) )); }
if ! mkdir "$LOCK" 2>/dev/null; then
  holder="$(cat "$LOCK/pid" 2>/dev/null)"
  if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
    cannot "another gate run holds this identity (pid $holder, lock $LOCK)"
  fi
  if [ -z "$holder" ] && [ "$(lock_age "$LOCK")" -lt 60 ]; then
    cannot "another gate run is taking this identity's lock right now ($LOCK)"
  fi
  # The takeover lock recovers the same way: one left by a gate killed mid-takeover (over a minute
  # old; a takeover takes milliseconds) is removed once, and the takeover is tried again.
  if ! mkdir "$LOCK.takeover" 2>/dev/null; then
    if [ "$(lock_age "$LOCK.takeover")" -ge 60 ]; then
      rmdir "$LOCK.takeover" 2>/dev/null
      mkdir "$LOCK.takeover" 2>/dev/null || cannot "another gate run is taking over this identity's lock ($LOCK)"
    else
      cannot "another gate run is taking over this identity's lock ($LOCK)"
    fi
  fi
  OWN_TAKEOVER=1
  # Re-read under the takeover lock: take it only if it still names the same dead owner.
  if [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$holder" ]; then
    rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null
    took=$?
  else
    took=1
  fi
  rmdir "$LOCK.takeover" 2>/dev/null; OWN_TAKEOVER=0
  [ "$took" = 0 ] || cannot "could not take the lock $LOCK"
fi
echo $$ > "$LOCK/pid"; OWN_LOCK=1

# Another connector already running with the gate's identity would take the address back on its
# next reconnect and could answer the visit for THIS build: a false PASS. Two shapes: a connector
# left by a SIGKILLed earlier gate (its copy under a tunnel-gate.* temp dir, see below), and one started by
# hand on the enrolled state dir itself, as `--state-dir DIR` or `--state-dir=DIR` (clap takes
# both), anywhere after `run` (anchored on the connector's name: the gate's own command line
# carries --state-dir too). The state path is escaped for the regex. NOT seen: a relative
# or symlinked spelling of the state path, or a copy of the identity on ANOTHER machine.
# kosmos#9149: pgrep exits 1 when nothing matches and 2 or 3 when it FAILED (it could not list the processes). Both
# scans below used to take its output alone, so a failed scan read as "no other connector" and the gate PASSED with a
# connector of its identity still running: the false PASS these scans exist to stop (3 of 22 Mortals runs, 11-25/26,
# a different stand-in arm each time). A failure is retried twice, then the gate cannot tell. Its pids go in GATE_PIDS
# (not printed), so cannot's exit ends the gate, not a $( ) subshell.
# kosmos#9149 (Mortals 11-26 20:28, reproduced by Baron Draxum): under a UTF-8 locale pgrep exits 3, "Regular expression
# evaluation error (illegal byte sequence)", whenever ANY process on the box has a command line that is not valid UTF-8,
# whatever the pattern. So it runs under LC_ALL=C: bytes are matched as bytes (the patterns are ASCII), and a real
# failure still fails closed below.
_gate_pgrep() {
  local rc=0 i ef why
  # Review 2: inside WORK, which the EXIT trap removes, so a signal during a scan leaves nothing behind.
  ef="$(mktemp "$WORK/pgrep-err.XXXXXX" 2>/dev/null)" || ef=/dev/null
  for i in 1 2 3; do
    GATE_PIDS="$(LC_ALL=C pgrep -f "$1" 2>"$ef")"; rc=$?
    case "$rc" in 0|1) [ "$ef" = /dev/null ] || rm -f "$ef"; return 0 ;; esac
    # Review 1: say each failure (its code and pgrep's own words) on stderr, so a rescued one is in the log too and the
    # next Mortals red can tell "pgrep failed" from "pgrep found nothing".
    why="$(head -c 300 "$ef" 2>/dev/null | tr '\n' ' ')"; why="${why% }"
    say "pgrep exited $rc on attempt $i of 3${why:+: $why}" >&2
    [ "$i" = 3 ] || sleep 0.2
  done
  [ "$ef" = /dev/null ] || rm -f "$ef"
  # Review 1: exit 2 is a pattern or option pgrep refused, not a process list it could not read.
  [ "$rc" = 2 ] && cannot "pgrep refused the pattern for the scan for another connector with the gate's identity (exit 2); this is a gate defect"
  cannot "could not list this computer's processes to look for another connector with the gate's identity (pgrep exited $rc, three times); run it again"
}
# kosmos#9385: a ZOMBIE (killed, not yet reaped by its parent) holds nothing either, though kill -0 still answers for
# it. Measured on macOS: ps shows its command line as "<defunct>" and its stat as Z, which the scan below read as a
# connector it could not read, and counted. The likely route (reasoned, not reproduced): another test run's stand-in,
# killed between this gate's pgrep and its ps, held a gate it had nothing to do with (seen once under two concurrent
# suites). A stat ps cannot read is not Z, so that pid still counts. "Gone" also covers a pid kill -0 may not signal
# (another user's), as the kill -0 check always did. Z alone is right on macOS, where this gate runs (nc -G); on Linux
# procps, Zl is a process whose main thread exited while others run, which is still alive.
_gate_gone() {
  kill -0 "$1" 2>/dev/null || return 0
  case "$(ps -o stat= -p "$1" 2>/dev/null)" in *Z*) return 0 ;; esac
  return 1
}
state_re="$(printf '%s' "$STATE" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
stale=""
_gate_pgrep "kosmos-tunnel run .*--state-dir[= ]$state_re/?( |\$)"
for p in $GATE_PIDS; do
  _gate_gone "$p" || stale="$stale$p (its state dir is this gate's), "    # kosmos#4352: a pid already gone holds nothing
done
# A connector under ANOTHER gate's temp dir (any tunnel-gate.* copy, wherever it lives) counts when
# its copied state names THIS identity, so a gate for another identity does not hold this one. One
# whose state cannot be read could be ours, and counts too, but only under THIS gate's temp root
# (${TMPDIR:-/tmp}, trailing slashes tolerated): that is where a SIGKILLed earlier gate of this user
# leaves its copy, and it is what keeps one test run's deliberate stand-in from holding another
# run's gate (kosmos#4352, measured with concurrent runs). A pid is skipped only when _gate_gone says it
# is gone (exited, or a zombie); a live one whose command line still cannot be read after three reads counts.
tmproot="${TMPDIR:-/tmp}"; while [ "${tmproot%/}" != "$tmproot" ]; do tmproot="${tmproot%/}"; done
tmproot_re="$(printf '%s' "$tmproot" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
_gate_pgrep "kosmos-tunnel run .*--state-dir[= ][^ ]*/tunnel-gate\\.[A-Za-z0-9]+/"
for p in $GATE_PIDS; do
  _gate_gone "$p" && continue
  # A command line with no state dir in it is read again, up to three times: a process exiting between the two reads,
  # or a read the process table could not answer under load, is not yet a connector we cannot read.
  d=""; i=0
  while :; do
    cmd="$(ps -o command= -p "$p" 2>/dev/null)"
    d="$(printf '%s' "$cmd" | sed -n 's/.*--state-dir[= ]\([^ ]*\).*/\1/p')"
    [ -n "$d" ] && break
    _gate_gone "$p" && break
    i=$((i + 1)); [ "$i" -ge 3 ] && break
    sleep 0.1 2>/dev/null || sleep 1    # a sleep without fractions (busybox) still spaces the reads
  done
  [ -z "$d" ] && _gate_gone "$p" && continue
  a=""; [ -n "$d" ] && a="$( { tr -d ' \n' < "$d/address"; } 2>/dev/null)"
  if [ -n "$a" ]; then
    [ "$a" = "$ADDRESS" ] && stale="$stale$p (its state names this identity), "
  elif [ -z "$d" ]; then
    stale="$stale$p (its command line could not be read), "    # could be ours: counted
  elif printf '%s' "$d" | grep -Eq "^$tmproot_re/+tunnel-gate\\."; then
    stale="$stale$p (its state under this gate's temp root could not be read), "
  fi
done
stale="${stale%, }"
[ -n "$stale" ] && cannot "another connector with the gate's identity is still running (pid $stale); stop it first"

# A fast hold when the coordinator or relay is plainly down. The coordinator counts only on a 2xx
# from /v1/meta: its Caddy answers 502 while the coordinator is down or mid-deploy. (-k: this asks
# only whether it ANSWERS; the connector does the trusted TLS itself.) The control, not this
# probe, is what decides fault; this only saves a run that could not tell anything.
code="$(curl -s -k -o /dev/null -w '%{http_code}' --max-time 10 "$COORD/v1/meta" 2>/dev/null)"
case "$code" in 2??) ;; *) cannot "the coordinator ($COORD) is not answering (/v1/meta gave '${code:-nothing}'), so this run says nothing about the build" ;; esac
nc -z -G 5 -w 5 "${RELAY%:*}" "${RELAY##*:}" >/dev/null 2>&1 \
  || cannot "the relay ($RELAY) is not reachable from here, so this run says nothing about the build"

# attempt <connector> <label>: one ticket, dial-auth, serve. Sets STEP and WHY on failure; returns
# 0 pass, 1 fail. Each attempt gets its OWN copy of the state dir (a run rewrites files in it:
# mac_last_signed, a renewed tls.crt/tls.key) and its connector is stopped before it returns.
N=0; STEP=""; WHY=""; LAST_LOG=""; LAST_STATE=""
# classify <log text> <" within Ns" or ""> <why when no session ended> <suffix>: sets STEP and WHY
# from the LAST "session ended" line (a relay-ticket failure is the ticket step, anything else is
# dial-auth). With no ended session its callers say which steps it could be, never one guessed (kosmos#9679).
classify() {
  local ended
  ended="$(printf '%s\n' "$1" | grep 'session ended' | tail -1)"
  case "$ended" in
    '') STEP=dial-auth; WHY="$3" ;;
    *relay-ticket*) STEP=ticket; WHY="no relay ticket$2: ${ended#*session ended: }$4" ;;
    *) STEP=dial-auth; WHY="the relay session did not come up$2: ${ended#*session ended: }$4" ;;
  esac
}
# visit <out file> <max secs>: one visitor request to $URL. Sets VCODE (the HTTP code) and VRC (curl's exit).
visit() {
  local a=(-s --max-time "$2" -o "$1" -w '%{http_code}')
  [ -n "$RESOLVE" ] && a+=(--resolve "$RESOLVE")
  [ -n "$VISITOR_CA" ] && a+=(--cacert "$VISITOR_CA")
  VCODE="$(curl "${a[@]}" "$URL" 2>/dev/null)"; VRC=$?
  return "$VRC"
}
attempt() {
  N=$((N + 1))
  local st="$WORK/a$N/state" log="$WORK/a$N/connector.log"
  mkdir -p "$WORK/a$N"
  cp -R "$STATE" "$st" || cannot "could not copy the state dir into $st here, so this run says nothing about the build"
  chmod 700 "$st"
  LAST_LOG="$log"; LAST_STATE="$st"
  local args=(run --state-dir "$st" --coordinator "$COORD" --relay "$RELAY" --local 127.0.0.1:9)
  [ -n "$RELAY_CA" ] && args+=(--tunnel-ca "$RELAY_CA")
  say "attempt $N ($2): connector $(shasum -a 256 "$1" | cut -c1-12) -> coordinator $COORD, relay $RELAY, as $ADDRESS"
  # kosmos#9679: a visit below can show this connector is up, so the session page must not already be answering before
  # it starts (the relay still serving the last attempt's tunnel). For a name with no tunnel the relay closes the
  # connection without an answer (kosmos-relay serve.rs, place_visitor: an SNI relay has no certificate to answer with),
  # so any visit that does not get the session page is a miss. Two misses in a row, back to back, end the wait; a visit
  # that gets the page waits a second before the next. Up to 10 tries, each visit up to 5 s. Past them this run cannot
  # tell one connector from another.
  local gone="" waited="" misses=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if visit "$WORK/a$N/before.html" 5 && [ "$VCODE" = 200 ] && grep -q '<title>Kosmos+</title>' "$WORK/a$N/before.html"; then
      misses=0
      [ -n "$waited" ] || say "  a session page was answering before this connector started; waiting for it to go"
      waited=1
      sleep 1
    else
      misses=$((misses + 1))
      [ "$misses" -ge 2 ] && { gone=1; break; }
    fi
  done
  if [ -z "$gone" ]; then
    # As every other CANNOT TELL after the first control: keep that control's proven renewal.
    [ -n "${CONTROL1_STATE:-}" ] && keep_renewed_cert "$CONTROL1_STATE"
    cannot "the gate's session page was already answering before this connector started, and did not go in 10 tries a second apart, so a visit cannot show which connector is up"
  fi
  # The child drops the EXIT trap before it execs: a TERM that lands before the exec would
  # otherwise run cleanup() IN THE CHILD, removing the work dir and the lock under the gate.
  # RUST_LOG=info: "tunnel up" and "session ended" are info/warn lines, and an operator's RUST_LOG
  # must not hide them. KOSMOS_RENEW_UNDER_SECS is dropped so the operator's shell cannot change
  # when a renewal is due. (A connector with relay #889 ignores RUST_LOG for run: see the visit below.)
  ( trap - EXIT; exec env -u KOSMOS_RENEW_UNDER_SECS RUST_LOG=info "$1" "${args[@]}" ) > "$log" 2>&1 &
  PID=$!
  local deadline=$(( $(date +%s) + TIMEOUT )) plain ended upby="" next_visit=$(( $(date +%s) + 2 )) seen=""
  while :; do
    plain="$(sed 's/\x1b\[[0-9;]*m//g' "$log" 2>/dev/null)"
    printf '%s' "$plain" | grep -q 'tunnel up' && { upby=line; break; }
    # kosmos#9679: a connector built with relay #889 writes only its up-and-down warnings, so a tunnel that comes up
    # prints no "tunnel up" line (0.8.42's promote was held on exactly that). Without the line, a visit that gets the
    # connector's session page shows the tunnel is up: dial, auth and serve all worked. No other connector of this gate
    # can serve the address (the preflight refuses while one on this machine holds the identity; one on another
    # machine is NOT COVERED, see the header). The serve step below still visits.
    # A visit counts only while THIS connector runs, before and after it (an exited one falls to the check below).
    if [ "$(date +%s)" -ge "$next_visit" ] && kill -0 "$PID" 2>/dev/null; then
      next_visit=$(( $(date +%s) + 2 )); seen=""
      if visit "$WORK/a$N/probe.html" 5 && [ "$VCODE" = 200 ]; then
        if grep -q '<title>Kosmos+</title>' "$WORK/a$N/probe.html"; then
          kill -0 "$PID" 2>/dev/null && { upby=visit; break; }
          seen=reached   # the page answered, but this connector had exited by then
        else seen=wrongpage; fi   # the LAST visit got a 200 that is not the session page
      fi
    fi
    if ! kill -0 "$PID" 2>/dev/null; then
      # Exited. The log is read again (its last lines may have landed after the read above), and
      # the last ended session, if any, names the step, as at the deadline.
      plain="$(sed 's/\x1b\[[0-9;]*m//g' "$log" 2>/dev/null)"
      classify "$plain" "" "the connector exited before the tunnel came up" " (then the connector exited)"
      # kosmos#9679: with no ended session in its log the step is not known (a #889 connector writes no other line), so
      # it is not guessed; one that died just after a visit reached its page is said so.
      if [ "$STEP" = dial-auth ] && ! printf '%s' "$plain" | grep -q 'session ended'; then
        STEP="ticket, dial or auth"
        [ "$seen" = reached ] && { STEP=serve; WHY="the connector exited just after a visit reached its session page"; }
      fi
      stop_connector; return 1
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      # The connector retries on its own backoff; the LAST ended session names the step. Read again: a visit above can
      # take 5 s, and a line written meanwhile must count.
      plain="$(sed 's/\x1b\[[0-9;]*m//g' "$log" 2>/dev/null)"
      printf '%s' "$plain" | grep -q 'tunnel up' && { upby=line; break; }
      classify "$plain" " within ${TIMEOUT}s" "the tunnel did not come up within ${TIMEOUT}s: no \"tunnel up\" line and no visit reached the connector's session page" ""
      # kosmos#9679: with no line and no ended session, the step is not known; with a 200 that was another page, it
      # is serve. Never a guessed step.
      if [ "$STEP" = dial-auth ] && ! printf '%s' "$plain" | grep -q 'session ended'; then
        if [ "$seen" = wrongpage ]; then STEP=serve; WHY="a visitor got HTTP 200 from $URL, but not the connector's session page, within ${TIMEOUT}s"
        else STEP="dial, auth or serve"; fi
      fi
      stop_connector; return 1
    fi
    sleep 0.25
  done
  if [ "$upby" = line ]; then say "  ok  ticket and dial-auth (tunnel up)"
  else say "  ok  ticket and dial-auth (a visit reached the session page; no \"tunnel up\" line yet)"; fi
  local vcode crc
  visit "$WORK/a$N/visit.html" 20; crc=$VRC; vcode=$VCODE
  stop_connector
  if [ "$crc" -ne 0 ]; then STEP=serve; WHY="a visitor could not reach $URL (curl exit $crc)"; return 1; fi
  if [ "$vcode" != 200 ]; then STEP=serve; WHY="a visitor got HTTP $vcode from $URL, not 200"; return 1; fi
  if ! grep -q '<title>Kosmos+</title>' "$WORK/a$N/visit.html"; then
    STEP=serve; WHY="the page at $URL is not the connector's session page"; return 1
  fi
  say "  ok  serve ($URL: 200, the connector's session page)"
  return 0
}
show_log() {
  [ -f "$LAST_LOG" ] || return 0
  say "  the connector's last lines:"
  sed 's/\x1b\[[0-9;]*m//g' "$LAST_LOG" | tail -8 | sed 's/^/      /'
}

# The connector renews its certificate into its state copy when it is near expiry. Carry the pair
# back ONLY from an attempt that PASSED: the visit then proved the new pair serves (renewal runs
# before the acceptor is built, session.rs). A failed attempt's pair may be the broken build's,
# or a partial write, and must never become every later run's identity. Renamed in, key first;
# the pair is always carried together (a renewal makes a new key, setup.rs).
keep_renewed_cert() {
  local st="${1:-$LAST_STATE}"
  [ -s "$st/tls.crt" ] && [ -s "$st/tls.key" ] || return 0
  cmp -s "$st/tls.crt" "$STATE/tls.crt" && return 0
  cp "$st/tls.key" "$STATE/.tls.key.gate-new" && cp "$st/tls.crt" "$STATE/.tls.crt.gate-new" \
    && chmod 600 "$STATE/.tls.key.gate-new" \
    && mv "$STATE/.tls.key.gate-new" "$STATE/tls.key" && mv "$STATE/.tls.crt.gate-new" "$STATE/tls.crt" \
    && say "kept the connector's renewed certificate in $STATE"
}
pass() { keep_renewed_cert; say "PASS${1:+ ($1)}"; exit 0; }

attempt "$TUNNEL" candidate && pass
FIRST="at $STEP: $WHY"
say "  the candidate failed $FIRST"; show_log
if [ -z "$CTUNNEL" ]; then
  cannot "the candidate failed at $STEP and there is no control connector to tell a broken build from the environment${CONTROL_NOTE:+ ($CONTROL_NOTE)}"
fi
if ! attempt "$CTUNNEL" control; then
  show_log
  cannot "the served build's connector fails too (at $STEP: $WHY), so the environment or the gate identity is at fault, not this build"
fi
# Control 1's renewal (if any) is NOT kept yet: the retry must face the SAME certificate the first
# attempt faced. Kept now, a due certificate would be fresh for the retry, renewal would not run,
# and a build that breaks renewal would pass on the retry. It is kept at the verdict instead.
CONTROL1_STATE="$LAST_STATE"
# A retry pass is a PASS, and it says so: the control proved the environment was usable, and the
# candidate then did the whole handshake. Weakest premise: a connector that fails intermittently
# gets two tries. The line below names the first failure so a flaky one is visible in the log.
attempt "$TUNNEL" "candidate again" && pass "on a RETRY; its first attempt failed $FIRST, while the served build's connector passed"
show_log
CAND_STEP="$STEP"; CAND_WHY="$WHY"
# The control proved the environment only while IT ran. Prove it again AFTER the second failure:
# a coordinator deploy, relay restart or network drop during the retry must not become a refusal.
if ! attempt "$CTUNNEL" "control again"; then
  show_log
  keep_renewed_cert "$CONTROL1_STATE"
  cannot "the candidate failed twice, but the served build's connector then failed too (at $STEP: $WHY): the environment changed during the run"
fi
# The control that just passed may have renewed the certificate, and its visit proved the new pair
# serves: keep it, or a long run of real FAILs could let the enrolled certificate expire.
keep_renewed_cert
fail "$CAND_STEP" "$CAND_WHY (it failed twice, and the served build's connector passed before and after)"
