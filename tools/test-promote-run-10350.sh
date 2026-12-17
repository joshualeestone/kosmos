#!/usr/bin/env bash
# test-promote-run-10350.sh - kosmos#10350: tools/promote-run.sh ENDS when a gate holds, and its last line names the gate.
#
# On 0.8.51 the hand-made phase A exited 0 on a hold and phase B waited 2 hours for a go-file; the hold was found by
# reading a log 16 minutes later. Here promote-channel.sh and deploy-site.sh are stand-ins (the seams the wrapper names),
# and the site is a fixture git repo with a bare origin. Every refusal has a control that passes.
#
#   bash tools/test-promote-run-10350.sh
set -uo pipefail
export KOSMOS_SETUP_FLOOR_TEST=1 KOSMOS_SETUP_FLOOR_LOWER=0.0.0   # fixture versions sit below the setup floor (as test-promote-named-7005.sh)
HERE="$(cd "$(dirname "$0")" && pwd)"
RUN="$HERE/promote-run.sh"
T="$(mktemp -d "${TMPDIR:-/tmp}/promote-run-10350.XXXXXXXX")"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/tmp" "$T/home"; export TMPDIR="$T/tmp" HOME="$T/home"
fail=0
pass() { printf 'PASS  %s\n' "$*"; }
bad()  { printf 'FAIL  %s\n' "$*"; fail=1; }
has()  { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
starts_with() { case "$1" in "$2"*) return 0;; *) return 1;; esac; }
sha()  { shasum -a 256 | awk '{print $1}'; }

# ---- stand-ins ----
SD="$T/stand ins"; mkdir -p "$SD"   # a space in the path: the wrapper must quote the commands it runs
CH="$SD/channel.sh"
cat > "$CH" <<'EOF'
#!/usr/bin/env bash
# stand-in promote-channel.sh: STUB_MODE hold|partial|refuse|pass; records its arguments
printf '%s\n' "$*" >> "$STUB_ARGS"
site="$1"
# kosmos#10628: what the gates see of the queue announcement while they run.
printf 'ann=%s live=%s\n' "${KOSMOS_ANNOUNCED_RUN:-}" "$(sed -n 1p "$KOSMOS_RUN_MARKER_DIR/release-announce" 2>/dev/null)" >> "$STUB_ANN"
# Review 6: the gates must be able to trap INT (promote-channel.sh's Ctrl-C handling); a background job would ignore it.
trap 'echo trapped > "$STUB_ANN.int"' INT; kill -INT $$; trap - INT
case "$STUB_MODE" in
  hold)    echo "gate PASSED experience"; echo "promote-channel: agent-spawn gate could not run here (exit 2, cannot-tell) - no enforcing board. HOLDING. Run this on a fresh staging board"
           echo "promote-channel: cleaning up the temp folder"; exit 2 ;;
  partial) echo "promote-channel: agent-spawn gate PARTIAL (exit 3) - the CLAUDE arm is ONLINE"; exit 3 ;;
  refuse)  echo "promote-channel: gate FAILED (exit 1) - the board is broken. REFUSING to promote"; exit 1 ;;
  forcedrefuse) echo "promote-channel: gate could not run here (exit 2, cannot-tell) and --force was given - promoting on a HAND verification"
                echo "promote-channel: agent-spawn gate FAILED (exit 1) - REFUSING to promote"; exit 1 ;;
  halfwrite) cp "$site/dist/latest-staging.json" "$site/dist/latest.json"; echo "promote-channel: could not write setup (latest.json is promoted; /setup is NOT yet)"; exit "${STUB_HALF_RC:-1}" ;;
  rc75)    echo "promote-channel: a live pointer changed while this ran"; exit 75 ;;
  pass)    cp "$site/dist/latest-staging.json" "$site/dist/latest.json"; cp "$site/dist/latest-linux-staging.json" "$site/dist/latest-linux.json"
           cp "$site/setup-staging" "$site/setup"; cp "$site/setup-staging.sha256" "$site/setup.sha256"
           [ -z "${STUB_BAD_SETUP:-}" ] || echo "not the approved installer KOSMOS_READONLY_APP" > "$site/setup"; echo "promoted"; exit 0 ;;
esac
exit 9
EOF
DP="$SD/deploy.sh"
cat > "$DP" <<'EOF'
#!/usr/bin/env bash
# stand-in deploy-site.sh --promote: records the site it was pointed at; STUB_DEPLOY ok|fail|live
echo "deployed KOSMOS_SITE=${KOSMOS_SITE:-<unset>} KOSMOS_REPO=${KOSMOS_REPO:-<unset>}" >> "$STUB_DEPLOYS"
case "${STUB_DEPLOY:-ok}" in
  fail) echo "deploy-site: Error: fetch failed"; exit 1 ;;
  live) echo "deploy-site: --promote but the committed latest.json already equals LIVE -- nothing to promote."; exit 1 ;;
esac
exit 0
EOF
HD="$SD/hold.sh"
cat > "$HD" <<'EOF'
#!/usr/bin/env bash
# stand-in for gh variable list: STUB_HOLD set|unset|unreadable
mode="${STUB_HOLD:-set}"
if [ "$mode" = once ]; then   # set for the first read only: the hold is cleared while the gates run
  if [ -f "$STUB_HOLD_SEEN" ]; then mode=unset; else : > "$STUB_HOLD_SEEN"; mode=set; fi
fi
case "$mode" in
  set) printf 'OTHER_VAR\tx\t2026-12-07\nSITE_DEPLOY_HOLD\tpromoting 9.9.9\t2026-12-07\n' ;;
  unset) printf 'OTHER_VAR\tx\t2026-12-07\nSITE_DEPLOY_HOLD_OLD\tx\t2026-12-07\n' ;;
  stale) printf 'SITE_DEPLOY_HOLD\tpromoting 9.9.8\t2026-12-06\n' ;;
  spelled) printf 'SITE_DEPLOY_HOLD\tpromoting 9x9y9\t2026-12-06\n' ;;
  longer) printf 'SITE_DEPLOY_HOLD\tpromoting 9.9.91\t2026-12-06\n' ;;
  unreadable) echo "HTTP 403: Resource not accessible"; echo "To get started with GitHub CLI, run: gh auth login"; exit 1 ;;
esac
EOF
export KOSMOS_PROMOTE_RUN_TEST=1 KOSMOS_PROMOTE_RUN_CHANNEL="$CH" KOSMOS_PROMOTE_RUN_DEPLOY="$DP" KOSMOS_PROMOTE_RUN_HOLD="$HD"
# kosmos#10628: the REAL queued-heavy.sh announces, on a private marker dir, with this checkout's lib.
export KOSMOS_RUN_MARKER_DIR="$T/markers" QUEUED_HEAVY_LIB="$(cd "$HERE/.." && pwd)" STUB_ANN="$T/ann"
export STUB_HOLD_SEEN="$T/hold-seen" STUB_ARGS="$T/args" STUB_DEPLOYS="$T/deploys" KOSMOS_PROMOTE_RUN_LOG="$T/promote.log"

V=9.9.9
newsite() {   # a bare origin and a clean clone; prod serves 1.0.0; the commit that published 9.9.9 on staging is NC
  local o="$T/origin-$1.git" s="$T/site-$1"
  git init -q --bare "$o"; git -C "$o" symbolic-ref HEAD refs/heads/main; git clone -q "$o" "$s" 2>/dev/null
  git -C "$s" config user.email t@t; git -C "$s" config user.name t
  git -C "$s" symbolic-ref HEAD refs/heads/main   # the site works on main (promote-run and deploy-site refuse anything else)
  mkdir -p "$s/dist"; printf '*.tar.gz\n' > "$s/.gitignore"
  echo '{"version":"1.0.0"}' > "$s/dist/latest.json"; echo '{"version":"1.0.0"}' > "$s/dist/latest-linux.json"
  printf 'PROD-INSTALLER KOSMOS_READONLY_APP\n' > "$s/setup"; ( cd "$s" && shasum -a 256 setup > setup.sha256 )
  printf '<article id="v9-9-9">TIMESTAMP</article>\n' > "$s/versions.html"
  printf 'MAC-%s\n' "$V" > "$s/dist/kosmos-$V-arm64.tar.gz"; printf 'LINUX-%s\n' "$V" > "$s/dist/kosmos-$V-linux-x64.tar.gz"
  printf 'INSTALLER-%s KOSMOS_READONLY_APP\n' "$V" > "$s/setup-staging"; ( cd "$s" && shasum -a 256 setup-staging | sed 's/setup-staging$/setup/' > setup-staging.sha256 )
  local m l i; m="$(sha < "$s/dist/kosmos-$V-arm64.tar.gz")"; l="$(sha < "$s/dist/kosmos-$V-linux-x64.tar.gz")"; i="$(sha < "$s/setup-staging")"
  printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-arm64.tar.gz","setup_sha256":"%s"}\n' "$V" "$m" "$V" "$i" > "$s/dist/latest-staging.json"
  printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-linux-x64.tar.gz"}\n' "$V" "$l" "$V" > "$s/dist/latest-linux-staging.json"
  git -C "$s" add -A; git -C "$s" commit -qm "$V: the staging pointer"; git -C "$s" push -q origin HEAD:main 2>/dev/null
  git -C "$s" branch -q -u origin/main 2>/dev/null
  MS="${m:0:12}" LS="${l:0:12}" IS="${i:0:12}" NC="$(git -C "$s" rev-parse --short HEAD)" S="$s" O="$o"
}
go() {   # runs the wrapper with the fixture's approved values; extra arguments are appended
  : > "$STUB_ARGS"; : > "$STUB_DEPLOYS"; : > "$STUB_ANN"
  out="$(bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval "test GO naming $V" "$@" 2>&1)"; rc=$?
  last="$(printf '%s\n' "$out" | tail -n 1)"
}
prod_untouched() { [ "$(git -C "$O" show main:dist/latest.json)" = '{"version":"1.0.0"}' ]; }

# ---- 1. a hold ENDS the run at once, exit 20, and the last line names the gate ----
newsite hold; export STUB_MODE=hold
t0=$(date +%s); go; t1=$(date +%s)
[ "$rc" = 20 ] && pass "hold: exit 20" || bad "hold: exit $rc (want 20): $out"
has "$last" "PROMOTE-HELD $V:" && has "$last" "agent-spawn gate could not run here" && has "$last" "HOLDING" && pass "hold: last line names the gate's HOLDING line, not the log's last line: $last" || bad "hold: last line is '$last'"
[ $((t1 - t0)) -lt 60 ] && pass "hold: ended in $((t1 - t0)) s" || bad "hold: took $((t1 - t0)) s"
[ ! -s "$STUB_DEPLOYS" ] && prod_untouched && pass "hold: nothing deployed or pushed" || bad "hold: something was deployed or pushed"
has "$(cat "$STUB_ARGS")" "--version $V --sha $MS --commit $NC" && ! has "$(cat "$STUB_ARGS")" "--force" && pass "hold: promote-channel got --version, --sha and --commit, no --force" || bad "hold: channel args were '$(cat "$STUB_ARGS")'"

# ---- 2. a PARTIAL (exit 3) holds too ----
export STUB_MODE=partial; go
[ "$rc" = 20 ] && has "$last" "PROMOTE-HELD $V:" && has "$last" "PARTIAL" && pass "partial: held, gate named" || bad "partial: rc $rc, last '$last'"

# ---- 3. a refusal is not a hold ----
export STUB_MODE=refuse; go
[ "$rc" = 21 ] && has "$last" "PROMOTE-REFUSED $V" && has "$last" "REFUSING" && pass "refuse: exit 21, named" || bad "refuse: rc $rc, last '$last'"

# ---- 4. CONTROL: a passing promote commits, pushes and deploys ----
export STUB_MODE=pass; go
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && pass "pass: exit 0, PROMOTE-DONE" || bad "pass: rc $rc: $out"
want="deployed KOSMOS_SITE=$(cd "$S" && pwd) KOSMOS_REPO=$(cd "$HERE/.." && pwd)"
[ "$(cat "$STUB_DEPLOYS")" = "$want" ] && pass "pass: deployed with --site and this checkout's tools" || bad "pass: deploy record is '$(cat "$STUB_DEPLOYS")' (want '$want')"
[ "$(git -C "$O" show main:setup | sha)" = "$(git -C "$S" show "$NC:setup-staging" | sha)" ] && pass "pass: /setup pushed as the approved installer" || bad "pass: origin's setup is not the approved installer"
has "$(git -C "$O" log -1 --format=%B main)" "Promote-Run: $V ${MS:0:8}" && has "$(git -C "$O" log -1 --format=%B main)" "Approval: test GO naming $V" && pass "pass: the pointer commit carries the approval and the Promote-Run trailer" || bad "pass: commit body is '$(git -C "$O" log -1 --format=%B main)'"
has "$(git -C "$O" show main:dist/latest.json)" "\"version\":\"$V\"" && has "$(git -C "$O" show main:dist/latest-linux.json)" "\"version\":\"$V\"" \
  && pass "pass: both pointers pushed to origin" || bad "pass: origin does not carry the promoted pointers"

# ---- 5. a second run after a promote does not run the gates again ----
go
[ "$rc" = 0 ] && [ ! -s "$STUB_ARGS" ] && pass "rerun: gates not run again, exit 0" || bad "rerun: rc $rc, channel args '$(cat "$STUB_ARGS")'"

go --approval "another GO naming $V"
[ "$rc" = 22 ] && has "$last" "does not carry 'Approval: another GO naming $V'" && [ ! -s "$STUB_ARGS" ] && [ ! -s "$STUB_DEPLOYS" ] && pass "rerun under another approval: stopped, gates and deploy not run" || bad "rerun other approval: rc $rc, last '$last'"

export STUB_DEPLOY=live; go; unset STUB_DEPLOY
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V: already live" && pass "rerun after it is live: deploy's 'already equals LIVE' is DONE" || bad "rerun live: rc $rc, last '$last'"

# ---- 6. a deploy failure after the promote is UNFINISHED, not done ----
newsite deployfail; export STUB_MODE=pass STUB_DEPLOY=fail; go; unset STUB_DEPLOY
[ "$rc" = 23 ] && has "$last" "PROMOTE-UNFINISHED $V" && pass "deploy failed: exit 23, UNFINISHED" || bad "deploy failed: rc $rc, last '$last'"

# ---- 6b. promote-channel failing after it wrote the pointer is UNFINISHED, not REFUSED; a forced run names the refusal ----
newsite halfwrite; export STUB_MODE=halfwrite; go
[ "$rc" = 23 ] && has "$last" "PROMOTE-UNFINISHED $V" && has "$last" "/setup is NOT yet" && pass "write then fail: exit 23, UNFINISHED" || bad "halfwrite: rc $rc, last '$last'"
newsite halfwrite2; export STUB_HALF_RC=2; go; unset STUB_HALF_RC
[ "$rc" = 23 ] && has "$last" "PROMOTE-UNFINISHED $V" && pass "write then exit 2: UNFINISHED, not HELD" || bad "halfwrite rc 2: rc $rc, last '$last'"
newsite forcedrefuse; export STUB_MODE=forcedrefuse; go --force --hand-check "spawned a Claude agent on a board running $V by hand"
[ "$rc" = 21 ] && has "$last" "agent-spawn gate FAILED" && pass "forced run then a refusal: REFUSED names the refusing gate" || bad "forcedrefuse: rc $rc, last '$last'"

# ---- 6c. the site-deploy hold must be set, and readable ----
newsite holdvar; export STUB_MODE=pass
export STUB_HOLD=unset; go
[ "$rc" = 22 ] && has "$last" "SITE_DEPLOY_HOLD is not set" && [ ! -s "$STUB_ARGS" ] && pass "no site-deploy hold: stopped before the gates" || bad "hold unset: rc $rc, last '$last'"
export STUB_HOLD=stale; go
[ "$rc" = 22 ] && has "$last" "not set for $V" && [ ! -s "$STUB_ARGS" ] && pass "a hold left from another version: stopped before the gates" || bad "hold stale: rc $rc, last '$last'"
export STUB_HOLD=set STUB_MODE=hold; go
grep -c 16180 "$STUB_ARGS" >/dev/null && bad "no --port: a port was still passed to promote-channel: $(cat "$STUB_ARGS")" || pass "no --port: no port passed (promote-channel falls back to KOSMOS_PORT)"
go --port 4321
grep -c 4321 "$STUB_ARGS" >/dev/null && pass "--port 4321: passed to promote-channel" || bad "--port 4321 not passed: $(cat "$STUB_ARGS")"
export STUB_HOLD=spelled; go
[ "$rc" = 22 ] && has "$last" "not set for $V" && pass "a hold reading 9x9y9: not a hold for $V" || bad "hold spelled: rc $rc, last '$last'"
export STUB_HOLD=longer; go
[ "$rc" = 22 ] && has "$last" "not set for $V" && [ ! -s "$STUB_ARGS" ] && pass "a hold naming a longer version (9.9.91): not a hold for $V" || bad "hold longer: rc $rc, last '$last'"
export STUB_HOLD=unreadable; go
[ "$rc" = 22 ] && starts_with "$last" "PROMOTE-STOPPED $V:" && has "$last" "could not read" && has "$last" "gh auth login" && pass "hold unreadable (two lines of gh error): stopped, verdict still one last line" || bad "hold unreadable: rc $rc, last '$last'"
# a seam without KOSMOS_PROMOTE_RUN_TEST=1 is refused before anything runs
: > "$STUB_ARGS"; out="$(KOSMOS_PROMOTE_RUN_TEST= bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval x 2>&1)"; rc=$?
[ "$rc" = 2 ] && has "$out" "KOSMOS_PROMOTE_RUN_TEST=1 is not" && [ ! -s "$STUB_ARGS" ] && pass "a seam outside a test: refused" || bad "seam without test flag: rc $rc: $out"
# the setup floor's test knobs without KOSMOS_PROMOTE_RUN_TEST=1 are refused before anything runs (no seam set here)
: > "$STUB_ARGS"; out="$( unset KOSMOS_PROMOTE_RUN_CHANNEL KOSMOS_PROMOTE_RUN_DEPLOY KOSMOS_PROMOTE_RUN_HOLD KOSMOS_PROMOTE_RUN_LOG; KOSMOS_PROMOTE_RUN_TEST= bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval x 2>&1)"; rc=$?
[ "$rc" = 2 ] && has "$out" "KOSMOS_SETUP_FLOOR_TEST is set but KOSMOS_PROMOTE_RUN_TEST=1 is not" && pass "the setup floor's test knobs outside a test: refused" || bad "floor knobs without test flag: rc $rc: $out"
unset STUB_HOLD

# ---- 6d. commits ahead of origin: a stray one stops it; one unpushed promote commit from an earlier run is pushed ----
newsite ahead; export STUB_MODE=pass
echo x > "$S/stray.txt"; git -C "$S" add stray.txt; git -C "$S" commit -qm "a hand edit"; go
[ "$rc" = 22 ] && has "$last" "not on origin" && [ ! -s "$STUB_ARGS" ] && pass "a stray local commit: stopped before the gates" || bad "stray commit: rc $rc, last '$last'"
newsite recover; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"; go
[ "$rc" = 0 ] && [ ! -s "$STUB_ARGS" ] && has "$(git -C "$O" show main:dist/latest.json)" "\"version\":\"$V\"" && pass "an unpushed promote commit: pushed, gates not rerun" || bad "recover: rc $rc, last '$last'"
# the same shape, carrying another file: refused
newsite recoverextra; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"; echo x > "$S/extra.txt"; git -C "$S" add extra.txt
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"; go
[ "$rc" = 22 ] && has "$last" "not on origin" && prod_untouched && pass "an unpushed promote commit carrying another file: stopped" || bad "recover extra: rc $rc, last '$last'"
# the same shape, naming V with other bytes: not pushed
newsite recoverbytes; export STUB_MODE=pass
sed 's/"sha256":"[0-9a-f]*"/"sha256":"00000000000000000000"/' "$S/dist/latest-staging.json" > "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"; go
[ "$rc" = 23 ] && has "$last" "dist/latest.json is not byte for byte" && prod_untouched && [ ! -s "$STUB_DEPLOYS" ] && pass "an unpushed promote commit naming V with other bytes: not pushed" || bad "recover bytes: rc $rc, last '$last'"

# the same shape made by hand (no Promote-Run trailer): not pushed
newsite recoverhand; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256)"; go
[ "$rc" = 22 ] && has "$last" "not on origin" && prod_untouched && pass "a hand-made promote commit (no trailer): stopped" || bad "recover hand: rc $rc, last '$last'"

# ---- 6e. the site checkout must be on main; the hold is read again before the push ----
newsite branch; export STUB_MODE=pass
git -C "$S" checkout -q -b side; go
[ "$rc" = 22 ] && has "$last" "not on main" && [ ! -s "$STUB_ARGS" ] && pass "site checkout on another branch: stopped before the gates" || bad "branch: rc $rc, last '$last'"
newsite holdcleared; export STUB_MODE=pass STUB_HOLD=once; go; unset STUB_HOLD
[ "$rc" = 23 ] && has "$last" "SITE_DEPLOY_HOLD is not set" && prod_untouched && [ ! -s "$STUB_DEPLOYS" ] && pass "hold cleared while the gates ran: nothing pushed" || bad "hold cleared: rc $rc, last '$last'"

# ---- 6f. origin already names V by a commit this script did not make: stopped, nothing deployed ----
newsite handpushed; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"
git -C "$S" commit -qam "$V: promote to prod (by hand)"; git -C "$S" push -q origin HEAD:main 2>/dev/null; go
[ "$rc" = 22 ] && has "$last" "not made by this script" && [ ! -s "$STUB_DEPLOYS" ] && [ ! -s "$STUB_ARGS" ] && pass "a hand-pushed pointer naming V: stopped, gates and deploy not run" || bad "hand pushed: rc $rc, last '$last'"

# ---- 6g. a checkout behind origin is fast-forwarded first; an unknown promote-channel code is a refusal ----
newsite behind; export STUB_MODE=hold
git clone -q "$O" "$T/other-behind" 2>/dev/null; git -C "$T/other-behind" config user.email t@t; git -C "$T/other-behind" config user.name t
echo "<p>news</p>" > "$T/other-behind/news.html"; git -C "$T/other-behind" add news.html; git -C "$T/other-behind" commit -qm news; git -C "$T/other-behind" push -q origin HEAD:main 2>/dev/null || bad "behind: the fixture push to origin failed"
[ "$(git -C "$S" rev-parse HEAD)" != "$(git -C "$O" rev-parse main)" ] || bad "behind: the site was not behind origin before the run"
go
[ "$rc" = 20 ] && [ "$(git -C "$S" rev-parse HEAD)" = "$(git -C "$O" rev-parse main)" ] && pass "a checkout behind origin: fast-forwarded, then the gates ran (to the hold)" || bad "behind: rc $rc, last '$last'"
export STUB_MODE=rc75; go
[ "$rc" = 21 ] && has "$last" "rc=75" && pass "promote-channel exit 75: REFUSED, code named" || bad "rc75: rc $rc, last '$last'"
go --force --hand-check "too short"
[ "$rc" = 2 ] && [ ! -s "$STUB_ARGS" ] && pass "--hand-check under 20 characters: usage error" || bad "short hand-check: rc $rc"

# ---- 6h. after the gates, a /setup that is not the approved installer is not pushed ----
newsite badsetup; export STUB_MODE=pass STUB_BAD_SETUP=1; go; unset STUB_BAD_SETUP
[ "$rc" = 23 ] && has "$last" "setup is not byte for byte" && prod_untouched && [ ! -s "$STUB_DEPLOYS" ] && pass "promoted /setup not the approved installer: not pushed" || bad "bad setup: rc $rc, last '$last'"

# ---- 7. the approved bytes are checked before any gate runs (each with the passing run above as its control) ----
newsite wrongsha; export STUB_MODE=pass
GOOD="$MS"; MS="0000000000ab"; go; MS="$GOOD"
[ "$rc" = 22 ] && has "$last" "PROMOTE-STOPPED $V" && [ ! -s "$STUB_ARGS" ] && pass "wrong Mac sha: stopped before the gates" || bad "wrong Mac sha: rc $rc, last '$last'"
GOOD="$LS"; LS="0000000000ab"; go; LS="$GOOD"
[ "$rc" = 22 ] && has "$last" "Linux" && [ ! -s "$STUB_ARGS" ] && pass "wrong Linux sha: stopped before the gates" || bad "wrong Linux sha: rc $rc, last '$last'"
GOOD="$IS"; IS="0000000000ab"; go; IS="$GOOD"
[ "$rc" = 22 ] && has "$last" "setup_sha256" && [ ! -s "$STUB_ARGS" ] && pass "wrong installer sha: stopped before the gates" || bad "wrong installer sha: rc $rc, last '$last'"
cp "$S/dist/kosmos-$V-linux-x64.tar.gz" "$T/good-linux.tar.gz"; printf 'tampered\n' > "$S/dist/kosmos-$V-linux-x64.tar.gz"; go
[ "$rc" = 22 ] && has "$last" "linux-x64.tar.gz does not hash to" && [ ! -s "$STUB_ARGS" ] && pass "Linux tarball on disk not the approved bytes: stopped" || bad "tampered linux tarball: rc $rc, last '$last'"
cp "$T/good-linux.tar.gz" "$S/dist/kosmos-$V-linux-x64.tar.gz"
printf 'tampered\n' > "$S/dist/kosmos-$V-arm64.tar.gz"; go
[ "$rc" = 22 ] && has "$last" "arm64.tar.gz does not hash to" && [ ! -s "$STUB_ARGS" ] && pass "tarball on disk not the approved bytes: stopped" || bad "tampered tarball: rc $rc, last '$last'"

# ---- 8. a dirty site checkout stops it; an edited versions.html is reset only when origin has the entry ----
newsite dirty; export STUB_MODE=hold
echo stray > "$S/stray.txt"; go; rm -f "$S/stray.txt"
[ "$rc" = 22 ] && has "$last" "not clean" && pass "dirty site: stopped" || bad "dirty site: rc $rc, last '$last'"
echo '<article id="v9-9-9">12:00</article>' > "$S/versions.html"; go
[ "$rc" = 20 ] && git -C "$S" diff --quiet -- versions.html && has "$out" "throwing away this local edit" && has "$out" "+<article id=\"v9-9-9\">12:00</article>" && pass "versions.html edited, origin has v9-9-9: the edit is printed, then reset; run went on (to the hold)" || bad "versions.html reset: rc $rc, last '$last'"
newsite noentry; export STUB_MODE=hold
echo "<p>no entries</p>" > "$S/versions.html"; git -C "$S" commit -qam "no entry"; git -C "$S" push -q origin HEAD:main 2>/dev/null
echo '<article id="v9-9-9">12:00</article>' > "$S/versions.html"; go
[ "$rc" = 22 ] && has "$last" "real edit" && pass "versions.html edited, origin has no entry: stopped, edit kept" || bad "no entry: rc $rc, last '$last'"

# ---- 9. usage: --force needs --hand-check, and passes both to promote-channel ----
newsite force; export STUB_MODE=hold
go --force; [ "$rc" = 2 ] && [ ! -s "$STUB_ARGS" ] && pass "--force without --hand-check: usage error" || bad "--force alone: rc $rc"
go --force --hand-check "spawned a Claude agent on a board running $V by hand"
has "$(cat "$STUB_ARGS")" "--force --hand-check spawned a Claude agent" && pass "--force --hand-check reach promote-channel" || bad "force args were '$(cat "$STUB_ARGS")'"

# ---- 10. kosmos#10628: the queue holds behind the promote while its gates run, and only then ----
AFILE="$KOSMOS_RUN_MARKER_DIR/release-announce"
newsite ann; export STUB_MODE=pass; go
[ "$rc" = 0 ] && [ "$(cat "$STUB_ANN")" = "ann=promote $V live=promote $V" ] && pass "announce: the gates ran with the queue announced and KOSMOS_ANNOUNCED_RUN set" || bad "announce: rc $rc, gates saw '$(cat "$STUB_ANN")'"
[ "$(cat "$STUB_ANN.int" 2>/dev/null)" = trapped ] && pass "announce: the gates can trap INT (not ignored as a background job)" || bad "announce: the gates could not trap INT"; rm -f "$STUB_ANN.int"
[ ! -e "$AFILE" ] && has "$out" "announced \"promote $V\" for 50 min" && has "$out" "announcement \"promote $V\" ended" && pass "announce: ended after the gates, 50 min (the default)" || bad "announce: file left or lines missing: $out"
! has "$out" "QUEUED-HEAVY WARNING" && pass "announce: the lib this test loads knows announcements (no warning)" || bad "announce: warned: $out"
go
[ "$rc" = 0 ] && [ ! -s "$STUB_ANN" ] && ! has "$out" "announced \"promote" && [ ! -e "$AFILE" ] && pass "announce: a rerun that skips the gates announces nothing" || bad "announce rerun: rc $rc, out $out"
for mode in hold refuse; do
  newsite "ann-$mode"; export STUB_MODE=$mode; go
  [ "$(cat "$STUB_ANN")" = "ann=promote $V live=promote $V" ] && [ ! -e "$AFILE" ] && pass "announce: on a $mode (rc $rc) the gates ran announced and it was ended" || bad "announce $mode: rc $rc, gates saw '$(cat "$STUB_ANN")', file $( [ -e "$AFILE" ] && echo left || echo gone)"
done
# Another label already live (a person announced first): the promote goes on, not held by itself, the inherited label kept.
newsite ann-other; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote by hand" >/dev/null 2>&1
KOSMOS_ANNOUNCED_RUN="promote by hand" go
[ "$rc" = 20 ] && [ "$(cat "$STUB_ANN")" = "ann=promote by hand live=promote by hand" ] && has "$out" "\"promote by hand\" is announced here and this run carries it" && pass "announce: another live label this run carries: said, the gates ran under it" || bad "announce other: rc $rc, gates saw '$(cat "$STUB_ANN")': $out"
[ "$(sed -n 1p "$AFILE" 2>/dev/null)" = "promote by hand" ] && pass "announce: the person's own announcement is left for them to end" || bad "announce other: the person's announcement was changed or removed"
go
[ "$rc" = 22 ] && has "$last" "PROMOTE-STOPPED $V: \"promote by hand\" is announced on this machine" && [ ! -s "$STUB_ANN" ] && [ "$(sed -n 1p "$AFILE")" = "promote by hand" ] && pass "announce: another live label NOT carried by this run: stopped before the gates, theirs left" || bad "announce other, not inherited: rc $rc, last '$last'"
bash "$HERE/queued-heavy.sh" --announce-end "promote by hand" >/dev/null 2>&1
# The SAME label announced by hand first: the gates run under it, and it is left for its owner to end.
newsite ann-same; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote $V" >/dev/null 2>&1; go
[ "$rc" = 20 ] && [ "$(cat "$STUB_ANN")" = "ann=promote $V live=promote $V" ] && [ "$(sed -n 1p "$AFILE" 2>/dev/null)" = "promote $V" ] && has "$out" "left for whoever announced it to end" && pass "announce: same label announced by hand: gates under it, left for its owner" || bad "announce same: rc $rc, gates saw '$(cat "$STUB_ANN")': $out"
bash "$HERE/queued-heavy.sh" --announce-end "promote $V" >/dev/null 2>&1
# A failed announce (the queue exits 5) is said and the gates run anyway (seam KOSMOS_PROMOTE_RUN_QUEUE).
newsite ann-fail; export STUB_MODE=hold
printf '#!/usr/bin/env bash\necho "QUEUED-HEAVY NOT announced: could not write"; exit 5\n' > "$SD/queue5.sh"
KOSMOS_PROMOTE_RUN_QUEUE="$SD/queue5.sh" go
[ "$rc" = 20 ] && [ "$(cat "$STUB_ANN")" = "ann= live=" ] && has "$out" "the queue is NOT held behind this promote (queued-heavy.sh --announce exited 5); the gates run anyway" && pass "announce: a failed announce is said; the gates run" || bad "announce fail: rc $rc: $out"
# A stop after the gates were never reached announces nothing (control: the stop path runs before the gates).
newsite ann-stop; export STUB_MODE=pass STUB_HOLD=unset; go; unset STUB_HOLD
[ "$rc" = 22 ] && [ ! -s "$STUB_ANN" ] && [ ! -e "$AFILE" ] && ! has "$out" "announced \"promote" && pass "announce: a stop before the gates announces nothing" || bad "announce stop: rc $rc: $out"
# A signal while the gates run: the EXIT trap ends it.
newsite ann-kill; export STUB_MODE=pass
SLOWCH="$SD/slow channel.sh"; printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$$" > "$STUB_ANN.pid"; exec perl -e "select(undef, undef, undef, 30)"\n' > "$SLOWCH"
# Review 6: the wrapper is TERMed during the gates. It passes the TERM on and waits for them, so the gates see the
# announcement still live when they stop, and only then does the EXIT trap end it.
SLOWT="$SD/slow term.sh"; printf '#!/usr/bin/env bash\ntrap '"'"'[ -e "$KOSMOS_RUN_MARKER_DIR/release-announce" ] && echo live > "$STUB_ANN.term" || echo gone > "$STUB_ANN.term"; exit 143'"'"' TERM\nprintf "%%s\\n" "$$" > "$STUB_ANN.pid"; perl -e "select(undef, undef, undef, 30)" & wait $!\n' > "$SLOWT"
KOSMOS_PROMOTE_RUN_CHANNEL="$SLOWT" bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval "test GO naming $V" > "$T/killed.out" 2>&1 &
kp=$!
for i in $(seq 1 60); do [ -s "$STUB_ANN.pid" ] && break; sleep 0.5; done
[ -e "$AFILE" ] && pass "announce: live while the gates run" || bad "announce: not live while the gates run"
{ kill -TERM "$kp"; wait "$kp"; } 2>/dev/null; krc=$?   # quiet: no job notice
[ "$(cat "$STUB_ANN.term" 2>/dev/null)" = live ] && [ ! -e "$AFILE" ] && pass "announce: a TERM reaches the gates while the hold is live, then the hold ends" || bad "announce: TERM: gates saw '$(cat "$STUB_ANN.term" 2>/dev/null)', file $( [ -e "$AFILE" ] && echo left || echo gone): $(cat "$T/killed.out")"
{ kill -TERM "$(cat "$STUB_ANN.pid")"; } 2>/dev/null; rm -f "$STUB_ANN.pid" "$STUB_ANN.term"
# Review 2: a run killed with -9 during the gates leaves the announcement and its own marker; the rerun ends it.
newsite ann-k9; export STUB_MODE=pass
KOSMOS_PROMOTE_RUN_CHANNEL="$SLOWCH" bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval "test GO naming $V" > "$T/k9.out" 2>&1 &
kp=$!
for i in $(seq 1 60); do [ -s "$STUB_ANN.pid" ] && break; sleep 0.5; done
gp="$(cat "$STUB_ANN.pid")"; { kill -KILL "$kp"; kill -TERM "$gp"; wait "$kp"; } 2>/dev/null; rm -f "$STUB_ANN.pid"
for i in $(seq 1 40); do kill -0 "$gp" 2>/dev/null || break; sleep 0.25; done   # the gates gone before the rerun
[ -e "$AFILE" ] && [ -e "$HOME/.cache/kosmos-promote-run/announced-$V" ] && pass "announce: a kill -9 leaves the announcement and this script's marker" || bad "announce k9: nothing left to recover (file $( [ -e "$AFILE" ] && echo live || echo gone))"
go
[ "$rc" = 0 ] && has "$out" "was left by an earlier run of this script; this run ends it" && [ ! -e "$AFILE" ] && [ ! -e "$HOME/.cache/kosmos-promote-run/announced-$V" ] && pass "announce: the rerun recognises its own leftover and ends it" || bad "announce k9 rerun: rc $rc, file $( [ -e "$AFILE" ] && echo left || echo gone): $out"
# Review 3: a STALE marker (older than an announcement can live) next to a person's same-label announcement: theirs.
MK="$HOME/.cache/kosmos-promote-run"
newsite ann-stale; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote $V" >/dev/null 2>&1; echo 1000 > "$MK/announced-$V"; go
[ "$rc" = 20 ] && has "$out" "left for whoever announced it to end" && [ "$(sed -n 1p "$AFILE" 2>/dev/null)" = "promote $V" ] && [ ! -e "$MK/announced-$V" ] && pass "announce: a stale own marker does not claim a person's announcement (left live, marker dropped)" || bad "announce stale: rc $rc: $out"
bash "$HERE/queued-heavy.sh" --announce-end "promote $V" >/dev/null 2>&1
# A leftover of ANOTHER version this script made (fresh marker): ended first, then this promote announces and runs.
newsite ann-otherv; export STUB_MODE=pass
bash "$HERE/queued-heavy.sh" --announce "promote 9.9.8" >/dev/null 2>&1; date +%s > "$MK/announced-9.9.8"; go
[ "$rc" = 0 ] && has "$out" "\"promote 9.9.8\" was left by an earlier run of this script; ending it first" && [ "$(cat "$STUB_ANN")" = "ann=promote $V live=promote $V" ] && [ ! -e "$AFILE" ] && [ ! -e "$MK/announced-9.9.8" ] && pass "announce: another version's own leftover is ended first; the gates run under this one" || bad "announce other version: rc $rc, gates saw '$(cat "$STUB_ANN")': $out"
# The same with a STALE marker for it: not ours to end, so the run stops before the gates.
newsite ann-otherv-stale; export STUB_MODE=pass
bash "$HERE/queued-heavy.sh" --announce "promote 9.9.8" >/dev/null 2>&1; echo 1000 > "$MK/announced-9.9.8"; go
[ "$rc" = 22 ] && has "$last" "\"promote 9.9.8\" is announced on this machine" && [ "$(sed -n 1p "$AFILE")" = "promote 9.9.8" ] && pass "announce: another version with a stale marker is not ended; stopped before the gates" || bad "announce other version stale: rc $rc, last '$last'"
bash "$HERE/queued-heavy.sh" --announce-end "promote 9.9.8" >/dev/null 2>&1; rm -f "$MK/announced-9.9.8"
# Review 4: a marker whose run is still ALIVE (another promote of $V or of 9.9.8 running now): its hold is never ended.
perl -e 'select(undef, undef, undef, 60)' & alive=$!
newsite ann-alive-same; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote $V" >/dev/null 2>&1; echo "$(date +%s) $alive" > "$MK/announced-$V"; go
[ "$rc" = 22 ] && has "$last" "another run of promote-run.sh for $V is still running" && [ ! -s "$STUB_ANN" ] && [ "$(sed -n 1p "$AFILE" 2>/dev/null)" = "promote $V" ] && pass "announce: a second promote of $V while one runs stops before the gates; the hold is left to the first" || bad "announce alive same: rc $rc: $out"
bash "$HERE/queued-heavy.sh" --announce-end "promote $V" >/dev/null 2>&1; rm -f "$MK/announced-$V"
newsite ann-alive-other; export STUB_MODE=pass
bash "$HERE/queued-heavy.sh" --announce "promote 9.9.8" >/dev/null 2>&1; echo "$(date +%s) $alive" > "$MK/announced-9.9.8"; go
[ "$rc" = 22 ] && has "$last" "\"promote 9.9.8\" is announced on this machine" && [ "$(sed -n 1p "$AFILE")" = "promote 9.9.8" ] && pass "announce: a live run of another version keeps its hold; this one stops" || bad "announce alive other: rc $rc, last '$last'"
bash "$HERE/queued-heavy.sh" --announce-end "promote 9.9.8" >/dev/null 2>&1; rm -f "$MK/announced-9.9.8"
{ kill "$alive"; wait "$alive"; } 2>/dev/null
# A marker 51 minutes old with a gone run: its announcement lapsed, so a live one under that label is somebody else's.
newsite ann-51; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote $V" >/dev/null 2>&1; echo "$(( $(date +%s) - 3060 ))" > "$MK/announced-$V"; go
[ "$rc" = 20 ] && has "$out" "left for whoever announced it to end" && [ "$(sed -n 1p "$AFILE" 2>/dev/null)" = "promote $V" ] && pass "announce: a 51-minute-old marker does not claim a live announcement" || bad "announce 51: rc $rc: $out"
bash "$HERE/queued-heavy.sh" --announce-end "promote $V" >/dev/null 2>&1; rm -f "$MK/announced-$V"
# Review 5: while the gates run the announcement is renewed (seam: every 1 s), and the renewer is gone afterwards.
newsite ann-renew; export STUB_MODE=pass
SLOW3="$SD/slow3.sh"; printf '#!/usr/bin/env bash\nsed -n 3p "$KOSMOS_RUN_MARKER_DIR/release-announce" > "$STUB_ANN.e1"; perl -e "select(undef, undef, undef, 3.5)"; sed -n 3p "$KOSMOS_RUN_MARKER_DIR/release-announce" > "$STUB_ANN.e2"; exit 0\n' > "$SLOW3"
KOSMOS_PROMOTE_RUN_RENEW=1 KOSMOS_PROMOTE_RUN_CHANNEL="$SLOW3" go
e1="$(cat "$STUB_ANN.e1" 2>/dev/null)"; e2="$(cat "$STUB_ANN.e2" 2>/dev/null)"
[ -n "$e1" ] && [ -n "$e2" ] && [ "$e2" -gt "$e1" ] && [ ! -e "$AFILE" ] && pass "announce: renewed while the gates run (expiry $e1 -> $e2), ended after" || bad "announce renew: expiry '$e1' -> '$e2', file $( [ -e "$AFILE" ] && echo left || echo gone): $out"
perl -e 'select(undef, undef, undef, 1.5)'
[ ! -e "$AFILE" ] && pass "announce: no renewal after the end (the renewer is stopped first)" || bad "announce renew: announced again after the end"
rm -f "$STUB_ANN.e1" "$STUB_ANN.e2"
# Review 6: a person who ends the hold on purpose while the gates run: the renewer does not bring it back.
newsite ann-handend; export STUB_MODE=pass
SLOWE="$SD/slow end.sh"; printf '#!/usr/bin/env bash\nbash "%s" --announce-end "promote %s" >/dev/null 2>&1; perl -e "select(undef, undef, undef, 3.5)"; [ -e "$KOSMOS_RUN_MARKER_DIR/release-announce" ] && echo back > "$STUB_ANN.he" || echo ended > "$STUB_ANN.he"; exit 0\n' "$HERE/queued-heavy.sh" "$V" > "$SLOWE"
KOSMOS_PROMOTE_RUN_RENEW=1 KOSMOS_PROMOTE_RUN_CHANNEL="$SLOWE" go
[ "$(cat "$STUB_ANN.he" 2>/dev/null)" = ended ] && pass "announce: a hold ended by hand during the gates stays ended" || bad "announce handend: '$(cat "$STUB_ANN.he" 2>/dev/null)', rc $rc: $out"
rm -f "$STUB_ANN.he"
# A kill -9 of the wrapper ALONE leaves the gates running: the next run must not end their hold.
newsite ann-orphan; export STUB_MODE=pass
KOSMOS_PROMOTE_RUN_CHANNEL="$SLOWCH" bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval "test GO naming $V" > "$T/orphan.out" 2>&1 &
kp=$!
for i in $(seq 1 60); do [ -s "$STUB_ANN.pid" ] && break; sleep 0.5; done
{ kill -KILL "$kp"; wait "$kp"; } 2>/dev/null
newsite ann-orphan2; export STUB_MODE=hold; go
[ "$rc" = 22 ] && has "$last" "another run of promote-run.sh for $V is still running" && [ -e "$AFILE" ] && pass "announce: gates orphaned by a kill -9 of the wrapper keep their hold" || bad "announce orphan: rc $rc, file $( [ -e "$AFILE" ] && echo live || echo gone): $out"
{ kill -TERM "$(cat "$STUB_ANN.pid")"; } 2>/dev/null; rm -f "$STUB_ANN.pid"
for i in $(seq 1 20); do [ "$(sed -n 1p "$HOME/.cache/kosmos-promote-run/announced-$V" | cut -d' ' -f3)" != "" ] && ! kill -0 "$(cut -d' ' -f3 "$HOME/.cache/kosmos-promote-run/announced-$V")" 2>/dev/null && break; sleep 0.5; done
newsite ann-orphan3; export STUB_MODE=hold; go
[ "$rc" = 20 ] && has "$out" "was left by an earlier run of this script; this run ends it" && [ ! -e "$AFILE" ] && pass "announce: once those gates end, the next run ends the leftover" || bad "announce orphan after: rc $rc: $out"
# A same-label announcement by hand with no marker prints no read error.
newsite ann-noerr; export STUB_MODE=hold
bash "$HERE/queued-heavy.sh" --announce "promote $V" >/dev/null 2>&1; rm -f "$HOME/.cache/kosmos-promote-run/announced-$V"; go
! has "$out" "No such file" && pass "announce: no marker, no read error in the output" || bad "announce noerr: $out"
bash "$HERE/queued-heavy.sh" --announce-end "promote $V" >/dev/null 2>&1
# An end that fails (exit 5) keeps the marker, so the next run still knows the leftover is its own.
newsite ann-endfail; export STUB_MODE=hold
printf '#!/usr/bin/env bash\ncase "$1" in --announce) echo "QUEUED-HEAVY announced"; exit 0 ;; *) echo "QUEUED-HEAVY NOT ended: lock held"; exit 5 ;; esac\n' > "$SD/queue-endfail.sh"
KOSMOS_PROMOTE_RUN_QUEUE="$SD/queue-endfail.sh" go
[ "$rc" = 20 ] && has "$out" "could not end the queue announcement" && [ -s "$MK/announced-$V" ] && pass "announce: a failed end keeps this script's marker" || bad "announce endfail: rc $rc, marker $( [ -e "$MK/announced-$V" ] && echo kept || echo gone): $out"
rm -f "$MK/announced-$V"

# ---- 11. kosmos#11337: --claude-passed publishes dist/claude-passed.json with the pointers, and never stops a promote ----
CPF="$T/claude-passed.json"
cp_origin() { git -C "$O" show main:dist/claude-passed.json 2>/dev/null; }
newsite cpnone; export STUB_MODE=pass; go
[ "$rc" = 0 ] && [ -z "$(cp_origin)" ] && ! has "$out" "claude-passed:" && pass "claude-passed control: without the flag nothing is published or said" || bad "cp control: rc $rc, origin '$(cp_origin)'"
newsite cpok; printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ "$(cp_origin)" = '{"version":"2.1.351"}' ] && has "$out" "claude-passed: publishing 2.1.351 (was none)" \
  && has "$(git -C "$O" show --name-only --format= main)" "dist/claude-passed.json" && has "$(git -C "$O" show --name-only --format= main)" "dist/latest.json" \
  && has "$last" "dist/claude-passed.json names 2.1.351" && pass "claude-passed: published in the pointer commit, exactly as given, and the verdict says to check it" || bad "cp publish: rc $rc, origin '$(cp_origin)': $out"
for bad_body in '{"version":"2.1.351"}x' '{"version":"2.1"}' '{"version":"02.1.351"}' '{"version": "2.1.351"}' '{"version":"2.1.351","sha":"x"}' ''; do
  newsite cpbad; printf '%s\n' "$bad_body" > "$CPF"; go --claude-passed "$CPF"
  [ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && [ -z "$(cp_origin)" ] && has "$out" "not exactly" \
    && pass "claude-passed malformed ($bad_body): promote DONE, nothing published, said why" || bad "cp malformed '$bad_body': rc $rc, origin '$(cp_origin)': $out"
done
newsite cptwo; printf '{"version":"2.1.351"}\n\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ -z "$(cp_origin)" ] && has "$out" "not exactly" && pass "claude-passed with two trailing newlines: not exact, not published" || bad "cp two newlines: rc $rc, origin '$(cp_origin)'"
newsite cplong; { printf '{"version":"2.1.351"}'; head -c 100 /dev/zero | tr '\0' ' '; } > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ -z "$(cp_origin)" ] && has "$out" "not exactly" && pass "claude-passed with bytes after the object: not published" || bad "cp trailing bytes: rc $rc, origin '$(cp_origin)'"
newsite cpmissing; go --claude-passed "$T/no-such-file.json"
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && [ -z "$(cp_origin)" ] && has "$out" "missing, unreadable" && pass "claude-passed missing: promote DONE, nothing published" || bad "cp missing: rc $rc: $out"
newsite cpnul; { printf '{"version":"2.1.351"}'; printf '\0\0'; } > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ -z "$(cp_origin)" ] && has "$out" "not exactly" && ! has "$last" "claude-passed.json names" && pass "claude-passed with NUL bytes after the object: not published" || bad "cp nul: rc $rc, origin '$(cp_origin)': $out"
# a published version on origin: equal says so, lower is refused unless --claude-passed-lower, higher moves it
cp_published() { newsite "$1"; printf '{"version":"%s"}\n' "$2" > "$S/dist/claude-passed.json"; git -C "$S" add dist/claude-passed.json
  git -C "$S" commit -qm "publish claude $2"; git -C "$S" push -q origin HEAD:main 2>/dev/null || bad "cp setup: could not push $2 to origin"
  [ "$(cp_origin)" = "{\"version\":\"$2\"}" ] || bad "cp setup: origin does not carry $2"; }
cp_published cpeq 2.1.351; printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && has "$out" "2.1.351 is already the published version" && ! has "$(git -C "$O" show --name-only --format= main)" "claude-passed" && pass "claude-passed equal: not committed again" || bad "cp equal: rc $rc: $out"
cp_published cplow 2.1.351; printf '{"version":"2.1.99"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && has "$out" "2.1.99 is lower than the published 2.1.351" && [ "$(cp_origin)" = '{"version":"2.1.351"}' ] && pass "claude-passed lower (2.1.99 < 2.1.351, compared as numbers): left as it is" || bad "cp lower: rc $rc, origin '$(cp_origin)': $out"
cp_published cplowok 2.1.351; printf '{"version":"2.1.99"}\n' > "$CPF"; go --claude-passed "$CPF" --claude-passed-lower
[ "$rc" = 0 ] && [ "$(cp_origin)" = '{"version":"2.1.99"}' ] && pass "claude-passed lower with --claude-passed-lower: published" || bad "cp lower ok: rc $rc, origin '$(cp_origin)': $out"
cp_published cphigh 2.1.351; printf '{"version":"2.1.400"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ "$(cp_origin)" = '{"version":"2.1.400"}' ] && has "$out" "publishing 2.1.400 (was 2.1.351)" && pass "claude-passed higher: published" || bad "cp higher: rc $rc, origin '$(cp_origin)': $out"
# a published copy that cannot be read is replaced, and the line says it was unreadable (not "none")
newsite cpunread; printf '{"version": "2.1.351"}\r\n' > "$S/dist/claude-passed.json"; git -C "$S" add dist/claude-passed.json
git -C "$S" commit -qm "publish claude by hand"; git -C "$S" push -q origin HEAD:main 2>/dev/null
printf '{"version":"2.1.400"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ "$(cp_origin)" = '{"version":"2.1.400"}' ] && has "$out" "publishing 2.1.400 (was an unreadable copy)" && pass "claude-passed over an unreadable published copy: published, said so" || bad "cp unreadable: rc $rc, origin '$(cp_origin)': $out"
# pointers an earlier run committed: the file is not added to a commit that could reach origin apart from them
newsite cplater; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"
printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && [ -z "$(cp_origin)" ] && has "$out" "committed by an earlier run" \
  && has "$(git -C "$O" show main:dist/latest.json)" "\"version\":\"$V\"" && pass "claude-passed when an earlier run committed the pointers: pointers pushed, file left, said why" || bad "cp later: rc $rc, origin '$(cp_origin)': $out"
# an unpushed promote commit from an earlier run that also carries dist/claude-passed.json is pushed, not refused
newsite cprecover; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"; printf '{"version":"2.1.351"}\n' > "$S/dist/claude-passed.json"; git -C "$S" add dist/claude-passed.json
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256 dist/claude-passed.json)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"
printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && [ ! -s "$STUB_ARGS" ] && [ "$(cp_origin)" = '{"version":"2.1.351"}' ] && has "$out" "with dist/claude-passed.json naming 2.1.351" && has "$out" "the file given now is not used" && has "$last" "claude-passed.json names 2.1.351" && pass "an unpushed promote commit carrying dist/claude-passed.json: pushed, and the version it carries is named" || bad "cp recover: rc $rc, last '$last'"
# the same shape whose carried file no longer reads as a version: stopped, nothing pushed
newsite cprecoverbad; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"; printf '{"version":"2.1.351","x":1}\n' > "$S/dist/claude-passed.json"; git -C "$S" add dist/claude-passed.json
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256 dist/claude-passed.json)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"; go
[ "$rc" = 22 ] && has "$last" "not on origin" && prod_untouched && [ -z "$(cp_origin)" ] && pass "an unpushed promote commit carrying a malformed claude-passed.json: stopped, nothing pushed" || bad "cp recover bad: rc $rc, last '$last'"
# pointers an earlier run committed AND pushed: the file is not added either
newsite cplaterpushed; export STUB_MODE=pass
cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"
git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"
git -C "$S" push -q origin HEAD:main 2>/dev/null || bad "cp setup: could not push the earlier run's pointers"
printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ -z "$(cp_origin)" ] && has "$out" "committed by an earlier run" && has "$last" "PROMOTE-DONE $V" && pass "claude-passed when an earlier run pushed the pointers: file left, said why, DONE" || bad "cp later pushed: rc $rc, origin '$(cp_origin)': $out"
# published in this run, but the deploy finds the pointer already live: the verdict says the file was NOT deployed
newsite cplive; export STUB_MODE=pass STUB_DEPLOY=live; printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"; unset STUB_DEPLOY
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V: already live" && has "$last" "naming 2.1.351 was pushed but NOT deployed by this run" && pass "claude-passed with the pointer already live: DONE says the file was not deployed" || bad "cp live: rc $rc, last '$last'"
# an unpushed promote commit (rebased by hand onto a newer origin) carrying a version lower than origin's: stopped
cp_carry() {   # $1 site name, $2 version the unpushed promote commit carries
  cp "$S/dist/latest-staging.json" "$S/dist/latest.json"; cp "$S/dist/latest-linux-staging.json" "$S/dist/latest-linux.json"
  cp "$S/setup-staging" "$S/setup"; cp "$S/setup-staging.sha256" "$S/setup.sha256"; printf '{"version":"%s"}\n' "$2" > "$S/dist/claude-passed.json"; git -C "$S" add dist/claude-passed.json
  git -C "$S" commit -qam "$V: promote to prod (dist/latest.json dist/latest-linux.json setup setup.sha256 dist/claude-passed.json)" -m "Approval: test GO naming $V" -m "Promote-Run: $V ${MS:0:8}"; }
cp_published cprecoverlow 2.1.351; export STUB_MODE=pass; cp_carry cprecoverlow 2.1.99; go
[ "$rc" = 22 ] && has "$last" "naming 2.1.99, lower than origin's 2.1.351" && [ "$(cp_origin)" = '{"version":"2.1.351"}' ] && pass "an unpushed promote commit carrying a lower version than origin's: stopped" || bad "cp recover low: rc $rc, last '$last'"
cp_published cprecoverlowok 2.1.351; export STUB_MODE=pass; cp_carry cprecoverlowok 2.1.99; go --claude-passed-lower --claude-passed "$CPF"
[ "$rc" = 0 ] && [ "$(cp_origin)" = '{"version":"2.1.99"}' ] && pass "the same with --claude-passed-lower: pushed" || bad "cp recover low ok: rc $rc, last '$last'"
# an earlier run pushed its pointer commit carrying the file and its deploy failed: the re-run deploys it and names it
newsite cppushedcarry; export STUB_MODE=pass; cp_carry cppushedcarry 2.1.351; git -C "$S" push -q origin HEAD:main 2>/dev/null || bad "cp setup: push"
go --claude-passed "$CPF"
[ "$rc" = 0 ] && has "$out" "the earlier run's commit carries 2.1.351" && has "$last" "claude-passed.json names 2.1.351" && pass "re-run deploying an earlier run's pushed commit that carries the file: named in the verdict" || bad "cp pushed carry: rc $rc, last '$last'"
# a directory where the file goes: left alone, said why
newsite cpdir; mkdir "$S/dist/claude-passed.json"; touch "$S/dist/claude-passed.json/.keep"; git -C "$S" add dist/claude-passed.json/.keep; git -C "$S" commit -qm dir; git -C "$S" push -q origin HEAD:main 2>/dev/null
printf '{"version":"2.1.351"}\n' > "$CPF"; go --claude-passed "$CPF"
[ "$rc" = 0 ] && has "$out" "is a directory; left as it is" && has "$last" "PROMOTE-DONE $V" && pass "claude-passed with a directory in the way: left alone, DONE" || bad "cp dir: rc $rc: $out"
# usage: an empty --claude-passed (an unset variable in a launch script) is refused, not skipped in silence
newsite cpempty; go --claude-passed "" --claude-passed-lower
[ "$rc" = 2 ] && has "$out" "--claude-passed needs a file" && [ ! -s "$STUB_ARGS" ] && pass "--claude-passed \"\": usage error before anything runs" || bad "cp empty: rc $rc: $out"
# usage: --claude-passed-lower alone is refused before anything runs
newsite cpusage; go --claude-passed-lower
[ "$rc" = 2 ] && has "$out" "--claude-passed-lower goes with --claude-passed" && [ ! -s "$STUB_ARGS" ] && pass "--claude-passed-lower alone: usage error" || bad "cp usage: rc $rc: $out"

[ "$fail" = 0 ] && echo "test-promote-run-10350: all passed" || echo "test-promote-run-10350: FAILED"
exit "$fail"
