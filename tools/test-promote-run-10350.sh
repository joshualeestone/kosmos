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
sha()  { shasum -a 256 | awk '{print $1}'; }

# ---- stand-ins ----
CH="$T/channel.sh"
cat > "$CH" <<'EOF'
#!/usr/bin/env bash
# stand-in promote-channel.sh: STUB_MODE hold|partial|refuse|pass; records its arguments
printf '%s\n' "$*" >> "$STUB_ARGS"
site="$1"
case "$STUB_MODE" in
  hold)    echo "gate PASSED experience"; echo "promote-channel: agent-spawn gate could not run here (exit 2, cannot-tell) - no enforcing board"; exit 2 ;;
  partial) echo "promote-channel: agent-spawn gate PARTIAL (exit 3) - the CLAUDE arm is ONLINE"; exit 3 ;;
  refuse)  echo "promote-channel: gate FAILED (exit 1) - the board is broken. REFUSING to promote"; exit 1 ;;
  pass)    cp "$site/dist/latest-staging.json" "$site/dist/latest.json"; cp "$site/dist/latest-linux-staging.json" "$site/dist/latest-linux.json"; echo "promoted"; exit 0 ;;
esac
exit 9
EOF
DP="$T/deploy.sh"; printf '#!/usr/bin/env bash\necho deployed >> "$STUB_DEPLOYS"; exit "${STUB_DEPLOY_RC:-0}"\n' > "$DP"
export KOSMOS_PROMOTE_RUN_CHANNEL_CMD="bash $CH" KOSMOS_PROMOTE_RUN_DEPLOY_CMD="bash $DP"
export STUB_ARGS="$T/args" STUB_DEPLOYS="$T/deploys" KOSMOS_PROMOTE_RUN_LOG="$T/promote.log"

V=9.9.9
newsite() {   # a bare origin and a clean clone; prod serves 1.0.0; the commit that published 9.9.9 on staging is NC
  local o="$T/origin-$1.git" s="$T/site-$1"
  git init -q --bare "$o"; git clone -q "$o" "$s" 2>/dev/null
  git -C "$s" config user.email t@t; git -C "$s" config user.name t
  mkdir -p "$s/dist"; printf '*.tar.gz\n' > "$s/.gitignore"
  echo '{"version":"1.0.0"}' > "$s/dist/latest.json"; echo '{"version":"1.0.0"}' > "$s/dist/latest-linux.json"
  printf 'PROD-INSTALLER KOSMOS_READONLY_APP\n' > "$s/setup"; ( cd "$s" && shasum -a 256 setup > setup.sha256 )
  printf '<article id="v9-9-9">TIMESTAMP</article>\n' > "$s/versions.html"
  printf 'MAC-%s\n' "$V" > "$s/dist/kosmos-$V-arm64.tar.gz"; printf 'LINUX-%s\n' "$V" > "$s/dist/kosmos-$V-linux-x64.tar.gz"
  printf 'INSTALLER-%s KOSMOS_READONLY_APP\n' "$V" > "$s/setup-staging"
  local m l i; m="$(sha < "$s/dist/kosmos-$V-arm64.tar.gz")"; l="$(sha < "$s/dist/kosmos-$V-linux-x64.tar.gz")"; i="$(sha < "$s/setup-staging")"
  printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-arm64.tar.gz","setup_sha256":"%s"}\n' "$V" "$m" "$V" "$i" > "$s/dist/latest-staging.json"
  printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-linux-x64.tar.gz"}\n' "$V" "$l" "$V" > "$s/dist/latest-linux-staging.json"
  git -C "$s" add -A; git -C "$s" commit -qm "$V: the staging pointer"; git -C "$s" push -q origin HEAD:main 2>/dev/null
  git -C "$s" branch -q -u origin/main 2>/dev/null
  MS="${m:0:12}" LS="${l:0:12}" IS="${i:0:12}" NC="$(git -C "$s" rev-parse --short HEAD)" S="$s" O="$o"
}
go() {   # runs the wrapper with the fixture's approved values; extra arguments are appended
  : > "$STUB_ARGS"; : > "$STUB_DEPLOYS"
  out="$(bash "$RUN" --site "$S" --version "$V" --sha "$MS" --linux-sha "$LS" --setup-sha "$IS" --commit "$NC" --approval "test GO naming $V" "$@" 2>&1)"; rc=$?
  last="$(printf '%s\n' "$out" | tail -n 1)"
}
prod_untouched() { [ "$(git -C "$O" show main:dist/latest.json)" = '{"version":"1.0.0"}' ]; }

# ---- 1. a hold ENDS the run at once, exit 20, and the last line names the gate ----
newsite hold; export STUB_MODE=hold
t0=$(date +%s); go; t1=$(date +%s)
[ "$rc" = 20 ] && pass "hold: exit 20" || bad "hold: exit $rc (want 20): $out"
has "$last" "PROMOTE-HELD $V:" && has "$last" "agent-spawn gate could not run here" && pass "hold: last line names the gate: $last" || bad "hold: last line is '$last'"
[ $((t1 - t0)) -lt 60 ] && pass "hold: ended in $((t1 - t0)) s" || bad "hold: took $((t1 - t0)) s"
[ ! -s "$STUB_DEPLOYS" ] && prod_untouched && pass "hold: nothing deployed or pushed" || bad "hold: something was deployed or pushed"
has "$(cat "$STUB_ARGS")" "--version $V --sha $MS" && ! has "$(cat "$STUB_ARGS")" "--force" && pass "hold: promote-channel got --version and --sha, no --force" || bad "hold: channel args were '$(cat "$STUB_ARGS")'"

# ---- 2. a PARTIAL (exit 3) holds too ----
export STUB_MODE=partial; go
[ "$rc" = 20 ] && has "$last" "PROMOTE-HELD $V:" && has "$last" "PARTIAL" && pass "partial: held, gate named" || bad "partial: rc $rc, last '$last'"

# ---- 3. a refusal is not a hold ----
export STUB_MODE=refuse; go
[ "$rc" = 21 ] && has "$last" "PROMOTE-REFUSED $V" && has "$last" "REFUSING" && pass "refuse: exit 21, named" || bad "refuse: rc $rc, last '$last'"

# ---- 4. CONTROL: a passing promote commits, pushes and deploys ----
export STUB_MODE=pass; go
[ "$rc" = 0 ] && has "$last" "PROMOTE-DONE $V" && pass "pass: exit 0, PROMOTE-DONE" || bad "pass: rc $rc: $out"
[ -s "$STUB_DEPLOYS" ] && pass "pass: deployed" || bad "pass: not deployed"
has "$(git -C "$O" show main:dist/latest.json)" "\"version\":\"$V\"" && has "$(git -C "$O" show main:dist/latest-linux.json)" "\"version\":\"$V\"" \
  && pass "pass: both pointers pushed to origin" || bad "pass: origin does not carry the promoted pointers"

# ---- 5. a second run after a promote does not run the gates again ----
go
[ "$rc" = 0 ] && [ ! -s "$STUB_ARGS" ] && pass "rerun: gates not run again, exit 0" || bad "rerun: rc $rc, channel args '$(cat "$STUB_ARGS")'"

# ---- 6. a deploy failure after the promote is UNFINISHED, not done ----
newsite deployfail; export STUB_MODE=pass STUB_DEPLOY_RC=1; go; unset STUB_DEPLOY_RC
[ "$rc" = 23 ] && has "$last" "PROMOTE-UNFINISHED $V" && pass "deploy failed: exit 23, UNFINISHED" || bad "deploy failed: rc $rc, last '$last'"

# ---- 7. the approved bytes are checked before any gate runs (each with the passing run above as its control) ----
newsite wrongsha; export STUB_MODE=pass
GOOD="$MS"; MS="0000000000ab"; go; MS="$GOOD"
[ "$rc" = 22 ] && has "$last" "PROMOTE-STOPPED $V" && [ ! -s "$STUB_ARGS" ] && pass "wrong Mac sha: stopped before the gates" || bad "wrong Mac sha: rc $rc, last '$last'"
GOOD="$LS"; LS="0000000000ab"; go; LS="$GOOD"
[ "$rc" = 22 ] && has "$last" "Linux" && [ ! -s "$STUB_ARGS" ] && pass "wrong Linux sha: stopped before the gates" || bad "wrong Linux sha: rc $rc, last '$last'"
GOOD="$IS"; IS="0000000000ab"; go; IS="$GOOD"
[ "$rc" = 22 ] && has "$last" "setup_sha256" && [ ! -s "$STUB_ARGS" ] && pass "wrong installer sha: stopped before the gates" || bad "wrong installer sha: rc $rc, last '$last'"
printf 'tampered\n' > "$S/dist/kosmos-$V-arm64.tar.gz"; go
[ "$rc" = 22 ] && has "$last" "does not hash to" && [ ! -s "$STUB_ARGS" ] && pass "tarball on disk not the approved bytes: stopped" || bad "tampered tarball: rc $rc, last '$last'"

# ---- 8. a dirty site checkout stops it; an edited versions.html is reset only when origin has the entry ----
newsite dirty; export STUB_MODE=hold
echo stray > "$S/stray.txt"; go; rm -f "$S/stray.txt"
[ "$rc" = 22 ] && has "$last" "not clean" && pass "dirty site: stopped" || bad "dirty site: rc $rc, last '$last'"
echo '<article id="v9-9-9">12:00</article>' > "$S/versions.html"; go
[ "$rc" = 20 ] && git -C "$S" diff --quiet -- versions.html && pass "versions.html edited, origin has v9-9-9: reset, run went on (to the hold)" || bad "versions.html reset: rc $rc, last '$last'"
newsite noentry; export STUB_MODE=hold
echo "<p>no entries</p>" > "$S/versions.html"; git -C "$S" commit -qam "no entry"; git -C "$S" push -q origin HEAD:main 2>/dev/null
echo '<article id="v9-9-9">12:00</article>' > "$S/versions.html"; go
[ "$rc" = 22 ] && has "$last" "real edit" && pass "versions.html edited, origin has no entry: stopped, edit kept" || bad "no entry: rc $rc, last '$last'"

# ---- 9. usage: --force needs --hand-check, and passes both to promote-channel ----
newsite force; export STUB_MODE=hold
go --force; [ "$rc" = 2 ] && [ ! -s "$STUB_ARGS" ] && pass "--force without --hand-check: usage error" || bad "--force alone: rc $rc"
go --force --hand-check "spawned a Claude agent on a board running $V by hand"
has "$(cat "$STUB_ARGS")" "--force --hand-check spawned a Claude agent" && pass "--force --hand-check reach promote-channel" || bad "force args were '$(cat "$STUB_ARGS")'"

[ "$fail" = 0 ] && echo "test-promote-run-10350: all passed" || echo "test-promote-run-10350: FAILED"
exit "$fail"
