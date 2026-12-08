#!/bin/bash
# kosmos#3 / #2125: BEHAVIORAL guard for the --kosmos-app-scan hatch's no-symlink-escape rule.
#
# The hatch walks the TCC-protected roots (~/Documents, ~/Downloads, ~/Desktop) under the app's
# broad grant. Those folders are USER-WRITABLE, so a symlink dropped there must NOT steer the walk
# out of the tree (a symlinked dir into /etc, or a symlinked .md at /etc/hosts whose bytes would
# surface as a find-agents preview). The source-wiring guard is native-app.scan-hatch-2125b.test.js;
# this compiles main.swift and PROVES the refusal on a real fixture, because a source grep cannot
# tell a correct lstat guard from a subtly-wrong one. (Analog of test-a11y-writer-mock-2125.sh.)
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"

# swiftc-guarded: the fast suite deliberately does not compile Swift on hosts without it.
if ! command -v swiftc >/dev/null 2>&1; then
  echo "scan-hatch-symlink: SKIP (no swiftc on this host; the source-wiring guard is native-app.scan-hatch-2125b.test.js)"
  exit 0
fi
# #6799: the app is Cocoa, so a swiftc off macOS (Swift for Linux) cannot build it; skip there too, not fail.
if [ "$(uname -s)" != Darwin ]; then
  echo "scan-hatch-symlink: SKIP (not macOS: the app is Cocoa; the source-wiring guard is native-app.scan-hatch-2125b.test.js)"
  exit 0
fi

tmp="$(mktemp -d "${TMPDIR:-/tmp}/test-scan-hatch-symlink-2125b.XXXXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
BIN="$tmp/kosmosapp"
FLOOR="$(cat "$REPO/tools/macos-floor" 2>/dev/null || echo 13.5)"

if ! ( swiftc -target "arm64-apple-macos${FLOOR}" "$REPO/native-app/main.swift" -o "$BIN" ) 2>"$tmp/build.err"; then
  echo "scan-hatch-symlink: main.swift did NOT compile (a real failure, not a skip):"
  cat "$tmp/build.err" >&2
  exit 1
fi
[ -x "$BIN" ] || { echo "scan-hatch-symlink: no binary produced"; exit 1; }

STORE="$tmp/store"; AW="$STORE/AgentWorkforce"; FIX="$tmp/fixture"
mkdir -p "$AW" "$FIX/real-agent"
printf 'You are Realbob, an agent.\n' > "$FIX/real-agent/CLAUDE.md"
printf 'You are Realsue, an agent.\n' > "$FIX/real-loose.md"
ln -s /etc "$FIX/evil-dir"            # symlinked DIR: must NOT be descended
ln -s /etc/hosts "$FIX/evil.md"       # symlinked FILE: must NOT be read
cat > "$AW/scan-request.inflight" <<EOF
{"roots":[{"dir":"$FIX","maxDepth":4}],"budgets":{"maxDirs":8000,"maxMdPerDir":40,"maxMdReads":3000,"readCap":4000},"req":"symnonce"}
EOF

# AGENT_WORKFORCE_SCAN_ALLOW_ROOTS: the test seam that lets the confused-deputy allowlist accept
# the fixture root (production allows only ~/Documents,~/Downloads,~/Desktop).
AGENT_WORKFORCE_DATA="$STORE" AGENT_WORKFORCE_SCAN_ALLOW_ROOTS="$FIX" "$BIN" --kosmos-app-scan
RES="$AW/scan-result.json"
[ -f "$RES" ] || { echo "scan-hatch-symlink: hatch wrote no scan-result.json"; exit 1; }

# Assert with python3 (JSON parse): no evil paths, no /etc leak, real content present.
python3 - "$RES" <<'PY' || exit 1
import json, sys
d = json.load(open(sys.argv[1]))
files = [x.get('file','') for x in d.get('loose',[])] + [x.get('instr',{}).get('file','') for x in d.get('dirs',[])]
dirs  = [x.get('dir','') for x in d.get('dirs',[])]
heads = ' '.join([x.get('head','') for x in d.get('loose',[])] + [x.get('instr',{}).get('head','') for x in d.get('dirs',[])])
fail = []
if any('evil' in f for f in files): fail.append('a symlinked file (evil.md) was read')
if any('/etc' in x for x in dirs): fail.append('a symlinked dir (evil-dir -> /etc) was descended')
if 'localhost' in heads or '127.0.0.1' in heads: fail.append('/etc/hosts content leaked into a preview head')
if not any('real-agent' in x for x in dirs): fail.append('the real CLAUDE.md agent was not found (walk broken)')
if not any('real-loose' in f for f in files): fail.append('the real loose .md was not found (walk broken)')
if fail:
    print('scan-hatch-symlink: FAIL'); [print('  - '+m) for m in fail]; sys.exit(1)
print('scan-hatch-symlink: PASS (symlinks refused, no escape, real agents found)')
PY

# NEGATIVE ARM (confused-deputy REFUSAL): a request naming a root NOT in the allowlist must yield
# NO rows for it. Point the allowlist at a DECOY dir; request the fixture -> it must be refused.
DECOY="$tmp/decoy"; mkdir -p "$DECOY"
cat > "$AW/scan-request.inflight" <<EOF
{"roots":[{"dir":"$FIX","maxDepth":4}],"budgets":{"maxDirs":8000,"maxMdPerDir":40,"maxMdReads":3000,"readCap":4000,"maxCandidates":100,"maxImportable":60},"req":"refuse1"}
EOF
AGENT_WORKFORCE_DATA="$STORE" AGENT_WORKFORCE_SCAN_ALLOW_ROOTS="$DECOY" "$BIN" --kosmos-app-scan
[ -f "$RES" ] || { echo "scan-hatch-symlink: refusal arm wrote no result"; exit 1; }
python3 - "$RES" "$FIX" <<'PY' || exit 1
import json, sys
d = json.load(open(sys.argv[1])); fix = sys.argv[2]
rows = d.get('dirs',[]) + d.get('loose',[])
if rows:
    print('scan-hatch-symlink: FAIL (confused-deputy) -- a non-allowlisted root was walked:', rows[:2]); sys.exit(1)
print('scan-hatch-symlink: PASS (refusal arm -- a non-allowlisted root yields no rows)')
PY

# kosmos#10445: the going-home decision, run from the binary this file already compiled (CI's Mac compiles the app
# here and nowhere else on a pull request, so the table rides this compile). Every arm: an answer goes home, a down
# board is started, and a restart is offered only after two silences. Then the words of a failed load, both arms.
_home_expected='first=alive -> goHome
first=wedged -> confirm
first=down -> startAndGoHome
first=wedged confirm=alive -> goHome
first=wedged confirm=wedged -> offerRestart
first=wedged confirm=down -> startAndGoHome'
_home_all="$(perl -e 'alarm 15; exec @ARGV; exit 127' "$BIN" --kosmos-app-home-probe-selftest 2>/dev/null)" || { echo "home-probe: the app's --kosmos-app-home-probe-selftest did not finish (kosmos#10445)"; exit 1; }
_home_actual="$(printf '%s\n' "$_home_all" | grep '^first=')"
[ "$_home_actual" = "$_home_expected" ] || { printf '%s\n' "home-probe: FAIL, the going-home decision table drifted (kosmos#10445). Expected:" "$_home_expected" "Got:" "$_home_actual"; exit 1; }
printf '%s\n' "$_home_all" | grep -q '^load failed, on another computer=true: .*View > Back to This Computer (Cmd-Shift-H)' \
  || { echo "home-probe: FAIL, on another computer the failed-load words no longer name Back to This Computer"; exit 1; }
printf '%s\n' "$_home_all" | grep -q '^load failed, on another computer=false: .*Cmd-R (View > Reload)' \
  || { echo "home-probe: FAIL, at home the failed-load words no longer name Reload"; exit 1; }
printf '%s\n' "$_home_all" | grep '^load failed, on another computer=false: ' | grep -q 'Back to This Computer' \
  && { echo "home-probe: FAIL, at home the failed-load words name an item that is hidden there"; exit 1; }
printf '%s\n' "$_home_all" | grep -q '^offer: Kosmos on this computer is not answering | .*Nothing is restarted unless you choose Restart Kosmos\.' \
  || { echo "home-probe: FAIL, the offer no longer says the restart is the person's choice"; exit 1; }
printf '%s\n' "$_home_all" | grep -q '^busy: .*View > Back to This Computer (Cmd-Shift-H)' \
  || { echo "home-probe: FAIL, the busy words no longer name the way to try again"; exit 1; }
echo "home-probe: PASS (an answer goes home, a down board is started, only two silences offer a restart)"
