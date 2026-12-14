#!/usr/bin/env bash
# test-staging-channel-2036.sh - the #2036 staging-channel WRITE + PROMOTE tools.
# Runs publish-staging-pointer.sh and promote-channel.sh against a fixture site dist
# (a versioned artifact + its verified sidecar), with the experience gate stubbed via
# KOSMOS_PROMOTE_GATE_CMD so all three gate arms (usable / broken / cannot-tell) are
# exercised without a live board. Asserts the same-bytes invariant refusals and that a
# promote is a pointer copy that lands the exact bytes staging verified.
#
#   bash tools/test-staging-channel-2036.sh
set -uo pipefail
# kosmos#8960: a caller's own board-wait settings must not reach any case here (an exported reader sends every
# promote case into the wait).
unset KOSMOS_PROMOTE_BOARD_VERSION_CMD KOSMOS_PROMOTE_BOARD_SILENT_WAIT KOSMOS_PROMOTE_BOARD_WAIT KOSMOS_PROMOTE_BOARD_WAIT_STEP
HERE="$(cd "$(dirname "$0")" && pwd)"
PUBLISH="$HERE/publish-staging-pointer.sh"
PROMOTE="$HERE/promote-channel.sh"
T="$(mktemp -d "${TMPDIR:-/tmp}/staging-chan-test.XXXXXXXX")"
trap 'rm -rf "$T"' EXIT
fail=0
pass() { printf 'PASS  %s\n' "$*"; }
bad()  { printf 'FAIL  %s\n' "$*"; fail=1; }
has()  { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }

V=9.9.9
ART="kosmos-$V-arm64.tar.gz"
MAN="kosmos-$V-arm64.manifest.json"

# A fresh site whose dist/ holds one versioned artifact, its verified sidecar, and the
# manifest the pointer advertises.
make_site() {
  local s; s="$(mktemp -d "$T/site.XXXXXX")"; mkdir -p "$s/dist"
  printf 'ARTIFACT-BYTES-%s\n' "$V" > "$s/dist/$ART"
  ( cd "$s/dist" && shasum -a 256 "$ART" > "$ART.sha256" )
  printf '{"files":[]}\n' > "$s/dist/$MAN"
  printf '%s' "$s"
}
jget() { node -e 'try{process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]||""))}catch{}' "$1" "$2" 2>/dev/null; }
# A stub gate that echoes its received port (arg1) and exits with $GATE_RC_WANT, so promote's
# three arms run with no board AND a test can assert the [port] was forwarded to the gate.
STUB="$T/stub-gate.sh"; printf '#!/usr/bin/env bash\nprintf "gate-arg1:%%s\\n" "${1:-}"\nprintf "gate-expect:%%s\\n" "${KOSMOS_GATE_EXPECT_VERSION:-}"\nexit "${GATE_RC_WANT:-0}"\n' > "$STUB"; chmod +x "$STUB"
GATE="bash $STUB"
# #2036/#2129: promote now runs a SECOND gate (the agent-spawn gate) after the experience
# gate passes. Stub it too, defaulting to PASS (0) so every existing experience-gate case is
# unchanged; its own arms (1 refuse / 2 HOLD / 2+force) get dedicated cases below.
AGENT_STUB="$T/stub-agent-gate.sh"; printf '#!/usr/bin/env bash\nprintf "agent-gate-arg1:%%s\\n" "${1:-}"\nexit "${AGENT_RC_WANT:-0}"\n' > "$AGENT_STUB"; chmod +x "$AGENT_STUB"
export KOSMOS_PROMOTE_AGENT_GATE_CMD="bash $AGENT_STUB"
export AGENT_RC_WANT=0
# #2036 (after #3827): a THIRD gate, the first Kosmos+ sign-in record. Stubbed too, defaulting to
# PASS; it prints the snapshot it was handed so a case can check it is a copy of the pointer.
PLUS_STUB="$T/stub-plus-gate.sh"; printf '#!/usr/bin/env bash\nprintf "plus-gate-arg1:%%s\\n" "${1:-}"\n[ -f "${1:-}" ] && printf "plus-gate-version:%%s\\n" "$(sed -n "s/.*\\"version\\": *\\"\\([^\\"]*\\)\\".*/\\1/p" "$1" | head -1)"\nexit "${PLUS_RC_WANT:-0}"\n' > "$PLUS_STUB"; chmod +x "$PLUS_STUB"
export KOSMOS_PROMOTE_PLUS_GATE_CMD="bash $PLUS_STUB"
# #9929: the board-renders record gate. Stubbed too, defaulting to PASS; it prints the snapshot's version.
RENDER_STUB="$T/stub-render-gate.sh"; printf '#!/usr/bin/env bash\n[ -f "${1:-}" ] && printf "render-gate-version:%%s\\n" "$(sed -n "s/.*\\"version\\": *\\"\\([^\\"]*\\)\\".*/\\1/p" "$1" | head -1)"\n[ -n \"${RENDER_MARK:-}\" ] && [ -f \"$RENDER_MARK\" ] && exit 0\nexit "${RENDER_RC_WANT:-0}"\n' > "$RENDER_STUB"; chmod +x "$RENDER_STUB"
export KOSMOS_PROMOTE_RENDER_GATE_CMD="bash $RENDER_STUB"
# #9929 (12-05): the run the promote makes when no record exists. Stubbed: it records its arguments, and with
# RENDER_AUTO_RECORDS=1 leaves the mark that makes the gate stub answer pass (a record now exists).
RENDER_AUTO_STUB="$T/stub-render-auto.sh"
cat > "$RENDER_AUTO_STUB" <<'AUTOSTUB'
#!/usr/bin/env bash
[ -n "${RENDER_AUTO_LOG:-}" ] && printf '%s\n' "$*" >> "$RENDER_AUTO_LOG"
[ "${RENDER_AUTO_RECORDS:-0}" = 1 ] && [ -n "${RENDER_MARK:-}" ] && : > "$RENDER_MARK"
exit "${RENDER_AUTO_RC_WANT:-2}"
AUTOSTUB
chmod +x "$RENDER_AUTO_STUB"
export KOSMOS_PROMOTE_RENDER_AUTO_CMD="bash $RENDER_AUTO_STUB"
export RENDER_RC_WANT=0
# #4270: a FOURTH gate, the tunnel handshake with the staged connector. Stubbed too, defaulting to
# PASS; it prints what it was handed so a case can check it is the staged tarball.
TUNNEL_STUB="$T/stub-tunnel-gate.sh"; printf '#!/usr/bin/env bash\nprintf "tunnel-gate-args:%%s\\n" "$*"\nexit "${TUNNEL_RC_WANT:-0}"\n' > "$TUNNEL_STUB"; chmod +x "$TUNNEL_STUB"
export KOSMOS_PROMOTE_TUNNEL_GATE_CMD="bash $TUNNEL_STUB"
export TUNNEL_RC_WANT=0
# #3940: a promote with no Kosmos+ record appends to promote-plus-unverified.log in this directory;
# point it at the sandbox so a local run never writes into the real ~/.local/state.
export KOSMOS_PLUS_VERIFY_DIR="$T/plus-verify"
export PLUS_RC_WANT=0

# ---- publish-staging-pointer ----
S="$(make_site)"
out="$(bash "$PUBLISH" "$S" 2>&1)"; rc=$?
[ "$rc" = 0 ] && pass "publish: exit 0 on a good artifact" || bad "publish exit 0 (rc=$rc, out=$out)"
[ -f "$S/dist/latest-staging.json" ] && pass "publish: wrote latest-staging.json" || bad "publish did not write latest-staging.json"
[ ! -f "$S/dist/latest.json" ] && pass "publish: did NOT touch the prod pointer latest.json" || bad "publish wrote latest.json (must not)"
[ "$(jget "$S/dist/latest-staging.json" version)" = "$V" ] && pass "publish: pointer names the right version" || bad "publish version wrong"
[ "$(jget "$S/dist/latest-staging.json" artifact)" = "$ART" ] && pass "publish: pointer names the right artifact" || bad "publish artifact wrong"
EXP_SHA="$(awk '{print $1}' "$S/dist/$ART.sha256")"
[ "$(jget "$S/dist/latest-staging.json" sha256)" = "$EXP_SHA" ] && pass "publish: pointer sha matches the verified sidecar" || bad "publish sha mismatch"

# publish refuses a missing artifact (empty dist)
S2="$(mktemp -d "$T/site.XXXXXX")"; mkdir -p "$S2/dist"
out="$(bash "$PUBLISH" "$S2" 9.9.9 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "nothing to point at" && pass "publish: refuses a missing artifact" || bad "publish missing-artifact (rc=$rc, out=$out)"

# publish refuses when the sidecar does not verify (corrupt the artifact after the sidecar)
S3="$(make_site)"; printf 'TAMPERED\n' >> "$S3/dist/$ART"
out="$(bash "$PUBLISH" "$S3" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not verify in place" && pass "publish: refuses bytes that do not verify against the sidecar" || bad "publish unverified (rc=$rc, out=$out)"

# publish derives the version from the single artifact (no version arg) - already used above (S)
[ "$(jget "$S/dist/latest-staging.json" manifest)" = "kosmos-$V-arm64.manifest.json" ] && pass "publish: derived version + manifest name" || bad "publish manifest name wrong"

# publish refuses to advertise a manifest that is not on disk
S4="$(make_site)"; rm -f "$S4/dist/$MAN"
out="$(bash "$PUBLISH" "$S4" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "refusing to advertise a missing manifest" && [ ! -f "$S4/dist/latest-staging.json" ] && pass "publish: refuses to advertise a missing manifest" || bad "publish missing-manifest (rc=$rc, out=$out)"

# ---- promote-channel ----
# gate 0 -> promote: latest.json created, names the SAME artifact + sha as staging
Sp="$(make_site)"; bash "$PUBLISH" "$Sp" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sp" 2>&1)"; rc=$?
[ "$rc" = 0 ] && pass "promote: gate 0 -> exit 0" || bad "promote gate0 exit (rc=$rc, out=$out)"
# #5084: promote tells the gate WHICH version it must find on the board, so a board on the previous
# release can never pass for the candidate; and the pass line says the gate checked that version.
has "$out" "gate-expect:$V" && pass "promote: hands the gate the version being promoted (gate-expect:$V)" || bad "promote did not pass KOSMOS_GATE_EXPECT_VERSION=$V to the gate (out=$out)"
! has "$out" "is not a check of" && pass "#5084: a normal pass carries no not-a-check note" || bad "#5084: the note printed on a normal pass (out=$out)"
has "$out" "the gate checked a board running $V" && pass "promote: the pass line names the version the gate checked" || bad "promote pass line does not name the checked version (out=$out)"
[ -f "$Sp/dist/latest.json" ] && pass "promote: wrote the prod pointer latest.json" || bad "promote did not write latest.json"
[ "$(jget "$Sp/dist/latest.json" artifact)" = "$ART" ] && [ "$(jget "$Sp/dist/latest.json" sha256)" = "$(jget "$Sp/dist/latest-staging.json" sha256)" ] && pass "promote: latest.json names the SAME bytes as staging (pointer copy, no rebuild)" || bad "promote did not match staging"
# The atomic write (temp + rename) must leave no temp file behind.
leftovers="$(ls -a "$Sp/dist" | grep -c '\.latest.*\.[A-Za-z0-9]\{6\}$' || true)"
[ "$leftovers" = 0 ] && pass "publish+promote: no .latest* temp file left behind (atomic rename cleaned up)" || bad "atomic-write left $leftovers temp file(s) in dist"
# #2036: promote refreshes the unversioned prod alias (kosmos-arm64.tar.gz) to the promoted bytes.
# A staging cut leaves the alias at the prior prod bytes (release.sh gates its alias publish on a
# prod cut), so the promote is where the alias moves. The alias must be created, equal the promoted
# versioned artifact, and its sidecar must verify in place. Red-capable: without the refresh the
# alias is absent and all three fail.
[ -f "$Sp/dist/kosmos-arm64.tar.gz" ] && pass "promote: refreshed the prod alias kosmos-arm64.tar.gz" || bad "promote did not refresh the prod alias"
cmp -s "$Sp/dist/kosmos-arm64.tar.gz" "$Sp/dist/$ART" && pass "promote: the alias bytes equal the promoted versioned artifact" || bad "alias bytes differ from the versioned artifact"
( cd "$Sp/dist" && shasum -a 256 --status -c kosmos-arm64.tar.gz.sha256 ) && pass "promote: the refreshed alias .sha256 verifies in place" || bad "alias .sha256 does not verify"

# gate 1 -> refuse, latest.json unchanged; and --force still refuses a provably-broken board
Sb="$(make_site)"; bash "$PUBLISH" "$Sb" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=1 bash "$PROMOTE" "$Sb" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ ! -f "$Sb/dist/latest.json" ] && pass "promote: gate 1 (broken) -> refuse, prod pointer untouched" || bad "promote gate1 (rc=$rc, latest exists: $([ -f "$Sb/dist/latest.json" ] && echo y||echo n))"
HC8960='checked this build by hand on a board running it (test)'   # kosmos#8960: --force needs --hand-check
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=1 bash "$PROMOTE" "$Sb" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not override" && [ ! -f "$Sb/dist/latest.json" ] && pass "promote: --force does NOT override a provably-broken board (exit 1)" || bad "promote gate1 --force (rc=$rc, out=$out)"

# gate 2 -> HOLD by default; gate 2 + --force -> promote with a warning
Sh="$(make_site)"; bash "$PUBLISH" "$Sh" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$Sh" 2>&1)"; rc=$?
[ "$rc" = 2 ] && [ ! -f "$Sh/dist/latest.json" ] && pass "promote: gate 2 (cannot-tell) -> HOLD (exit 2), prod pointer untouched" || bad "promote gate2 hold (rc=$rc)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$Sh" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "NOT automatically verified" && [ -f "$Sh/dist/latest.json" ] && pass "promote: gate 2 + --force -> promote with a hand-verified warning" || bad "promote gate2 --force (rc=$rc, out=$out)"
has "$out" "run the check it could not: KOSMOS_GATE_EXPECT_VERSION=$V bash $(cd "$(dirname "$PROMOTE")/.." && pwd)/tools/staging-experience-check.sh" && pass "#5084: a forced cannot-tell prints the exact re-run for after the deploy" || bad "#5084: forced cannot-tell, no re-run line (out=$out)"
has "$out" "this agent-spawn pass is not a check of $V" && pass "#5084: after a forced cannot-tell, the agent-spawn pass says it is not a check of $V" || bad "#5084: forced cannot-tell, agent pass not qualified (out=$out)"

# ---- kosmos#8960: the board wait before the gates ----
# A stub version reader plays a script of looks, one line per call, "rc:version"; the last line repeats. It logs each
# call, so a case can count the looks. A fresh site per case.
BV_STUB="$T/stub-board-version.sh"
printf '#!/usr/bin/env bash\nn=$(( $(wc -l < "$BV_LOG" 2>/dev/null || echo 0) + 1 )); echo "look $n port:${1:-}" >> "$BV_LOG"\nl="$(sed -n "${n}p" "$BV_SCRIPT")"; [ -n "$l" ] || l="$(tail -1 "$BV_SCRIPT")"\nprintf "%%s\\n" "${l#*:}"; exit "${l%%%%:*}"\n' > "$BV_STUB"; chmod +x "$BV_STUB"
bw() {   # $1 the script of looks (lines), $2 gate rc, then promote args; sets out, rc, looks
  printf '%s\n' "$1" > "$T/bv-script"; rm -f "$T/bv-log"; local g="$2"; shift 2
  out="$(BV_SCRIPT="$T/bv-script" BV_LOG="$T/bv-log" KOSMOS_PROMOTE_BOARD_VERSION_CMD="bash $BV_STUB" KOSMOS_PROMOTE_BOARD_WAIT="${BW_WAIT:-10}" KOSMOS_PROMOTE_BOARD_WAIT_STEP=1 \
    KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT="$g" bash "$PROMOTE" "$@" 2>&1)"; rc=$?
  looks=0; [ ! -f "$T/bv-log" ] || looks="$(wc -l < "$T/bv-log" | tr -d ' ')"
}
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "0:$V" 0 "$Sw" 16555
[ "$rc" = 0 ] && [ "$looks" = 1 ] && has "$out" "the board on :16555 runs $V: the gates check $V itself" && ! has "$out" "waiting for the board" \
  && pass "#8960: a board already on V: one look, no wait, the gates run and promote" || bad "#8960 board on V (rc=$rc looks=$looks out=$out)"
grep -q "port:16555" "$T/bv-log" && pass "#8960: the version reader is asked about the gate's port" || bad "#8960: the reader was not handed the port ($(cat "$T/bv-log"))"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "$(printf '1:\n0:9.9.8\n0:%s' "$V")" 0 "$Sw"
[ "$rc" = 0 ] && [ "$looks" = 3 ] && has "$out" "waiting for the board on :16180 to run $V before the gates: nothing answers on :16180" && has "$out" "runs $V: the gates check" && [ -f "$Sw/dist/latest.json" ] \
  && pass "#8960: installing (no answer), then the old release, then V: waits through both and promotes" || bad "#8960 install then V (rc=$rc looks=$looks out=$out)"
case "$out" in *"to run $V before the gates: nothing answers"*"to run $V before the gates: it runs 9.9.8, older"*) pass "#8960: a changed reason is printed at once, not five minutes later" ;; *) bad "#8960: the second reason was not printed (out=$out)" ;; esac
case "$out" in *"waiting for the board"*"the board on :16180 runs $V"*"running the experience gate"*) pass "#8960: the wait comes BEFORE the experience gate" ;; *) bad "#8960: the wait is not before the gate (out=$out)" ;; esac
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "0:9.9.10" 2 "$Sw"
[ "$rc" = 2 ] && [ "$looks" = 1 ] && has "$out" "runs 9.9.10, later than $V" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: a board on a LATER release (9.9.10 > 9.9.9, not by string) is not waited for; the gate still holds" || bad "#8960 later board (rc=$rc looks=$looks out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "0:$V-rc1" 2 "$Sw"
[ "$rc" = 2 ] && [ "$looks" = 1 ] && has "$out" "reports '$V-rc1', which cannot be compared with $V" \
  && pass "#8960: a version that cannot be compared with V ($V-rc1) is not waited for, and is not called later" || bad "#8960 uncomparable (rc=$rc looks=$looks out=$out)"
# A cannot-tell look right after a silence is a board still starting: the wait goes on through it to V.
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "$(printf '1:\n2:\n0:%s' "$V")" 0 "$Sw"
[ "$rc" = 0 ] && [ "$looks" = 3 ] && has "$out" "is still starting: it answered, but not with a version" && [ -f "$Sw/dist/latest.json" ] \
  && pass "#8960: a cannot-tell look after a silence counts as the board starting, and the wait goes on to V" || bad "#8960 silence then cannot-tell (rc=$rc looks=$looks out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
bw "2:" 2 "$Sw"
! has "$out" "the board wait already ran out" && pass "#8960 control: a HOLD with no wait run out has no skip hint" || bad "#8960: skip hint printed though the wait did not run out (out=$out)"
[ "$rc" = 2 ] && [ "$looks" = 1 ] && has "$out" "no board wait: cannot read which version" \
  && pass "#8960: a board whose version cannot be read is not waited for (the gate says why)" || bad "#8960 unreadable (rc=$rc looks=$looks out=$out)"
# The wait runs out: the gates run anyway and are NOT loosened. Still on the old release -> cannot-tell HOLDS (2);
# nothing ever answers -> the gate's exit 1 still REFUSES, --force or not.
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
BW_WAIT=2 bw "0:9.9.8" 2 "$Sw"
# The wait counts real time (SECONDS), so the number of looks in 2 s is 2 or 3, not exact.
[ "$rc" = 2 ] && [ "$looks" -ge 2 ] && [ "$looks" -le 4 ] && has "$out" "stopped waiting after " && has "$out" "s: it runs 9.9.8, older than $V" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: the wait is bounded: after it runs out the gate runs and its cannot-tell still HOLDS" || bad "#8960 timeout hold (rc=$rc looks=$looks out=$out)"
has "$out" "the board wait already ran out on this run; on a rerun (with --force, say) KOSMOS_PROMOTE_BOARD_WAIT=0 skips it" \
  && pass "#8960: a HOLD after the wait ran out names how to skip it on the rerun" || bad "#8960: HOLD after a run-out wait has no skip hint (out=$out)"
BW_WAIT=2 bw "1:" 1 "$Sw" --force --hand-check "$HC8960"
[ "$rc" = 1 ] && has "$out" "s: nothing answers" && has "$out" "does not override" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: a board that never answers still REFUSES after the wait (exit 1 not loosened, even with --force)" || bad "#8960 timeout refuse (rc=$rc looks=$looks out=$out)"
# A wrong port, or a board that is not running, never answers: the wait gives up after the SILENT limit, not the
# whole limit, and the gate's exit 1 still refuses.
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
t0=$SECONDS; KOSMOS_PROMOTE_BOARD_SILENT_WAIT=2 BW_WAIT=60 bw "1:" 1 "$Sw"; took=$((SECONDS - t0))
[ "$rc" = 1 ] && [ "$took" -lt 30 ] && has "$out" "with no version from the board (KOSMOS_PROMOTE_BOARD_SILENT_WAIT=2)" && has "$out" "nothing answers on :16180" && has "$out" "A wrong port, or a board that is not running" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: nothing answering at all stops the wait after the silent limit (${took}s, not 60) and the gate still refuses" || bad "#8960 silent (rc=$rc took=$took out=$out)"
# An answer resets the silent clock: a board that answers between silences waits on to V.
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
# Each silence is 3 looks (about 2 s) against a limit of 5, so a loaded machine has headroom; both together (about
# 6 s) are over it, so a wait that never reset the clock would stop.
KOSMOS_PROMOTE_BOARD_SILENT_WAIT=5 BW_WAIT=60 bw "$(printf '1:\n1:\n1:\n0:9.9.8\n1:\n1:\n1:\n0:%s' "$V")" 0 "$Sw"
[ "$rc" = 0 ] && [ "$looks" = 8 ] && ! has "$out" "with no version from the board" && [ -f "$Sw/dist/latest.json" ] \
  && pass "#8960: an answer between silences resets the silent clock, and the wait goes on to V" || bad "#8960 silent reset (rc=$rc looks=$looks out=$out)"
# The default limit: 1800 s, or 600 s with --force (a hand check already stands behind it). One old look, then V.
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
printf '0:9.9.8\n0:%s\n' "$V" > "$T/bv-script"; rm -f "$T/bv-log"
out="$(BV_SCRIPT="$T/bv-script" BV_LOG="$T/bv-log" KOSMOS_PROMOTE_BOARD_VERSION_CMD="bash $BV_STUB" KOSMOS_PROMOTE_BOARD_WAIT_STEP=1 \
  KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sw" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "s of 1800s;" && pass "#8960: the default wait is 1800 s" || bad "#8960 default limit (rc=$rc out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
rm -f "$T/bv-log"
out="$(BV_SCRIPT="$T/bv-script" BV_LOG="$T/bv-log" KOSMOS_PROMOTE_BOARD_VERSION_CMD="bash $BV_STUB" KOSMOS_PROMOTE_BOARD_WAIT_STEP=1 \
  KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sw" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "s of 600s;" && pass "#8960: with --force the default wait is 600 s" || bad "#8960 forced default limit (rc=$rc out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
BW_WAIT=0 bw "0:9.9.8" 0 "$Sw"
[ "$rc" = 0 ] && [ "$looks" = 0 ] && has "$out" "board wait off (KOSMOS_PROMOTE_BOARD_WAIT=0)" \
  && pass "#8960: KOSMOS_PROMOTE_BOARD_WAIT=0 turns the wait off (no look)" || bad "#8960 wait off (rc=$rc looks=$looks out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
# The board already runs V and the limit is 2 s, so a promote that wrongly accepted step 0 ends at once, not spinning.
printf '0:%s\n' "$V" > "$T/bv-script"; rm -f "$T/bv-log"
out="$(BV_SCRIPT="$T/bv-script" BV_LOG="$T/bv-log" KOSMOS_PROMOTE_BOARD_VERSION_CMD="bash $BV_STUB" KOSMOS_PROMOTE_BOARD_WAIT=2 KOSMOS_PROMOTE_BOARD_WAIT_STEP=0 \
  KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sw" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "KOSMOS_PROMOTE_BOARD_WAIT_STEP must be a number of seconds above 0" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: a step of 0 refuses (it would spin), prod untouched" || bad "#8960 step 0 (rc=$rc out=$out)"
out="$(BV_SCRIPT="$T/bv-script" BV_LOG="$T/bv-log" KOSMOS_PROMOTE_BOARD_VERSION_CMD="bash $BV_STUB" KOSMOS_PROMOTE_BOARD_WAIT=0 KOSMOS_PROMOTE_BOARD_WAIT_STEP=0 \
  KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sw" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "board wait off" && pass "#8960: with the wait off, a bad step is not read and the promote goes on" || bad "#8960 wait off + step 0 (rc=$rc out=$out)"
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
BW_WAIT=soon bw "0:$V" 0 "$Sw"
[ "$rc" = 1 ] && [ "$looks" = 0 ] && has "$out" "KOSMOS_PROMOTE_BOARD_WAIT must be a number" && [ ! -f "$Sw/dist/latest.json" ] \
  && pass "#8960: an unusable KOSMOS_PROMOTE_BOARD_WAIT refuses, prod untouched" || bad "#8960 bad wait (rc=$rc looks=$looks out=$out)"
# With the gate overridden and no reader named, which board the gate checks is unknown: no wait (every case above
# that sets only KOSMOS_PROMOTE_GATE_CMD relies on this, so none of them looks at a real board on this machine).
Sw="$(make_site)"; bash "$PUBLISH" "$Sw" >/dev/null 2>&1
out="$(env -u KOSMOS_PROMOTE_BOARD_VERSION_CMD KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sw" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "no board wait: KOSMOS_PROMOTE_GATE_CMD is set" && pass "#8960: an overridden gate with no reader named gets no wait" || bad "#8960 overridden gate (rc=$rc out=$out)"

# same-bytes invariant: a staging pointer whose sha does not match the served artifact is refused BEFORE the gate
Sm="$(make_site)"; bash "$PUBLISH" "$Sm" >/dev/null 2>&1
# rewrite the staging pointer's sha to a wrong value
node -e 'const f=process.argv[1],fs=require("node:fs");const j=JSON.parse(fs.readFileSync(f,"utf8"));j.sha256="deadbeef";fs.writeFileSync(f,JSON.stringify(j)+"\n")' "$Sm/dist/latest-staging.json"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sm" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not describe the bytes on disk" && [ ! -f "$Sm/dist/latest.json" ] && pass "promote: refuses when the staging sha != the served bytes (same-bytes invariant, before the gate)" || bad "promote sha-mismatch (rc=$rc, out=$out)"

# kosmos#8960: --force must name the hand check it rests on. Each refusal happens before anything is written; the
# CONTROL is the same gate-2 promote with a named check, which promotes and prints the check beside the forced gate.
# each case gets its own site, so a case that wrongly promotes cannot change what the next one sees
new8960() { local s; s="$(make_site)"; bash "$PUBLISH" "$s" >/dev/null 2>&1; printf '%s' "$s"; }
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "--force needs --hand-check" && has "$out" "Nothing was written" && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 --force with no --hand-check refuses before writing" || bad "promote 8960 no-hand-check (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "  looked   at it  " 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "--force needs --hand-check" && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 a hand check under 20 bytes (spaces squeezed) refuses" || bad "promote 8960 short hand-check (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "--hand-check goes with --force" && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 --hand-check without --force refuses" || bad "promote 8960 hand-check alone (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check="$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$S8960a/dist/latest.json" ] && has "$out" "the hand check named for this --force: $HC8960" && pass "promote: #8960 CONTROL --force with a named check (= form) promotes and prints the check" || bad "promote 8960 control (rc=$rc, out=$out)"

# the boundary, exactly: 19 bytes refuses, 20 promotes; then a text of only spaces and control characters, which squeeze to nothing
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "1234567890123456789" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 a 19-byte hand check refuses" || bad "promote 8960 19 chars (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "12345678901234567890" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 a 20-byte hand check promotes" || bad "promote 8960 20 chars (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "$(printf ' \001%.0s' 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25)" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 spaces and control characters alone are not a hand check" || bad "promote 8960 control-only (rc=$rc, out=$out)"

# a value that is another option is refused, whatever its length; and the floor counts bytes in every locale
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check --allow-older-than-twenty-characters 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "not another option" && [ ! -f "$S8960a/dist/latest.json" ] && pass "promote: #8960 --hand-check followed by an option refuses" || bad "promote 8960 option as check (rc=$rc, out=$out)"
# this case can go red only where tr stops on an invalid byte under a UTF-8 locale (BSD tr, the Mac); GNU tr passes it either way
S8960a="$(new8960)"; out="$(LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "$(printf 'caf\303\251 board ok \377\376 checked')" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$S8960a/dist/latest.json" ] && ! has "$out" "Illegal byte" && pass "promote: #8960 a check with invalid UTF-8 under a UTF-8 locale is read, not cut short" || bad "promote 8960 utf8 (rc=$rc, out=$out)"

# the durable record: a forced promote writes one promote-forced.log line naming its check; an unforced one writes none
FLOG="$KOSMOS_PLUS_VERIFY_DIR/promote-forced.log"; rm -f "$FLOG"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$S8960a" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$S8960a/dist/latest.json" ] && [ ! -f "$FLOG" ] && pass "promote: #8960 CONTROL an unforced promote writes no forced-promote line" || bad "promote 8960 unforced log (rc=$rc, out=$out)"
S8960a="$(new8960)"; out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$FLOG" ] && [ "$(wc -l < "$FLOG" | tr -d ' ')" = 1 ] && [ "$(grep -c "version=9.9.9.*hand_check=$HC8960\$" "$FLOG")" = 1 ] && has "$out" "recorded in $FLOG" && pass "promote: #8960 a forced promote leaves one promote-forced.log line naming its hand check" || bad "promote 8960 forced log (rc=$rc, log=$(cat "$FLOG" 2>/dev/null), out=$out)"

# a forced-promote log that cannot be written never stops the promote, and says the check is not in that log
S8960a="$(new8960)"; FBAD="$T/forced-log-is-a-file"; : > "$FBAD"
out="$(KOSMOS_PLUS_VERIFY_DIR="$FBAD" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=2 bash "$PROMOTE" "$S8960a" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$S8960a/dist/latest.json" ] && has "$out" "could not append to" && has "$out" "$HC8960" && pass "promote: #8960 an unwritable promote-forced.log never stops the promote, and prints the check" || bad "promote 8960 forced log unwritable (rc=$rc, out=$out)"

# THE load-bearing guarantee: --force overrides ONLY the experience gate, NEVER the
# same-bytes invariant. Prove it decisively -- a byte-refusal (wrong pointer sha) with
# --force AND a PASSING gate (GATE_RC_WANT=0) must still refuse, because the byte-refusal
# precedes the gate. A future refactor that consulted --force before the byte-check would
# turn this red (it is the one thing a reviewer asked to be pinned, this being a prod path).
Smf="$(make_site)"; bash "$PUBLISH" "$Smf" >/dev/null 2>&1
node -e 'const f=process.argv[1],fs=require("node:fs");const j=JSON.parse(fs.readFileSync(f,"utf8"));j.sha256="deadbeef";fs.writeFileSync(f,JSON.stringify(j)+"\n")' "$Smf/dist/latest-staging.json"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Smf" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not describe the bytes on disk" && [ ! -f "$Smf/dist/latest.json" ] && pass "promote: --force does NOT override the same-bytes invariant (byte-refusal precedes the gate)" || bad "promote sha-mismatch --force (rc=$rc, out=$out)"

# same-bytes invariant: promote runs its OWN verify-in-place, so an artifact tampered AFTER
# publish (bytes changed, sidecar unchanged, pointer sha unchanged) is refused at promote time
# even though the staging pointer still matches the (now stale) sidecar's sha.
St="$(make_site)"; bash "$PUBLISH" "$St" >/dev/null 2>&1
printf 'TAMPERED-AFTER-PUBLISH\n' >> "$St/dist/$ART"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$St" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not verify against its sidecar" && [ ! -f "$St/dist/latest.json" ] && pass "promote: refuses an artifact tampered after publish (verify-in-place at promote time)" || bad "promote tamper-after-publish (rc=$rc, out=$out)"

# same-bytes invariant: a staging pointer naming a missing artifact is refused
Sx="$(make_site)"; bash "$PUBLISH" "$Sx" >/dev/null 2>&1; rm -f "$Sx/dist/$ART" "$Sx/dist/$ART.sha256"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sx" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "missing artifact" && [ ! -f "$Sx/dist/latest.json" ] && pass "promote: refuses when the staged artifact is gone" || bad "promote missing-artifact (rc=$rc, out=$out)"

# promote refuses when the advertised manifest has gone missing since publish
Smn="$(make_site)"; bash "$PUBLISH" "$Smn" >/dev/null 2>&1; rm -f "$Smn/dist/$MAN"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Smn" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "missing manifest" && [ ! -f "$Smn/dist/latest.json" ] && pass "promote: refuses a pointer whose manifest went missing" || bad "promote missing-manifest (rc=$rc, out=$out)"

# #6468 ask 2: the signature beside the manifest. A good one needs the release key, which a test does not hold (the
# real-key arm is in the plan), so these are the arms that refuse or pass without one.
PM="kosmos-9.9.8-arm64.manifest.json"
prod_at() {   # <site> <prod manifest body, or "" for a pointer naming a manifest that is not there>
  printf '{"version":"9.9.8","manifest":"%s"}\n' "$PM" > "$1/dist/latest.json"
  [ -z "$2" ] || printf '%s\n' "$2" > "$1/dist/$PM"
}
CHECKS='{"files":[{"path":"app/engine/manifest-verify.js","sha256":"x"}]}'
Ss1="$(make_site)"; bash "$PUBLISH" "$Ss1" >/dev/null 2>&1; printf 'AAAA\n' > "$Ss1/dist/$MAN.sig"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Ss1" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "does not verify under a pinned key" && pass "promote: a .sig that does not verify refuses (#6468)" || bad "promote bad-sig (rc=$rc, out=$out)"
Ss2="$(make_site)"; bash "$PUBLISH" "$Ss2" >/dev/null 2>&1; prod_at "$Ss2" "$CHECKS"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Ss2" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "checks signatures - refusing" && grep -q '"9.9.8"' "$Ss2/dist/latest.json" && pass "promote: no .sig over a prod that checks signatures refuses, prod untouched (#6468)" || bad "promote nosig-checking (rc=$rc, out=$out)"
Ss3="$(make_site)"; bash "$PUBLISH" "$Ss3" >/dev/null 2>&1; prod_at "$Ss3" ""
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Ss3" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "cannot be read to tell" && pass "promote: no .sig and prod's manifest missing refuses (cannot tell) (#6468)" || bad "promote nosig-prod-missing (rc=$rc, out=$out)"
Ss4="$(make_site)"; bash "$PUBLISH" "$Ss4" >/dev/null 2>&1; prod_at "$Ss4" '{'
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Ss4" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "cannot be read to tell" && pass "promote: no .sig and prod's manifest unparseable refuses (#6468)" || bad "promote nosig-prod-unparseable (rc=$rc, out=$out)"
Ss5="$(make_site)"; bash "$PUBLISH" "$Ss5" >/dev/null 2>&1; prod_at "$Ss5" '{"files":[]}'
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Ss5" 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -q "\"$V\"" "$Ss5/dist/latest.json" && pass "promote: CONTROL: no .sig over a prod that does not check signatures still promotes (#6468)" || bad "promote nosig-not-checking (rc=$rc, out=$out)"

# [port] is forwarded to the gate (its arg1), so an operator gives the fresh board's port
# rather than being pushed toward --force by a wrong-port HOLD.
Spt="$(make_site)"; bash "$PUBLISH" "$Spt" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Spt" 17999 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "gate-arg1:17999" && has "$out" "(port 17999)" && [ -f "$Spt/dist/latest.json" ] && pass "promote: forwards [port] to the experience gate" || bad "promote port forward (rc=$rc, out=$out)"

# a non-numeric [port] is refused before anything runs
out="$(bash "$PROMOTE" "$Spt" notaport 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "expected a numeric" && pass "promote: refuses a non-numeric [port]" || bad "promote non-numeric port (rc=$rc, out=$out)"

# defense in depth: a staging pointer whose artifact/manifest is a path (not a bare filename)
# is refused before it is used as a filesystem path.
Spy="$(make_site)"; bash "$PUBLISH" "$Spy" >/dev/null 2>&1
node -e 'const f=process.argv[1],fs=require("node:fs");const j=JSON.parse(fs.readFileSync(f,"utf8"));j.artifact="../evil.tar.gz";fs.writeFileSync(f,JSON.stringify(j)+"\n")' "$Spy/dist/latest-staging.json"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Spy" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "not a bare filename" && [ ! -f "$Spy/dist/latest.json" ] && pass "promote: refuses a path-bearing artifact name in the pointer (basename guard)" || bad "promote pathy-artifact (rc=$rc, out=$out)"

# the shared pointer writer refuses a missing field rather than emitting a malformed pointer
out="$(KM_LJ_VERSION="" KM_LJ_SHA=x KM_LJ_ARTIFACT=a KM_LJ_MANIFEST=m node "$HERE/lib/write-latest-pointer.js" "$T/should-not-exist.json" 2>&1)"; rc=$?
[ "$rc" != 0 ] && [ ! -f "$T/should-not-exist.json" ] && has "$out" "missing field" && pass "write-latest-pointer: refuses an empty field" || bad "write-latest-pointer empty field (rc=$rc, out=$out)"

# ---- the tunnel handshake gate, #4270 ----
# It is handed the STAGED tarball (the bytes being promoted), and its arms follow the same contract.
St0="$(make_site)"; bash "$PUBLISH" "$St0" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=0 bash "$PROMOTE" "$St0" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "tunnel-gate-args:--tarball $St0/dist/$(jget "$St0/dist/latest-staging.json" artifact)" && has "$out" "tunnel handshake gate PASSED" && [ -f "$St0/dist/latest.json" ] && pass "promote: tunnel gate is handed the staged tarball, 0 -> promote" || bad "promote tunnel-gate-0 (rc=$rc, out=$out)"
St1="$(make_site)"; bash "$PUBLISH" "$St1" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=1 bash "$PROMOTE" "$St1" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "tunnel handshake gate FAILED" && [ ! -f "$St1/dist/latest.json" ] && pass "promote: tunnel gate 1 (remote access broken) -> refuse, no promote" || bad "promote tunnel-gate-1 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=1 bash "$PROMOTE" "$St1" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "tunnel handshake gate FAILED (exit 1)" && ! has "$out" "--force needs --hand-check" && [ ! -f "$St1/dist/latest.json" ] && pass "promote: tunnel gate 1 is NOT forceable" || bad "promote tunnel-gate-1-force (rc=$rc, out=$out)"
St2="$(make_site)"; bash "$PUBLISH" "$St2" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=2 bash "$PROMOTE" "$St2" 2>&1)"; rc=$?
[ "$rc" = 2 ] && [ ! -f "$St2/dist/latest.json" ] && pass "promote: tunnel gate 2 (cannot-tell) -> HOLD, no promote" || bad "promote tunnel-gate-2 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=2 bash "$PROMOTE" "$St2" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$St2/dist/latest.json" ] && has "$out" "the hand check named for this --force: $HC8960" && pass "promote: tunnel gate 2 + --force -> promote on hand check" || bad "promote tunnel-gate-2-force (rc=$rc, out=$out)"
# The CONTROL: the build prod serves now. St0 had no prod pointer, so no control and a NOTE.
St0out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=0 bash "$PROMOTE" "$(St=$(make_site); bash "$PUBLISH" "$St" >/dev/null 2>&1; echo "$St")" 2>&1)"
has "$St0out" "no served artifact on disk" && ! has "$St0out" "--control-tarball" && pass "promote: no served artifact -> the tunnel gate gets no control, and says so" || bad "promote tunnel no-control (out=$St0out)"
St3="$(make_site)"; bash "$PUBLISH" "$St3" >/dev/null 2>&1
echo served-bytes > "$St3/dist/kosmos-served-arm64.tar.gz"; printf '{"artifact":"kosmos-served-arm64.tar.gz"}\n' > "$St3/dist/latest.json"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=0 bash "$PROMOTE" "$St3" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "--control-tarball $St3/dist/kosmos-served-arm64.tar.gz" && pass "promote: the served build's tarball is the tunnel gate's control" || bad "promote tunnel control (rc=$rc, out=$out)"
St4="$(make_site)"; bash "$PUBLISH" "$St4" >/dev/null 2>&1
echo served-bytes > "$St4/kosmos-outside.tar.gz"; printf '{"artifact":"../kosmos-outside.tar.gz"}\n' > "$St4/dist/latest.json"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 TUNNEL_RC_WANT=0 bash "$PROMOTE" "$St4" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "is not a bare filename; not using it" && ! has "$out" "--control-tarball" && pass "promote: a path-like served artifact is not used as the control" || bad "promote tunnel pathy control (rc=$rc, out=$out)"

# ---- the SECOND (agent-spawn) gate, #2036/#2129 ----
# experience gate PASSES but the agent gate says WEDGED (1) -> refuse, latest.json NOT written.
Sa1="$(make_site)"; bash "$PUBLISH" "$Sa1" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=1 bash "$PROMOTE" "$Sa1" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "agent-spawn gate FAILED" && [ ! -f "$Sa1/dist/latest.json" ] && pass "promote: experience-ok but agent gate 1 (#2129) -> refuse, no promote" || bad "promote agent-gate-1 (rc=$rc, out=$out)"

# --force does NOT override a provably-broken agent gate (1), same as the experience gate.
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=1 bash "$PROMOTE" "$Sa1" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "agent-spawn gate FAILED (exit 1)" && ! has "$out" "--force needs --hand-check" && [ ! -f "$Sa1/dist/latest.json" ] && pass "promote: agent gate 1 is NOT forceable" || bad "promote agent-gate-1-force (rc=$rc, out=$out)"

# agent gate cannot-tell (2) -> HOLD (exit 2), no promote; --force promotes on a hand check.
Sa2="$(make_site)"; bash "$PUBLISH" "$Sa2" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=2 bash "$PROMOTE" "$Sa2" 2>&1)"; rc=$?
[ "$rc" = 2 ] && [ ! -f "$Sa2/dist/latest.json" ] && pass "promote: agent gate 2 (cannot-tell) -> HOLD, no promote" || bad "promote agent-gate-2 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=2 bash "$PROMOTE" "$Sa2" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$Sa2/dist/latest.json" ] && has "$out" "the hand check named for this --force: $HC8960" && pass "promote: agent gate 2 + --force -> promote on hand check" || bad "promote agent-gate-2-force (rc=$rc, out=$out)"

# BOTH gates pass -> promote (the ordinary path, asserted explicitly with the agent gate present).
Sa0="$(make_site)"; bash "$PUBLISH" "$Sa0" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=0 bash "$PROMOTE" "$Sa0" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "agent-spawn gate PASSED" && [ -f "$Sa0/dist/latest.json" ] && pass "promote: both gates pass -> promote" || bad "promote both-gates (rc=$rc, out=$out)"

# kosmos#6906: the DEFAULT agent gate runs in the machine's queue (no KOSMOS_PROMOTE_AGENT_GATE_CMD). The verdict is the
# queue's "END rc=<n>" line; a queue that never ran the gate (it exits 2/3/4/75 for its own reasons) is cannot-tell, never
# PARTIAL (3) and never a refusal. A stub queue stands in: it prints the END line with QRC, or fails without running.
QRAN="$T/stub-queue-ran.sh"; printf '#!/usr/bin/env bash\necho "QUEUED-HEAVY 12:00:00 END rc=${QRC:-0}: $1"\nexit "${QRC:-0}"\n' > "$QRAN"
QFAIL="$T/stub-queue-fail.sh"; printf '#!/usr/bin/env bash\necho "QUEUED-HEAVY: cannot load its lib" >&2\nexit 3\n' > "$QFAIL"
Sq0="$(make_site)"; bash "$PUBLISH" "$Sq0" >/dev/null 2>&1
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QRAN" QRC=0 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq0" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "agent-spawn gate PASSED" && has "$out" "in the machine's queue" && [ -f "$Sq0/dist/latest.json" ] && pass "promote: queued gate END rc=0 -> promote" || bad "promote queued-gate-0 (rc=$rc, out=$out)"
# kosmos#11050: a gate pass with Claude's first message not tested is said so, not "Claude and OpenAI answered".
QIMP="$T/stub-queue-imports.sh"; printf '#!/usr/bin/env bash\necho "PASS (Claude first message NOT tested): the OpenAI agent answered"\necho "QUEUED-HEAVY 12:00:00 END rc=0: $1"\nexit 0\n' > "$QIMP"
Sq1="$(make_site)"; bash "$PUBLISH" "$Sq1" >/dev/null 2>&1
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QIMP" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq1" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "PASSED with Claude's first message NOT tested" && ! has "$out" "a fresh Claude and OpenAI agent came online" && pass "promote: #11050 a gate pass with Claude untested is said so" || bad "promote #11050 untested (rc=$rc, out=$out)"
[ -f "$Sq1/dist/latest.json" ] && pass "promote: #11050 ... and it still promotes" || bad "promote #11050 untested did not promote"
# kosmos#11050 review 3: the sentence promote-channel looks for is the one the real gate prints, and promote-channel looks for it.
_g11050="$(dirname "$PROMOTE")/staging-agent-online-check.sh"
_w11050="PASS (Claude first message NOT tested)"
[ -s "$_g11050" ] && grep -qF "say \"$_w11050" "$_g11050" && grep -qF "grep -q \"$_w11050\"" "$PROMOTE" && pass "promote: #11050 the gate prints the sentence promote-channel looks for" || bad "promote #11050 sentence pin (gate=$_g11050)"
Sq3="$(make_site)"; bash "$PUBLISH" "$Sq3" >/dev/null 2>&1
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QFAIL" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" 2>&1)"; rc=$?
[ "$rc" = 2 ] && has "$out" "never got a turn" && ! has "$out" "PARTIAL" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: queue exits 3 without running the gate -> cannot-tell HOLD (2), not PARTIAL" || bad "promote queued-gate-qfail (rc=$rc, out=$out)"
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QRAN" QRC=75 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" 2>&1)"; rc=$?
[ "$rc" = 2 ] && has "$out" "did not finish with a verdict" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: queue stopped the gate (END rc=75) -> cannot-tell HOLD (2)" || bad "promote queued-gate-75 (rc=$rc, out=$out)"
# Inside a turn that already holds the machine, the queue exec's the gate and prints no END line: its exit IS the gate's.
QINH="$T/stub-queue-inherited.sh"; printf '#!/usr/bin/env bash\necho "QUEUED-HEAVY 12:00:00 $1 runs now, inside the turn that already holds the box (it claims and releases nothing)"\nexit "${QRC:-0}"\n' > "$QINH"
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QINH" QRC=1 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "agent-spawn gate FAILED (exit 1)" && ! has "$out" "--force needs --hand-check" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: gate run inside an inherited turn exits 1 -> refuse even with --force" || bad "promote queued-inherited-1 (rc=$rc, out=$out)"
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QRAN" QRC=143 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" 2>&1)"; rc=$?
[ "$rc" = 2 ] && has "$out" "did not finish with a verdict" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: queued gate killed (END rc=143) -> cannot-tell HOLD (2), not a refusal" || bad "promote queued-gate-143 (rc=$rc, out=$out)"
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QRAN" QRC=1 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "agent-spawn gate FAILED (exit 1)" && ! has "$out" "--force needs --hand-check" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: queued gate END rc=1 -> refuse even with --force" || bad "promote queued-gate-1 (rc=$rc, out=$out)"
# kosmos#6922: a gate that ran in the queue and answered PARTIAL (END rc=3) is PARTIAL, as unqueued: held, forceable.
out="$(env -u KOSMOS_PROMOTE_AGENT_GATE_CMD KOSMOS_PROMOTE_AGENT_QUEUE="$QRAN" QRC=3 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sq3" 2>&1)"; rc=$?
[ "$rc" = 3 ] && has "$out" "PARTIAL" && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: queued gate END rc=3 -> PARTIAL HOLD (3), no promote" || bad "promote queued-gate-3 (rc=$rc, out=$out)"
# kosmos#6922: a promote stopped while the gate waits in the queue leaves no promote-agentgate.* log in TMPDIR.
QWAIT="$T/stub-queue-wait.sh"; printf '#!/usr/bin/env bash
echo $$ > "$QPID"
exec sleep 30   # sleep-control-ok: a stand-in queue that waits until the test kills it; exec, so the kill leaves no orphan
' > "$QWAIT"
QT="$T/qtmp"; mkdir -p "$QT"; QPID="$T/qwait.pid"; rm -f "$QPID"
env -u KOSMOS_PROMOTE_AGENT_GATE_CMD TMPDIR="$QT" QPID="$QPID" KOSMOS_PROMOTE_AGENT_QUEUE="$QWAIT" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 \
  bash "$PROMOTE" "$Sq3" >/dev/null 2>&1 &
ppid_=$!; n=0
while [ ! -s "$QPID" ] && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n+1)); done
mid="$(ls "$QT" 2>/dev/null | grep -c '^promote-agentgate\.')"   # the control: the log exists while the gate waits
kill -TERM "$ppid_" 2>/dev/null; kill -TERM "$(cat "$QPID" 2>/dev/null)" 2>/dev/null; wait "$ppid_" 2>/dev/null
left="$(ls "$QT" 2>/dev/null | grep -c '^promote-agentgate\.')"
[ "$mid" = 1 ] && [ "$left" = 0 ] && [ ! -f "$Sq3/dist/latest.json" ] && pass "promote: stopped while the gate waits in the queue -> its queue log is removed" || bad "promote queue-log leak (during=$mid after=$left)"

# agent gate PARTIAL (exit 3: Claude online, OpenAI/Codex arm failed) -> HOLD (3), no promote;
# --force promotes the Claude fix + gating (the codex issue is chased separately). Must NOT be
# treated as a hard non-forceable refuse (that is the auto-hold Splinter's ruling forbids).
Sa3="$(make_site)"; bash "$PUBLISH" "$Sa3" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=3 bash "$PROMOTE" "$Sa3" 2>&1)"; rc=$?
[ "$rc" = 3 ] && has "$out" "PARTIAL" && [ ! -f "$Sa3/dist/latest.json" ] && pass "promote: agent gate 3 (Claude ok, OpenAI failed) -> HOLD/surface, no promote" || bad "promote agent-gate-3 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=3 bash "$PROMOTE" "$Sa3" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$Sa3/dist/latest.json" ] && has "$out" "the hand check named for this --force: $HC8960" && pass "promote: agent gate 3 + --force -> promote (Claude fix ships, codex chased separately)" || bad "promote agent-gate-3-force (rc=$rc, out=$out)"

# the [port] is forwarded to the SECOND (agent) gate too, not only the experience gate.
Sap="$(make_site)"; bash "$PUBLISH" "$Sap" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 AGENT_RC_WANT=0 bash "$PROMOTE" "$Sap" 17777 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "agent-gate-arg1:17777" && pass "promote: forwards [port] to the agent gate too" || bad "promote agent-gate port-forward (rc=$rc, out=$out)"

# ---- the THIRD (first Kosmos+ sign-in) gate, #2036 after #3827 ----
# fail (1) -> refuse, never forceable.
Sp1="$(make_site)"; bash "$PUBLISH" "$Sp1" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=1 bash "$PROMOTE" "$Sp1" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "first Kosmos+ sign-in gate FAILED" && [ ! -f "$Sp1/dist/latest.json" ] && pass "promote: plus gate 1 -> refuse, no promote" || bad "promote plus-gate-1 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=1 bash "$PROMOTE" "$Sp1" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "first Kosmos+ sign-in gate FAILED (exit 1)" && ! has "$out" "--force needs --hand-check" && [ ! -f "$Sp1/dist/latest.json" ] && pass "promote: plus gate 1 is NOT forceable" || bad "promote plus-gate-1-force (rc=$rc, out=$out)"
# no record (2) -> WARN and promote, WITHOUT --force (#3940, Josh 2026-09-26), and one line in the log.
Sp2="$(make_site)"; bash "$PUBLISH" "$Sp2" >/dev/null 2>&1
rm -rf "$KOSMOS_PLUS_VERIFY_DIR"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=2 bash "$PROMOTE" "$Sp2" 2>&1)"; rc=$?
PLUS_LOG_T="$KOSMOS_PLUS_VERIFY_DIR/promote-plus-unverified.log"
SHA_T="$(sed -n 's/.*"sha256": *"\([^"]*\)".*/\1/p' "$Sp2/dist/latest-staging.json" | head -1)"
[ "$rc" = 0 ] && has "$out" "WARNING first Kosmos+ sign-in gate could not confirm" && ! has "$out" "HOLDING" \
  && [ -f "$Sp2/dist/latest.json" ] && [ "$(grep -c 'version=9.9.9' "$PLUS_LOG_T" 2>/dev/null)" = 1 ] \
  && [ -n "$SHA_T" ] && grep -q "sha256=$SHA_T" "$PLUS_LOG_T" \
  && grep -q 'first Kosmos+ sign-in NOT verified' "$PLUS_LOG_T" && grep -q 'reason=plus-gate-version:9.9.9' "$PLUS_LOG_T" \
  && pass "promote: plus gate 2 (no record) -> WARN, promote, one log line" || bad "promote plus-gate-2 (rc=$rc, log=$(cat "$PLUS_LOG_T" 2>/dev/null), out=$out)"
# --force changes nothing for a missing record: still a warning, a promote, and one MORE log line.
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=2 bash "$PROMOTE" "$Sp2" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$Sp2/dist/latest.json" ] && [ "$(grep -c 'version=9.9.9' "$PLUS_LOG_T")" = 2 ] \
  && [ "$(tail -1 "$PLUS_LOG_T" | grep -c "hand_check=$HC8960\$")" = 1 ] && [ "$(head -1 "$PLUS_LOG_T" | grep -c 'hand_check=none$')" = 1 ] \
  && pass "promote: plus gate 2 + --force -> promote, logged again (#8960: the forced line names the hand check, the unforced one none)" || bad "promote plus-gate-2-force (rc=$rc, out=$out)"
# A log that cannot be written never stops the promote; the output says so instead.
Sp2b="$(make_site)"; bash "$PUBLISH" "$Sp2b" >/dev/null 2>&1
out="$(KOSMOS_PLUS_VERIFY_DIR="$T/not-a-dir-file" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=2 bash -c ': > "$KOSMOS_PLUS_VERIFY_DIR"; exec bash "$0" "$1"' "$PROMOTE" "$Sp2b" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$Sp2b/dist/latest.json" ] && has "$out" "could not append" \
  && pass "promote: plus gate 2 with an unwritable log -> still promotes, says so" || bad "promote plus-gate-2-nolog (rc=$rc, out=$out)"
# The directory exists but cannot be written (the append itself fails, not the mkdir).
# Skipped as root, where chmod 500 does not stop a write (the case would fail with no product change).
if [ "$(id -u)" = 0 ]; then echo "SKIP  promote: read-only log directory (running as root)"; else
Sp2c="$(make_site)"; bash "$PUBLISH" "$Sp2c" >/dev/null 2>&1
ROD="$T/plus-verify-readonly"; mkdir -p "$ROD" && chmod 500 "$ROD"
out="$(KOSMOS_PLUS_VERIFY_DIR="$ROD" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=2 bash "$PROMOTE" "$Sp2c" 2>&1)"; rc=$?
chmod 700 "$ROD"
[ "$rc" = 0 ] && [ -f "$Sp2c/dist/latest.json" ] && has "$out" "could not append" && [ ! -s "$ROD/promote-plus-unverified.log" ] \
  && pass "promote: plus gate 2 with a read-only log directory -> still promotes, says so" || bad "promote plus-gate-2-readonly (rc=$rc, out=$out)"
fi
# The logged reason comes from the gate's STDOUT: a stderr line printed after the verdict is not it.
Sp2d="$(make_site)"; bash "$PUBLISH" "$Sp2d" >/dev/null 2>&1
NOISY="$T/noisy-plus-gate.sh"; printf '#!/usr/bin/env bash\necho "plus-signin-verified: no record for this sha"\necho "node: a stray warning" >&2\nexit 2\n' > "$NOISY"
LOGD_N="$T/plus-verify-noisy"; rm -rf "$LOGD_N"
out="$(KOSMOS_PLUS_VERIFY_DIR="$LOGD_N" KOSMOS_PROMOTE_PLUS_GATE_CMD="bash $NOISY" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sp2d" 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -q 'reason=plus-signin-verified: no record for this sha' "$LOGD_N/promote-plus-unverified.log" \
  && ! grep -q 'stray warning' "$LOGD_N/promote-plus-unverified.log" && has "$out" "a stray warning" \
  && pass "promote: the logged reason is the gate's stdout verdict; its stderr still shows but is not logged" || bad "promote plus-gate-2-stderr (rc=$rc, log=$(cat "$LOGD_N/promote-plus-unverified.log" 2>/dev/null), out=$out)"
# pass (0) -> promote, and the gate was handed the SNAPSHOT (a copy of the staging pointer).
Sp0="$(make_site)"; bash "$PUBLISH" "$Sp0" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=0 bash "$PROMOTE" "$Sp0" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "first Kosmos+ sign-in gate PASSED" && has "$out" "plus-gate-version:9.9.9" && [ -f "$Sp0/dist/latest.json" ] && pass "promote: plus gate passes on the snapshot -> promote" || bad "promote plus-gate-0 (rc=$rc, out=$out)"

# ---- the board-renders gate, #9929 ----
# fail (1) -> refuse, never forceable.
Sb1="$(make_site)"; bash "$PUBLISH" "$Sb1" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=1 bash "$PROMOTE" "$Sb1" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "board-renders gate FAILED" && [ ! -f "$Sb1/dist/latest.json" ] && pass "promote: render gate 1 -> refuse, no promote" || bad "promote render-gate-1 (rc=$rc, out=$out)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=1 bash "$PROMOTE" "$Sb1" --force --hand-check "$HC8960" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "board-renders gate FAILED (exit 1)" && [ ! -f "$Sb1/dist/latest.json" ] && pass "promote: render gate 1 is NOT forceable" || bad "promote render-gate-1-force (rc=$rc, out=$out)"
# no record (2) -> WARN and promote, and one line in promote-render-unverified.log naming the build and the reason.
Sb2="$(make_site)"; bash "$PUBLISH" "$Sb2" >/dev/null 2>&1
LOGD_B="$T/render-verify-log"; rm -rf "$LOGD_B"
out="$(KOSMOS_PLUS_VERIFY_DIR="$LOGD_B" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=2 bash "$PROMOTE" "$Sb2" 2>&1)"; rc=$?
RLOG="$LOGD_B/promote-render-unverified.log"
SHA_B="$(sed -n 's/.*"sha256": *"\([^"]*\)".*/\1/p' "$Sb2/dist/latest-staging.json")"
[ "$rc" = 0 ] && has "$out" "WARNING board-renders gate could not confirm" && [ -f "$Sb2/dist/latest.json" ] \
  && [ "$(grep -c 'version=9.9.9' "$RLOG" 2>/dev/null)" = 1 ] && [ -n "$SHA_B" ] && grep -q "sha256=$SHA_B" "$RLOG" \
  && grep -q 'reason=render-gate-version:9.9.9' "$RLOG" && has "$out" "NOTE no real browser was shown to run 9.9.9" \
  && [ ! -f "$LOGD_B/promote-plus-unverified.log" ] \
  && pass "promote: render gate 2 (no record) -> WARN, promote, one log line of its own" || bad "promote render-gate-2 (rc=$rc, log=$(cat "$RLOG" 2>/dev/null), out=$out)"
# #9929 (12-05): no record -> the promote runs board-render-auto on the SNAPSHOT once, then asks the gate again.
Sba="$(make_site)"; bash "$PUBLISH" "$Sba" >/dev/null 2>&1
ALOG="$T/render-auto.log"; MARK="$T/render-mark"; rm -f "$ALOG" "$MARK"
out="$(RENDER_AUTO_LOG="$ALOG" RENDER_MARK="$MARK" RENDER_AUTO_RECORDS=1 RENDER_AUTO_RC_WANT=0 KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=2 bash "$PROMOTE" "$Sba" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ "$(wc -l < "$ALOG" 2>/dev/null | tr -d ' ')" = 1 ] && grep -q "promote-channel-staging.* --tarball $Sba/dist/" "$ALOG" \
  && has "$out" "running it now" && has "$out" "board-renders gate PASSED" && ! has "$out" "WARNING board-renders gate could not confirm" \
  && [ -f "$Sba/dist/latest.json" ] && pass "promote: no record -> runs board-render-auto once on the snapshot, then the gate passes" \
  || bad "promote render-auto runs (rc=$rc, log=$(cat "$ALOG" 2>/dev/null), out=$out)"
# The run records nothing (exit 2): the gate still says 2, so the promote warns as before, and the run happened once.
Sbb="$(make_site)"; bash "$PUBLISH" "$Sbb" >/dev/null 2>&1; rm -f "$ALOG" "$MARK"
out="$(RENDER_AUTO_LOG="$ALOG" RENDER_MARK="$MARK" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=2 bash "$PROMOTE" "$Sbb" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ "$(wc -l < "$ALOG" 2>/dev/null | tr -d ' ')" = 1 ] && has "$out" "board-render-auto exit 2" && has "$out" "WARNING board-renders gate could not confirm" \
  && pass "promote: a run that records nothing leaves the warning" || bad "promote render-auto nothing (rc=$rc, out=$out)"
# The run's record says FAIL: the gate refuses, never forceable.
Sbc="$(make_site)"; bash "$PUBLISH" "$Sbc" >/dev/null 2>&1; rm -f "$ALOG"
FAILSTUB="$T/stub-render-gate-after.sh"; printf '#!/usr/bin/env bash\n[ -f "%s" ] && exit 1\nexit 2\n' "$ALOG" > "$FAILSTUB"
out="$(RENDER_AUTO_LOG="$ALOG" KOSMOS_PROMOTE_RENDER_GATE_CMD="bash $FAILSTUB" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$PROMOTE" "$Sbc" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ -f "$ALOG" ] && has "$out" "board-renders gate FAILED" && [ ! -f "$Sbc/dist/latest.json" ] && pass "promote: the run's FAIL record refuses" || bad "promote render-auto fail (rc=$rc, out=$out)"
# An interrupt during the run stops the promote (board-render-auto exits 2 on INT, which must not read as "nothing").
# bash cannot trap a signal ignored at start: if this arm ever fails with rc=0, check the runner did not start the
# suite with SIGINT ignored (a background perl wrapper passes that on).
Sbi="$(make_site)"; bash "$PUBLISH" "$Sbi" >/dev/null 2>&1; rm -f "$ALOG"
INTSTUB="$T/stub-render-auto-int.sh"; printf '#!/usr/bin/env bash\nkill -INT "$PPID"\nsleep 1\nexit 2\n' > "$INTSTUB"
out="$(KOSMOS_PROMOTE_RENDER_AUTO_CMD="bash $INTSTUB" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=2 bash "$PROMOTE" "$Sbi" 2>&1)"; rc=$?
[ "$rc" = 130 ] && has "$out" "interrupted during board-render-auto" && [ ! -f "$Sbi/dist/latest.json" ] && pass "promote: an interrupt during the run stops the promote" || bad "promote render-auto INT (rc=$rc, out=$out)"
# A gate FAIL on the first ask starts no run.
Sbf="$(make_site)"; bash "$PUBLISH" "$Sbf" >/dev/null 2>&1; rm -f "$ALOG"
out="$(RENDER_AUTO_LOG="$ALOG" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=1 bash "$PROMOTE" "$Sbf" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ ! -f "$ALOG" ] && pass "promote: a FAIL record starts no run" || bad "promote render-auto after fail (rc=$rc)"
# KOSMOS_PROMOTE_RENDER_AUTO=0 skips the run; a record already there (gate 0) never starts one.
Sbd="$(make_site)"; bash "$PUBLISH" "$Sbd" >/dev/null 2>&1; rm -f "$ALOG"
out="$(KOSMOS_PROMOTE_RENDER_AUTO=0 RENDER_AUTO_LOG="$ALOG" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=2 bash "$PROMOTE" "$Sbd" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ ! -f "$ALOG" ] && has "$out" "WARNING board-renders gate could not confirm" && pass "promote: KOSMOS_PROMOTE_RENDER_AUTO=0 skips the run" || bad "promote render-auto off (rc=$rc, out=$out)"
Sbe="$(make_site)"; bash "$PUBLISH" "$Sbe" >/dev/null 2>&1; rm -f "$ALOG"
out="$(RENDER_AUTO_LOG="$ALOG" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=0 bash "$PROMOTE" "$Sbe" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ ! -f "$ALOG" ] && pass "promote: an existing record starts no run" || bad "promote render-auto with record (rc=$rc, out=$out)"
# an unexpected code -> refuse.
Sb9="$(make_site)"; bash "$PUBLISH" "$Sb9" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=127 bash "$PROMOTE" "$Sb9" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "board-renders gate returned an unexpected code (127)" && [ ! -f "$Sb9/dist/latest.json" ] && pass "promote: render gate unexpected code -> refuse" || bad "promote render-gate-127 (rc=$rc, out=$out)"
# pass (0) -> promote, and the gate was handed the SNAPSHOT.
Sb0="$(make_site)"; bash "$PUBLISH" "$Sb0" >/dev/null 2>&1
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 RENDER_RC_WANT=0 bash "$PROMOTE" "$Sb0" 2>&1)"; rc=$?
[ "$rc" = 0 ] && has "$out" "board-renders gate PASSED" && has "$out" "render-gate-version:9.9.9" && [ -f "$Sb0/dist/latest.json" ] && pass "promote: render gate passes on the snapshot -> promote" || bad "promote render-gate-0 (rc=$rc, out=$out)"

# THE RACE: the staging pointer changes while a gate runs (a new staging publish lands mid-promote).
# promote-channel.sh reads every field from ONE snapshot and refuses when the live pointer no longer
# matches it, so what reaches prod is only ever what the gates checked. The stub gate rewrites
# latest-staging.json and then passes.
Sr="$(make_site)"; bash "$PUBLISH" "$Sr" >/dev/null 2>&1
SWAP_GATE="$T/swap-gate.sh"
cat > "$SWAP_GATE" <<'SWAP'
#!/usr/bin/env bash
printf '{"version":"9.9.9","sha256":"deadbeef","artifact":"kosmos-9.9.9-arm64.tar.gz","manifest":"kosmos-9.9.9-arm64.manifest.json","swapped":"mid-gate"}\n' > "$SWAP_POINTER"
exit 0
SWAP
out="$(SWAP_POINTER="$Sr/dist/latest-staging.json" KOSMOS_PROMOTE_GATE_CMD="bash $SWAP_GATE" bash "$PROMOTE" "$Sr" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "changed while the promote ran" && [ ! -f "$Sr/dist/latest.json" ] \
  && pass "promote: a staging pointer swapped mid-gate is refused, and latest.json is never written" || bad "promote mid-gate swap (rc=$rc, out=$out)"
# #3940: the same refused promote with NO Kosmos+ record must leave no "promoted" log line, because
# the line is written only once the promote has actually happened.
Sr2="$(make_site)"; bash "$PUBLISH" "$Sr2" >/dev/null 2>&1
LOGD_R="$T/plus-verify-race"; rm -rf "$LOGD_R"
out="$(KOSMOS_PLUS_VERIFY_DIR="$LOGD_R" PLUS_RC_WANT=2 SWAP_POINTER="$Sr2/dist/latest-staging.json" KOSMOS_PROMOTE_GATE_CMD="bash $SWAP_GATE" bash "$PROMOTE" "$Sr2" 2>&1)"; rc=$?
# The gate really returned 2 (the warning), and the refusal is the staging-changed check AFTER it,
# so this proves the ordering, not just that some earlier check refused.
[ "$rc" = 1 ] && [ ! -f "$Sr2/dist/latest.json" ] && [ ! -s "$LOGD_R/promote-plus-unverified.log" ] \
  && has "$out" "WARNING first Kosmos+ sign-in gate could not confirm" && has "$out" "changed while the promote ran" \
  && pass "promote: a promote refused AFTER a missing Kosmos+ record logs nothing" || bad "promote refused-after-plus-2 logged (rc=$rc, log=$(cat "$LOGD_R/promote-plus-unverified.log" 2>/dev/null), out=$out)"
# ...but a promote that fails AFTER the prod pointer moved (here the alias .sha256 cannot be
# written) has changed prod, so it IS logged.
Sp3="$(make_site)"; bash "$PUBLISH" "$Sp3" >/dev/null 2>&1
mkdir -p "$Sp3/dist/kosmos-arm64.tar.gz.sha256"
LOGD_P="$T/plus-verify-partial"; rm -rf "$LOGD_P"
out="$(KOSMOS_PLUS_VERIFY_DIR="$LOGD_P" KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 PLUS_RC_WANT=2 bash "$PROMOTE" "$Sp3" 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ -f "$Sp3/dist/latest.json" ] && [ "$(grep -c 'version=9.9.9' "$LOGD_P/promote-plus-unverified.log" 2>/dev/null)" = 1 ] \
  && grep -q "host=" "$LOGD_P/promote-plus-unverified.log" && grep -q "force=0" "$LOGD_P/promote-plus-unverified.log" \
  && pass "promote: a promote that fails after the pointer moved is still logged (prod changed)" || bad "promote partial-not-logged (rc=$rc, log=$(cat "$LOGD_P/promote-plus-unverified.log" 2>/dev/null), out=$out)"


# ---- #6609 phase 2c: with a recovery key pinned, promote checks the served release key list ----
# A scratch copy of tools/ and engine/manifest-verify.js with throwaway keys rewritten in (RECOVERY_KEYS set,
# the signing key pinned), a site that is a git repo with a bare origin (promote reads the list from
# origin/main after a fetch), and a manifest signed by the cut key. A list naming that key lets the promote
# through; a list that dropped it refuses, with prod untouched.
RK="$T/rk-tree"; mkdir -p "$RK/engine"; cp -R "$HERE" "$RK/tools"
node -e '
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const [repo, rk] = process.argv.slice(1);
  const pair = () => { const k = crypto.generateKeyPairSync("ed25519"); return { priv: k.privateKey.export({ type: "pkcs8", format: "pem" }), pub: k.publicKey.export({ type: "spki", format: "der" }).toString("base64") }; };
  const cut = pair(), other = pair(), rec = pair();
  let v = fs.readFileSync(path.join(repo, "engine", "manifest-verify.js"), "utf8");
  const a = v.replace(/const KEYS = \[[\s\S]*?\];/, "const KEYS = " + JSON.stringify([cut.pub, other.pub]) + ";")
    .replace("const RECOVERY_KEYS = Object.freeze([]);", "const RECOVERY_KEYS = Object.freeze([" + JSON.stringify(rec.pub) + "]);");
  if (a === v || !a.includes(rec.pub)) { console.error("the KEYS or RECOVERY_KEYS line moved"); process.exit(1); }
  fs.writeFileSync(path.join(rk, "engine", "manifest-verify.js"), a);
  for (const [n, k] of Object.entries({ cut, other, rec })) { fs.writeFileSync(path.join(rk, n + ".pem"), k.priv); fs.writeFileSync(path.join(rk, n + ".pub"), k.pub); }
' "$HERE/.." "$RK" || bad "rk: could not build the scratch tree"
rk_sign() { node -e 'const fs=require("fs"),c=require("crypto");fs.writeFileSync(process.argv[2],c.sign(null,fs.readFileSync(process.argv[1]),c.createPrivateKey(fs.readFileSync(process.argv[3]))).toString("base64")+"\n")' "$1" "$2" "$3"; }
rk_site() {   # $1: the key the served list names (cut or other)
  local s; s="$(make_site)"; bash "$PUBLISH" "$s" >/dev/null 2>&1
  rk_sign "$s/dist/$MAN" "$s/dist/$MAN.sig" "$RK/cut.pem"
  printf '{"type":"kosmos-release-keys","seq":1,"release_keys":["%s"]}\n' "$(cat "$RK/$1.pub")" > "$s/dist/release-keys.json"
  rk_sign "$s/dist/release-keys.json" "$s/dist/release-keys.json.sig" "$RK/rec.pem"
  git init -q -b main "$s" && git -C "$s" add -A && git -C "$s" -c user.email=t@t -c user.name=t commit -qm site
  git init -q --bare "$s.origin" && git -C "$s" remote add origin "$s.origin" && git -C "$s" push -q origin main 2>/dev/null
  printf '%s' "$s"
}
Sk="$(rk_site cut)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$RK/tools/promote-channel.sh" "$Sk" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$Sk/dist/latest.json" ] && pass "#6609: on, a manifest signed by a key the served list names is promoted" || bad "#6609 on/named (rc=$rc, out=$out)"
Sd="$(rk_site other)"
out="$(KOSMOS_PROMOTE_GATE_CMD="$GATE" GATE_RC_WANT=0 bash "$RK/tools/promote-channel.sh" "$Sd" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "not signed by a key the served release key list names" && [ ! -f "$Sd/dist/latest.json" ] \
  && pass "#6609: on, a manifest signed by a key the served list dropped is refused, prod untouched" || bad "#6609 on/dropped (rc=$rc, out=$out)"
echo ""
if [ "$fail" = 0 ]; then echo "test-staging-channel-2036: ALL PASS"; else echo "test-staging-channel-2036: FAILURES above"; exit 1; fi
