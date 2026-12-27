#!/bin/bash
# Build the Kosmos app bundle the installer downloads: kosmos-<arch>.tar.gz,
# containing the app, a private Node runtime, and the `kosmos` command.
#
# The installer (install/setup.sh) extracts this into $KOSMOS_HOME and expects:
#
#   bin/kosmos          the command (install/kosmos, this repo)
#   runtime/bin/node    a Node that runs from a home folder on a clean Mac
#   app/                server.js, engine/, web/, bin/, package.json
#
# ⚠️ WHY A WHOLE NODE SHIPS. The app is dependency-free by design (node:*
# builtins only, no node_modules), so the ONLY thing between a clean Mac and a
# running board is a Node binary. macOS does not ship one, and asking a
# non-technical person to install Node is the install we are replacing. The
# official arm64 binary is ~50MB on disk and ~30MB compressed, which is the
# bulk of this bundle; that is the price of "paste one line".
#
# ⚠️ THE RUNTIME IS DOWNLOADED FROM nodejs.org AND CHECKSUM-VERIFIED against
# the SHASUMS256.txt published next to it, then the four files we take keep
# Apple's own signature (nodejs.org macOS binaries are signed and notarised;
# re-signing them ad-hoc would replace a real identity with none). The version
# is PINNED, not "latest": the bundle must not change under us because a
# release day happened.
#
# ⚠️ NODE_SOURCE overrides the download for offline builds and tests, same
# pattern as TMUX_SOURCE in build-tmux-bundle.sh. A bundle built that way is
# for TESTING: a Homebrew node links only system libraries today, but the
# release bundle is built from the official binary, always.
#
# Usage:  tools/build-kosmos-bundle.sh [output-dir]
#         Notarises kosmos-app, kosmos-tunnel, kosmos-se, kosmos-kc and the sealed Kosmos.app (stapled, #5896) with Apple
#         before packing (#5137), so it
#         needs the notary key; KOSMOS_NOTARIZE=0 skips that for a local test build.
# Output: <out>/kosmos-<arch>.tar.gz plus the staged tree it was made from.

set -euo pipefail
# One EXIT trap, registered before anything can create a temp resource: six
# exit-1 paths once sat between the download's mktemp and a trap that was
# "folded in" later, each leaking ~150MB of Node tarball per failed build.
TMP=""; SMOKE_LOG=""; SMOKE_ROOTS=""; _reload_table_stderr=""; _wake_table_stderr=""; _menu_table_stderr=""; _bs_stderr=""; _connector_probe_dir=""
# kosmos#6831: the same trap also turns a death after it (a missing library, an unset variable) into a failure,
# which bash 3.2 would otherwise report as exit 0; the build's last line marks it finished.
. "$(dirname "${BASH_SOURCE[0]}")/lib/exit-guard.sh"
_cleanup() { rm -rf "${TMP:-}" "${SMOKE_LOG:-}" "${SMOKE_ROOTS:-}" "${_reload_table_stderr:-}" "${_wake_table_stderr:-}" "${_menu_table_stderr:-}" "${_bs_stderr:-}" "${_connector_probe_dir:-}"; }
kosmos_exit_guard _cleanup build-kosmos-bundle

NODE_VERSION="${KOSMOS_NODE_VERSION:-24.19.0}"
OUT="${1:-dist}"
ARCH="$(uname -m)"
STAGE="$OUT/kosmos-bundle"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# #5137: the binaries are notarised just before packing, so check the notary key resolves HERE, in
# seconds, rather than after the whole build. KOSMOS_NOTARIZE=0 skips both for a local test build.
. "$REPO/tools/lib/notarize-binaries.sh"
if [ "${KOSMOS_NOTARIZE:-1}" != 0 ]; then
  _notarize_key >/dev/null || { echo "this build notarises with Apple before packing (#5137); set KOSMOS_NOTARIZE=0 for a local test build" >&2; exit 1; }
fi

rm -rf "$STAGE"
mkdir -p "$STAGE/bin" "$STAGE/app" "$STAGE/runtime/bin"

# ---- the app ---------------------------------------------------------------
# ⚠️ AN EXPLICIT LIST, NOT AN EXCLUDE LIST. `cp -R . minus tests` rots the
# other way: the next stray file in the repo root ships to every user. Naming
# what ships means a new runtime file has to be added here consciously, and
# the smoke test below fails loudly if a required one is forgotten.
echo "==> staging the app"
cp "$REPO/server.js" "$REPO/package.json" "$STAGE/app/"
mkdir -p "$STAGE/app/engine" "$STAGE/app/bin"
for f in "$REPO"/engine/*.js; do
  case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac
done
# kosmos#6587: the signed service key set ships beside the engine that checks it, checked (tools/lib/stage-service-keys.sh).
. "$REPO/tools/lib/stage-service-keys.sh"
kosmos_stage_service_keys "$REPO" "$STAGE/app/engine" || exit 1
cp -R "$REPO/web" "$STAGE/app/web"
# 🛑 BAKE THE VERSION INTO THE PAGE. It used to be readable only from the status
# poll, so on a machine whose board was not running the version was unknown for
# the same reason everything else was (#269). A fact about the bundle must not
# require the bundle's API.
#
# ⚠️ SUBSTITUTED HERE RATHER THAN COMMITTED, so a source checkout keeps the
# marker and the page falls back to the polled value. And VERIFIED, because a
# silent no-op sed would ship the marker itself to a person's screen: the check
# below fails the build rather than shipping "version __KOSMOS_VERSION__".
# ⚠️ READ WITHOUT AN INTERPRETER, and that is an ordering fact rather than a
# preference. The first version used "$STAGE/runtime/bin/node", which is not
# staged yet at this point in the build, so the whole build died one line later
# with "No such file or directory". package.json IS already copied, and one
# field out of it does not need a JSON parser.
_ver="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$STAGE/app/package.json" | head -1)"
[ -n "$_ver" ] || { echo "could not read the version to bake into the page" >&2; exit 1; }
# kosmos#7411: the release notes this build ships (nothing held, nothing newer than it, this platform's only), never
# the pool itself.
command -v node >/dev/null 2>&1 || { echo "writing the release notes needs node on this machine (kosmos#7411)" >&2; exit 1; }
node "$REPO/tools/whats-new-pool.js" notes "$_ver" --platform=mac --out="$STAGE/app/release-notes.json" >/dev/null \
  || { echo "could not write the release notes for $_ver (kosmos#7411)" >&2; exit 1; }
sed -i '' "s/__KOSMOS_VERSION__/$_ver/" "$STAGE/app/web/index.html" 2>/dev/null \
  || sed -i "s/__KOSMOS_VERSION__/$_ver/" "$STAGE/app/web/index.html"
grep -q "__KOSMOS_VERSION__" "$STAGE/app/web/index.html" && {
  echo "the version marker survived the bake; the page would ship it verbatim" >&2; exit 1; }
grep -q "content=\"$_ver\"" "$STAGE/app/web/index.html" || {
  echo "the version was not baked into the page" >&2; exit 1; }
echo "==> baked version $_ver into the page"
cp "$REPO/bin/agent-supervisor.sh" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/agent-supervisor.sh"
# #2955: the board watchdog. The macOS installer (install/setup.sh) registers a
# com.kosmos.board.watchdog LaunchAgent that runs this on an interval to bring the
# board back after a reboot when it failed to come up (the board's own login job
# is RunAtLoad + no KeepAlive, so nothing else does). Ships in app/bin beside the
# supervisor; the plist points at $KOSMOS_HOME/app/bin/board-watchdog.sh.
cp "$REPO/bin/board-watchdog.sh" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/board-watchdog.sh"
# 🛑 EVERY runtime file engine/create.js resolves under bin/ ships, by name
# (this file's explicit-list rule). The codex notify bridge was resolved by
# create.js since #245 and never copied here: served 0.5.23 could not create a
# single agent, and the refusal blamed the supervisor, which had shipped
# (#731). bundle.contents.test.js now fails the moment the engine resolves a
# bin/ file this list does not carry.
cp "$REPO/bin/codex-report-bridge.js" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/codex-report-bridge.js"
# #3296: the gemini report bridge, same explicit-list rule as the codex bridge above.
# create.js resolves it via geminiBridgeSource() (path.join __dirname/../bin) and bakes
# geminiBridgePath() into each gemini agent's settings.json, so a served bundle that
# omitted it would leave every gemini agent's self-report pointing at a missing file --
# the exact #731 failure. bundle.contents.test.js enforces this by name.
cp "$REPO/bin/gemini-report-bridge.js" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/gemini-report-bridge.js"
# #3391: the grok report bridge, the exact sibling of the codex/gemini bridges and
# for the same #731 reason. create.js resolves it via grokBridgeSource() and bakes
# grokBridgePath() into each grok agent's hook file, so a served bundle omitting it
# would leave every grok agent's self-report pointing at a missing file.
cp "$REPO/bin/grok-report-bridge.js" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/grok-report-bridge.js"
# #4043: the Antigravity report bridge, same reason: the supervisor points every agy agent's
# hooks at it, so a bundle without it would leave their status on "Can't tell".
cp "$REPO/bin/agy-report-bridge.js" "$STAGE/app/bin/"
chmod +x "$STAGE/app/bin/agy-report-bridge.js"
# The app icon artwork, when it exists: the installer looks for
# app/assets/Kosmos.icns is the ONE asset that ships, named explicitly
# per this file's own explicit-list rule: a wildcard copy of assets/
# would silently ship the next stray master/mock dropped in that folder
# to every user. Build-time sources (the 1024 masters) stay repo-only.
if [ -f "$REPO/assets/Kosmos.icns" ]; then
  mkdir -p "$STAGE/app/assets"
  cp "$REPO/assets/Kosmos.icns" "$STAGE/app/assets/Kosmos.icns"
fi

# ---- the command ------------------------------------------------------------
# ⚠️ A relocation (install/kosmos -> bin/kosmos): tools/lib/release-freeze.sh
# names it too (release_bundle_source_path), so the served bundle's command can
# be compared against the tree it came from.
cp "$REPO/install/kosmos" "$STAGE/bin/kosmos"
# The reporting hook script (#561) rides in app/bin so an UPDATE (which swaps
# app/, never bin/) carries fixes to it, while the path settings.json points
# at -- $KOSMOS_HOME/app/bin/kosmos-report-hook.sh -- stays constant. Its CLI
# is resolved from its own location, so the pair can never version-skew.
# ⚠️ A relocation: tools/lib/release-freeze.sh names it too (release_bundle_source_path),
# so the served bundle can be compared file for file against the tree it came from.
cp "$REPO/install/kosmos-report-hook.sh" "$STAGE/app/bin/kosmos-report-hook.sh"
chmod +x "$STAGE/app/bin/kosmos-report-hook.sh"
chmod +x "$STAGE/bin/kosmos"
# ---- the Plus connector (#583) ---------------------------------------------
# The tunnel binary engine/remote.js SPAWNS for every Plus verb (setup, the
# running tunnel, the Allow verbs). It rides in app/bin, versioned WITH the
# app, for the report-hook's reason: remote.js drives specific verbs of it, so
# the two must never version-skew, and an UPDATE swaps app/ as one unit.
#
# ⚠️ NOT BUILT HERE AND NOT IN THIS REPO. It is a universal (x86_64 + arm64)
# Mach-O built by kosmos-relay's tools/build-tunnel-release.sh (a different
# repo). This step takes it as an INPUT, the same way the Node runtime is a
# downloaded input rather than a tree file. Provide it at KOSMOS_TUNNEL_BIN;
# the default is kosmos-relay's release output beside this checkout.
# Its .commit and .sha256 sidecars must sit beside it (the relay's build writes
# them); a copied binary needs its sidecars copied too (#621).
#
# ⚠️ THE INPUT IS UNSIGNED (kosmos-relay builds it, does not sign it). This
# step signs it Developer ID below, in the build that produces the final bytes,
# so the checksum captured after signing IS what ships and nothing signs after.
# Why Developer ID and not ad-hoc even though the tunnel is spawned, not
# launched: a nested ad-hoc binary makes the whole bundle's notarisation
# Invalid, so every binary in the bundle is Developer ID from the start.
TUNNEL_BIN="${KOSMOS_TUNNEL_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel}"
[ -f "$TUNNEL_BIN" ] || { echo "the Plus connector is missing: no kosmos-tunnel at $TUNNEL_BIN (build it with kosmos-relay tools/build-tunnel-release.sh, or set KOSMOS_TUNNEL_BIN)" >&2; exit 1; }
# Refuse anything but a universal Mach-O carrying BOTH arches: a per-arch or
# wrong file would install and then fail Plus on the other arch, silently.
# Require BOTH arches by NAME, and reject arm64e-standing-in-for-arm64: `lipo
# -archs` prints the slice arch names space-separated ("x86_64 arm64"), so match
# space-padded tokens exactly rather than as substrings ("arm64" is a substring
# of "arm64e", which stock arm64 Macs cannot run). A non-Mach-O input makes lipo
# fail with empty output, which falls to the refuse branch.
_tunnel_arches="$(lipo -archs "$TUNNEL_BIN" 2>/dev/null || echo '')"
case " $_tunnel_arches " in
  *" x86_64 "*) case " $_tunnel_arches " in *" arm64 "*) : ;; *) echo "the Plus connector at $TUNNEL_BIN lacks a plain arm64 slice (lipo: $_tunnel_arches)" >&2; exit 1 ;; esac ;;
  *) echo "the Plus connector at $TUNNEL_BIN is not a universal x86_64+arm64 Mach-O (lipo: ${_tunnel_arches:-not a Mach-O})" >&2; exit 1 ;;
esac
# 🛑 PROVENANCE FROM THE BINARY'S OWN SIDECARS, before a byte is staged (#621):
# the commit it was compiled from and the sha256 it was written with, both
# written by kosmos-relay's build beside it. Refused when missing, mismatched
# (a stale or half-copied pair), dirty, or malformed. `git describe` in the
# checkout used to stand in for this and could name a commit the bytes were
# not built from.
. "$REPO/tools/lib/connector-provenance.sh"
# One check, read directly (not through $( ), which would run it in a subshell
# and lose the values): two separate reads could straddle a relay rebuild and
# log the old commit beside the new bytes, the very shape #621 closes.
_connector_provenance_check "$TUNNEL_BIN" || exit 1
_tunnel_src="$CONNECTOR_COMMIT"; _tunnel_in="$CONNECTOR_SHA"
# The connector should know `mac-request`, the verb behind the board's
# Mac-signed calls (#718, #3626). Refused when PHONE_APP_CAN_RECEIVE is true and
# it does not; one line saying what stays inactive while the gate is closed.
# The probe's scratch file lands in a dir on the ONE EXIT trap above.
. "$REPO/tools/lib/connector-verbs.sh"
_connector_probe_dir="$(mktemp -d)"
TMPDIR="$_connector_probe_dir" connector_verbs_check "$TUNNEL_BIN" "$REPO/engine/phonenotify.js" || exit 1
cp "$TUNNEL_BIN" "$STAGE/app/bin/kosmos-tunnel"
chmod +x "$STAGE/app/bin/kosmos-tunnel"
# The bytes STAGED are the bytes the sidecar vouched for: a relay rebuild landing
# between the check and the copy (rebuilt minutes before a cut is the shape
# #621 is about) would otherwise ship bytes the check never saw.
_tunnel_staged="$(shasum -a 256 "$STAGE/app/bin/kosmos-tunnel" | awk '{print $1}')"
[ "$_tunnel_staged" = "$_tunnel_in" ] || { echo "the connector changed under its sidecars between the provenance check and the copy (sidecar $_tunnel_in, staged $_tunnel_staged); re-run the build" >&2; exit 1; }
# ⚠️ SIGNED HERE, Developer ID, in the build that produces the final bytes, so
# the checksum captured below IS what ships and nothing signs after (#583,
# Splinter's Apple-lane ruling). The tunnel is spawned not launched, but a
# nested ad-hoc binary makes the whole bundle's notarisation Invalid (measured
# on the tmux case), so the connector is Developer ID from the start.
# FAIL LOUD if the identity is absent: a release binds to a machine holding the
# cert, and a silent ad-hoc fallback would build fine and fail notarisation
# later -- the same defect one layer down.
. "$REPO/tools/lib/signing-identity.sh"   # the one place the signing team is named (#3643)
. "$REPO/tools/lib/codesign-retry.sh"      # kosmos#5149: a timestamp-service blip is retried, nothing else
_codesign_id="${KOSMOS_CODESIGN_ID:-$KOSMOS_SIGN_APP_DEFAULT}"
codesign_ts_retry --force --options runtime --timestamp -s "$_codesign_id" "$STAGE/app/bin/kosmos-tunnel" || {
  printf '%s\n' "could not Developer ID sign the Plus connector as \"$_codesign_id\" (is this the machine holding the cert? set KOSMOS_CODESIGN_ID to override). NOT falling back to ad-hoc." >&2; exit 1; }
codesign -v "$STAGE/app/bin/kosmos-tunnel" 2>&1 | sed 's/^/    /' || { echo "the connector's signature did not verify after signing" >&2; exit 1; }
# ⚠️ RUN IT, not just verify the signature. Under hardened runtime a binary can
# sign clean and still fail to LOAD if a linked library is unsigned. otool -L
# shows the tunnel links only /usr/lib/libiconv and /usr/lib/libSystem (both
# always-valid system libs, no bundled dylibs), so one codesign of the
# executable is sufficient and no inside-out dylib pass is needed -- but this
# runs it to prove the signed binary loads and executes on THIS build machine's
# native slice: under hardened runtime the load-time signature check of the
# linked libraries happens at exec, so any invocation that starts the process
# proves the load. The x86_64 slice's own load is covered when an Intel install
# runs it, not provable here on Apple silicon without emulation.
"$STAGE/app/bin/kosmos-tunnel" --help >/dev/null 2>&1 || { echo "the signed connector does not run (--help failed); it may not load under hardened runtime" >&2; exit 1; }
# Provenance, logged not baked. Two checksums on purpose: the INPUT sha is the
# one the relay build wrote beside the binary (what its sidecar names), the
# SIGNED sha is the staged copy after Developer ID signing, which is what ships
# and what the release's 9b compares the served bytes against. They never
# match each other; a reader comparing the signed one with the sidecar would
# read a fresh connector as stale. The commit is the sidecar's (#621), so it is
# the bytes' own and cannot name a checkout state the binary was not built from.
_tunnel_sha="$(shasum -a 256 "$STAGE/app/bin/kosmos-tunnel" | awk '{print $1}')"
echo "==> Plus connector: kosmos-tunnel signed $_tunnel_sha, input $_tunnel_in (its .sha256), built from kosmos-relay commit $_tunnel_src (per its sidecars beside $TUNNEL_BIN)"

# ---- the native app binary (#677) -------------------------------------------
# Replaces the old bash-heredoc launcher install/setup.sh wrote into
# Contents/MacOS/Kosmos. Unlike kosmos-tunnel this is NOT a separate-repo
# input -- native-app/main.swift lives in this checkout, compiled fresh in
# THIS build, not carried in as bytes. That makes this script's dirty-tree
# refusal (below, near the version stamp) load-bearing for the app binary's
# provenance, not just hygiene: it is the only thing standing in for the
# tunnel's commit/sha256 sidecars, which exist only because the tunnel
# crosses a repo boundary and this does not. Do not remove that guard as a
# nuisance without knowing this leans on it.
#
# Arm64-only, matching the bundle's own LSArchitecturePriority arm64 /
# LSRequiresNativeExecution (install/setup.sh's Info.plist). Unlike the
# tunnel, which is spawned by whatever Mac is running Kosmos and so must run
# on both architectures, this binary IS the app itself, and this repo does
# not build or test on Intel.
echo "==> compiling the native app (native-app/main.swift)"
[ "$ARCH" = "arm64" ] || { echo "the native app is compiled arm64-only; this build machine is $ARCH (an Intel build is not part of this bundle's support)" >&2; exit 1; }
# Built TO THE FLOOR, not to this machine (#927): with no -target, swiftc
# stamps the build Mac's own OS as the binary's minimum (measured: minos 26.0
# from this Mac, on a bundle whose installer promises 13.5), and the selftest
# below cannot see it, because a selftest on a macOS 26 host can never detect
# a macOS 26 floor. The same number the installer promises, read from the
# same file, and the tree gate further down reads it back out of the artifact.
swiftc -target "arm64-apple-macos$(cat "$REPO/tools/macos-floor")" -O "$REPO/native-app/main.swift" -o "$STAGE/app/bin/kosmos-app" 2>&1 | sed 's/^/    /'
[ -x "$STAGE/app/bin/kosmos-app" ] || { echo "the native app failed to compile" >&2; exit 1; }
# Signed here, Developer ID, same reasoning and the same cert as the
# connector above (a nested ad-hoc binary makes the whole bundle's
# notarisation Invalid) -- the checksum captured below is what ships.
# #4409: WITH ITS ENTITLEMENTS. Hardened runtime blocks the microphone unless the signature carries
# com.apple.security.device.audio-input, and a signature without it fails silently: the mic button
# shows, the person presses it, and nothing is ever heard. Read back from the SIGNATURE below, because
# the file existing proves nothing about what was signed.
codesign_ts_retry --force --options runtime --timestamp --entitlements "$REPO/native-app/kosmos-app.entitlements" -s "$_codesign_id" "$STAGE/app/bin/kosmos-app" || {
  printf '%s\n' "could not Developer ID sign the native app as \"$_codesign_id\" (is this the machine holding the cert? set KOSMOS_CODESIGN_ID to override). NOT falling back to ad-hoc." >&2; exit 1; }
codesign -v "$STAGE/app/bin/kosmos-app" 2>&1 | sed 's/^/    /' || { echo "the native app's signature did not verify after signing" >&2; exit 1; }
_app_ents="$(codesign -d --entitlements - --xml "$STAGE/app/bin/kosmos-app" 2>/dev/null)" || _app_ents=""
case "$_app_ents" in
  *"com.apple.security.device.audio-input"*) echo "==> native app: signed with the microphone entitlement (#4409)" ;;
  *) echo "the native app's signature does not carry com.apple.security.device.audio-input (#4409): the mic button would hear nothing" >&2; exit 1 ;;
esac
# Run it, not just verify the signature -- the same "prove it loads under
# hardened runtime on this build machine" step as the tunnel's --help check.
# --kosmos-app-selftest exits before touching NSApplication/app.run(), so it
# proves the signed binary loads and executes without needing a window
# server, which a build machine may not have.
# Timeboxed (perl alarm; macOS ships no `timeout`): a selftest flag that
# drifts out of main.swift falls through to NSApplication/app.run(), which
# on a headless build machine HANGS instead of exiting -- the timebox turns
# hang-on-drift into fail-on-drift.
perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-selftest >/dev/null 2>&1 || { echo "the signed native app does not run (--kosmos-app-selftest failed or hung); it may not load under hardened runtime, or the hatch flag drifted" >&2; exit 1; }
# The Reload state machine (#965), diffed against its expected eight-row
# table -- the hatch exists so this decision logic is machine-checked at
# build time instead of only by a headed walk. A drift here is a real
# behavior change in Cmd-R, so the build refuses it.
_reload_table_expected='startInFlight=false committed=false lastLoadFailed=false -> startBoard
startInFlight=false committed=false lastLoadFailed=true -> startBoard
startInFlight=false committed=true lastLoadFailed=false -> reload
startInFlight=false committed=true lastLoadFailed=true -> startBoard
startInFlight=true committed=false lastLoadFailed=false -> ignore
startInFlight=true committed=false lastLoadFailed=true -> ignore
startInFlight=true committed=true lastLoadFailed=false -> ignore
startInFlight=true committed=true lastLoadFailed=true -> ignore'
# stdout only in the comparison: folding stderr in would let incidental
# runtime noise from a clean-exiting binary masquerade as a drifted table.
# stderr is kept aside and shown only on the failed-to-run branch, where it
# is the one clue a broken build machine has. Cleanup rides the script's ONE
# EXIT trap (registered up top), per its own temp-resource invariant.
_reload_table_stderr="$(mktemp "${TMPDIR:-/tmp}/reload-table-stderr.XXXXXXXXXX")"
_reload_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-reload-decision-selftest 2>"$_reload_table_stderr")" || { echo "the native app's --kosmos-app-reload-decision-selftest failed to run or hung (a drifted hatch flag falls through to app.run()); its stderr:" >&2; cat "$_reload_table_stderr" >&2; exit 1; }
[ "$_reload_table_actual" = "$_reload_table_expected" ] || { printf '%s\n' "the native app's Reload decision table drifted from the expected eight rows (#965)." "EXPECTED:" "$_reload_table_expected" "ACTUAL:" "$_reload_table_actual" >&2; exit 1; }
# #4342: the wake-recovery decision, diffed against its expected table, so the machine that decides
# whether a board left wedged by sleep gets reclaim-restarted is checked at build time, no window
# server needed. A drift here means the wake path could either kill a healthy board (a false .wedged,
# interrupting the person's agents) or fail to recover a genuinely wedged one. -1001 is a timeout
# (holds the port, never replied -> wedged); -1004 is a refusal (board exited, launchd relaunches ->
# down, no reclaim); any HTTP answer -> alive.
_wake_table_expected='hasHTTPResponse=false errorCode=-1001 -> wedged
hasHTTPResponse=false errorCode=-1004 -> down
hasHTTPResponse=true errorCode=-1001 -> alive
hasHTTPResponse=true errorCode=-1004 -> alive'
_wake_table_stderr="$(mktemp "${TMPDIR:-/tmp}/wake-table-stderr.XXXXXXXXXX")"
_wake_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-wake-reclaim-selftest 2>"$_wake_table_stderr")" || { echo "the native app's --kosmos-app-wake-reclaim-selftest failed to run or hung (a drifted hatch flag falls through to app.run()); its stderr:" >&2; cat "$_wake_table_stderr" >&2; exit 1; }
[ "$_wake_table_actual" = "$_wake_table_expected" ] || { printf '%s\n' "the native app's #4342 wake-recovery decision table drifted (alive on any HTTP answer, wedged only on a timeout, down on a refusal)." "EXPECTED:" "$_wake_table_expected" "ACTUAL:" "$_wake_table_actual" >&2; exit 1; }
# kosmos#10445: the going-home decision (View > Back to This Computer asks this computer's board first), every arm,
# diffed. A drift here means a board that answers could be offered a restart, or one that says nothing could again
# leave the window on the other computer with no words.
_home_table_expected='first=alive -> goHome
first=wedged -> confirm
first=down -> startAndGoHome
first=wedged confirm=alive -> goHome
first=wedged confirm=wedged -> offerRestart
first=wedged confirm=down -> startAndGoHome'
_home_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-home-probe-selftest 2>/dev/null | grep '^first=')" || { echo "the native app's --kosmos-app-home-probe-selftest did not run (kosmos#10445)" >&2; exit 1; }
[ "$_home_table_actual" = "$_home_table_expected" ] || { printf '%s\n' "the native app's kosmos#10445 going-home decision table drifted (an answer goes home, a down board is started, only two silences offer a restart). Expected:" "$_home_table_expected" "Got:" "$_home_table_actual" >&2; exit 1; }
echo "==> native app: going home asks this computer's board first (kosmos#10445)"
# kosmos#10144: when the app says a self-test ran from the board's own app/Kosmos.app (a run like that from a shell
# has left macOS's mark on the bundle, and an update was then refused, kosmos#10082), and that it stays quiet everywhere else. Every arm, diffed.
_ownbundle_table_expected='own copy, a self-test -> warns, naming its bin/kosmos-app
own copy, another self-test -> warns, naming its bin/kosmos-app
own copy, a check the app starts itself -> quiet
own copy, spelled in other capitals -> warns, naming its bin/kosmos-app
own copy, opened with no flag -> quiet
own copy, a flag that is not Kosmos'"'"'s -> quiet
the plain file -> quiet
the Applications copy -> warns, naming the plain file by where Kosmos keeps it
a scratch copy outside an app folder -> warns, naming the plain file by where Kosmos keeps it
a bundle of another name -> quiet
a copy inside any app folder (a build stage) -> warns, naming its bin/kosmos-app
the flag only as the program name -> quiet'
_ownbundle_table_stderr="$(mktemp "${TMPDIR:-/tmp}/ownbundle-table-stderr.XXXXXXXXXX")"
_ownbundle_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-ownbundle-selftest 2>"$_ownbundle_table_stderr")" || { echo "the native app's --kosmos-app-ownbundle-selftest failed to run or hung; its stderr:" >&2; cat "$_ownbundle_table_stderr" >&2; rm -f "$_ownbundle_table_stderr"; exit 1; }
grep -q "^kosmos-app: this ran from a copy of the Kosmos app" "$_ownbundle_table_stderr" && { echo "the native app warned about its own bundle when run as the plain file app/bin/kosmos-app (kosmos#10144):" >&2; cat "$_ownbundle_table_stderr" >&2; rm -f "$_ownbundle_table_stderr"; exit 1; }
rm -f "$_ownbundle_table_stderr"
[ "$_ownbundle_table_actual" = "$_ownbundle_table_expected" ] || { printf '%s\n' "the native app's kosmos#10144 own-bundle self-test warning drifted." "EXPECTED:" "$_ownbundle_table_expected" "ACTUAL:" "$_ownbundle_table_actual" >&2; exit 1; }
# The #2124 single-instance DEFER decision, diffed against its expected table, so BOTH
# arms are machine-checked at build time (no window server): the duplicate-launch arm
# (dedup FIRES) and the #2094 relaunch-handoff arm (dedup EXCLUDED, so the deliberate
# self-update relaunch is not deduped to nothing). A drift here means the guard would
# either miss a duplicate or break the update relaunch -- both the bugs #2124 fixes.
_instance_table_expected='handoff=false otherRunning=false -> defer=false
handoff=false otherRunning=true -> defer=true
handoff=true otherRunning=false -> defer=false
handoff=true otherRunning=true -> defer=false'
_instance_table_stderr="$(mktemp "${TMPDIR:-/tmp}/instance-table-stderr.XXXXXXXXXX")"
_instance_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-instance-selftest 2>"$_instance_table_stderr")" || { echo "the native app's --kosmos-app-instance-selftest failed to run or hung (a drifted hatch flag falls through to app.run()); its stderr:" >&2; cat "$_instance_table_stderr" >&2; exit 1; }
[ "$_instance_table_actual" = "$_instance_table_expected" ] || { printf '%s\n' "the native app's #2124 single-instance decision table drifted (both arms: dedup fires on a duplicate launch, EXCLUDED on the #2094 relaunch handoff)." "EXPECTED:" "$_instance_table_expected" "ACTUAL:" "$_instance_table_actual" >&2; exit 1; }
# #2125 slice 3: the native Accessibility WRITER, both hatches, on the signed binary.
# --kosmos-app-axcheck writes the verdict engine/a11ystatus.js reads and gates the
# first-run Continue on. A build machine's REAL AXIsProcessTrusted is environment-
# dependent (the gating trusted:false state is unreachable on a granted box), so the
# trust value is MOCKED here to prove BOTH written states land where the engine reads
# (store.ROOT/a11y-status.json, resolved via AGENT_WORKFORCE_DATA). A drifted hatch
# flag falls through to app.run() and HANGS headless -- the alarm turns that into a
# fail, same as every hatch above. Writes to a throwaway data dir, never the real one.
_ax_data="$(mktemp -d "${TMPDIR:-/tmp}/ax-smoke.XXXXXXXXXX")"
AGENT_WORKFORCE_DATA="$_ax_data" KOSMOS_AXCHECK_FORCE_TRUSTED=0 perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-axcheck >/dev/null 2>&1 || { echo "the native app's --kosmos-app-axcheck failed to run or hung (a drifted hatch flag falls through to app.run())" >&2; exit 1; }
grep -q '"trusted":false' "$_ax_data/Kosmos/a11y-status.json" 2>/dev/null || { echo "the native app's --kosmos-app-axcheck (mock not-trusted) did not write trusted:false where the engine reads it (store.ROOT/a11y-status.json) -- the writer and reader would miss each other" >&2; exit 1; }
AGENT_WORKFORCE_DATA="$_ax_data" KOSMOS_AXCHECK_FORCE_TRUSTED=1 perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-axcheck >/dev/null 2>&1 || { echo "the native app's --kosmos-app-axcheck (mock trusted) failed to run or hung" >&2; exit 1; }
grep -q '"trusted":true' "$_ax_data/Kosmos/a11y-status.json" 2>/dev/null || { echo "the native app's --kosmos-app-axcheck (mock trusted) did not write trusted:true" >&2; exit 1; }
# --kosmos-app-axprompt shows the system Accessibility prompt (non-blocking) and adds
# Tmux to the list; prove it loads and exits cleanly under hardened runtime.
perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-axprompt >/dev/null 2>&1 || { echo "the native app's --kosmos-app-axprompt failed to run or hung" >&2; exit 1; }
rm -rf "$_ax_data"
# The MENU BAR (#994), diffed against its expected table, for the same reason
# the Reload table above is: it is machine-checked at build time instead of by
# a headed walk.
#
# 🛑 THIS ONE EXISTS BECAUSE THE ABSENCE WAS INVISIBLE. The bar carried SIX
# shortcuts for the life of the app -- no Undo, no Hide, no Minimize, no Close,
# no Settings -- and nobody noticed, because a menu item that was never added
# looks exactly like an app until somebody presses the key. "Remember to check"
# is precisely the mechanism that already failed here.
#
# ⚠️ WHAT IT PROVES AND WHAT IT DOES NOT. This is a STRUCTURAL check: the item
# exists and carries that key equivalent. It cannot tell you the action does
# anything -- Undo and Settings in particular can be present and inert -- so a
# change to either still owes a headed press. It catches the failure mode that
# actually happened, which is an item silently disappearing or never arriving.
# ⚠️ SINGLE-QUOTED, so a future item title containing an ASCII apostrophe
# would terminate this literal mid-string and surface as a shell syntax error
# rather than a menu drift. Today's table is clean (verified: no 0x27 byte).
# If a title ever needs one, move this to a heredoc.
_menu_table_expected='menu:Kosmos
  item:About Kosmos	shortcut:-	action:orderFrontStandardAboutPanel:	target:-
  sep
  item:Settings…	shortcut:cmd+,	action:openSettings:	target:set
  item:Run agents on this computer	shortcut:-	action:runAgentsHere:	target:set
  item:Update Kosmos	shortcut:-	action:updateKosmosNow:	target:set
  item:Forget Always-Allowed Computers	shortcut:-	action:forgetAlwaysAllowedComputers:	target:set
  sep
  item:Services	shortcut:-	action:submenuAction:	target:set
  sep
  item:Hide Kosmos	shortcut:cmd+h	action:hide:	target:-
  item:Hide Others	shortcut:cmd+opt+h	action:hideOtherApplications:	target:-
  item:Show All	shortcut:-	action:unhideAllApplications:	target:-
  sep
  item:Quit Kosmos	shortcut:cmd+q	action:terminate:	target:-
menu:Edit
  item:Undo	shortcut:cmd+z	action:undo:	target:-
  item:Redo	shortcut:cmd+shift+z	action:redo:	target:-
  sep
  item:Cut	shortcut:cmd+x	action:cut:	target:-
  item:Copy	shortcut:cmd+c	action:copy:	target:-
  item:Paste	shortcut:cmd+v	action:paste:	target:-
  item:Select All	shortcut:cmd+a	action:selectAll:	target:-
menu:View
  item:Reload	shortcut:cmd+r	action:reloadBoard:	target:set
  item:Back to This Computer	shortcut:cmd+shift+h	action:backToThisComputer:	target:set
menu:Window
  item:Minimize	shortcut:cmd+m	action:performMiniaturize:	target:-
  item:Zoom	shortcut:-	action:performZoom:	target:-
  item:Close	shortcut:cmd+w	action:performClose:	target:-
  sep
  item:Kosmos	shortcut:cmd+0	action:showBoardWindow:	target:set
  sep
  item:Bring All to Front	shortcut:-	action:arrangeInFront:	target:-'
# Pre-declared and trapped up top with its siblings (line ~37): a mktemp
# that is not on the ONE EXIT trap leaks a file per build, including every
# FAILING build, which is the exact class the single trap exists to prevent.
_menu_table_stderr="$(mktemp "${TMPDIR:-/tmp}/menu-table-stderr.XXXXXXXXXX")"
_menu_table_actual="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-menu-selftest 2>"$_menu_table_stderr")" || { echo "the native app's --kosmos-app-menu-selftest failed to run or hung (a drifted hatch flag falls through to app.run()); its stderr:" >&2; cat "$_menu_table_stderr" >&2; exit 1; }
[ "$_menu_table_actual" = "$_menu_table_expected" ] || { printf '%s\n' "the native app's menu bar drifted from the expected table (#994). A menu item that vanishes is invisible until somebody presses the key it no longer has." "EXPECTED:" "$_menu_table_expected" "ACTUAL:" "$_menu_table_actual" >&2; exit 1; }
# ---- the file picker actually opens (kosmos#1032) ---------------------------
# A WKWebView does not open a file picker itself: it ASKS the host app through
# WKUIDelegate.runOpenPanelWith. Kosmos shipped with no uiDelegate at all, so
# every + button in the product was dead and silent -- no error, no console
# line, nothing. Drag-and-drop kept working, which is why it read as a
# cosmetic gap rather than a broken feature.
#
# 🛑 NO BROWSER CHECK CAN EVER CATCH THIS. In a browser the picker belongs to
# the browser; the open-panel handshake only exists when a page is hosted by an
# app. The whole failure lives in the one seam the page suite is structurally
# blind to, so the gate has to live here, next to the binary.
#
# ⚠️ THIS ONE NEEDS A WINDOW SERVER, unlike the menu table above. It builds a
# real WKWebView and presses a real button. On a machine with no console
# session it is SKIPPED LOUDLY rather than failed, the same bargain
# tools/test-floor-gate-tree.sh strikes when there is no swiftc: a release cut
# on a headless box must not be blocked by a check that box cannot run. The
# skip line names what went unchecked so it is never silent.
if [ "$(stat -f%Su /dev/console 2>/dev/null)" = "$(id -un)" ]; then
  _fp_rc=0
  _fp_out="$(perl -e 'alarm 80; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-filepanel-selftest 2>&1)" || _fp_rc=$?
  printf '%s\n' "$_fp_out" | sed 's/^/    /'
  # ⚠️ THE CAUSE DECIDES THE SENTENCE, because most non-zero exits here are not
  # a broken product. A drifted hatch flag falls through to app.run() and gets
  # SIGALRM'd (142); a missing binary is 127; a box that owns the console but
  # cannot reach the window server fails for its own reasons. Blaming the +
  # button for those is a false accusation that stops a cut, which is the same
  # over-broad message the menu gate above deliberately splits in two.
  # 🛑 THE VERDICT IS THE OUTPUT, NOT THE EXIT STATUS, in BOTH directions.
  #
  # Reading only $? fails twice over. A future edit that returns early exits 0
  # and proves nothing, which is exactly the structural check this gate exists
  # to replace. And a non-zero exit says nothing about WHO is at fault: a
  # drifted hatch flag falls through to app.run() and gets SIGALRM'd, a missing
  # binary is 127, and a delegate that fails to answer its completion handler
  # makes WebKit raise and the app abort at 134. Blaming the + button for the
  # first two is a false accusation that stops a cut; exonerating the product
  # for the third is worse.
  #
  # So each arm is named, and the FIRST ONE MISSING is the message. A run
  # that printed none of them never got going and is the only case where the
  # product is genuinely not implicated.
  _fp_missing=""
  for _fp_want in "uiDelegate:set" "press:hidden-input	asked-for-panel:yes" "press:visible-input	asked-for-panel:yes" "press:real-presenter	panel-on-screen:yes" "press:window-clicked-over-the-picker	picker-stays-in-front:yes" "press:after-a-cancel	reaches-the-app-again:yes" "press:with-a-sheet-up	no-abort-and-panel-presented:yes" "press:dropped-callback	no-abort:yes asked:yes" "press:after-a-dropped-callback	reaches-the-app-again:yes" "press:after-a-hung-picker	reaches-the-app-again:yes" "rule:picker-still-up	shown+here:up gone+here:gone shown+away:up gone+away:up" "press:still-up-past-first-look	left-alone:yes" "press:gone-once-then-back	left-alone:yes"; do
    case "$_fp_out" in
      *"$_fp_want"*) ;;
      *) [ -n "$_fp_missing" ] || _fp_missing="$_fp_want" ;;
    esac
  done
  if [ -n "$_fp_missing" ]; then
    # ⚠️ TIMED OUT IS TESTED FIRST, AND THE ORDER IS THE WHOLE POINT. The hatch
    # prints `uiDelegate:...` as its first statement, before any async work, so
    # EVERY run that can reach its own watchdog has already printed it. With the
    # product arm first, a genuine hang matched `*"uiDelegate:"*` and was
    # reported as "the file picker is broken" -- the one shape the comment above
    # says must not be blamed on the + button was the shape that got blamed.
    # A dead branch that reads as a live guard is worse than no branch.
    # tools.filepanel-gate.test.js fails if this order is put back.
    case "$_fp_out" in
      *"filepanel selftest TIMED OUT"*)
        # ⚠️ THE FULL, UNIQUE TOKEN, not a bare "TIMED OUT". This arm is tested
        # FIRST, so a bare substring would let any output that happens to
        # contain those two words -- including a genuinely broken build whose
        # WebKit stderr says them -- exonerate the product. The hatch prints
        # this exact phrase and nothing else does.
        # ⚠️ AND THE CLAIM IS BOUNDED ON PURPOSE. This says the gate could not
        # finish, not that the product is innocent: a product-caused run-loop
        # block (a future runModal on the open-panel path -- this file already
        # uses runModal in three places) would hang here too and land in this
        # arm. "Could not be judged" is what the evidence supports.
        echo "the #1032 file-picker gate did not finish (exit $_fp_rc). It could not judge the + button either way, so this is NOT a verdict on the product. Look at the output above before assuming either." >&2 ;;
      *"filepanel selftest SETUP INCONCLUSIVE"*)
        # ⚠️ TESTED BEFORE THE PRODUCT ARM, for the same reason TIMED OUT is: the
        # output still carries the uiDelegate:/press: lines from the arms that DID
        # run, so this must win over the `*"press:"*` arm below. The #2807
        # with-a-sheet-up arm prints this when its precondition (a sheet actually
        # attached to the host) never held within the poll window -- a slow/busy
        # build box, NOT the product. Like TIMED OUT this is the gate failing to
        # RUN its check, so the cut stops (re-cut on a quieter box) but the + button
        # is not implicated.
        echo "the #1032 file-picker gate's #2807 with-a-sheet-up arm could not set up (exit $_fp_rc): the host sheet never attached in time (a slow build box), so that arm could not run. This is NOT a verdict on the product; re-cut on a quieter box. Output above." >&2 ;;
      *"press:"*|*"uiDelegate:"*)
        printf '%s\n' "the native app's file picker is broken (#1032). The gate got as far as it could and then this did not hold:" "    $_fp_missing" "A + button will do nothing, or Cancel will take the app down with it. Output above; exit $_fp_rc." >&2 ;;
      *)
        echo "the #1032 file-picker gate never ran (exit $_fp_rc) and printed none of its arms. Its output is above; the product is NOT implicated." >&2 ;;
    esac
    exit 1
  fi
  [ "$_fp_rc" -eq 0 ] || { echo "the #1032 file-picker gate printed every arm and still exited $_fp_rc. Treat that as the gate being broken, not as a pass." >&2; exit 1; }
  echo "==> native app: the file picker asks for a panel (#1032)"
else
  echo "==> SKIPPED the #1032 file-picker gate: no console session for this user, so a WKWebView cannot be built here. The + button is UNCHECKED in this bundle." >&2
fi

# ---- the app answers the board's JS dialogs (#3309) ------------------------
# alert()/confirm()/prompt() are drawn by the HOST through WKUIDelegate, not by
# WKWebView itself, so with the three runJavaScript*Panel methods unimplemented the
# app dropped every board confirm() SILENTLY (returned false, nothing on screen) --
# a destructive "are you sure?" did nothing in the Mac app while the Windows window
# showed it. This gate runs the in-process #3309 self-test: it proves the three
# delegates fire and their return values round-trip. Like the #1032 gate it builds
# a real WKWebView, so it needs a window server and is SKIPPED LOUDLY on a headless
# box rather than blocking a cut that box cannot run.
# The #3309 gate needs a window server (it builds a real WKWebView), so it is
# console-session-guarded like the #1032 gate: SKIP loudly on a headless box.
if [ "$(stat -f%Su /dev/console 2>/dev/null)" = "$(id -un)" ]; then
  _js_rc=0
  _js_out="$(perl -e 'alarm 40; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-jspanels-selftest 2>&1)" || _js_rc=$?
  printf '%s\n' "$_js_out" | sed 's/^/    /'
  # 🛑 #3309 GATE - THE VERDICT IS THE OUTPUT, NOT THE EXIT STATUS (same reasoning as
  # the #1032 gate): a future early-return would exit 0 and prove nothing, and a
  # non-zero exit does not say who is at fault -- a drifted hatch flag SIGALRMs at 142,
  # a missing binary is 127, a delegate that never answers its completion aborts the app
  # at 134. So require every arm to be present in the output. (tools.jspanels-gate.test.js
  # extracts from this marker through the closing marker and pins the verdict/blame logic;
  # everything above it - the console guard, the selftest invocation - is not extracted.)
  _js_missing=""
  for _js_want in "uiDelegate:set" "mapping:confirm-ok-true:yes" "mapping:confirm-cancel-false:yes" "mapping:prompt-ok-text:yes" "mapping:prompt-cancel-nil:yes" "buttons:confirm-ok-first:yes" "buttons:prompt-ok-first:yes" "delegate-fired:alert:yes" "delegate-fired:confirm:yes" "delegate-fired:prompt:yes" "return-value:confirm-true:yes" "return-value:prompt-typed:yes"; do
    case "$_js_out" in
      *"$_js_want"*) ;;
      *) [ -n "$_js_missing" ] || _js_missing="$_js_want" ;;
    esac
  done
  if [ -n "$_js_missing" ]; then
    # TIMED OUT is tested FIRST: the hatch prints `uiDelegate:` before any async
    # work, so every run that reaches its own watchdog has already printed it, and a
    # product-arm-first order would misblame a genuine hang. The unique full phrase,
    # not a bare "TIMED OUT", so unrelated stderr cannot exonerate the product.
    case "$_js_out" in
      *"jspanels selftest TIMED OUT"*)
        echo "the #3309 JS-dialog gate did not finish (exit $_js_rc). It could not judge the dialogs either way, so this is NOT a verdict on the product; look at the output above." >&2 ;;
      *"delegate-fired:"*|*"mapping:"*|*"buttons:"*|*"uiDelegate:"*)
        printf '%s\n' "the native app's JS-dialog handling is wrong (#3309). The gate ran and then this did not hold:" "    $_js_missing" "Depending on the arm: a board dialog is dropped (delegate-fired/uiDelegate), OR the OK/Cancel mapping is inverted so Cancel acts as OK (mapping/buttons) -- worse than dropping it. Output above; exit $_js_rc." >&2 ;;
      *)
        echo "the #3309 JS-dialog gate never ran (exit $_js_rc) and printed none of its arms. Output above; the product is NOT implicated." >&2 ;;
    esac
    exit 1
  fi
  [ "$_js_rc" -eq 0 ] || { echo "the #3309 JS-dialog gate printed every arm and still exited $_js_rc. Treat that as the #3309 gate being broken, not as a pass." >&2; exit 1; }
  echo "==> native app: board JS alert/confirm/prompt reach the app (#3309)"
else
  echo "==> SKIPPED the #3309 JS-dialog gate: no console session for this user, so a WKWebView cannot be built here. Board dialogs are UNCHECKED in this bundle." >&2
fi

# ---- the app can tell when it is the stale half (kosmos#1042) --------------
# The app and the board are separate processes on independent update paths: an
# update restarts the board and leaves the app running, a quit-and-reopen does
# the reverse (measured on the coordinator by Ice Cream Kitty). So the two are
# routinely different versions, and the app comparing itself against the board
# is the only thing that can say so. This gate is the comparison, not the
# dialog: pure, fast, and it needs no window server, unlike the #1032 one.
_stale_rc=0
_stale_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-stale-selftest 2>&1)" || _stale_rc=$?
# ⚠️ THE CAUSE DECIDES THE SENTENCE, and the first version of this gate did not.
# It reported EVERY non-zero exit as "the comparison is wrong", which is false
# for a 20s SIGALRM (142), an exec failure (127), and a missing or
# non-executable binary. The #1032 gate fifty lines above exists to not do that
# and says so at length; this one reintroduced the shape it warns about.
# ⚠️ THE ORDER IS MOST-SPECIFIC FIRST, NOT "timeout first". An earlier version of
# this comment said the timeout arm was tested first; it is the DEFAULT arm and
# is tested last, and the comment was wrong about the code directly beneath it.
# The order that matters is that the selftest's own integrity guards are matched
# BEFORE the product arm, because both of them print a line containing
# `stale-check:` and would otherwise be reported as a broken product.
if [ "$_stale_rc" -ne 0 ]; then
  case "$_stale_out" in
    *"stale-check: only "*|*"row is gone, which is the row this file exists for"*|*"buttons are wrong"*)
      # The selftest's OWN guards firing: rows removed, or the notice's buttons
      # wrong. Neither is a verdict on the version comparison, and both landed
      # in the arm below until this arm existed.
      # ⚠️ FULL TOKENS, NOT BARE WORDS. This matched `*"proved nothing"*` and
      # `*"row is gone"*`, which are ordinary English that any future row's free-
      # text `why` column could contain -- and a real comparison failure whose
      # wording happened to include them would have been EXONERATED. That is the
      # spoofing failure the #1032 gate forbids by name and pins with a test.
      printf '%s\n' "the #1042 selftest is no longer testing anything, so it cannot vouch for the comparison:" "$_stale_out" >&2 ;;
    *"stale-check:"*)
      printf '%s\n' "the native app's stale-version comparison is wrong (#1042). Its own rows:" "$_stale_out" >&2 ;;
    *)
      printf '%s\n' "the #1042 gate did not finish (exit $_stale_rc): a timeout, a missing binary, or something that is not the comparison. It could not judge it either way." "$_stale_out" >&2 ;;
  esac
  exit 1
fi
printf '%s\n' "$_stale_out" | sed 's/^/    /'
# 🛑 THE EXIT STATUS IS NOT ENOUGH, same reason as the #1032 gate above: a
# future edit that returns early would go green having proved nothing.
case "$_stale_out" in
  *"stale-check: all good"*) ;;
  *) echo "the #1042 gate exited 0 without reporting a verdict. Treat that as the gate being broken, not as a pass." >&2; exit 1 ;;
esac
echo "==> native app: it knows when it is the stale half (#1042)"

# ---- the Dock badge's number (kosmos#3996) -----------------------------------
# The app shows the board's counts.waiting as the red number on its Dock icon. The part that can be
# wrong without a window server is reading that number out of the board's JSON (zero and unknown
# must CLEAR the badge, never leave one up), so that part is a pure function with its own rows.
_badge_rc=0
_badge_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-badge-selftest 2>&1)" || _badge_rc=$?
if [ "$_badge_rc" -ne 0 ]; then
  case "$_badge_out" in
    *"badge-check: only "*)
      printf '%s\n' "the #3996 selftest is no longer testing anything, so it cannot vouch for the Dock badge:" "$_badge_out" >&2 ;;
    *"badge-check:"*)
      printf '%s\n' "the native app reads the Dock badge's number wrong (#3996). Its own rows:" "$_badge_out" >&2 ;;
    *)
      printf '%s\n' "the #3996 gate did not finish (exit $_badge_rc): a timeout, a missing binary, or something that is not the badge. It could not judge it either way." "$_badge_out" >&2 ;;
  esac
  exit 1
fi
printf '%s\n' "$_badge_out" | sed 's/^/    /'
case "$_badge_out" in
  *"badge-check: all good"*) ;;
  *) echo "the #3996 gate exited 0 without reporting a verdict. Treat that as the gate being broken, not as a pass." >&2; exit 1 ;;
esac
echo "==> native app: the Dock badge reads the board's waiting count (#3996)"

# ---- the app's own message notification (kosmos#9827) ------------------------
# What the page's message becomes (the phone's words, never the message's) and whether it is posted at all (never
# while Kosmos is in front on that conversation) are pure functions with their own rows. Posting and the click need a
# window server and a bundle, so they are checked on an installed app, not here. A verdict line must be there: a
# selftest that ran no rows, or died before its last line, is not a pass.
_notice_rc=0
_notice_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-notice-selftest 2>&1)" || _notice_rc=$?
case "$_notice_out" in *"notice: all good ("*) ;; *) [ "$_notice_rc" -ne 0 ] || _notice_rc=1 ;; esac
if [ "$_notice_rc" -ne 0 ]; then
  printf '%s\n' "the native app's message notification (#9827) is wrong, or its selftest did not finish (exit $_notice_rc):" "$_notice_out" >&2
  exit 1
fi
printf '%s\n' "$_notice_out" | tail -1 | sed 's/^/    /'
echo "==> native app: its own message notification reads as the phone's (#9827)"

# ---- this computer's mode (kosmos#4356) ---------------------------------------
# A computer either runs agents or connects to agents on another computer. The app reads that from
# $KOSMOS_HOME/mode the way the installer does, and a connect computer's window keeps to Kosmos Plus.
# Both are pure functions with their own rows, so no window server is needed.
_mode_rc=0
_mode_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-mode-selftest 2>&1)" || _mode_rc=$?
if [ "$_mode_rc" -ne 0 ]; then
  case "$_mode_out" in
    *"mode-check: only "*)
      printf '%s\n' "the #4356 selftest is no longer testing anything, so it cannot vouch for the computer's mode:" "$_mode_out" >&2 ;;
    *"mode-check:"*)
      printf '%s\n' "the native app reads this computer's mode, or a connect computer's links, wrong (#4356). Its own rows:" "$_mode_out" >&2 ;;
    *)
      printf '%s\n' "the #4356 gate did not finish (exit $_mode_rc): a timeout, a missing binary, or something that is not the mode. It could not judge it either way." "$_mode_out" >&2 ;;
  esac
  exit 1
fi
printf '%s\n' "$_mode_out" | sed 's/^/    /'
case "$_mode_out" in
  *"mode-check: all good"*) ;;
  *) echo "the #4356 gate exited 0 without reporting a verdict. Treat that as the gate being broken, not as a pass." >&2; exit 1 ;;
esac
echo "==> native app: it reads this computer's mode, and a connect computer keeps to Kosmos Plus (#4356)"

# ---- a download the page asks for is saved (kosmos#5167) ----------------------
# Over Kosmos+ the page hands files over as downloads (#4930's attachments, #5165's Files lists).
# WebKit saves nothing without the app's download delegate, and no browser check can reach that
# seam. This measures it in a real WKWebView: same-origin downloads land as files with the
# quarantine mark, and another origin (by link, attachment or redirect) saves nothing.
# Needs a window server, like the file-picker gate above: skipped LOUDLY on a box with no console.
# The verdict is the output, not the exit status; a timeout is the gate's fault, tested first.
if [ "$(stat -f%Su /dev/console 2>/dev/null)" = "$(id -un)" ]; then
  _dl_rc=0
  _dl_out="$(perl -e 'alarm 360; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-download-selftest 2>&1)" || _dl_rc=$?
  printf '%s\n' "$_dl_out" | sed 's/^/    /'
  case "$_dl_out" in
    *"download selftest PAGE NEVER LOADED"*)
      echo "the #5167 download gate's probe page never loaded. Every page load passes this app's download response policy, so this can be the product, not only the gate. Look at the output above." >&2
      exit 1 ;;
    *"download selftest TIMED OUT"*)
      echo "the #5167 download gate did not finish (exit $_dl_rc). It could not judge downloads either way, so this is NOT a verdict on the product. Look at the output above before assuming either." >&2
      exit 1 ;;
    *"rows ran, so this proved nothing"*)
      echo "the #5167 download gate ran short, so it could not judge downloads either way. This is the gate, not a verdict on the product." >&2
      exit 1 ;;
    *"download-check: all good"*)
      [ "$_dl_rc" -eq 0 ] || { echo "the #5167 download gate reported all good but exited $_dl_rc. Treat that as the gate being broken." >&2; exit 1; } ;;
    *"download-check:"*)
      echo "the native app does not save a download the page asks for, or saves one it must not (#5167). Its own rows are above." >&2
      exit 1 ;;
    *)
      [ "$_dl_rc" -eq 142 ] && { echo "the #5167 download gate was stopped by the build's own alarm (360s): it timed out, so it could not judge downloads either way." >&2; exit 1; }
      echo "the #5167 download gate did not finish (exit $_dl_rc): a crash, a missing binary, a drifted hatch flag, or no local listener. It printed no verdict, so it could not judge downloads." >&2
      exit 1 ;;
  esac
  echo "==> native app: a download the page asks for is saved, and only from the page's own origin (#5167)"
else
  echo "==> SKIPPED (no console session): the #5167 download gate needs a window server. Downloads in the app were NOT checked by this build." >&2
fi

# ---- the board window refuses loads to other ports on this computer (kosmos#10049) ----
# Measured in a real WKWebView with the app's own delegate: with the app's rules on the window, a board
# page's loads to another port on this computer do not arrive and the board's own still do. Its first
# rows are a control run with such loads allowed, where every one must arrive.
# Needs a window server, like the download gate above: skipped LOUDLY on a box with no console.
# The verdict is the output, not the exit status; a timeout or a short run is the gate's fault, tested first.
if [ "$(stat -f%Su /dev/console 2>/dev/null)" = "$(id -un)" ]; then
  _ll_rc=0
  _ll_out="$(perl -e 'alarm 150; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-localload-selftest 2>&1)" || _ll_rc=$?
  printf '%s\n' "$_ll_out" | sed 's/^/    /'
  case "$_ll_out" in
    *"localload selftest TIMED OUT"*|*"localload selftest NEVER HAPPENED"*|*"localload selftest: no listener"*)
      echo "the #10049 local-load gate did not finish (exit $_ll_rc). It could not judge the loads either way. One exception: if the line above names \"the rules being put on the window\", the app's own rules did not compile, and that IS the product. Look at the output above." >&2
      exit 1 ;;
    *"rows ran, so this proved nothing"*)
      echo "the #10049 local-load gate ran short, so it could not judge either way. This is the gate, not a verdict on the product." >&2
      exit 1 ;;
    *"localload-check: the board did not load its own page"*)
      echo "the native app refused the board its own page under the local-load rules (#10049). Its own rows are above." >&2
      exit 1 ;;
    *"localload-check: all good"*)
      [ "$_ll_rc" -eq 0 ] || { echo "the #10049 local-load gate reported all good but exited $_ll_rc. Treat that as the gate being broken." >&2; exit 1; } ;;
    *"localload-check:"*)
      echo "the native app lets a board page load from another port on this computer, or refuses the board its own, or a control row failed (#10049). Its own rows are above." >&2
      exit 1 ;;
    *)
      [ "$_ll_rc" -eq 142 ] && { echo "the #10049 local-load gate was stopped by the build's own alarm (150s): it timed out, so it could not judge either way." >&2; exit 1; }
      echo "the #10049 local-load gate did not finish (exit $_ll_rc): a crash, a missing binary or a drifted hatch flag. It printed no verdict." >&2
      exit 1 ;;
  esac
  echo "==> native app: the board window refuses loads to other ports on this computer (#10049)"
else
  echo "==> SKIPPED (no console session): the #10049 local-load gate needs a window server. Loads to other local ports were NOT checked by this build." >&2
fi

# ---- a stray Delete key never leaves the page (kosmos#9673) -------------------
# WebKit's Backspace (the Mac's Delete key) outside a text field goes Back in a WKWebView, and
# showing another computer through Kosmos+ is a navigation, so Back left that computer (Josh 12-01).
# The app refuses every back/forward navigation of the main frame. This measures it in the real web
# view and delegate: page A, then the PAGE goes to B, then each key with nothing focused. The
# expected lines are a table; field-backspace is the control (a text field still deletes),
# back-history:yes proves a key COULD have left, and backspace-control:left (the refusal switched
# off for one press) proves the key really reaches WebKit's go-back, so the gate can fail. Needs a window
# server, like the gates above: skipped LOUDLY on a box with no console.
if [ "$(stat -f%Su /dev/console 2>/dev/null)" = "$(id -un)" ]; then
  _bs_expected='back-history:yes
backspace:stayed
back-cursor:B
delete:stayed
field-backspace:deleted
backspace-control:left'
  _bs_rc=0
  # stderr kept apart (WebKit logs there), so stdout compares exactly and a failure still shows what it said.
  _bs_stderr="$(mktemp "${TMPDIR:-/tmp}/backspace-stderr.XXXXXXXXXX")"
  _bs_out="$(perl -e 'alarm 60; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-backspace-selftest 2>"$_bs_stderr")" || _bs_rc=$?
  printf '%s\n' "$_bs_out" | sed 's/^/    /'
  if [ "$_bs_rc" -ne 0 ] || [ "$_bs_out" != "$_bs_expected" ]; then
    echo "    its stderr:" >&2; sed 's/^/      /' "$_bs_stderr" >&2
  fi
  case "$_bs_out" in
    *"SETUP INCONCLUSIVE"*)
      echo "the #9673 gate built no back history, so no key could have left the page: it cannot judge the Delete key either way. This is the gate, not a verdict on the product." >&2
      exit 1 ;;
    *"TIMED OUT"*)
      echo "the #9673 gate's pages never loaded (exit $_bs_rc), so it could not judge the Delete key either way." >&2
      exit 1 ;;
  esac
  if [ "$_bs_rc" -ne 0 ]; then
    echo "the #9673 gate did not finish (exit $_bs_rc; 142 is the build's own 60s alarm; the run's own waits can reach about 50 s): a crash, a hang or a drifted hatch flag. It could not judge the Delete key." >&2
    exit 1
  fi
  if [ "$_bs_out" != "$_bs_expected" ]; then
    printf '%s\n' "a stray Delete or Backspace leaves the page in the native app, or a text field no longer deletes (#9673). Expected:" "$_bs_expected" >&2
    exit 1
  fi
  echo "==> native app: Delete and Backspace outside a text field stay on the page; in a field they still delete (#9673)"
else
  echo "==> SKIPPED (no console session): the #9673 gate needs a window server. The Delete key in the app was NOT checked by this build." >&2
fi

# ---- a connect computer's update look (kosmos#4382) ---------------------------
# A connect computer runs no board, so the app runs `kosmos update --if-newer` and reads its last
# line. The reading is pure, with its own rows: an answer it cannot read is unknown, never current.
_upd_rc=0
_upd_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-update-selftest 2>&1)" || _upd_rc=$?
if [ "$_upd_rc" -ne 0 ]; then
  case "$_upd_out" in
    *"update-check: only "*)
      printf '%s\n' "the #4382 selftest is no longer testing anything, so it cannot vouch for the update look:" "$_upd_out" >&2 ;;
    *"update-check:"*)
      printf '%s\n' "the native app reads the CLI's update answer wrong (#4382). Its own rows:" "$_upd_out" >&2 ;;
    *)
      printf '%s\n' "the #4382 gate did not finish (exit $_upd_rc): a timeout, a missing binary, or something that is not the update look. It could not judge it either way." "$_upd_out" >&2 ;;
  esac
  exit 1
fi
printf '%s\n' "$_upd_out" | sed 's/^/    /'
case "$_upd_out" in
  *"update-check: all good"*) ;;
  *) echo "the #4382 gate exited 0 without reporting a verdict. Treat that as the gate being broken, not as a pass." >&2; exit 1 ;;
esac
echo "==> native app: a connect computer reads its update look right (#4382)"

# ---- dictation's decisions (kosmos#4409) --------------------------------------
# Which language the mic listens in (on-device only: no model means a refusal, never a network
# recognizer), and the refusal that replaces a crash when a usage string is missing. The microphone
# itself cannot run here; these are the parts that can.
_voice_rc=0
_voice_out="$(perl -e 'alarm 20; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-app" --kosmos-app-voice-selftest 2>&1)" || _voice_rc=$?
if [ "$_voice_rc" -ne 0 ]; then
  case "$_voice_out" in
    *"voice-check: only "*)
      printf '%s\n' "the #4409 selftest is no longer testing anything, so it cannot vouch for dictation:" "$_voice_out" >&2 ;;
    *"voice-check:"*)
      printf '%s\n' "the native app's dictation decisions are wrong (#4409). Its own rows:" "$_voice_out" >&2 ;;
    *)
      printf '%s\n' "the #4409 gate did not finish (exit $_voice_rc): a timeout, a missing binary, or something that is not dictation. It could not judge it either way." "$_voice_out" >&2 ;;
  esac
  exit 1
fi
printf '%s\n' "$_voice_out" | sed 's/^/    /'
case "$_voice_out" in
  *"voice-check: all good"*) ;;
  *) echo "the #4409 gate exited 0 without reporting a verdict. Treat that as the gate being broken, not as a pass." >&2; exit 1 ;;
esac
echo "==> native app: dictation listens on-device only, or not at all (#4409)"

_app_bin_sha="$(shasum -a 256 "$STAGE/app/bin/kosmos-app" | awk '{print $1}')"
echo "==> native app: kosmos-app signed $_app_bin_sha"

# ---- kosmos-se, the Secure Enclave admin signer (kosmos#7116 step 2) ---------
# An admin's approvals (a member's computer enrolled for backups and hand-over) are signed with a key held in this
# Mac's Secure Enclave, by native-se/main.swift. Its caller must find it here, in the app's OWN bin, and nowhere else
# (never a path a page or the coordinator gives; engine/seadmin.js says so; the caller is a later slice). Compiled to the floor, Developer ID signed with hardened runtime
# and the same identity as kosmos-app, here, BEFORE the sealed app below and before notarisation (Baron 11-19: a binary
# signed after the seal breaks the notarised app for a quarantined copy). No entitlements: its key file is a blob only
# this Mac's Enclave can use, so it needs no keychain group and no signed app (measured 2026-11-03, native-se/main.swift).
# release-freeze.sh requires it in every sealed bundle whose tree has native-se/main.swift, verified by its signature.
echo "==> compiling the Secure Enclave admin signer (native-se/main.swift)"
swiftc -target "arm64-apple-macos$(cat "$REPO/tools/macos-floor")" -O "$REPO/native-se/main.swift" -o "$STAGE/app/bin/kosmos-se" 2>&1 | sed 's/^/    /' \
  || { echo "the Secure Enclave admin signer failed to compile" >&2; exit 1; }   # Baron's review of #8772: under pipefail a bare pipeline exits before the line below
[ -x "$STAGE/app/bin/kosmos-se" ] || { echo "the Secure Enclave admin signer failed to compile" >&2; exit 1; }
codesign_ts_retry --force --options runtime --timestamp -s "$_codesign_id" "$STAGE/app/bin/kosmos-se" || {
  printf '%s\n' "could not Developer ID sign the Secure Enclave admin signer as \"$_codesign_id\". NOT falling back to ad-hoc." >&2; exit 1; }
codesign -v --strict "$STAGE/app/bin/kosmos-se" 2>&1 | sed 's/^/    /' || { echo "the Secure Enclave admin signer's signature did not verify after signing" >&2; exit 1; }
# Run it, not only verify it: with no arguments it prints its usage and exits 2, which proves the signed binary loads
# under hardened runtime here. Any other exit (a crash, a load failure, a hang the alarm ends) refuses the build.
perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-se" >/dev/null 2>&1 && _se_rc=0 || _se_rc=$?
[ "$_se_rc" -eq 2 ] || { echo "the signed Secure Enclave admin signer does not run (exit $_se_rc, expected its usage exit 2)" >&2; exit 1; }
_se_sha="$(shasum -a 256 "$STAGE/app/bin/kosmos-se" | awk '{print $1}')"
echo "==> Secure Enclave admin signer: kosmos-se signed $_se_sha"

# ---- kosmos-kc, the keychain lock check (kosmos#10228 slice 2c) ------------
# engine/keychainwall.js asks it, before every start of an agent with a keychain of its own, whether that keychain file
# is locked, without ever raising a dialog (native-kc/main.swift). Like kosmos-se: found only in the app's OWN bin,
# compiled to the floor, Developer ID signed with hardened runtime here, before the sealed app and notarisation. No
# entitlements: it reads one keychain file's lock state with interaction switched off and never reads an item. Its
# SecKeychain calls are deprecated, so the compiler prints warnings; that is expected. Once this line exists,
# release-freeze.sh demands it in the bundle and checks it by its signature (identifier kosmos-kc).
echo "==> compiling the keychain lock check (native-kc/main.swift)"
swiftc -target "arm64-apple-macos$(cat "$REPO/tools/macos-floor")" -O "$REPO/native-kc/main.swift" -o "$STAGE/app/bin/kosmos-kc" 2>&1 | sed 's/^/    /' \
  || { echo "the keychain lock check failed to compile" >&2; exit 1; }
[ -x "$STAGE/app/bin/kosmos-kc" ] || { echo "the keychain lock check failed to compile" >&2; exit 1; }
# -i: step 4b requires identifier kosmos-kc, so it is named here rather than left to codesign's default.
codesign_ts_retry --force --options runtime --timestamp -s "$_codesign_id" -i kosmos-kc "$STAGE/app/bin/kosmos-kc" || {
  printf '%s\n' "could not Developer ID sign the keychain lock check as \"$_codesign_id\". NOT falling back to ad-hoc." >&2; exit 1; }
codesign -v --strict "$STAGE/app/bin/kosmos-kc" 2>&1 | sed 's/^/    /' || { echo "the keychain lock check's signature did not verify after signing" >&2; exit 1; }
# Run it: with no arguments it prints its usage line on stderr and exits 1. Exit 1 is also every other failure of this
# helper, so the usage line is required too: together they show the signed binary reached its own code. Anything else
# (a crash, a load failure, a hang the alarm ends with 142, an exec failure with 127) refuses the build.
_kc_err="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-kc" 2>&1 >/dev/null)" && _kc_rc=0 || _kc_rc=$?
{ [ "$_kc_rc" -eq 1 ] && case "$_kc_err" in *"usage: kosmos-kc"*) true ;; *) false ;; esac; } || { echo "the signed keychain lock check does not run (exit $_kc_rc, expected its usage exit 1 and its usage line)" >&2; exit 1; }
# Then ask it about a file that is NOT a keychain: the usage path above exits before any Security call, and this one
# makes the signed binary open the file and ask macOS its state, which macOS answers with an error. That shows the
# hardened-runtime binary reaches the Security framework and gets an answer, with no keychain made or touched, so no
# dialog is possible. Measured 12-09 on an ad-hoc runtime-signed build: "could not read the state of <file> (status
# -25295)". The messages are looked for anywhere in the output, so a line macOS prints first does not refuse it.
# Any answer from macOS passes, since another macOS may answer differently and refusing a working helper
# would stop a cut late: "could not open", or exit 0 with "locked" or "unlocked". "no keychain at" (the file check
# before any Security call), a crash, a hang or anything else refuses the build. A real keychain's state is not asked.
_kc_probe_file="$(mktemp "${TMPDIR:-/tmp}/kosmos-kc-probe.XXXXXX")" || { echo "could not make a probe file for the keychain lock check" >&2; exit 1; }
printf 'not a keychain\n' > "$_kc_probe_file" || { rm -f "${_kc_probe_file:?}"; echo "could not write the probe file for the keychain lock check" >&2; exit 1; }
_kc_err="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$STAGE/app/bin/kosmos-kc" status "$_kc_probe_file" 2>&1)" && _kc_rc=0 || _kc_rc=$?
rm -f "${_kc_probe_file:?}"
case "$_kc_rc:$_kc_err" in "1:"*"could not read the state of "*|"1:"*"could not open "*|0:locked|0:unlocked|"0:"*$'\n'locked|"0:"*$'\n'unlocked) ;; *) echo "the signed keychain lock check did not get an answer from macOS about a non-keychain file (exit $_kc_rc: $_kc_err)" >&2; exit 1 ;; esac
_kc_sha="$(shasum -a 256 "$STAGE/app/bin/kosmos-kc" | awk '{print $1}')"
echo "==> keychain lock check: kosmos-kc signed $_kc_sha"

# ---- #5896 slice 2: the sealed Kosmos.app ----------------------------------
# The whole app, assembled and signed HERE, once, so a notarized bundle can ship (slice 3): a signed bundle cannot be
# written into afterwards, so install/setup.sh copies it as it is and every per-install fact lives in the account's
# own Library (slice 1). The Info.plist is read out of setup.sh's own build_app_bundle heredoc, so the sealed bundle
# and the per-install one that setup.sh still builds when it cannot use this one never carry different keys; only
# the version (this build's) and the floor (tools/macos-floor) are filled in here.
echo "==> assembling the sealed Kosmos.app (#5896)"
_sealed="$STAGE/app/Kosmos.app"
mkdir -p "$_sealed/Contents/MacOS" "$_sealed/Contents/Resources"
cp "$STAGE/app/bin/kosmos-app" "$_sealed/Contents/MacOS/Kosmos"
_plist="$(awk '/cat > "\$target\/Info.plist" <<PLIST/ { f = 1; next } f && /^PLIST$/ { exit } f' "$REPO/install/setup.sh")"
case "$_plist" in
  *'<key>CFBundleIdentifier</key><string>com.chaoskosmos.kosmos</string>'*) ;;
  *) echo "could not read the Info.plist out of install/setup.sh build_app_bundle (#5896): the heredoc moved or changed shape" >&2; exit 1 ;;
esac
_floor="$(cat "$REPO/tools/macos-floor")"
printf '%s\n' "$_plist" | sed -e "s/\\\$MACOS_FLOOR_MAJOR\\.\\\$MACOS_FLOOR_MINOR/$_floor/" -e "s/\\\$ver</$_ver</g" > "$_sealed/Contents/Info.plist"
if grep -q '\$' "$_sealed/Contents/Info.plist"; then
  echo "the sealed app's Info.plist still holds an unfilled \$ value (#5896): setup.sh's heredoc gained a variable this build does not fill" >&2; exit 1
fi
plutil -lint "$_sealed/Contents/Info.plist" >/dev/null || { echo "the sealed app's Info.plist is not a valid plist (#5896)" >&2; exit 1; }
if [ -f "$STAGE/app/assets/Kosmos.icns" ]; then cp "$STAGE/app/assets/Kosmos.icns" "$_sealed/Contents/Resources/Kosmos.icns"
else echo "==> note: no app/assets/Kosmos.icns staged, so the sealed Kosmos.app ships without its icon"; fi
# Signing the BUNDLE re-signs its executable with the bundle's Info.plist and resources sealed in. The same identity,
# hardened runtime, timestamp and entitlements as the binary above (#4409: the mic needs the entitlement here too).
codesign_ts_retry --force --options runtime --timestamp --entitlements "$REPO/native-app/kosmos-app.entitlements" -s "$_codesign_id" "$_sealed" || {
  printf '%s\n' "could not Developer ID sign the sealed Kosmos.app as \"$_codesign_id\". NOT falling back to ad-hoc." >&2; exit 1; }
if ! _sealed_v="$(codesign --verify --deep --strict "$_sealed" 2>&1)"; then
  printf '%s\n' "$_sealed_v" | sed 's/^/    /' >&2
  echo "the sealed Kosmos.app's signature did not verify (--deep --strict) after signing" >&2; exit 1
fi
_sealed_id="$(codesign -dv "$_sealed" 2>&1 | sed -n 's/^Identifier=//p')"
[ "$_sealed_id" = "com.chaoskosmos.kosmos" ] || { echo "the sealed Kosmos.app is signed as '$_sealed_id', not com.chaoskosmos.kosmos" >&2; exit 1; }
case "$(codesign -d --entitlements - --xml "$_sealed" 2>/dev/null)" in
  *"com.apple.security.device.audio-input"*) ;;
  *) echo "the sealed Kosmos.app's signature does not carry the microphone entitlement (#4409)" >&2; exit 1 ;;
esac
# kosmos#10144: this is a run of a bundle's own binary, the thing the app warns about, and it is meant: nothing else
# proves the sealed executable starts. It is the stage's copy; the mark macOS puts on it is an extended attribute, which
# the tarball does not carry (#6678). It is also the one real run of the warning (real arguments, real bundle path),
# so the line it prints is required, and must name the plain file beside it (matched by its ending: macOS may
# spell the stage's folder through /private).
_sealed_stderr="$(mktemp "${TMPDIR:-/tmp}/sealed-selftest-stderr.XXXXXXXXXX")"
perl -e 'alarm 15; exec @ARGV; exit 127' "$_sealed/Contents/MacOS/Kosmos" --kosmos-app-selftest >/dev/null 2>"$_sealed_stderr" \
  || { echo "the sealed Kosmos.app's executable does not run (--kosmos-app-selftest failed or hung); its stderr:" >&2; cat "$_sealed_stderr" >&2; rm -f "$_sealed_stderr"; exit 1; }
grep -q "^kosmos-app: this ran from a copy of the Kosmos app (.*/app/Kosmos\.app)\. " "$_sealed_stderr" && grep -q " through .*/app/bin/kosmos-app: " "$_sealed_stderr" \
  || { echo "the sealed Kosmos.app, run with a self-test flag from the stage's app/Kosmos.app, did not print the kosmos#10144 warning naming app/bin/kosmos-app; its stderr:" >&2; cat "$_sealed_stderr" >&2; rm -f "$_sealed_stderr"; exit 1; }
rm -f "$_sealed_stderr"
echo "==> sealed Kosmos.app: signed com.chaoskosmos.kosmos, verified --deep --strict"

# ---- the runtime ------------------------------------------------------------
node_arch() {
  case "$ARCH" in
    arm64) echo arm64 ;;
    x86_64) echo x64 ;;
    *) echo "error: unsupported arch $ARCH" >&2; exit 1 ;;
  esac
}

if [ -n "${NODE_SOURCE:-}" ]; then
  echo "==> using local node: $NODE_SOURCE (TEST BUILD, not for release)"
  NODE_SHA="local:$(shasum -a 256 "$NODE_SOURCE" | awk '{print $1}')"
  [ -x "$NODE_SOURCE" ] || { echo "error: $NODE_SOURCE is not executable" >&2; exit 1; }
  cp "$NODE_SOURCE" "$STAGE/runtime/bin/node"
else
  NARCH="$(node_arch)"
  TARBALL="node-v$NODE_VERSION-darwin-$NARCH.tar.gz"
  BASE="https://nodejs.org/dist/v$NODE_VERSION"
  TMP="$(mktemp -d)"
  # A cut re-downloads this ~35 MB runtime every time, though nodejs.org publishes
  # each version's bytes IMMUTABLY. Cache the VERIFIED tarball across cuts, keyed by
  # its version+arch name, so a repeat cut skips the download. This is the first
  # caching lever of the get-cuts-out-faster work (#2760); the per-step wall-time
  # instrumentation (#2755) gives the before/after.
  # 🛑 THE CACHE IS A SPEED OPTIMISATION, NEVER A TRUST SHORTCUT. The SHASUMS256 is
  # always fetched fresh (a few KB) and the bytes ACTUALLY USED -- cached or freshly
  # downloaded -- are verified against it below before extraction, so a stale, corrupt,
  # or poisoned cache cannot inject a node: it fails the same checksum and the build
  # aborts. The cache write is best-effort (a cache dir we cannot write must never fail
  # a real cut).
  NODE_CACHE="${KOSMOS_NODE_CACHE:-$HOME/.cache/kosmos-node-runtime}"
  echo "==> fetching node v$NODE_VERSION ($NARCH) checksums from nodejs.org"
  curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt"
  WANT="$(grep " $TARBALL\$" "$TMP/SHASUMS256.txt" | awk '{print $1}')"
  [ -n "$WANT" ] || { echo "error: $TARBALL not in SHASUMS256.txt" >&2; exit 1; }
  # The cache READ is best-effort, exactly like the write below: a cache hit that cannot
  # be copied (the file vanished in the TOCTOU window, TMP full) must fall back to a fresh
  # download rather than abort the cut -- the same "a cache must never fail a cut" promise.
  # The cp sits INSIDE the `if` condition, where a non-zero exit is a false branch, not an
  # errexit abort under `set -euo pipefail`; a partial "$TMP/$TARBALL" left by a failed cp
  # is overwritten by the `curl -o` on the download fallback, so it cannot leak into the verify.
  NODE_CACHED=0
  if [ -f "$NODE_CACHE/$TARBALL" ] \
     && [ "$(shasum -a 256 "$NODE_CACHE/$TARBALL" 2>/dev/null | awk '{print $1}')" = "$WANT" ] \
     && cp "$NODE_CACHE/$TARBALL" "$TMP/$TARBALL" 2>/dev/null; then
    echo "==> using cached node v$NODE_VERSION ($NARCH) from $NODE_CACHE"
    NODE_CACHED=1
  fi
  if [ "$NODE_CACHED" -eq 0 ]; then
    echo "==> downloading node v$NODE_VERSION ($NARCH) from nodejs.org"
    curl -fL --progress-bar "$BASE/$TARBALL" -o "$TMP/$TARBALL"
    # Populate the cache only with bytes that pass the checksum, and only if the cache
    # is writable -- an atomic rename so a killed cut never leaves a torn cache file.
    if [ "$(shasum -a 256 "$TMP/$TARBALL" | awk '{print $1}')" = "$WANT" ] \
       && mkdir -p "$NODE_CACHE" 2>/dev/null; then
      # The trailing `|| :` is LOAD-BEARING under `set -euo pipefail`: an EXISTING but
      # unwritable cache dir passes the mkdir (already there), then the cp fails and the
      # cleanup `rm -f` itself returns non-zero (permission denied traversing the dir),
      # which errexit would turn into a cut abort -- the exact "a cache we cannot write
      # must never fail a real cut" promise this block makes. `|| :` swallows it.
      { cp "$TMP/$TARBALL" "$NODE_CACHE/.$TARBALL.$$" 2>/dev/null \
          && mv "$NODE_CACHE/.$TARBALL.$$" "$NODE_CACHE/$TARBALL" 2>/dev/null; } \
        || rm -f "$NODE_CACHE/.$TARBALL.$$" 2>/dev/null || :
    fi
  fi
  echo "==> verifying checksum"
  GOT="$(shasum -a 256 "$TMP/$TARBALL" | awk '{print $1}')"
  if [ "$WANT" != "$GOT" ]; then
    echo "FAIL: checksum mismatch on $TARBALL" >&2
    echo "  want $WANT" >&2
    echo "  got  $GOT" >&2
    exit 1
  fi
  echo "    checksum ok"
  NODE_SHA="$GOT"   # the bytes actually used (cached or downloaded), verified, for the manifest (#776)
  tar -xzf "$TMP/$TARBALL" -C "$TMP"
  cp "$TMP/node-v$NODE_VERSION-darwin-$NARCH/bin/node" "$STAGE/runtime/bin/node"
  # ⚠️ Node's LICENSE travels with the binary. It is the single file that
  # carries the notices for Node AND everything Node bundles (OpenSSL, ICU,
  # V8, zlib, ...), all of which require their notices to accompany binary
  # redistribution. The tmux bundle refuses to pack without its notices;
  # the same rule holds here.
  cp "$TMP/node-v$NODE_VERSION-darwin-$NARCH/LICENSE" "$STAGE/runtime/LICENSE"
fi
if [ ! -f "$STAGE/runtime/LICENSE" ]; then
  # ⚠️ Its own flag, not KOSMOS_ALLOW_MINOS: one flag meaning both "I accept
  # a wrong floor" and "I accept a missing licence" does not stay legible,
  # and someone overriding the floor for its documented dev-machine reason
  # must not silently disable the licence check too.
  if [ -n "${KOSMOS_ALLOW_NO_LICENSE:-}" ]; then
    echo "TEST BUILD: runtime licence file not available from NODE_SOURCE" > "$STAGE/runtime/LICENSE"
    echo "    WARN: no runtime LICENSE (allowed: KOSMOS_ALLOW_NO_LICENSE test build)"
  else
    echo "FAIL: no LICENSE for the bundled runtime; binaries may not ship without their notices." >&2
    echo "      (NODE_SOURCE test builds may set KOSMOS_ALLOW_NO_LICENSE=1.)" >&2
    exit 1
  fi
fi
chmod +x "$STAGE/runtime/bin/node"
# kosmos#11865: the runtime signed with Kosmos's own Developer ID (tools/lib/sign-node.sh). Step 3 made it the
# default for a build signed with our own Developer ID, which includes a local test build on a Mac holding the
# release certificate (tools/test-install.sh builds with the default identity); an ad-hoc build (KOSMOS_CODESIGN_ID=-)
# or any other identity keeps Node's own signature. KOSMOS_SIGN_NODE_OURS=1 forces it on, 0 keeps Node's signature for
# one cut. FAIL LOUD when on: Node's signature never ships in its place.
. "$REPO/tools/lib/sign-node.sh"
_node_ours=""
_node_sha=""
_node_switch="${KOSMOS_SIGN_NODE_OURS:-}"
_node_how="KOSMOS_SIGN_NODE_OURS=1"
if [ -z "$_node_switch" ]; then
  _node_how="Signing node with our Developer ID is the default since kosmos#11865 step 3 (KOSMOS_SIGN_NODE_OURS is unset)"
  # Unset: on for our own Developer ID (the default identity, or a Developer ID Application one of our team), off
  # for ad-hoc. Any other identity stops the build: it may be ours in another spelling (a SHA-1 hash, as
  # cut-sign-preflight suggests), and guessing off would move every install's node back to Node's team.
  case "$_codesign_id" in
    -) _node_switch=0 ;;
    # The first pattern is the default identity however it is spelled (the tests set one that names no team).
    "${KOSMOS_SIGN_APP_DEFAULT:-}"|"Developer ID Application: "*"(${KOSMOS_SIGN_TEAM_ID:-})") _node_switch=1 ;;
    *) echo "KOSMOS_SIGN_NODE_OURS is unset and \"$_codesign_id\" is not recognisably Kosmos's Developer ID ($KOSMOS_SIGN_TEAM_ID): set KOSMOS_SIGN_NODE_OURS=1 if it is ours, or 0 to keep Node's signature on the runtime node." >&2; exit 1 ;;
  esac
fi
case "$_node_switch" in
  0) [ -n "${KOSMOS_SIGN_NODE_OURS:-}" ] && echo "==> keeping Node's signature on the runtime node (KOSMOS_SIGN_NODE_OURS=0)" || : ;;
  1)
    # Ad-hoc is for sign_node_ours's tests only: step 1 accepts our team's node, never an ad-hoc one.
    [ "$_codesign_id" != - ] || { echo "KOSMOS_SIGN_NODE_OURS=1 needs a Developer ID, not KOSMOS_CODESIGN_ID=-" >&2; exit 1; }
    # The tree must carry step 1, or this release's own setup.sh refuses the node it ships.
    # Read inside update_signer_ok only, and inside AllowProcesses only, so text elsewhere in setup.sh cannot pass.
    _us="$(/usr/bin/awk '/^update_signer_ok\(\) \{$/,/^\}$/' "$REPO/install/setup.sh")"
    case "$_us" in *'alt="$(node_ours_req '*) ;; *) _us="" ;; esac
    { /usr/bin/grep -q '^node_ours_req() {$' "$REPO/install/setup.sh" && [ -n "$_us" ]; } || {
      echo "$_node_how, but install/setup.sh has no node_ours_req, or update_signer_ok does not call it (kosmos#11865 step 1): every install would refuse this node. KOSMOS_SIGN_NODE_OURS=0 keeps Node's signature for one cut." >&2; exit 1; }
    # And the app's NSUpdateSecurityPolicy (kosmos#2864) must let our team's node change it, as it lets Node's.
    _pol="$(/usr/bin/awk -v k="<key>$KOSMOS_SIGN_TEAM_ID</key><array>" '/<key>AllowProcesses<\/key>/ { a = 1 }
      a && index($0, k) && index($0, "<string>node</string>") { f = 1 }  a && /<\/dict>/ { a = 0 }  END { if (f) print "named" }' "$REPO/install/setup.sh")"
    [ "$_pol" = named ] || {
      echo "$_node_how, but setup.sh's NSUpdateSecurityPolicy does not name node under $KOSMOS_SIGN_TEAM_ID: a Mac that marked the app would refuse updates from this node. KOSMOS_SIGN_NODE_OURS=0 keeps Node's signature for one cut." >&2; exit 1; }
    echo "==> signing the runtime node with Kosmos's Developer ID (kosmos#11865)"
    sign_node_ours "$STAGE/runtime/bin/node" "$_codesign_id" "$REPO/native-app/node.entitlements" || {
      printf '%s\n' "could not sign the runtime node as \"$_codesign_id\". NOT shipping Node's signature in its place." >&2; exit 1; }
    _node_ours="$STAGE/runtime/bin/node"
    _node_sha="$(shasum -a 256 "$_node_ours" | awk '{print $1}')" ;;
  *) echo "KOSMOS_SIGN_NODE_OURS must be 0 or 1 (got \"$KOSMOS_SIGN_NODE_OURS\")" >&2; exit 1 ;;
esac

# ⚠️ VERIFY THE RUNTIME RUNS HERE, the same lesson as the tmux bundle: an
# arm64 binary with a broken signature does not run at all, and finding that
# out on a stranger's Mac is the expensive place to find it.
"$STAGE/runtime/bin/node" --version >/dev/null || {
  echo "FAIL: the staged node does not run" >&2; exit 1; }

# ⚠️ THE DEPLOYMENT FLOOR IS GATED AT BUILD TIME. The installer refuses
# machines below macOS 13.5 in a sentence; that number is only honest if no
# shipped binary demands MORE. A binary copied off a new build machine
# quietly inherits that machine's OS as its minimum (measured: a Homebrew
# tmux from this Mac stamps minos 26.0 and would load on nothing older),
# so the floor is read out of the artifact with otool and compared, not
# assumed. KOSMOS_ALLOW_MINOS=1 overrides for LOCAL TEST BUILDS ONLY.
# EVERY Mach-O in the stage, discovered by walking it (#927): this line once
# named runtime/bin/node alone, and kosmos-app shipped at minos 26.0 for
# eighteen releases while the gate stood here, pointed at one file.
. "$(dirname "${BASH_SOURCE[0]}")/lib/floor-gate.sh"
floor_gate_tree "$STAGE"
# #6549: nothing under app/ or bin/ may name this Mac's home folder (the connector's compiler paths once did, hundreds
# of times), and no compiled file there may name any account's build folders.
. "$(dirname "${BASH_SOURCE[0]}")/lib/home-path-gate.sh"
home_path_gate_tree "$STAGE" || exit 1
echo "==> nothing under app/ or bin/ names a build Mac's home folder (#6549)"

# ---- smoke test -------------------------------------------------------------
# ⚠️ THE STAGED TREE IS WHAT GETS TESTED, not the repo, AND A REAL REQUEST IS
# MADE. "The process stayed alive" cannot catch the ship list missing a file
# the server reads per request (web/index.html is read on every GET), so a
# bundle with no UI at all would boot, idle, and ship. PORT=0 still asks the
# OS for a free port -- the server prints the port it actually bound, and
# that line is parsed rather than guessed, so this never collides with a
# real board on this machine.
echo "==> smoke test: the staged app boots and serves its page"
SMOKE_LOG="$(mktemp)"
# ⚠️ Disposable roots for EVERY root the app has, and an inert tmux: without
# these the staged server points at the BUILD MACHINE'S live store, projects
# folder, workers folder, launchd directory, tmux fleet, claude config and
# config-root scan. And the boot WRITES: a start with this environment puts
# the agent supervisor and the codex bridge into the data root (measured),
# so the roots are not a courtesy, they are what keeps a build off the
# operator's real data.
# 🛑 THE APP ENFORCES THIS NOW (#634, engine/sandbox.js): a board with some
# roots sandboxed and others live refuses to start. This smoke test set
# three of the four directories and no tmux stub, so the build failed at
# its own smoke test the evening #634 merged, with the release's step 4
# behind it (2026-08-24). tools/test-build-smoke-sandbox.sh runs the gate's
# own audit over the environment below, so the two cannot drift again; if
# the app grows a root, the gate names it and that test goes red here.
SMOKE_ROOTS="$(mktemp -d)"
PORT=0 AGENT_WORKFORCE_DATA="$SMOKE_ROOTS/data" \
  AGENT_WORKFORCE_PROJECTS="$SMOKE_ROOTS/projects" \
  AGENT_WORKFORCE_LAUNCH="$SMOKE_ROOTS/launch" \
  AGENT_WORKFORCE_WORKERS="$SMOKE_ROOTS/workers" \
  AGENT_WORKFORCE_CONFIG_ROOT="$SMOKE_ROOTS/config" \
  AGENT_WORKFORCE_CLAUDE_CONFIG="$SMOKE_ROOTS/claude.json" \
  AGENT_WORKFORCE_DRY_RUN=1 \
  AGENT_WORKFORCE_TMUX_BIN="$REPO/test-support/fake-tmux.sh" \
  AGENT_WORKFORCE_CREATED_URL=http://127.0.0.1:9/api/created \
  AGENT_WORKFORCE_FEEDBACK_URL=http://127.0.0.1:9/api/feedback \
  AGENT_WORKFORCE_COMMUNITY_URL=http://127.0.0.1:9/ \
  AGENT_WORKFORCE_PERSON_LOCALE=en \
  "$STAGE/runtime/bin/node" "$STAGE/app/server.js" > "$SMOKE_LOG" 2>&1 &
SMOKE_PID=$!
SMOKE_URL=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  SMOKE_URL="$(sed -n 's/.*\(http:\/\/127\.0\.0\.1:[0-9]*\).*/\1/p' "$SMOKE_LOG" | head -1)"
  [ -n "$SMOKE_URL" ] && break
  kill -0 "$SMOKE_PID" 2>/dev/null || break
  sleep 0.5
done
smoke_fail() {
  echo "FAIL: $1" >&2
  sed 's/^/    /' "$SMOKE_LOG" >&2
  kill "$SMOKE_PID" 2>/dev/null || true
  rm -f "$SMOKE_LOG"
  rm -rf "$SMOKE_ROOTS"
  exit 1
}
[ -n "$SMOKE_URL" ] || smoke_fail "the staged app never announced a port. It said:"
PAGE="$(curl -fsS -m 5 "$SMOKE_URL/" 2>/dev/null)" || smoke_fail "the staged app did not answer at $SMOKE_URL. It said:"
# ⚠️ A case STATEMENT, NOT `printf | grep -q`, AND THIS WAS MEASURED HERE:
# under pipefail, grep -q exits on its early match, printf takes SIGPIPE
# writing the rest of a 250KB page, and the PIPELINE reports failure on a
# page that matched. The first run of this smoke test failed its own
# healthy bundle exactly that way. No pipe, no signal, no lie.
case "$PAGE" in
  *"Agent Workforce"*|*Kosmos*) ;;
  *) smoke_fail "the staged app answered with something that is not its own page:" ;;
esac
# `|| true` on the kill as well: a smoke server that answered and then
# exited on its own makes a bare kill fail, and under set -e that aborted
# the build AFTER the smoke test had passed.
kill "$SMOKE_PID" 2>/dev/null || true
wait "$SMOKE_PID" 2>/dev/null || true
echo "    boots, answers at $SMOKE_URL, and serves its own page"
rm -f "$SMOKE_LOG"
rm -rf "$SMOKE_ROOTS"

# ---- the tarball ------------------------------------------------------------
# What shipped, recorded, same argument as the tmux bundle and stronger
# here: this is the half that pins the exact build (package.json is bumped
# per release since 0.1.1, but the commit is what a user report must be
# traceable to, and the stamp carries both).
# 🛑 A -dirty STAMP DOES NOT SHIP (#776 instance 1). "e2d563c-dirty" admits that
# what shipped was a commit plus an unrecorded delta nobody can reconstruct.
# The release freezes to a sha, so this never fires on the frozen path; it is
# the guard for every OTHER path (a hand build, a test build promoted by
# mistake). KOSMOS_ALLOW_DIRTY=1 is for local test builds only.
_app_commit="$(cd "$REPO" && git rev-parse HEAD 2>/dev/null || echo unknown)"
_app_dirty=no
(cd "$REPO" && git diff --quiet HEAD -- . 2>/dev/null) || _app_dirty=yes
if [ "$_app_dirty" = yes ] && [ "${KOSMOS_ALLOW_DIRTY:-0}" != 1 ]; then
  echo "refusing to package a -dirty tree: its bytes would come from no commit anyone can name (git status is not clean). Commit, or KOSMOS_ALLOW_DIRTY=1 for a local test build." >&2
  exit 1
fi
{
  echo "app:    $(cd "$REPO" && git describe --always --dirty 2>/dev/null || echo unknown) (package.json $(KOSMOS_PKG="$STAGE/app/package.json" "$STAGE/runtime/bin/node" -p 'JSON.parse(require("fs").readFileSync(process.env.KOSMOS_PKG,"utf8")).version' 2>/dev/null || echo '?'))"
  echo "node:   $("$STAGE/runtime/bin/node" --version)"
  echo "built:  $(date -u +%Y-%m-%dT%H:%M:%SZ) on macOS $(sw_vers -productVersion 2>/dev/null || echo '?')"
} > "$STAGE/VERSION"

# #5137: NOTARISE both signed binaries, after every self-test and local gate above (so a
# build they refuse never waits on Apple) and just before packing. Signed but unnotarised,
# Gatekeeper rejects them the moment anything quarantines them. Then both shas are checked
# against the ones taken after signing, since those are what the logs and manifest describe.
# KOSMOS_NOTARIZE=0 skips it for a local test build only (it says so loudly).
# #5896 slice 3: the sealed Kosmos.app rides the same submission, then has its ticket stapled and a quarantined copy
# assessed (tools/lib/notarize-binaries.sh): a quarantined copy that is sealed but not notarised is refused by
# Gatekeeper, and a notarised, stapled one is accepted (measured). This is not shown to be the cause of Josh's 0.7.42
# "Kosmos is damaged" (#5896). Stapling adds the ticket inside the bundle only.
notarize_binaries "$STAGE/app/bin/kosmos-app" "$STAGE/app/bin/kosmos-tunnel" "$STAGE/app/bin/kosmos-se" "$STAGE/app/bin/kosmos-kc" ${_node_ours:+"$_node_ours"} "$STAGE/app/Kosmos.app" || {
  echo "could not notarise and staple the native app, the Plus connector, the Secure Enclave admin signer, the keychain lock check${_node_ours:+, the runtime node} and the sealed Kosmos.app (#5137, #5896, #7116, #10228, #11865). NOT shipping what Gatekeeper rejects." >&2; exit 1; }
# kosmos#11865: the runtime node, when signed here, is held to the sha taken after signing too.
[ -z "$_node_ours" ] || [ "$(shasum -a 256 "$_node_ours" | awk '{print $1}')" = "$_node_sha" ] || {
  echo "the runtime node changed between signing and packing" >&2; exit 1; }
[ "$(shasum -a 256 "$STAGE/app/bin/kosmos-app" | awk '{print $1}')" = "$_app_bin_sha" ] \
  && [ "$(shasum -a 256 "$STAGE/app/bin/kosmos-tunnel" | awk '{print $1}')" = "$_tunnel_sha" ] \
  && [ "$(shasum -a 256 "$STAGE/app/bin/kosmos-se" | awk '{print $1}')" = "$_se_sha" ] \
  && [ "$(shasum -a 256 "$STAGE/app/bin/kosmos-kc" | awk '{print $1}')" = "$_kc_sha" ] || {
  echo "a signed binary changed between signing and packing; the checksums taken after signing no longer describe what ships" >&2; exit 1; }

echo "==> packing"
TARBALL_OUT="$OUT/kosmos-$ARCH.tar.gz"
rm -f "$TARBALL_OUT"
# #6562: store a neutral owner NAME (the numeric ids still come from disk; install/setup.sh extracts with
# --no-same-owner, so no install applies a recorded owner), and refuse a tarball that still records this Mac's account.
# #6678: and none of this Mac's extended attributes or file flags (no ._ entries, no xattr or fflags headers); the gate below says why it takes all four.
COPYFILE_DISABLE=1 /usr/bin/tar -czf "$TARBALL_OUT" --uname kosmos --gname staff -C "$STAGE" --no-mac-metadata --no-xattrs --no-fflags bin app runtime VERSION
. "$(dirname "${BASH_SOURCE[0]}")/lib/tar-owner-gate.sh"
tar_owner_gate "$TARBALL_OUT" || exit 1
. "$(dirname "${BASH_SOURCE[0]}")/lib/tar-macmeta-gate.sh"
tar_macmeta_gate "$TARBALL_OUT" || exit 1
echo "==> the tarball records no build account as owner (#6562)"
echo "==> the tarball carries no macOS metadata from this Mac (#6678)"
# ⚠️ The .sha256 is what install/setup.sh verifies before extracting; a
# tarball published without it refuses to install, on purpose.
( cd "$OUT" && shasum -a 256 "$(basename "$TARBALL_OUT")" > "$(basename "$TARBALL_OUT").sha256" )
# ---- the release manifest (#776) -------------------------------------------
# Accountability, not reproducibility: codesign embeds a timestamp and binds
# to this machine, tar and gzip embed mtimes, so these bytes cannot be rebuilt
# byte for byte and nobody should try. What CAN be answered, cheaply, is
# "given these served bytes, what produced them": the artifact's sha, the app
# commit and whether the tree was clean, the Node version and the sha of the
# runtime actually downloaded, the connector's signed and input shas and its
# commit (its own sidecars, #621), every file in the tree with its sha, and
# when and where. A few KB, committed beside the pointer by the release, so a
# person who was not there can audit any release from the site repo alone
# (tools/verify-manifest.sh). Everything here the build already knew.
MANIFEST_OUT="$OUT/kosmos-$ARCH.manifest.json"
_pkg_version="$(KOSMOS_PKG="$STAGE/app/package.json" "$STAGE/runtime/bin/node" -p 'JSON.parse(require("fs").readFileSync(process.env.KOSMOS_PKG,"utf8")).version')"
# #6468: installs check every file against this list, so the list must describe the tree exactly. It cannot list a
# symlink (find -type f skips it, the installed verifier refuses it), and a name with a newline in it would split
# into two lines. The rule is stricter than that on purpose, so the build, tools/verify-manifest.sh and
# engine/manifest-verify.js agree by construction: every name is plain (letters, digits and . _ / @ + = , ~ % # ( ) -,
# no spaces) under bin/, app/ or runtime/, or VERSION itself. The 0.7.56 bundle's 362 names all are.
# kosmos_bundle_odd_names lists every offender IN FULL (no head inside a pipe: under pipefail a SIGPIPE would fail the
# pipeline and a fallback would throw the names away, measured with 3000 names). tools/test-bundle-names-6468.sh runs it.
kosmos_bundle_odd_names() {   # <stage>; prints offenders, one per line (a missing stage or part is one too)
  [ -d "$1" ] || { echo "no stage at $1"; return 0; }
  local part
  for part in bin app runtime VERSION; do [ -e "$1/$part" ] || echo "missing: $part"; done
  # A newline anywhere in a path splits it into lines that can each look plain, so it is found by name, not by line.
  ( cd "$1" && { find bin app runtime VERSION -name $'*\n*' -print0 2>/dev/null | tr '\n\0' ' \n' | sed 's/^/a name with a newline in it: /'
                 find bin app runtime VERSION ! -type f ! -type d 2>/dev/null | sed 's/^/not a plain file: /'
                 find bin app runtime VERSION -type f 2>/dev/null | LC_ALL=C grep -vE '^((bin|app|runtime)/[A-Za-z0-9._/@+=,~%#()-]+|VERSION)$' | sed 's/^/name the manifest cannot carry: /'; } ) || true
}
_odd="$(kosmos_bundle_odd_names "$STAGE")"
[ -z "$_odd" ] || { echo "FAIL: the bundle holds names the signed manifest cannot list exactly (#6468), first ones:" >&2; printf '%s\n' "$_odd" | sed -n '1,5p' >&2; exit 1; }
# The keys installs of this build will accept go in its signed manifest (pinned_keys). An empty list would make the
# next cut refuse its own key with a misleading sentence, so a failed read stops the build here instead.
# 0.7.57 cut (12:00): STAGE is RELATIVE (dist/kosmos-bundle), and require() of a bare relative path is a PACKAGE
# lookup, not a file, so this failed only inside a cut (an absolute path by hand worked). The path is made absolute in
# the shell AND resolved in node, and the error is shown, not dropped (dropping it hid the cause for a whole cut).
# tools.pinned-keys-read.test.js runs these lines with a relative STAGE.
_pk_file="$(cd "$STAGE/app/engine" && pwd)/manifest-verify.js"
_pk_err="$(mktemp "${TMPDIR:-/tmp}/kosmos-pinned-keys.XXXXXX")"
KM_PINNED_KEYS="$("$STAGE/runtime/bin/node" -e 'process.stdout.write(JSON.stringify(require(require("path").resolve(process.argv[1])).KEYS))' "$_pk_file" 2>"$_pk_err")" || KM_PINNED_KEYS=""
case "$KM_PINNED_KEYS" in ''|'[]') echo "FAIL: could not read the pinned keys from app/engine/manifest-verify.js (#6468):" >&2; sed -n '1,8p' "$_pk_err" >&2; rm -f "$_pk_err"; exit 1 ;; esac
rm -f "$_pk_err"
( cd "$STAGE" && find bin app runtime VERSION -type f | LC_ALL=C sort | while IFS= read -r f; do printf '%s  %s\n' "$(shasum -a 256 "$f" | awk '{print $1}')" "$f"; done ) > "$OUT/.files.$$"
KOSMOS_MANIFEST_OUT="$MANIFEST_OUT" KOSMOS_MANIFEST_FILES="$OUT/.files.$$" \
KM_VERSION="$_pkg_version" KM_ARCH="$ARCH" KM_ARTIFACT="$(basename "$TARBALL_OUT")" \
KM_SHA="$(awk '{print $1}' "$TARBALL_OUT.sha256")" \
KM_APP_COMMIT="$_app_commit" KM_APP_DIRTY="$_app_dirty" \
KM_NODE_VERSION="$("$STAGE/runtime/bin/node" --version)" KM_NODE_SHA="${NODE_SHA:-unknown}" \
KM_TUNNEL_SIGNED="${_tunnel_sha:-unknown}" KM_TUNNEL_INPUT="${_tunnel_in:-unknown}" KM_TUNNEL_COMMIT="${_tunnel_src:-unknown}" \
KM_NATIVE_APP_SIGNED="${_app_bin_sha:-unknown}" \
KM_PINNED_KEYS="$KM_PINNED_KEYS" \
KM_SETUP_SHA="$(shasum -a 256 "$REPO/install/setup.sh" | awk '{print $1}')" \
KM_TMUX_SHA="$( [ -f "$OUT/tmux-$ARCH.tar.gz.sha256" ] && awk 'NR==1{print $1}' "$OUT/tmux-$ARCH.tar.gz.sha256" )" \
KM_BUILT="$(date -u +%Y-%m-%dT%H:%M:%SZ)" KM_HOST="$(hostname -s 2>/dev/null || echo '?')" KM_MACOS="$(sw_vers -productVersion 2>/dev/null || echo '?')" \
"$STAGE/runtime/bin/node" -e '
const fs = require("fs"); const e = process.env;
const files = fs.readFileSync(e.KOSMOS_MANIFEST_FILES, "utf8").trim().split("\n").filter(Boolean)
  .map((l) => ({ path: l.slice(66), sha256: l.slice(0, 64) }));   // "<64 hex>  <name>", the name taken exactly (#6468)
const m = {
  manifest: 1,
  version: e.KM_VERSION, arch: e.KM_ARCH, artifact: e.KM_ARTIFACT, sha256: e.KM_SHA,
  app: { commit: e.KM_APP_COMMIT, dirty: e.KM_APP_DIRTY === "yes" },
  node: { version: e.KM_NODE_VERSION, download_sha256: e.KM_NODE_SHA },
  connector: { signed_sha256: e.KM_TUNNEL_SIGNED, input_sha256: e.KM_TUNNEL_INPUT, commit: e.KM_TUNNEL_COMMIT },
  native_app: { signed_sha256: e.KM_NATIVE_APP_SIGNED },
  built: { at: e.KM_BUILT, host: e.KM_HOST, macos: e.KM_MACOS },
  // #6468: the keys that installs of THIS build accept, so a later cut can check its key against what is served.
  pinned_keys: JSON.parse(e.KM_PINNED_KEYS || "[]"),
  // #6468 ask 3: the installer this release publishes (/setup, /setup-staging), checked before an update runs it.
  setup_sha256: e.KM_SETUP_SHA,
  // #6473: the tmux bundle served beside this release (release.sh copies the served pair into dist before step 4);
  // absent from a local build that has no tmux pair, which no release ships (release.sh checks it is here).
  ...(e.KM_TMUX_SHA ? { tmux_sha256: e.KM_TMUX_SHA } : {}),
  files,
};
fs.writeFileSync(e.KOSMOS_MANIFEST_OUT, JSON.stringify(m, null, 1) + "\n");
'
rm -f "$OUT/.files.$$"
echo "==> manifest: $MANIFEST_OUT ($(wc -c < "$MANIFEST_OUT" | tr -d ' ') bytes, $(grep -c '"path"' "$MANIFEST_OUT") files)"
echo "==> ok: $(du -sh "$TARBALL_OUT" | cut -f1) at $TARBALL_OUT (+ .sha256, + manifest)"
echo "    contains: $(tar -tzf "$TARBALL_OUT" | wc -l | tr -d ' ') files"

# ---- the installer travels WITH the release ---------------------------------
# ⚠️ Card #54, and 2026-08-17 is the incident it closes: install/setup.sh
# was reviewed and correct while the SITE served a 1569-line stale copy
# for 51 minutes -- review was spent on the right file and a different
# file shipped. The build now emits the installer beside the tarball, so
# the site release step copies dist/* and cannot cut a release that
# leaves /setup behind. The version number is the forcing function: a
# bundle at N with an installer from N-1 cannot happen when both ride
# one dist/ from one build.
cp "$REPO/install/setup.sh" "$OUT/setup"
( cd "$OUT" && shasum -a 256 setup > setup.sha256 )
echo "==> installer emitted at $OUT/setup (+ .sha256), byte-for-byte install/setup.sh"
kosmos_finished
