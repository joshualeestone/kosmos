#!/bin/bash
# kosmos#7349: release.sh runs step 1b-ii's What's New checks BEFORE it marks the cut, claims the machine or waits, so a
# pool left behind by a prod promote stops the cut in seconds with nothing claimed. Runs a copy of release.sh in a folder
# that is not a git repo, with stand-ins for the two node tools (the tools themselves are tested in
# tools.whats-new-pool-sync-5713.test.js and the whats-new-check tests); this tests release.sh's wiring only.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-whats-new-early-7349.XXXXXX")"
trap 'rm -rf "$T"' EXIT
fail=0
pass() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fail=1; }
has() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }

# The site: a git checkout with a bare origin and no freeze marker, so pointer_freeze_refuse lets the cut through.
S="$T/site"; mkdir -p "$S/dist"; git init -q --initial-branch=main "$S"
git -C "$S" config user.email t@t; git -C "$S" config user.name t
printf '{}\n' > "$S/dist/latest.json"; git -C "$S" add -A; git -C "$S" commit -q -m site
git init -q --bare "$T/site-origin.git"; git -C "$S" remote add origin "$T/site-origin.git"; git -C "$S" push -q origin main

RS="$T/release-sandbox"; mkdir -p "$RS/tools/lib"
cp "$HERE/release.sh" "$RS/tools/"; cp "$HERE"/lib/*.sh "$RS/tools/lib/"; cp "$HERE/../package.json" "$RS/"
git -C "$RS" rev-parse --git-dir >/dev/null 2>&1 && { echo "FAIL  the release sandbox is inside a git repo; refusing to run release.sh"; exit 1; }
# Stand-ins. Each records its first word and how many run markers exist at the moment it is called, so the order
# (before kosmos_mark_run) is read from the run itself, not from line numbers.
for tool in whats-new-check whats-new-pool; do
  cat > "$RS/tools/$tool.js" <<EOF
const fs = require('fs');
const dir = process.env.KOSMOS_RUN_MARKER_DIR;
let n = 0; try { n = fs.readdirSync(dir).length; } catch {}
fs.appendFileSync(process.env.STUB_LOG, '$tool ' + process.argv[2] + ' markers=' + n + '\n');
// kosmos#7617: release.sh also runs the pool's build, offline, into --out and compares its highlights with the
// committed list. The build writes the sandbox's list (fresh), or another one under STUB_BUILD_STALE=1, and exits 0;
// STUB_RC_* stays the prod-check's answer.
if ('$tool' === 'whats-new-pool' && process.argv[2] === 'build') {
  const out = (process.argv.find((a) => a.startsWith('--out=')) || '').slice(6);
  const list = JSON.parse(fs.readFileSync(process.env.STUB_LIST, 'utf8'));
  if (process.env.STUB_BUILD_STALE) list.highlights.push({ title: 'merged after the list was built' });
  fs.writeFileSync(out, process.env.STUB_BUILD_EMPTY ? '' : JSON.stringify(list));
  process.exit(0);
}
const rc = Number(process.env['STUB_RC_' + '$tool'.replace(/-/g, '_')] || 0);
if (rc) process.stderr.write('$tool stand-in refuses (' + rc + ')\n');
else { process.stdout.write('$tool stand-in: 2 highlight(s) passing line\n'); process.stderr.write('$tool stand-in pass-time note\n'); }   // as the real tools can on a pass
process.exit(rc);
EOF
done
# The committed list the build stand-in reproduces (only its highlights are compared).
mkdir -p "$RS/web"; printf '{"version":"0.0.0","highlights":[{"title":"one"},{"title":"two"}]}\n' > "$RS/web/whats-new.json"
CURV="$(sed -n 's/.*"version":[[:space:]]*"\([0-9.]*\)".*/\1/p' "$HERE/../package.json" | head -1)"
# The next version by release.sh's own rule: at a patch of 99 or more, the next line at .00 (#8254: 0.7.99 asked for
# 0.7.100, refused before the cut home). The same NEXTV-RULE line is in tools/test-pointer-freeze.sh, which checks they match.
_cm="${CURV%.*}"; _cp=$(( 10#${CURV##*.} )); if [ "$_cp" -ge 99 ]; then NEXTV="${_cm%.*}.$(( 10#${_cm##*.} + 1 )).00"; else NEXTV="$_cm.$(printf '%02d' $(( _cp + 1 )))"; fi   # NEXTV-RULE (#8254)

run() {  # <check rc> <pool rc> [env...] : sets RC, OUT, LOG; each run gets a fresh HOME, TMPDIR and marker dir
  local crc="$1" prc="$2"; shift 2
  local sb="$T/run.$RANDOM$RANDOM"; mkdir -p "$sb/home" "$sb/tmp"
  : > "$sb/stub.log"
  # Every KOSMOS_* and AGENT_WORKFORCE_* the caller carries is dropped first: a hotfix cut exports
  # KOSMOS_CUT_NO_WHATS_NEW=1 and its step 3 runs this file, and an inherited opt-out (or KOSMOS_CUT_LIVE_HOME=1) would
  # turn the arms red with nothing wrong. Then only what these arms need is put back:
  # KOSMOS_HARNESS_IGNORE_CUT=1, or inside a real cut the copy refuses as "a second cut"; the harness, light-side and
  # pre-push bypasses, or a test-install.sh another agent runs makes it refuse or wait (as tools.release-gate.test.js
  # found, #3619). The arm under test passes its own KOSMOS_CUT_NO_WHATS_NEW after these.
  local v drop=(-u KOSMOS_CUT_NO_WHATS_NEW)   # never empty: bash 3.2 under set -u calls "${drop[@]}" of () unbound
  for v in $(compgen -e | grep -E '^(KOSMOS_|AGENT_WORKFORCE_)'); do drop+=(-u "$v"); done
  env "${drop[@]}" HOME="$sb/home" TMPDIR="$sb/tmp" KOSMOS_SITE="$S" KOSMOS_HARNESS_IGNORE_CUT=1 \
    KOSMOS_CUT_IGNORE_HARNESS=1 KOSMOS_CUT_IGNORE_SIDE=1 KOSMOS_CUT_IGNORE_PREPUSH=1 \
    KOSMOS_RUN_MARKER_DIR="$sb/markers" STUB_LOG="$sb/stub.log" STUB_LIST="$RS/web/whats-new.json" \
    STUB_RC_whats_new_check="$crc" STUB_RC_whats_new_pool="$prc" "$@" \
    bash "$RS/tools/release.sh" "$NEXTV" > "$sb/out" 2>&1
  RC=$?; OUT="$(cat "$sb/out")"; LOG="$(cat "$sb/stub.log")"; SB="$sb"
}
marked() { [ -n "$(ls -A "$SB/markers" 2>/dev/null)" ]; }
home_made() { [ -d "$SB/tmp/kosmos-cut-home" ]; }
STOP="stopped before marking the cut or claiming the machine (kosmos#7349)"

# prod is newer than the pool records (prod-check exits 3): stopped early, nothing marked, no cut home.
run 0 3
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && has "$OUT" "whats-new-pool.js build $NEXTV" && has "$OUT" "whats-new-pool stand-in refuses (3)" \
  && has "$LOG" "whats-new-pool prod-check markers=0" \
  && ! marked && ! home_made; } \
  && pass "a pool behind prod stops the cut before it marks itself: no marker, no claim, no cut home" \
  || bad "pool behind prod (rc=$RC): log=[$LOG] marked=$(marked && echo y || echo n) out=$(printf '%s' "$OUT" | tail -3)"

# the highlights file is not for this version (whats-new-check refuses): stopped early too, prod-check never asked.
run 1 0
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && has "$OUT" "whats-new-check stand-in refuses (1)" && has "$OUT" "Otherwise fix what it names" \
  && has "$LOG" "whats-new-check $NEXTV markers=0" && ! has "$LOG" "prod-check" && ! marked && ! home_made; } \
  && pass "highlights not for this version: stopped before the marker, prod not asked" \
  || bad "highlights refusal (rc=$RC): log=[$LOG] out=$(printf '%s' "$OUT" | tail -3)"

# a broken pool or tool (any other exit) refuses, as at 1b-ii.
run 0 2
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && ! marked; } && pass "a broken pool or tool (exit 2) stops the cut early" \
  || bad "broken pool (rc=$RC): out=$(printf '%s' "$OUT" | tail -3)"

# CONTROL: both pass. The early check lets the cut on: it marks itself and makes its cut home (and dies later, at
# step 1, because the sandbox is not a git checkout).
run 0 0
{ ! has "$OUT" "$STOP" && has "$LOG" "whats-new-pool prod-check markers=0" && home_made; } \
  && pass "CONTROL: a current pool goes on past the early check (asked before the marker, then the cut home is made)" \
  || bad "CONTROL current pool (rc=$RC): log=[$LOG] home=$(home_made && echo y || echo n) out=$(printf '%s' "$OUT" | tail -3)"
{ has "$OUT" "highlight(s) passing line" || has "$OUT" "pass-time note"; } && bad "the early check printed the tools' passing output (1b-ii prints it)" \
  || pass "the early check is quiet when it passes, stdout and a pass-time stderr note alike"

# kosmos#7617: a list that is no longer what the pool builds stops the cut early too, after prod-check passed.
run 0 0 STUB_BUILD_STALE=1
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && has "$OUT" "is not what release/whats-new-pool.json builds for $NEXTV" \
  && has "$LOG" "whats-new-pool build markers=0" && ! marked && ! home_made; } \
  && pass "a list the pool no longer builds stops the cut before it marks itself (kosmos#7617)" \
  || bad "stale list (rc=$RC): log=[$LOG] out=$(printf '%s' "$OUT" | tail -3)"

# ...and a list that cannot be read is said as that, not as a stale list (review 2).
run 0 0 STUB_BUILD_EMPTY=1
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && has "$OUT" "could not compare web/whats-new.json" \
  && ! has "$OUT" "is not what release/whats-new-pool.json builds" && has "$LOG" "whats-new-pool build markers=0" \
  && ! marked && ! home_made; } \
  && pass "an unreadable build is could-not-compare, not stale" \
  || bad "unreadable build (rc=$RC): out=$(printf '%s' "$OUT" | tail -3)"

# prod could not be read (exit 4): goes on, as at 1b-ii, and the early run does not print 1b-ii's NOTE.
run 0 4
{ ! has "$OUT" "$STOP" && home_made && ! has "$OUT" "could not read what prod" && ! has "$OUT" "stand-in refuses (4)"; } \
  && pass "prod unreadable (exit 4): the cut goes on, its reason and the NOTE left to step 1b-ii" \
  || bad "prod unreadable (rc=$RC): out=$(printf '%s' "$OUT" | tail -3)"

# the hotfix opt-out skips it, as it skips 1b-ii: neither tool is run.
run 1 3 KOSMOS_CUT_NO_WHATS_NEW=1 KOSMOS_CUT_NO_WHATS_NEW_WHY="a fix with nothing to announce"
{ ! has "$OUT" "$STOP" && [ -z "$LOG" ] && home_made; } && pass "KOSMOS_CUT_NO_WHATS_NEW=1 skips the early check (neither tool run)" \
  || bad "opt-out (rc=$RC): log=[$LOG] out=$(printf '%s' "$OUT" | tail -3)"

# kosmos#10252: the opt-out with no reason is refused, before the marker; a reason of spaces is no reason.
WHYSTOP="KOSMOS_CUT_NO_WHATS_NEW=1 needs its reason (kosmos#10252)"
run 0 0 KOSMOS_CUT_NO_WHATS_NEW=1
{ [ "$RC" != 0 ] && has "$OUT" "$WHYSTOP" && has "$OUT" "KOSMOS_CUT_NO_WHATS_NEW_WHY=" && has "$OUT" "whats-new-pool.js build $NEXTV" \
  && [ -z "$LOG" ] && ! marked && ! home_made; } \
  && pass "the opt-out with no reason is refused before the cut marks itself (kosmos#10252)" \
  || bad "opt-out, no reason (rc=$RC): log=[$LOG] out=$(printf '%s' "$OUT" | tail -3)"
run 0 0 KOSMOS_CUT_NO_WHATS_NEW=1 KOSMOS_CUT_NO_WHATS_NEW_WHY="   "
{ [ "$RC" != 0 ] && has "$OUT" "$WHYSTOP" && ! marked && ! home_made; } \
  && pass "a reason that is only spaces is no reason" || bad "opt-out, blank reason (rc=$RC): out=$(printf '%s' "$OUT" | tail -3)"
# CONTROLS: with a reason the same cut goes on (the arm above), and a reason alone, without the opt-out, changes nothing.
run 0 3 KOSMOS_CUT_NO_WHATS_NEW_WHY="a reason with no opt-out"
{ [ "$RC" != 0 ] && has "$OUT" "$STOP" && ! has "$OUT" "$WHYSTOP" && ! marked; } \
  && pass "CONTROL: a reason without the opt-out skips nothing (a pool behind prod still stops the cut)" \
  || bad "reason without opt-out (rc=$RC): out=$(printf '%s' "$OUT" | tail -3)"

# Step 1b-ii cannot be reached without a real cut, so its wiring is pinned structurally: it runs the same function.
awk '/step "== 1b-ii\. the What/{s=1} /step "== 1c\./{exit} s&&/^[ \t]*whats_new_gate note \|\| exit 1$/{print "wired"; exit}' "$HERE/release.sh" | grep -q wired \
  && pass "step 1b-ii runs whats_new_gate (the same checks), refusing on it" || bad "step 1b-ii no longer runs whats_new_gate note || exit 1"

# The promote's hint (kosmos#7349): said on a Mac prod promote, pinned structurally (a promote needs a full fixture,
# tools/test-staging-channel-2036.sh): inside the non-Windows branch, after the PROMOTED line.
awk '/promote-channel: PROMOTED \$V to prod/{p=1} p&&/whats-new-pool\.js build/{print "hint"; exit} p&&/^fi$/{exit}' "$HERE/promote-channel.sh" | grep -q hint \
  && pass "promote-channel.sh names the pool build after a Mac prod promote" || bad "promote-channel.sh: the pool-build hint is missing from the Mac branch"
# ...and not on a rollback, where prod-check passes and a build records nothing: the hint line is guarded by ALLOW_OLDER.
grep -qE '^[[:space:]]*\[ "\$ALLOW_OLDER" = 1 \] \|\| echo "promote-channel: NEXT, once the deploy serves' "$HERE/promote-channel.sh" \
  && pass "the promote hint is skipped on a rollback (--allow-older)" || bad "promote-channel.sh: the pool-build hint is not guarded by ALLOW_OLDER"

# A prod cut moves prod as a promote does, so it names the build too: inside its final prod block.
awk '/^if \[ "\$CUT_CHANNEL" = prod \]; then$/{p=1; h=0} p&&/whats-new-pool\.js build/{h=1} p&&/bash "\$MAIN_REPO\/tools\/post-release-notes\.sh"/{if(h)print "hint"; exit}' "$HERE/release.sh" | grep -q hint \
  && pass "a prod cut names the pool build at its end, before the release notes" || bad "release.sh: the prod cut's pool-build hint is missing"

if [ "$fail" = 0 ]; then echo "test-whats-new-early-7349: ALL PASS"; else echo "test-whats-new-early-7349: FAILURES above"; exit 1; fi
