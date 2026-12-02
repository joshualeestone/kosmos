#!/bin/bash
# Offline test for tools/tunnel-handshake-gate.sh (kosmos#4270). No relay, coordinator or network:
# STUB connectors print what the real one prints in each case (the real lines were captured from
# the shipped 0.7.05 kosmos-tunnel against a local relay), and a local HTTPS server with a
# throwaway CA stands in for the coordinator's /v1/meta and for the visit through the relay.
# Every verdict and exit code is pinned, with PASS controls, so a gate that refuses everything
# cannot read as a gate that works.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
GATE="$HERE/tunnel-handshake-gate.sh"
pass=0; fail=0
for t in openssl python3 curl shasum nc; do
  command -v "$t" >/dev/null 2>&1 || { echo "MISSING TOOL: $t"; exit 1; }
done

W="$(mktemp -d "${TMPDIR:-/tmp}/tunnelgate-test.XXXXXX")"
SRV=""
# The server's stop is wrapped so bash's "Terminated" job report does not read as a failure.
trap '{ [ -n "${ZPID:-}" ] && kill "$ZPID"; [ -n "$SRV" ] && kill "$SRV" && wait "$SRV"; } 2>/dev/null; LC_ALL=C pkill -f "kosmos-gate-stub-$(basename "$W")" 2>/dev/null; rm -rf "$W"' EXIT
# kosmos#4352: the gate's address is UNIQUE PER RUN. The gate refuses (CANNOT TELL) while any
# other connector with this address is running, which is right in production (it could take the
# tunnel back). With one fixed address, two runs of this file at once (two agents' test suites on
# one Mac) each saw the other's stub as "ours" and went red. Lowercase letters and digits only,
# from this run's own temp dir, so it stays a valid hostname.
HOST="gate-test-$(basename "$W" | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9').kosmos.test"

# A throwaway CA and a leaf for HOST, for the visitor's HTTPS.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=gate test CA" \
  -keyout "$W/ca.key" -out "$W/ca.pem" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -subj "/CN=$HOST" -keyout "$W/leaf.key" -out "$W/leaf.csr" >/dev/null 2>&1
printf 'subjectAltName=DNS:%s\n' "$HOST" > "$W/san.ext"
# kosmos#5552: the serial file is NAMED, inside $W. Left to -CAcreateserial alone, LibreSSL (macOS's openssl) names it
# by cutting the CA's whole path at the first dot in it (tunnelgate-test.XXXXXX, or an earlier one in TMPDIR), so it
# lands outside $W, beyond the cleanup.
openssl x509 -req -in "$W/leaf.csr" -CA "$W/ca.pem" -CAkey "$W/ca.key" -CAcreateserial -CAserial "$W/ca.srl" -days 2 \
  -extfile "$W/san.ext" -out "$W/leaf.pem" >/dev/null 2>&1
[ -s "$W/leaf.pem" ] || { echo "could not make the test certificate"; exit 1; }
[ -s "$W/ca.srl" ] || { echo "the serial file was not written at $W/ca.srl, so it may have leaked outside this test's folder (#5552)"; exit 1; }

# The server: /v1/meta answers per $W/meta (ok -> 200, down -> 502, as Caddy does with the
# coordinator down); any other path is "the visit" and answers per $W/mode (ok -> the session
# page, wrong -> another page, boom -> 500, down -> the connection closed with no answer, as the relay does for a name with
# no tunnel). A stub that comes "up" writes its page and its pid into
# $W/mode, so each connector serves its own page, and only while it is alive (kosmos#9679: the gate visits while it
# waits, so a page left by a stopped connector must not answer).
PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
echo ok > "$W/mode"; echo ok > "$W/meta"
# Started from inside the repo (its cwd is HERE), so a liveness check reads it as this repo's work
# whoever runs the test; the trap is dropped before the exec (a pre-exec kill would run it).
( trap - EXIT; cd "$HERE" && exec python3 - "$W" "$PORT" ) <<'PY' >/dev/null 2>&1 &
import http.server, os, ssl, sys
w, port = sys.argv[1], int(sys.argv[2])
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/v1/meta"):
            if open(w + "/meta").read().strip() == "down":
                self.send_response(502); self.end_headers(); return
            self.send_response(200); self.end_headers(); self.wfile.write(b"{}"); return
        mode, *pid = open(w + "/mode").read().split()
        # kosmos#9679: the page is served only while the stub connector that wrote it is alive (it execs into the
        # hold, so its pid survives), as a relay serves only while the tunnel is up.
        if pid:
            try: os.kill(int(pid[0]), 0)
            except OSError: mode = "down"
        if mode == "down":   # kosmos#9679: no tunnel, so the relay closes without an answer (serve.rs place_visitor)
            self.close_connection = True; return
        if mode == "boom":
            self.send_response(500); self.end_headers(); return
        body = b"<html><head><title>Kosmos+</title></head></html>" if mode == "ok" else b"<html><title>Something else</title></html>"
        self.send_response(200); self.send_header("content-type", "text/html"); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
srv = http.server.HTTPServer(("127.0.0.1", port), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(w + "/leaf.pem", w + "/leaf.key")
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
srv.serve_forever()
PY
SRV=$!
for _ in $(seq 1 40); do curl -s --max-time 1 --cacert "$W/ca.pem" --resolve "$HOST:$PORT:127.0.0.1" -o /dev/null "https://$HOST:$PORT/" && break; sleep 0.25; done

# An enrolled-looking state dir for HOST.
mkidentity() { mkdir -p "$1"; for f in mac_id mac_key tls.crt tls.key coordinator_pubkey; do echo x > "$1/$f"; done; echo "$HOST" > "$1/address"; }
mkidentity "$W/state"
# kosmos#4352: every gate this file starts gets THIS run's own temp root, so its scan for an earlier
# gate's connector (${TMPDIR}/tunnel-gate.*) never sees another run's stand-ins.
GT="$W/tmp"; mkdir -p "$GT"

# The stub connector. Its behaviour comes from the file named by $1's mode env: one mode per
# LINE, one line consumed per invocation (the last line repeats), so a connector can fail its
# first attempt and pass its second. It execs into a sleep NAMED with this run's tag, so the
# leak check at the end can find a stub that outlived its gate.
TAG="$(basename "$W")"
cat > "$W/stub-tunnel" <<'STUB'
#!/bin/bash
state=""; while [ $# -gt 0 ]; do [ "$1" = --state-dir ] && state="$2"; shift; done
n=$(( $(cat "$STUB_MODE_FILE.n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STUB_MODE_FILE.n"
mode="$(sed -n "${n}p" "$STUB_MODE_FILE")"; [ -n "$mode" ] || mode="$(tail -1 "$STUB_MODE_FILE")"
hold() { exec -a "kosmos-gate-stub-$STUB_TAG" sleep 60; }
page() { echo "$1 $$" > "$STUB_PAGE_FILE.$$" && mv -f "$STUB_PAGE_FILE.$$" "$STUB_PAGE_FILE"; }   # whole, never half-written
up() { page "$1"; echo "2026-09-28T01:21:47Z  INFO kosmos_tunnel_client::session: tunnel up relay=x hostname=y"; }
case "$mode" in
  up)       up ok; hold ;;
  wrong)    up wrong; hold ;;
  boom)     up boom; hold ;;
  # The failing modes print the real connector's line and EXIT, so a failed attempt costs no wait
  # for the deadline (test.yml's 30-minute budget); "silent" keeps one row on the deadline path.
  ticket)   echo "2026-09-28T01:21:47Z  WARN kosmos_tunnel_client: session ended: Kosmos+ answered 502 for /v1/mac/relay-ticket"; exit 1 ;;
  auth)     echo "2026-09-28T01:21:47Z  WARN kosmos_tunnel_client: session ended: relay TLS handshake: invalid peer certificate: UnknownIssuer"; exit 1 ;;
  ticketh)  echo "2026-09-28T01:21:47Z  WARN kosmos_tunnel_client: session ended: Kosmos+ answered 502 for /v1/mac/relay-ticket"; hold ;;
  renew)    echo renewed-crt > "$state/tls.crt"; echo renewed-key > "$state/tls.key"; up ok; hold ;;
  checkfresh) # a renewal is "due" unless the control's renewal is already in place: then fine,
             # else the build's renewal breaks (the round-7 false PASS, when the gate kept it early)
             if [ "$(cat "$state/tls.crt")" = renewed-crt ]; then up ok; hold; else echo "session ended: relay TLS handshake: bad certificate"; exit 1; fi ;;
  renew2)   echo ctl-renewed-crt > "$state/tls.crt"; echo ctl-renewed-key > "$state/tls.key"; up ok; hold ;;
  renewbad) echo bad-crt > "$state/tls.crt"; echo bad-key > "$state/tls.key"; echo "session ended: relay TLS handshake: bad certificate"; exit 1 ;;
  exits)    echo "error: something broke"; exit 1 ;;
  silent)   hold ;;
  # kosmos#9679: a connector built with relay #889 prints no "tunnel up" line. quietup serves the session page;
  # quietwrong serves another page, so no visit proves it up.
  quietup)  page ok; hold ;;
  quietwrong) page wrong; hold ;;
esac
STUB
chmod +x "$W/stub-tunnel"

# run <label> <want-exit> <want-text> <candidate modes> <control modes|-> [extra gate args...]
# Modes are space-separated, one per attempt. "-" runs with no control connector.
run() {
  local label="$1" want="$2" text="$3" cmodes="$4" kmodes="$5"; shift 5
  printf '%s\n' $cmodes > "$W/cand.mode"; rm -f "$W/cand.mode.n"
  printf '%s\n' $kmodes > "$W/ctl.mode"; rm -f "$W/ctl.mode.n"
  # kosmos#9679: the page is down until a stub connector comes up (up/quietup write it), since the gate now visits while
  # it waits.
  echo down > "$W/mode"
  local ctl=(--control-tunnel "$W/control-tunnel"); [ "$kmodes" = - ] && ctl=()
  local out rc
  out=$(TMPDIR="$GT" STUB_TAG="$TAG" STUB_PAGE_FILE="$W/mode" bash "$GATE" \
        --tunnel "$W/cand-tunnel" ${ctl[@]+"${ctl[@]}"} --state-dir "$W/state" \
        --coordinator "https://127.0.0.1:$PORT" --relay "127.0.0.1:$PORT" \
        --visit-resolve "$HOST:$PORT:127.0.0.1" --visitor-ca "$W/ca.pem" --timeout 6 "$@" 2>&1); rc=$?
  if [ "$rc" -eq "$want" ] && printf '%s' "$out" | grep -qF -- "$text"; then
    pass=$((pass + 1)); echo "  ok    $label"
  else
    fail=$((fail + 1)); echo "  FAIL  $label: exit $rc (wanted $want), wanted text: $text"; printf '%s\n' "$out" | sed 's/^/        /'
  fi
}
# The candidate and the control read DIFFERENT mode files: each is a tiny wrapper naming its own.
printf '#!/bin/bash\nSTUB_MODE_FILE=%q exec %q "$@"\n' "$W/cand.mode" "$W/stub-tunnel" > "$W/cand-tunnel"
printf '#!/bin/bash\nSTUB_MODE_FILE=%q exec %q "$@"\n' "$W/ctl.mode" "$W/stub-tunnel" > "$W/control-tunnel"
chmod +x "$W/cand-tunnel" "$W/control-tunnel"

echo "tunnel-handshake-gate:"
run "control: tunnel up and the session page -> PASS"                0 "tunnel-gate: PASS"                  "up"            "up"
# A broken build: fails twice around a control that passes.
run "no relay ticket, control passes -> FAIL at ticket"              1 "FAIL at ticket"                     "ticket"        "up"
run "relay TLS refused, control passes -> FAIL at dial-auth"         1 "FAIL at dial-auth: the relay session" "auth"        "up"
run "the connector exits, control passes -> FAIL, step not guessed"  1 "FAIL at ticket, dial or auth: the connector exited" "exits" "up"
# #5907: these two are the deadline paths, waiting out the whole timeout on each attempt, so they get 3 s, not run()'s 6
# (the last --timeout wins in the gate's parser). The gate counts whole seconds, so this is about 2 to 3 s; their
# control comes up at once.
run "no tunnel up in time, control passes -> FAIL, step not guessed" 1 "FAIL at dial, auth or serve"        "silent"        "up"   --timeout 3
# kosmos#9679 (0.8.42's held promote): a connector with no "tunnel up" line is proved up by a visit, and one that
# never serves the session page still FAILS.
run "no tunnel up line, the session page serves -> PASS by a visit"  0 "a visit reached the session page"   "quietup"       "up"
run "no line and the wrong page -> FAIL at serve"                    1 "FAIL at serve: a visitor got HTTP 200" "quietwrong"  "up"   --timeout 3
run "no line on either connector, the control runs -> PASS on a RETRY" 0 "PASS (on a RETRY"                  "exits quietup" "quietup"
# A silent candidate still fails around a quiet control. (The harness drops a page with the stub that wrote it, so this
# row checks the harness model and the wording; the gate's own guard against a page left behind is run_linger below.)
run "silent candidate around a quiet control -> FAIL at dial, auth or serve" 1 "FAIL at dial, auth or serve" "silent"  "quietup" --timeout 3
# kosmos#9679 round 2: a session page already answering before a connector starts (another live process wrote it)
# means a visit cannot tell which connector is up: CANNOT TELL, never a PASS.
# #6710: a bounded wait, not a `sleep`, so a stray `pkill -f sleep` cannot end it mid-row.
run_linger() {  # <seconds the page's writer lives> <want exit> <want text> <label>
  perl -e "select(undef, undef, undef, $1)" & LINGER=$!
  printf '%s\n' quietup > "$W/cand.mode"; rm -f "$W/cand.mode.n"; printf '%s\n' up > "$W/ctl.mode"; rm -f "$W/ctl.mode.n"
  echo "ok $LINGER" > "$W/mode"
  local out rc
  out=$(TMPDIR="$GT" STUB_TAG="$TAG" STUB_PAGE_FILE="$W/mode" bash "$GATE" --tunnel "$W/cand-tunnel" --control-tunnel "$W/control-tunnel" \
        --state-dir "$W/state" --coordinator "https://127.0.0.1:$PORT" --relay "127.0.0.1:$PORT" \
        --visit-resolve "$HOST:$PORT:127.0.0.1" --visitor-ca "$W/ca.pem" --timeout 6 2>&1); rc=$?
  # A PASS here must be the candidate's FIRST attempt (the page went, then this connector served it), never a RETRY.
  if [ "$rc" -eq "$2" ] && printf '%s' "$out" | grep -qF -- "$3" && { [ "$2" != 0 ] || ! printf '%s' "$out" | grep -q RETRY; }; then pass=$((pass + 1)); echo "  ok    $4"
  else fail=$((fail + 1)); echo "  FAIL  $4: exit $rc (wanted $2)"; printf '%s\n' "$out" | sed 's/^/        /'; fi
  kill "$LINGER" 2>/dev/null; wait "$LINGER" 2>/dev/null; }
run_linger 60 2 "already answering before this connector started" "a page already answering throughout -> CANNOT TELL"
run_linger 5  0 "waiting for it to go" "a page that goes within the wait -> the gate waits, then PASS"
# The deadline path WITH an ended session (the connector keeps retrying, as the real one does):
run "a ticket failure that keeps retrying -> FAIL at ticket, at the deadline" 1 "no relay ticket within 3s" "ticketh" "up" --timeout 3
run "a different page, control passes -> FAIL at serve"              1 "not the connector's session page"   "wrong"         "up"
run "HTTP 500, control passes -> FAIL at serve"                      1 "got HTTP 500"                       "boom"          "up"
# The environment: the control fails too. This is the 502-mid-deploy / relay-restart / lapsed-
# identity family, whatever the connector's words, never a refusal.
run "the control fails too -> CANNOT TELL, not FAIL"                 2 "the served build's connector fails too" "ticket"    "ticket"
run "the control fails at serve too -> CANNOT TELL"                  2 "the served build's connector fails too" "boom"      "boom"
# A flaky environment: the candidate fails, the control passes, the candidate passes on retry.
run "the candidate passes on its second attempt -> PASS, says RETRY" 0 "on a RETRY; its first attempt failed at dial-auth" "auth up" "up"
# The environment changes DURING the retry: the second control fails, so it holds, never refuses.
run "candidate fails twice, the control then fails -> CANNOT TELL"   2 "the environment changed during the run" "auth"   "up ticket"
run "a candidate failure with no control -> CANNOT TELL"             2 "no control connector"               "auth"          "-"
run "a control that is not executable -> CANNOT TELL, says why"      2 "not an executable file"             "auth"          "up"   --control-tunnel "$W/nope"
# Preflight holds.
run "no identity -> CANNOT TELL"                                     2 "no enrolled gate identity"          "up"            "up"   --state-dir "$W/nothing-here"
run "coordinator unreachable -> CANNOT TELL"                         2 "the coordinator (http://127.0.0.1:9)" "up"          "up"   --coordinator http://127.0.0.1:9
echo down > "$W/meta"
run "coordinator answering 502 (Caddy, coordinator down) -> CANNOT TELL" 2 "/v1/meta gave '502'"          "up"            "up"
echo ok > "$W/meta"
run "relay unreachable -> CANNOT TELL"                               2 "the relay (127.0.0.1:9)"            "up"            "up"   --relay 127.0.0.1:9
run "--visit-resolve for another host -> CANNOT TELL"                2 "but the gate's address is"          "up"            "up"   --visit-resolve "other.kosmos.test:$PORT:127.0.0.1"

# No connector named at all.
out=$(bash "$GATE" --state-dir "$W/state" 2>&1); rc=$?
if [ "$rc" -eq 2 ] && printf '%s' "$out" | grep -q 'no --tarball or --tunnel'; then pass=$((pass + 1)); echo "  ok    no --tarball or --tunnel -> CANNOT TELL"
else fail=$((fail + 1)); echo "  FAIL  no --tarball or --tunnel: exit $rc: $out"; fi

# A flag given last with no value refuses at once (it used to spin forever). Under an alarm, so
# a regression reads as a timeout (exit 142), not a hung suite.
out=$(perl -e 'alarm 10; exec @ARGV' bash "$GATE" --tunnel "$W/cand-tunnel" --state-dir 2>&1); rc=$?
if [ "$rc" -eq 2 ] && printf '%s' "$out" | grep -q -- '--state-dir needs a value'; then pass=$((pass + 1)); echo "  ok    a flag with no value -> refuses at once"
else fail=$((fail + 1)); echo "  FAIL  a flag with no value: exit $rc: $out"; fi

# --tarball / --control-tarball (how promote-channel.sh calls it): connectors come from tarballs.
mkdir -p "$W/tb/app/bin" "$W/tb-empty/app/web" "$W/tbc/app/bin"
cp "$W/cand-tunnel" "$W/tb/app/bin/kosmos-tunnel"; cp "$W/control-tunnel" "$W/tbc/app/bin/kosmos-tunnel"
tar -czf "$W/with.tar.gz" -C "$W/tb" app; tar -czf "$W/without.tar.gz" -C "$W/tb-empty" app; tar -czf "$W/ctl.tar.gz" -C "$W/tbc" app
tarball_case() {
  local label="$1" want="$2" text="$3" cmodes="$4" tb="$5"; shift 5
  printf '%s\n' $cmodes > "$W/cand.mode"; rm -f "$W/cand.mode.n"; echo up > "$W/ctl.mode"; rm -f "$W/ctl.mode.n"; echo down > "$W/mode"   # kosmos#9679: down until a stub comes up, as in run()
  local out rc
  # The extra arguments go LAST so they override the defaults (the gate takes the last value of a
  # flag). They once went first, and two rows silently tested the defaults instead.
  out=$(TMPDIR="$GT" STUB_TAG="$TAG" STUB_PAGE_FILE="$W/mode" bash "$GATE" --tarball "$tb" --state-dir "$W/state" \
        --coordinator "https://127.0.0.1:$PORT" --relay "127.0.0.1:$PORT" \
        --visit-resolve "$HOST:$PORT:127.0.0.1" --visitor-ca "$W/ca.pem" --timeout 6 "$@" 2>&1); rc=$?
  if [ "$rc" -eq "$want" ] && printf '%s' "$out" | grep -qF -- "$text"; then pass=$((pass + 1)); echo "  ok    $label"
  else fail=$((fail + 1)); echo "  FAIL  $label: exit $rc (wanted $want): $out"; fi
}
tarball_case "--tarball with a connector -> PASS"                     0 "tunnel-gate: PASS"            up   "$W/with.tar.gz"
tarball_case "--tarball WITHOUT a connector -> FAIL (a build defect)" 1 "FAIL at build"                up   "$W/without.tar.gz"
tarball_case "--tarball that does not exist -> CANNOT TELL"           2 "no such tarball"              up   "$W/nope.tar.gz"
tarball_case "no connector during an outage is still FAIL, not an outage" 1 "FAIL at build"          up   "$W/without.tar.gz" --coordinator http://127.0.0.1:9
tarball_case "no connector with NO identity enrolled is still FAIL"   1 "FAIL at build"                up   "$W/without.tar.gz" --state-dir "$W/nothing-here"
# A connector that is not a regular file (here a dangling link) is what every Mac would get.
mkdir -p "$W/tbl/app/bin"; ln -s /nowhere/kosmos-tunnel "$W/tbl/app/bin/kosmos-tunnel"; tar -czf "$W/dangling.tar.gz" -C "$W/tbl" app
tarball_case "a connector that is a dangling link -> FAIL (a build defect)" 1 "FAIL at build"       up   "$W/dangling.tar.gz"
tarball_case "--control-tarball arbitrates a broken candidate -> FAIL" 1 "FAIL at dial-auth"           auth "$W/with.tar.gz" --control-tarball "$W/ctl.tar.gz"
tarball_case "--control-tarball with no connector -> CANNOT TELL, says why" 2 "gave no connector"      auth "$W/with.tar.gz" --control-tarball "$W/without.tar.gz"

# Another connector with the gate's identity -> CANNOT TELL. Stand-ins carry the command line a
# connector has: first a SIGKILLed earlier gate's (a tunnel-gate.* temp dir), then one started by
# hand on the enrolled state dir, then (control) another Mac's.
# kosmos#9113: wait until the stand-in SHOWS that command line, never a fixed sleep. Until its FIRST
# exec lands the forked pid still carries this script's own command line, which neither of the gate's
# scans matches, so a gate that scans then sees no connector and says PASS (exit 0, wanted 2). A
# fixed 0.3 s lost that race on a loaded machine, twice in one evening. The wait is for the final
# exec, stricter than needed. /bin/ps by full path, so a fake ps on PATH can never reach this wait.
# The trap is dropped before the exec, as for the server above: a pre-exec kill would run it.
standin() {
  ( trap - EXIT; exec bash -c "exec -a 'kosmos-tunnel run${2:- --state-dir }$1 --coordinator x' sleep 30" ) & STALE=$!
  local end=$((SECONDS + 10))    # a deadline, not a count: each ps costs about as much as the sleep
  until case "$(/bin/ps -o command= -p "$STALE" 2>/dev/null)" in "kosmos-tunnel run"*) true ;; *) false ;; esac; do
    if [ "$SECONDS" -ge "$end" ]; then
      fail=$((fail + 1)); echo "  FAIL  stand-in for $1 (pid $STALE) never showed its command line in 10s"; break
    fi
    sleep 0.05
  done
}
unstand() { { kill "$STALE"; wait "$STALE"; } 2>/dev/null; }
standin "$GT/tunnel-gate.Stale1/a1/state"
run "an earlier gate's connector still running -> CANNOT TELL"       2 "gate's identity is still running"   "up" "up"; unstand
# kosmos#4352: the same stand-in under ANOTHER temp root (another run, another user) does not hold
# this gate; the case above is its control.
standin "$W/elsewhere/tunnel-gate.Stale2/a1/state"
run "an earlier gate's connector under another temp root does not hold -> PASS" 0 "tunnel-gate: PASS" "up" "up"; unstand
# kosmos#9385: that case went red once under two concurrent suites (exit 2, one pid). A connector killed between the
# gate's pgrep and its ps is a ZOMBIE: kill -0 still answers, and ps shows "<defunct>" with stat Z (measured on macOS),
# which the scan read as a command line it could not read. A ps that says so for a live pid plays it; pgrep names that
# pid for the second scan only. The control: the same pid with a stat that is not Z still counts.
# 300 s, killed below: it must outlive the rows (each a full gate run) on a loaded machine. A perl bounded wait, not
# `sleep 300`: a stray `pkill -f sleep` from another suite would end it mid-row (kosmos#6730, the guard of #6710).
perl -e 'select(undef, undef, undef, 300)' & ZPID=$!
# The stub tells the scans apart by "tunnel-gate" in the pattern: only the second scan's has it (the first scan's is
# $W/state, under tunnelgate-test.*, with no hyphen).
mkdir -p "$W/zpg" "$W/zps" "$W/sps"
printf '%s\n' '#!/bin/sh' 'case "$*" in *tunnel-gate*) echo '"$ZPID"' ;; *) exit 1 ;; esac' > "$W/zpg/pgrep"
printf '%s\n' '#!/bin/sh' 'case "$*" in *stat=*) echo "Z " ;; *command=*) echo "<defunct>" ;; *) exec /bin/ps "$@" ;; esac' > "$W/zps/ps"
printf '%s\n' '#!/bin/sh' 'case "$*" in *stat=*) echo "S " ;; *command=*) echo "<defunct>" ;; *) exec /bin/ps "$@" ;; esac' > "$W/sps/ps"
chmod +x "$W/zpg/pgrep" "$W/zps/ps" "$W/sps/ps"
PATH="$W/zps:$W/zpg:$PATH" run "a connector ps reports as a zombie (killed, not yet reaped) holds nothing -> PASS" 0 "tunnel-gate: PASS" "up" "up"
PATH="$W/sps:$W/zpg:$PATH" run "CONTROL: the same unreadable pid that is not a zombie still holds -> CANNOT TELL" 2 "(its command line could not be read)" "up" "up"
# The card's own race: alive at the gate's first look, a zombie by its read of the command line. stat answers S once
# (so the top-of-loop check keeps the pid), then Z; the command line is "<defunct>" throughout.
mkdir -p "$W/zps2"
printf '%s\n' '#!/bin/sh' "case \"\$*\" in *stat=*) if [ ! -e '$W/zps2/once' ]; then : > '$W/zps2/once'; echo 'S '; else echo 'Z '; fi ;; *command=*) echo '<defunct>' ;; *) exec /bin/ps \"\$@\" ;; esac" > "$W/zps2/ps"; chmod +x "$W/zps2/ps"
PATH="$W/zps2:$W/zpg:$PATH" run "a connector that dies between the gate's first look and its read holds nothing -> PASS" 0 "tunnel-gate: PASS" "up" "up"
# The same for the FIRST scan (this gate's own state dir): a pgrep stub that names the pid for that scan only.
mkdir -p "$W/zpg1"
printf '%s\n' '#!/bin/sh' 'case "$*" in *tunnel-gate*) exit 1 ;; *) echo '"$ZPID"' ;; esac' > "$W/zpg1/pgrep"; chmod +x "$W/zpg1/pgrep"
PATH="$W/zps:$W/zpg1:$PATH" run "a zombie on this gate's own state dir holds nothing -> PASS" 0 "tunnel-gate: PASS" "up" "up"
PATH="$W/sps:$W/zpg1:$PATH" run "CONTROL: a live pid on this gate's own state dir holds -> CANNOT TELL" 2 "(its state dir is this gate's)" "up" "up"
{ kill "$ZPID"; wait "$ZPID"; } 2>/dev/null; ZPID=""   # cleared, so the EXIT trap never signals a reused pid
# kosmos#9385: a command line ps cannot answer once (a read under load) is read again: the stand-in under another temp
# root then reads with its state dir and does not hold. The control: one that never reads still holds.
mkdir -p "$W/ps1" "$W/psn"
printf '%s\n' '#!/bin/sh' "case \"\$*\" in *command=*) if [ ! -e '$W/ps1/once' ]; then : > '$W/ps1/once'; echo '(sleep)'; exit 0; fi ;; esac" 'exec /bin/ps "$@"' > "$W/ps1/ps"
printf '%s\n' '#!/bin/sh' 'case "$*" in *command=*) echo "(sleep)" ;; *) exec /bin/ps "$@" ;; esac' > "$W/psn/ps"
chmod +x "$W/ps1/ps" "$W/psn/ps"
standin "$W/elsewhere/tunnel-gate.Stale3/a1/state"
PATH="$W/ps1:$PATH" run "a command line that cannot be read once is read again, and the stand-in elsewhere does not hold -> PASS" 0 "tunnel-gate: PASS" "up" "up"
[ -e "$W/ps1/once" ] && { pass=$((pass + 1)); echo "  ok    the once-unreadable ps was really asked"; } || { fail=$((fail + 1)); echo "  FAIL  the once-unreadable ps was never asked, so the case above proved nothing"; }
PATH="$W/psn:$PATH" run "CONTROL: a command line that never reads still holds -> CANNOT TELL" 2 "(its command line could not be read)" "up" "up"; unstand
# kosmos#4352: the same under another root, but with state that NAMES this identity: it is seen
# wherever it lives (a gate run under another TMPDIR spelling must not hide a real leftover).
mkidentity "$W/elsewhere/tunnel-gate.Mine1/a1/state"
standin "$W/elsewhere/tunnel-gate.Mine1/a1/state"
run "a leftover under another temp root that names this identity -> CANNOT TELL" 2 "gate's identity is still running" "up" "up"; unstand
# kosmos#4352: a pid that has really EXITED by the time the gate looks holds nothing. Played by a
# pgrep that reports a dead pid (both scans); the first stand-in row above is its control.
sleep 0 & DEAD=$!; wait "$DEAD"
mkdir -p "$W/pgbin"; printf '%s\n' '#!/bin/sh' "echo $DEAD" > "$W/pgbin/pgrep"; chmod +x "$W/pgbin/pgrep"
PATH="$W/pgbin:$PATH" run "a connector that has already exited -> PASS" 0 "tunnel-gate: PASS" "up" "up"
# kosmos#9149: a pgrep that FAILS (exit 2 or 3: it could not list the processes) is not "no connector". Before, a
# failed scan read as an empty list and the gate PASSED with a stand-in running (3 of 22 Mortals runs).
REAL_PGREP="$(command -v pgrep)"
mkdir -p "$W/pgfail"; printf '%s\n' '#!/bin/sh' 'exit 3' > "$W/pgfail/pgrep"; chmod +x "$W/pgfail/pgrep"
standin "$GT/tunnel-gate.Stale4/a1/state"
PATH="$W/pgfail:$PATH" run "a pgrep that cannot list the processes -> CANNOT TELL, not PASS" 2 "could not list this computer's processes" "up" "up"; unstand
[ ! -e "$W/state.gate-lock" ] && { pass=$((pass + 1)); echo "  ok    no lock left behind after a failed scan"; } || { fail=$((fail + 1)); echo "  FAIL  the gate's lock was left behind after a failed scan"; }
mkdir -p "$W/pgonce"; printf '%s\n' '#!/bin/sh' "if [ ! -e '$W/pgonce/failed' ]; then : > '$W/pgonce/failed'; exit 3; fi" "exec '$REAL_PGREP' \"\$@\"" > "$W/pgonce/pgrep"; chmod +x "$W/pgonce/pgrep"
standin "$W/state"
PATH="$W/pgonce:$PATH" run "a pgrep that fails once is retried, and still sees the connector -> CANNOT TELL" 2 "gate's identity is still running" "up" "up"; unstand
# Review 1: a rescued failure is said, so a future red can tell "pgrep failed" from "pgrep found nothing".
mkdir -p "$W/pgonce2"; printf '%s\n' '#!/bin/sh' "if [ ! -e '$W/pgonce2/failed' ]; then : > '$W/pgonce2/failed'; echo 'sysmon request failed' >&2; exit 3; fi" "exec '$REAL_PGREP' \"\$@\"" > "$W/pgonce2/pgrep"; chmod +x "$W/pgonce2/pgrep"
standin "$W/state"
PATH="$W/pgonce2:$PATH" run "a rescued pgrep failure is said, with its code and its own words" 2 "pgrep exited 3 on attempt 1 of 3: sysmon request failed" "up" "up"; unstand
# Review 1: the SECOND scan (another gate's tunnel-gate.* copy) is guarded too: a pgrep that fails only on its pattern.
mkdir -p "$W/pgfail2"; printf '%s\n' '#!/bin/sh' 'case "$*" in *tunnel-gate*) exit 3 ;; esac' "exec '$REAL_PGREP' \"\$@\"" > "$W/pgfail2/pgrep"; chmod +x "$W/pgfail2/pgrep"
standin "$GT/tunnel-gate.Stale5/a1/state"
PATH="$W/pgfail2:$PATH" run "a pgrep that fails on the second scan only -> CANNOT TELL, not PASS" 2 "could not list this computer's processes" "up" "up"; unstand
# Review 2: exit 2 is pgrep refusing the pattern, a gate defect, and says so; and no scan leaves a temp file behind.
mkdir -p "$W/pgbad"; printf '%s\n' '#!/bin/sh' 'echo "pgrep: invalid regex" >&2; exit 2' > "$W/pgbad/pgrep"; chmod +x "$W/pgbad/pgrep"
PATH="$W/pgbad:$PATH" run "a pgrep that refuses the pattern (exit 2) -> CANNOT TELL, named as a gate defect" 2 "this is a gate defect" "up" "up"
left=$(find "$GT" \( -name 'pgrep-err.*' -o -name 'tunnel-gate-pgrep.*' \) 2>/dev/null | grep -c .); [ "$left" = 0 ] && { pass=$((pass + 1)); echo "  ok    no pgrep temp file is left in the gate's temp root"; } || { fail=$((fail + 1)); echo "  FAIL  $left pgrep temp file(s) left in $GT"; }
# kosmos#9149 (Mortals 11-26 20:28): ANY live process whose command line is not valid UTF-8 made pgrep exit 3 under a
# UTF-8 locale ("illegal byte sequence"), so the gate could not tell. Played by a pgrep that fails that way unless it
# runs under LC_ALL=C: a real such process on this shared Mac would red other agents' runs of older code (one did).
mkdir -p "$W/pglocale"; printf '%s\n' '#!/bin/sh' '[ "${LC_ALL:-}" = C ] || { echo "pgrep: Regular expression evaluation error (illegal byte sequence)" >&2; exit 3; }' "exec '$REAL_PGREP' \"\$@\"" > "$W/pglocale/pgrep"; chmod +x "$W/pglocale/pgrep"
standin "$W/state"
PATH="$W/pglocale:$PATH" run "a pgrep that refuses a stray byte outside LC_ALL=C: the connector is still seen -> CANNOT TELL" 2 "gate's identity is still running" "up" "up"; unstand
PATH="$W/pglocale:$PATH" run "a pgrep that refuses a stray byte outside LC_ALL=C, no connector -> PASS" 0 "tunnel-gate: PASS" "up" "up"
# ...but a LIVE one whose command line cannot be read still counts (fail closed). Played by a ps
# that prints nothing while the stand-in runs.
mkdir -p "$W/psbin"; printf '%s\n' '#!/bin/sh' 'exit 1' > "$W/psbin/ps"; chmod +x "$W/psbin/ps"
standin "$GT/tunnel-gate.Stale3/a1/state"
PATH="$W/psbin:$PATH" run "a live connector whose command line cannot be read -> CANNOT TELL" 2 "gate's identity is still running" "up" "up"; unstand
standin "$W/state"
run "a hand-started connector on the gate's state -> CANNOT TELL"    2 "gate's identity is still running"   "up" "up"; unstand
standin "$W/state" " --state-dir="
run "the same, started as --state-dir=DIR -> CANNOT TELL"          2 "gate's identity is still running"   "up" "up"; unstand
standin "$W/state" " --coordinator x --state-dir "
run "the same, with --state-dir after another flag -> CANNOT TELL"  2 "gate's identity is still running"   "up" "up"; unstand
# Another gate's connector for ANOTHER identity (its copied state has another address) does not hold
# this one; the Stale1 stand-in above has no readable state, so it counts (it could be ours).
mkdir -p "$GT/tunnel-gate.Other1/a1/state"; echo other.kosmos.test > "$GT/tunnel-gate.Other1/a1/state/address"
standin "$GT/tunnel-gate.Other1/a1/state"
run "another identity's gate connector does not hold this one"      0 "tunnel-gate: PASS"                  "up" "up"; unstand
standin "$W/state-other"
run "control: another Mac's connector does not hold the gate"        0 "tunnel-gate: PASS"                  "up" "up"; unstand
# The state path is ESCAPED for the regex: '+' would otherwise be a quantifier, and "st+ate"
# would never match itself, so a hand-started connector there would go unseen.
mkidentity "$W/st+ate"
standin "$W/st+ate"
run "a state path with a regex metachar is escaped -> CANNOT TELL"   2 "gate's identity is still running"   "up" "up" --state-dir "$W/st+ate"; unstand

# One gate at a time: a lock held by a LIVE gate holds; a lock left by a dead one is taken over.
mkdir "$W/state.gate-lock"; perl -e 'select(undef, undef, undef, 30)' & LIVE=$!; echo "$LIVE" > "$W/state.gate-lock/pid"  # #6710: a bounded wait, not a `sleep`, so a stray `pkill -f sleep` cannot end this live-lock-holder control
run "another gate run holds the lock -> CANNOT TELL"                 2 "another gate run holds this identity" "up" "up"
{ kill "$LIVE"; wait "$LIVE"; } 2>/dev/null
run "a lock left by a dead gate is taken over -> PASS"               0 "tunnel-gate: PASS"                  "up" "up"
# A lock with no pid yet: its owner is between mkdir and writing it. Young -> held; old -> taken.
mkdir "$W/state.gate-lock"
run "a fresh lock with no pid yet -> CANNOT TELL"                    2 "taking this identity's lock right now" "up" "up"
touch -t 202001010000 "$W/state.gate-lock"
run "an old lock with no pid -> taken over, PASS"                    0 "tunnel-gate: PASS"                  "up" "up"
if [ -e "$W/state.gate-lock" ]; then fail=$((fail + 1)); echo "  FAIL  the gate left its lock behind"
else pass=$((pass + 1)); echo "  ok    the gate removes its lock"; fi

# A renewed certificate is carried back from a PASSING attempt only. The PASS rows above are the
# control: they leave tls.crt as "x".
if [ "$(cat "$W/state/tls.crt")" = x ]; then pass=$((pass + 1)); echo "  ok    control: no renewal leaves the enrolled certificate alone"
else fail=$((fail + 1)); echo "  FAIL  the enrolled certificate changed with no renewal"; fi
run "a failing build's renewed certificate is NOT kept -> FAIL"       1 "FAIL at dial-auth"                 "renewbad"  "up"
if [ "$(cat "$W/state/tls.crt")" = x ]; then pass=$((pass + 1)); echo "  ok    a failed attempt's certificate never reaches the enrolled state"
else fail=$((fail + 1)); echo "  FAIL  a failed attempt's certificate was kept: tls.crt=$(cat "$W/state/tls.crt")"; fi
run "a passing renewal -> PASS"                                       0 "kept the connector's renewed certificate" "renew" "up"
if [ "$(cat "$W/state/tls.crt")" = renewed-crt ] && [ "$(cat "$W/state/tls.key")" = renewed-key ]; then
  pass=$((pass + 1)); echo "  ok    the renewed certificate and key are in the enrolled state dir"
else fail=$((fail + 1)); echo "  FAIL  the renewal was thrown away: tls.crt=$(cat "$W/state/tls.crt")"; fi

# A real FAIL whose LAST control attempt renewed (and served with) a new pair keeps that pair.
run "a renewal by the second control, on a FAIL -> kept"           1 "kept the connector's renewed certificate" "auth"  "up renew2"
if [ "$(cat "$W/state/tls.crt")" = ctl-renewed-crt ]; then pass=$((pass + 1)); echo "  ok    the second control's renewal is in the enrolled state dir"
else fail=$((fail + 1)); echo "  FAIL  the second control's renewal was dropped: tls.crt=$(cat "$W/state/tls.crt")"; fi

# Round 7: control 1's renewal must NOT reach the retry. The candidate breaks renewal; its retry
# passes only if handed control 1's fresh certificate. Held until the verdict, it is a FAIL.
run "a build that breaks renewal does not pass on the retry -> FAIL"  1 "FAIL at dial-auth"                "renewbad checkfresh" "renew"

# The takeover lock: a fresh one holds; one left by a gate killed mid-takeover (old) is recovered.
# A dead pid from a child that exits by itself. NOT a killed `sleep &`: a child killed before its
# exec still holds this script's EXIT trap and would run it, deleting $W (it did, once).
sh -c 'exit 0' & DEAD=$!; wait "$DEAD"
mkdir "$W/state.gate-lock"; echo "$DEAD" > "$W/state.gate-lock/pid"; mkdir "$W/state.gate-lock.takeover"
run "a fresh takeover lock -> CANNOT TELL"                          2 "taking over this identity's lock"   "up" "up"
touch -t 202001010000 "$W/state.gate-lock.takeover"
run "a takeover lock left by a killed gate -> recovered, PASS"      0 "tunnel-gate: PASS"                  "up" "up"
if [ -e "$W/state.gate-lock.takeover" ] || [ -e "$W/state.gate-lock" ]; then fail=$((fail + 1)); echo "  FAIL  a lock was left behind"
else pass=$((pass + 1)); echo "  ok    no lock left behind after a takeover"; fi

# No stub connector outlives its run (the gate's bounded stop). The stubs are named by this run's
# tag, so this finds a leaked one (it went red with the gate's stop emptied).
left=$(LC_ALL=C pgrep -f "kosmos-gate-stub-$TAG" | wc -l | tr -d ' ')   # kosmos#9149: C, or a stray byte reads as 0
if [ "$left" = 0 ]; then pass=$((pass + 1)); echo "  ok    no connector left running"
else fail=$((fail + 1)); echo "  FAIL  $left stub connector(s) left running"; LC_ALL=C pkill -f "kosmos-gate-stub-$TAG"; fi

echo "test-tunnel-handshake-gate: $pass passed, $fail failed"
# 80 = every row above (57, plus nine kosmos#9149 rows, plus eight kosmos#9385 rows, plus six kosmos#9679 rows); equal
# to the count so a dropped row cannot pass.
[ "$fail" -eq 0 ] && [ "$pass" -eq 80 ]
