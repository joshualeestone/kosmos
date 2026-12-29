#!/bin/bash
# connector_verbs_check (#718): the bundle build refuses a connector without
# mac-request once the phone-notifications gate is open, and only notes it in
# one line while the gate is closed.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
. tools/lib/connector-verbs.sh
FAILS=0; PASSES=0; RETRIES=0; ON_PURPOSE=0; ok(){ echo "PASS  $1"; PASSES=$((PASSES+1)); }; bad(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
T="$(mktemp -d "${TMPDIR:-/tmp}/connector-verbs.XXXXXX")"; trap 'rm -rf "$T"' EXIT; trap 'exit 130' INT TERM

# Stand-in connectors: one that knows mac-request, one that answers like a pre-#103 build.
NEW="$T/new-tunnel"; printf '#!/bin/sh\n[ "$1" = mac-request ] && [ "$2" = --help ] && exit 0\nexit 3\n' > "$NEW"; chmod +x "$NEW"
OLD="$T/old-tunnel"; printf '#!/bin/sh\necho "error: unrecognized subcommand '"'"'$1'"'"'" >&2\nexit 2\n' > "$OLD"; chmod +x "$OLD"
OPEN="$T/open.js"; printf "const x = 1;\nconst PHONE_APP_CAN_RECEIVE = true;\nlet available = PHONE_APP_CAN_RECEIVE;\n" > "$OPEN"
SHUT="$T/shut.js"; printf "const PHONE_APP_CAN_RECEIVE = false;\n" > "$SHUT"

# #4678: the arms below test which REASON the check gives, on stand-ins that answer at once. If the only
# outcome is the probe's own timeout sentence, the box never ran the stand-in within the bound (reported on
# #4678 from a loaded box, not reproduced here: a stand-in that exits at once reached the 20 s bound), which
# says nothing about the reason.
# Run it again then, and only then: any other outcome is judged on the first try, so a wrong reason or a
# noisy line can never be retried away. ONE rerun at most (Liu Kang, m3843), printed and counted: two
# timeouts in a row are judged as a timeout, so a stand-in that really hangs still fails its arm.
# The match is the check's own framing of the probe's reason ("for 'mac-request' (it did not answer within N
# seconds), and" with the gate open, "for mac-request (...seconds);" with it closed). A connector's own stderr
# lands inside "(running it exited N (...))" instead, so it cannot start a rerun. Every reason arm below also
# names its own reason, so a stand-in that times out on BOTH tries fails its arm rather than passing on words
# the timeout sentence shares with it.
# VERBS_RERUN_CLEARS names a file removed before the rerun and VERBS_RERUN_SECONDS a bound for it; only the
# arms that test the rerun itself set them. Sets VRC (the check's status) and leaves its stderr in $T/err.
TIMEOUT_RE="for '?mac-request'? [(]it did not answer within [0-9]+ seconds[)](, and|;)"
verbs_try() {
  connector_verbs_check "$1" "$2" 2>"$T/err"; VRC=$?
  [ "$(wc -l < "$T/err" | tr -d ' ')" = 1 ] && grep -Eq "$TIMEOUT_RE" "$T/err" || return 0
  RETRIES=$((RETRIES + 1)); echo "RETRY $(basename "$1") with $(basename "$2"): timed out once; running it once more"
  [ -n "${VERBS_RERUN_CLEARS:-}" ] && rm -f "$VERBS_RERUN_CLEARS"
  CONNECTOR_PROBE_SECONDS="${VERBS_RERUN_SECONDS:-${CONNECTOR_PROBE_SECONDS:-}}" connector_verbs_check "$1" "$2" 2>"$T/err"; VRC=$?
}
# The same one rerun for the arms that call the probe directly: only when its WHOLE answer is the probe's
# own timeout line. Those arms still require their own answer ("exited 142", "old"), so a second timeout
# fails them.
PROBE_TIMEOUT_RE='^unknown: it did not answer within [0-9]+ seconds$'

verbs_try "$NEW" "$OPEN"; [ "$VRC" = 0 ] && [ ! -s "$T/err" ] && ok "gate open, connector knows mac-request: goes on silently" || bad "a good connector with the gate open was refused or noisy: $(cat "$T/err")"
verbs_try "$NEW" "$SHUT"; [ "$VRC" = 0 ] && [ ! -s "$T/err" ] && ok "gate closed, connector knows mac-request: goes on silently" || bad "a good connector with the gate closed was refused or noisy: $(cat "$T/err")"

verbs_try "$OLD" "$OPEN"; [ "$VRC" = 0 ] && bad "gate open with an old connector was NOT refused" || { grep -q "does not know 'mac-request'" "$T/err" && grep -q "build-tunnel-release.sh" "$T/err" && ok "gate open, old connector: refused, naming the verb and the rebuild" || bad "wrong refusal for an old connector: $(cat "$T/err")"; }

verbs_try "$OLD" "$SHUT"
if [ "$VRC" = 0 ]; then
  n="$(wc -l < "$T/err" | tr -d ' ')"
  [ "$n" = 1 ] && grep -q "predates mac-request, so the Plus standing refresh and update announce stay unsigned-broken as before (#3626)" "$T/err" && ok "gate closed, old connector: goes on with exactly one line saying what stays inactive" || bad "the closed-gate note is not one calm line ($n lines): $(cat "$T/err")"
else bad "gate closed with an old connector was refused; it must only note it"; fi

# The gate line must be read exactly; anything else refuses rather than guessing.
printf "const PHONE_APP_CAN_RECEIVE = process.env.X === '1';\n" > "$T/odd.js"
connector_verbs_check "$NEW" "$T/odd.js" 2>"$T/err" && bad "an unreadable gate line was accepted" || { grep -q "cannot read the phone-notifications ship gate" "$T/err" && ok "a reworded gate line refuses, naming the line it expects" || bad "wrong reason for an unreadable gate: $(cat "$T/err")"; }
connector_verbs_check "$NEW" "$T/nowhere.js" 2>"$T/err" && bad "a missing gate file was accepted" || { grep -q "cannot read the phone-notifications ship gate" "$T/err" && ok "a missing gate file refuses, for that reason" || bad "wrong reason for a missing gate file: $(cat "$T/err")"; }

# A connector that cannot be run is not evidence it is old: its own reason, never "rebuild the relay".
NOX="$T/noexec-tunnel"; cp "$NEW" "$NOX"; chmod -x "$NOX"
verbs_try "$NOX" "$OPEN"; [ "$VRC" = 0 ] && bad "gate open, a non-executable connector was accepted" || { grep -q "could not check" "$T/err" && grep -q "not executable" "$T/err" && ! grep -q "build-tunnel-release" "$T/err" && ok "gate open, a non-executable connector refuses as unrunnable, not as old" || bad "wrong reason for a non-executable connector: $(cat "$T/err")"; }
CRASH="$T/crash-tunnel"; printf '#!/bin/sh\necho "Segmentation fault" >&2\nexit 139\n' > "$CRASH"; chmod +x "$CRASH"
verbs_try "$CRASH" "$OPEN"; [ "$VRC" = 0 ] && bad "gate open, a crashing connector was accepted" || { grep -q "exited 139" "$T/err" && ! grep -q "does not know" "$T/err" && ok "gate open, a crash refuses naming its exit, not as old" || bad "wrong reason for a crash: $(cat "$T/err")"; }
verbs_try "$CRASH" "$SHUT"; if [ "$VRC" = 0 ]; then [ "$(wc -l < "$T/err" | tr -d ' ')" = 1 ] && grep -q "could not check" "$T/err" && grep -q "exited 139" "$T/err" && ! grep -Eq "$TIMEOUT_RE" "$T/err" && grep -q "stay unsigned-broken as before" "$T/err" && ok "gate closed, a crash is one line and the build goes on" || bad "closed-gate crash note wrong: $(cat "$T/err")"; else bad "gate closed, a crashing connector was refused"; fi
EXIT2="$T/other-exit2"; printf '#!/bin/sh\necho "error: the argument --coordinator is required" >&2\nexit 2\n' > "$EXIT2"; chmod +x "$EXIT2"
verbs_try "$EXIT2" "$OPEN"; [ "$VRC" = 0 ] && bad "an exit 2 without unrecognized subcommand was accepted" || { grep -q "could not check" "$T/err" && grep -q "running it exited 2 " "$T/err" && ! grep -Eq "$TIMEOUT_RE" "$T/err" && ok "exit 2 for another reason is not read as old" || bad "exit 2 misread: $(cat "$T/err")"; }
HANG="$T/hang-tunnel"; printf '#!/bin/sh\nexec perl -e "select(undef, undef, undef, 300)"\n' > "$HANG"; chmod +x "$HANG"
start=$(date +%s); CONNECTOR_PROBE_SECONDS=2 connector_verbs_check "$HANG" "$OPEN" 2>"$T/err"; took=$(( $(date +%s) - start ))
# #4678: bounded means it returned well before the stand-in's own 300 s wait, with the 2 s timeout named.
# The limit is 30 s, not the old 10: 10 was a guess at the box's speed that a busy box broke without the
# bound failing, while 30 still catches a 2 s bound armed about fifteen times too long.
[ "$took" -lt 30 ] && grep -q "could not check" "$T/err" && grep -q "did not answer within 2 seconds" "$T/err" && ok "a hanging connector is cut off by the bound (${took}s) and refused as unrunnable" || bad "a hang was not bounded (${took}s): $(cat "$T/err")"
# A bound of 0 or junk must not switch the bound off (perl's alarm 0 means "no alarm").
for v in 0 00 -3 abc 2.5 ""; do [ "$(CONNECTOR_PROBE_SECONDS="$v" connector_probe_seconds)" = 20 ] || bad "CONNECTOR_PROBE_SECONDS='$v' was not replaced by 20"; done
[ "$(CONNECTOR_PROBE_SECONDS=7 connector_probe_seconds)" = 7 ] && [ "$(unset CONNECTOR_PROBE_SECONDS; connector_probe_seconds)" = 20 ] && ok "the bound: 0, 00, negative, junk and empty fall back to 20; a positive whole number is kept" || bad "the bound sanitiser is wrong"
# A connector that exits 142 by itself is not reported as a timeout.
E142="$T/exit142-tunnel"; printf '#!/bin/sh\nexit 142\n' > "$E142"; chmod +x "$E142"
p142="$(connector_mac_request_probe "$E142")"
if printf '%s\n' "$p142" | grep -Eqx "$PROBE_TIMEOUT_RE"; then
  RETRIES=$((RETRIES + 1)); echo "RETRY exit142-tunnel (probe): timed out once; running it once more"
  p142="$(connector_mac_request_probe "$E142")"
fi
case "$p142" in *"exited 142"*) ok "a connector's own exit 142 is not read as a timeout" ;; *) bad "exit 142 misread: $p142" ;; esac

# A connector whose CHILD hangs (no exec): the bound must kill the whole group, not only the shell.
# #4678: the proof needs the child to EXIST before the bound fires. On a busy box the bound can fire before
# the stand-in has even forked, and then nothing was tested. So if the stand-in recorded no child AND the
# check's outcome is the timeout sentence, the arm runs once more (ONE rerun, printed and counted), and is
# judged only once the child exists. No child and some OTHER outcome is judged at once; no child twice is
# "could not tell", a failure, never a pass. Only the pid the stand-in wrote is signalled, and only after ps
# shows it is that stand-in's sleep.
child_hang_arm() {  # child_hang_arm <stand-in> <label> <bound seconds> [a file to remove before the rerun]
  local stand="$1" label="$2" b="$3" clears="${4:-}" i=1 start took pid n
  while :; do
    rm -f "$T/kid.pid"
    start=$(date +%s); CONNECTOR_PROBE_SECONDS="$b" connector_verbs_check "$stand" "$OPEN" 2>"$T/err"; took=$(( $(date +%s) - start ))
    [ -s "$T/kid.pid" ] && break
    grep -Eq "$TIMEOUT_RE" "$T/err" || { bad "$label: the stand-in recorded no child and the check did not time out: $(cat "$T/err")"; return; }
    [ "$i" -ge 2 ] && { bad "$label: could not tell: the stand-in did not record its child before the $b s bound, twice (a busy box), so the bound was not tested"; return; }
    RETRIES=$((RETRIES + 1)); echo "RETRY $label: the stand-in did not record its child before the bound; running it once more"
    [ -n "$clears" ] && rm -f "$clears"
    i=$((i + 1))
  done
  [ "$took" -lt 30 ] && grep -q "did not answer within $b seconds" "$T/err" && ok "$label: a connector whose child hangs is also cut off (${took}s), naming the time limit" || bad "$label: a hanging child was not bounded (${took}s): $(cat "$T/err")"
  pid="$(cat "$T/kid.pid")"
  # The group was SIGKILLed, but the timeout wrapper waits only for the stand-in's shell, so the killed wait can still be
  # exiting for a moment on a busy box. Up to 5 s for it to go; a real leak is the 300 s wait, still there.
  n=0; while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n + 1)); done
  if kill -0 "$pid" 2>/dev/null; then
    bad "$label: the hung connector's child outlived the bound"
    /bin/ps -o command= -p "$pid" 2>/dev/null | grep -qF 'select(undef, undef, undef, 300)' && kill "$pid" 2>/dev/null   # the stand-in's own wait (kosmos#6730), so a reused pid is never killed
  else ok "$label: the timed-out connector's child process is gone too"; fi
}
KID="$T/child-hang-tunnel"; printf '#!/bin/sh\nperl -e "select(undef, undef, undef, 300)" &\necho $! > "%s"\nwait\n' "$T/kid.pid" > "$KID"; chmod +x "$KID"
# A 5 s bound: this arm only needs the child to EXIST before the bound fires (the HANG arm above covers the
# 2 s bound itself), so it gets room a busy box's scheduling needs.
child_hang_arm "$KID" "child hang" 5

# #4678, the rerun itself. Each stand-in hangs while a marker file the TEST made exists, and the test removes
# it before the rerun, so the first try times out and the second answers whatever the box's speed (a marker
# the stand-in had to write itself would depend on the very scheduling this card is about). Each arm also
# checks that exactly one rerun happened.
SLOWCRASH="$T/slow-once-crash"; : > "$T/sc.slow"
printf '#!/bin/sh\n[ -e "%s" ] && exec perl -e "select(undef, undef, undef, 300)"\necho "Segmentation fault" >&2\nexit 139\n' "$T/sc.slow" > "$SLOWCRASH"; chmod +x "$SLOWCRASH"
r0=$RETRIES; CONNECTOR_PROBE_SECONDS=1 VERBS_RERUN_SECONDS=20 VERBS_RERUN_CLEARS="$T/sc.slow" verbs_try "$SLOWCRASH" "$OPEN"; ON_PURPOSE=$((ON_PURPOSE + RETRIES - r0))
[ $((RETRIES - r0)) = 1 ] && [ "$VRC" != 0 ] && grep -q "exited 139" "$T/err" && ok "a stand-in that timed out once is run once more and judged on its real answer" || bad "a first-run timeout was not rerun once and judged on the real answer ($((RETRIES - r0)) reruns): $(cat "$T/err")"
ALWAYS="$T/always-slow"; printf '#!/bin/sh\nexec perl -e "select(undef, undef, undef, 300)"\n' > "$ALWAYS"; chmod +x "$ALWAYS"
r0=$RETRIES; CONNECTOR_PROBE_SECONDS=1 verbs_try "$ALWAYS" "$OPEN"; ON_PURPOSE=$((ON_PURPOSE + RETRIES - r0))
[ $((RETRIES - r0)) = 1 ] && [ "$VRC" != 0 ] && grep -q "did not answer within 1 seconds" "$T/err" && ok "CONTROL: a stand-in that times out every try is rerun exactly once and still refuses, naming the timeout" || bad "an always-timing-out stand-in was not refused after exactly one rerun ($((RETRIES - r0)) reruns): $(cat "$T/err")"
SLOWKID="$T/slow-once-child-hang"; : > "$T/sk.slow"
printf '#!/bin/sh\n[ -e "%s" ] && exec perl -e "select(undef, undef, undef, 300)"\nperl -e "select(undef, undef, undef, 300)" &\necho $! > "%s"\nwait\n' "$T/sk.slow" "$T/kid.pid" > "$SLOWKID"; chmod +x "$SLOWKID"
# A 5 s bound here: the arm tests the rerun, not the 2 s bound (the KID arm above does), and its rerun is
# spent on purpose, so its second try gets more room than a busy box's scheduling needs.
r0=$RETRIES; child_hang_arm "$SLOWKID" "child hang, slow first run" 5 "$T/sk.slow"; ON_PURPOSE=$((ON_PURPOSE + RETRIES - r0))
[ $((RETRIES - r0)) = 1 ] && ok "child hang, slow first run: exactly one rerun" || bad "child hang, slow first run: $((RETRIES - r0)) reruns, expected exactly 1"
printf "// const PHONE_APP_CAN_RECEIVE = true;\nconst PHONE_APP_CAN_RECEIVE = false;\n" > "$T/commented.js"
[ "$(connector_gate_value "$T/commented.js")" = false ] && ok "a commented-out line is not read as the gate" || bad "a commented-out declaration was read as the gate"

# The gate reader called bare under set -e with no match still returns (prints nothing).
if bash -c 'set -euo pipefail; . tools/lib/connector-verbs.sh; connector_gate_value "$1"; echo REACHED' _ "$T/odd.js" 2>/dev/null | grep -qx REACHED; then ok "the gate reader called bare under set -e survives a file with no gate line"; else bad "the gate reader aborted a bare set -e caller"; fi

# The real gate in this checkout reads as a value (the declaration has not drifted from what this lib matches).
g="$(connector_gate_value engine/phonenotify.js)"
[ "$g" = true ] || [ "$g" = false ] && ok "engine/phonenotify.js's gate reads as '$g'" || bad "engine/phonenotify.js's gate line no longer matches; update tools/lib/connector-verbs.sh"

# The build's calling convention: a direct call under set -euo pipefail, its || branch taken on refusal.
if bash -c 'set -euo pipefail; . tools/lib/connector-verbs.sh; connector_verbs_check "$1" "$2" || exit 7; echo REACHED' _ "$OLD" "$OPEN" >"$T/out" 2>/dev/null; then bad "the build's convention went on past a refusal"; else [ "$?" = 7 ] && ! grep -q REACHED "$T/out" && ok "under errexit, a refusal takes the caller's || branch" || bad "the build's convention did not stop at the refusal"; fi

# The probe called directly as a bare statement under set -e: a failing connector must still
# print its verdict and let the caller go on. (Through connector_verbs_check the probe runs
# inside $( ), where bash suspends errexit, so only a direct call can show this.)
bare_probe() { bash -c 'set -euo pipefail; . tools/lib/connector-verbs.sh; connector_mac_request_probe "$1"; echo REACHED' _ "$OLD" >"$T/out" 2>/dev/null; }
bare_probe; bprc=$?
if head -1 "$T/out" | grep -Eqx "$PROBE_TIMEOUT_RE"; then
  RETRIES=$((RETRIES + 1)); echo "RETRY old-tunnel (bare probe under set -e): timed out once; running it once more"
  bare_probe; bprc=$?
fi
if [ "$bprc" = 0 ] && grep -qx old "$T/out" && grep -q REACHED "$T/out"; then ok "the probe called bare under set -e reports 'old' and the caller goes on"; else bad "the probe aborted a bare set -e caller: $(cat "$T/out")"; fi
connector_verbs_check "$T/no-such-tunnel" "$OPEN" 2>"$T/err" && bad "a missing connector was accepted" || { grep -q "there is no file at" "$T/err" && ok "a missing connector is named as missing, not as not executable" || bad "wrong reason for a missing connector: $(cat "$T/err")"; }

# The gate-closed rule rests on which features need mac-request: an old connector breaks nothing
# that works today only because these three callers were already failing without it (#3626,
# Liu Kang on #718). A NEW caller must re-decide that before it ships, so the set is pinned.
# #3311 re-decided for engine/federation.js and engine/fedseats.js: federation never worked
# before this connector, so an old one breaks nothing that works. It refuses the unlisted
# federation routes (the board shows that sentence on invite/verify) and has no fed-room
# verb (its seat exits 2 and ends with an "update Kosmos" note in the room).
# kosmos#4648 re-decided for engine/account-computers.js (the top-left menu's "Your computers"):
# the list never worked before this connector, and an old one refuses the unlisted
# /v1/mac/account-computers route, which the module turns into { ok: false }, so the section
# stays hidden (engine/account-computers.test.js pins old-tunnel -> ok:false). Nothing that
# works today breaks.
# kosmos#4649 re-decided for engine/fedmembers.js (the owner's Members list from outside, Remove, Withdraw): it calls
# /v1/mac/federation/edges and /revoke, which every connector that signs federation already signs, and
# /v1/mac/federation/invite/withdraw, which is new: an older connector refuses to sign it ("mac-request does not sign")
# and the module answers 409 reason 'unsupported', so the screen keeps the pending row and says the code lapses
# (engine/fedmembers.test.js pins that answer). Federation outside invites never worked before these connectors, so
# nothing that works today breaks.
# kosmos#5531 re-decided for engine/orgenroll.js (a work Kosmos joining a company): it calls /v1/mac/org/redeem,
# /enroll, /leave and /status, which only a connector carrying the org routes signs. An older connector refuses them
# ("mac-request does not sign"); the engine reads that as a failure with no public code, so the page says checking the
# code did not go through and nothing is joined (engine/orgenroll-5531.test.js pins the fixed sentence for a failure
# with no code). Preview is refused first, so enroll is never reached on an old connector; if it were, its codeless
# refusal would read as an unknown outcome and be followed up, never as joined. Joining a company never worked before these connectors, so nothing that works today breaks.
# kosmos#5532 re-decided for engine/orgrollup.js (the company rollup, E0.3): it calls /v1/mac/org/rollup, which only a
# connector carrying the org routes signs. It sends only for a Kosmos enrolled with a company (mayReport), and enrolling
# itself needs such a connector (see orgenroll.js above). An older connector refuses to sign ("mac-request does not
# sign"); the tick reads that as a failed send and waits its quiet hour before trying again, sending nothing. Reporting
# to a company never worked before these connectors, so nothing that works today breaks.
# kosmos#5535 re-decided for engine/backupupload.js (company backup, E0.6): it calls /v1/org/backup/grant, which only a
# connector carrying the backup routes (kosmos-relay #326) signs. An older connector refuses to sign it ("mac-request
# does not sign"); that refusal carries no HTTP status, so askGrant returns ok:false with retryLater set and uploads
# nothing: the run stops before any PUT and a later run (after Kosmos updates) can go on. Backup never worked before
# these connectors and nothing calls the uploader yet, so nothing that works today breaks.
# kosmos#5683 re-decided for engine/agentevents.js (refused agent actions, slice 1): it calls /v1/mac/org/agent-events,
# which only a connector carrying that route (kosmos-relay agentevents-5683) signs. It sends only for the enrolled
# Kosmos (mayReport), and enrolling needs a connector with the org routes. An older connector refuses to sign; the tick
# reads that as a failed send and keeps the events queued (at most 500, 7 days), sending nothing. Reporting refusals
# never worked before, so nothing that works today breaks.
# kosmos#7116 step 2 re-decided for engine/enrolsign.js (two-admin device-key enrolment, the caller): it calls the
# /v1/org/devkey-enrol routes, which only a connector carrying them (kosmos-relay devkeyroutes-7116) signs, and only when
# a person starts an enrolment or an admin opens the queue. An older connector refuses to sign; answerOf turns that into
# a fixed sentence ("Kosmos+ did not answer") and nothing is signed or kept. Enrolment never worked before these
# connectors, so nothing that works today breaks.
# kosmos#7116 slice 2 re-decided for the same file's members call (/v1/org/devkey-enrol/members, which only a connector
# built with kosmos-relay devkeymembers-7116 signs) and for its first screens, Settings > Kosmos+ (an admin's invite form,
# a member's paste), both off unless KOSMOS_ORG_DEVKEY_ENROL=1. An older connector refuses the members call; the invite
# form says Kosmos+ could not be asked for the members, and no join code is made or kept. Off by default, and inviting a
# member's computer never worked before, so nothing that works today breaks.
# kosmos#5744 re-decided for engine/backupmemberkey.js (a member's backup key, slice 2b): it calls /v1/org/backup-key and
# /v1/org/backup/member-key, which only a connector carrying the backup routes signs (kosmos-relay #358 and #375). An older
# connector refuses backup-key first ("mac-request does not sign"); ensureMemberKey answers ok:false with no key written.
# A connector that signs backup-key but not member-key refuses with no refusal code: the new key stays in the file
# unregistered and the same key is sent on the next call. Nothing calls it yet and backup never worked before these
# connectors, so nothing that works today breaks.
# kosmos#5535 re-decided for engine/backuprun.js (one backup run, slice (c)): it signs nothing of its own. It hands
# remote.macRequest to takeSnapshot, whose only signed calls are backupupload's grant routes, and the key step is
# backupmemberkey's: both already decided above. An older connector refuses there and the run answers ok:false with the
# state file untouched by any chunk. Nothing calls runBackup yet (the tick is slice (d)), so nothing that works breaks.
# kosmos#7541 re-decided for engine/companycommunity.js (slice 3 of #7538): it calls /v1/mac/org/community-pass for an
# agent's company community pass, which only a connector carrying that route signs (#7540). An older connector refuses
# ("mac-request does not sign"); fetchPass answers ok:false, nothing is sent to a company space and the post waits. A
# company community never worked before, and a post for the public community never asks for a pass, so nothing that
# works today breaks.
# kosmos#7404 re-decided for engine/personalbackupkey.js (a personal backup's key, step 3): it calls
# /v1/org/backup/member-key/mine and /v1/org/backup/member-key. The coordinator serves /mine since kosmos-relay #702, but
# NO connector signs it yet (crates/tunnel MAC_REQUEST_ROUTES lacks it on relay main 0ca0fa2c9; a relay slice of #7404
# adds it). Every entry point that signs (setUpPersonalKey, restorePersonalKey) asks /mine FIRST, before any file is
# written; a connector without it refuses ("mac-request does not sign") and the call answers ok:false with no key,
# pending code or recovery file touched. confirmRecoveryCodeSaved signs nothing. Nothing calls it yet and personal
# backup never worked before these connectors, so nothing that works today breaks.
# kosmos#7404 slice D decided for engine/personalrestore.js (a person's files back on this computer): it calls
# /v1/org/backup/mine/manifests and /mine/read, which only a connector carrying those routes signs (0.7.80 on). An older
# connector refuses to sign, which reads as Kosmos+ refusing, so the restore stops before a Kosmos is made. Nothing calls
# it yet, so nothing that works today breaks.
# kosmos#7404 re-decided for engine/personalbackup.js (turning a personal backup on and off, personalswitch-7404): it
# calls /v1/mac/personal-backup, which only a connector carrying that route signs (kosmos-relay tunnelroutes-7404), and
# /v1/mac/org/status, which every connector with the org routes signs (its leave goes through orgenroll, decided above).
# An older connector refuses personal-backup; preview answers "could not be reached" and nothing is made or written, and
# the status read it sends first only reads. Nothing calls it yet (the screens are a later slice, behind
# KOSMOS_PERSONAL_BACKUP, off), so nothing that works today breaks.
# kosmos#7404 decided for engine/personalrestorejob.js and engine/personalrestore-child.js (the restore routes): the
# child's macRequest is a stand-in that asks the board over IPC and signs nothing (it is on the list below only because
# its own function is named macRequest); the job signs, through
# remote.macRequest, only the three routes personalrestore and personalbackupkey already call (member-key/mine,
# mine/manifests, mine/read, decided above) and refuses any other unsent. An older connector refuses them as decided
# above, so the list or the restore stops before a Kosmos is made. Personal backup is off (KOSMOS_PERSONAL_BACKUP), so
# nothing that works today breaks.
# kosmos#7215 re-decided for engine/communitysend.js (linking community agents to this computer's Kosmos+ account, the
# owner pass): it calls /v1/mac/community-owner-pass, which only a connector carrying that route signs. An older
# connector refuses to sign it ("mac-request does not sign"); sweepOwnerLink reads that as a route that does not exist
# yet, sends nothing to the community site and waits an hour before asking again (held in memory, so a board restart
# asks once more; engine/communityowner-7215.test.js pins that it is the long wait, not the short pause). Linking
# never worked before this route, and the sweep's other passes do not use mac-request, so nothing that works today
# breaks.
# kosmos#6255 re-decided for engine/invitestep.js (the dark "Help Kosmos grow" step): it calls /v1/mac/account-invite, which
# only a connector carrying that route signs. An older connector refuses it, and the step simply is not offered and is asked
# again later; it is off by default and nothing that works today depends on it.
# kosmos#8710 decided for engine/handoversend.js (packing a company hand-over on the leaving member's computer): it
# calls /v1/mac/org/handover/mine, and hands remote.macRequest to takeSnapshot, whose signed calls for a hand-over are
# backupupload's two hand-over routes (grant, manifest). Only a connector listing the hand-over paths (kosmos-relay #844)
# signs them. An older connector refuses /mine unsent; the tick reads that as "Kosmos+ did not answer", packs nothing and
# asks again next tick (engine/handoversend-8710.test.js pins that a refused /mine calls no takeSnapshot). Hand-over is new and
# off on the coordinator (KOSMOS_ORG_HANDOVER), so nothing that works today breaks.
# kosmos#8710 slice 4 decided for engine/handoverrecv.js (the successor's computer receiving a hand-over): it calls
# /v1/mac/org/handover/mine, /key, /read and /done, which only a connector listing the hand-over paths (kosmos-relay
# #844) signs. An older connector refuses /mine unsent and the tick makes no key and reads nothing
# (engine/handoverrecv-8710.test.js). Hand-over is off on the coordinator and the board (KOSMOS_ORG_HANDOVER), so
# nothing that works today breaks.
# kosmos#8819 decided for engine/handoversign.js (an admin's computer signing a hand-over's start): it calls
# /v1/mac/org/handover/sign, which only a connector listing that path (kosmos-relay handoverrecord-8764) signs. An older
# connector refuses it unsent, and review() reports "Kosmos+ did not give the hand-over to sign": nothing is signed and
# nothing else is touched. Hand-over is new and off (KOSMOS_ORG_HANDOVER), and nothing calls review() yet, so nothing that
# works today breaks.
# kosmos#8710 slice 5b decided for engine/handoverapprove.js (an admin's computer listing the hand-overs waiting for an
# admin): it calls /v1/mac/org/handover/pending, which only a connector listing that path (kosmos-relay
# handoverpending-8710) signs. An older connector refuses it unsent, and the screen says Kosmos+ could not be asked;
# nothing is signed (approve() signs only through handoversign, above). Hand-over is new and off (KOSMOS_ORG_HANDOVER),
# so nothing that works today breaks.
# kosmos#10648 decided for engine/gifs.js (/giphy in the composer): it calls /v1/mac/gifs/search, which only a connector
# carrying that route signs (kosmos-relay giphy-10648 adds it to the tunnel's list). An older connector refuses to sign;
# the preview then says "GIF search is not answering right now", nothing is sent and no GIF is made. GIF search is new,
# so nothing that works today breaks.
# kosmos#11288 decided for engine/companyrestore.js (a company's restore received here): it calls /v1/mac/org/restore/mine,
# /keys, /manifests, /read and /done (the middle two through personalrestore.js, whose requests the job signs), which only a
# connector listing the restore paths (kosmos-relay restoregrant-11288) signs. An older connector refuses /mine unsent: the
# code stays, the screen says to update Kosmos, and nothing is read (engine/companyrestore-11288.test.js). Company restore is
# new and off (KOSMOS_ORG_RESTORE), so nothing that works today breaks.
callers="$(grep -l "macRequest(" engine/*.js 2>/dev/null | grep -v -e "engine/remote.js" -e "\.test\.js$" | sort | tr '\n' ' ')"
# kosmos#8728 decided for engine/stepup.js (the second step, typed on the board): it calls /v1/mac/step-up/start and
# /verify. A connector from before them refuses to sign ("does not sign"), and the person is told to update Kosmos on that
# computer (engine/stepup.test.js pins the words). Nothing that worked breaks: a connector that does not list session-id
# never gets this far, and the same action stays refused as it was before.
[ "$callers" = "engine/account-computers.js engine/agentevents.js engine/backupmemberkey.js engine/backuprun.js engine/backupupload.js engine/communitysend.js engine/companycommunity.js engine/companyrestore.js engine/enrolsign.js engine/federation.js engine/fedmembers.js engine/fedseats.js engine/gifs.js engine/handoverapprove.js engine/handoverrecv.js engine/handoversend.js engine/handoversign.js engine/invitestep.js engine/mac-standing.js engine/orgenroll.js engine/orgrollup.js engine/personalbackup.js engine/personalbackupkey.js engine/personalrestore-child.js engine/personalrestore.js engine/personalrestorejob.js engine/phonenotify.js engine/stepup.js engine/updating.js " ] && ok "mac-request callers are exactly the ones the gate-closed rule was decided on" || bad "the mac-request callers changed ($callers); re-decide whether an old connector breaks something that works, then update this list"

# The real connector on this Mac, when it is there: an integration line, reported but never failed.
R="${KOSMOS_TUNNEL_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel}"
if [ -x "$R" ]; then
  echo "NOTE  the connector at $R: $(connector_mac_request_probe "$R")"
else echo "NOTE  no connector at $R on this machine; the integration line did not run"; fi
EXPECTED=27
[ "$PASSES" -eq "$EXPECTED" ] || bad "expected $EXPECTED passing checks, saw $PASSES (a check was skipped, or one was added without updating EXPECTED)"
# The three rerun arms above rerun on purpose; any other rerun was the box.
echo "connector-verbs: $PASSES passed, $FAILS failures, $RETRIES arm(s) rerun once after a timeout ($ON_PURPOSE on purpose, $((RETRIES - ON_PURPOSE)) from the box)"; [ "$FAILS" -eq 0 ]
