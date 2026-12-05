#!/usr/bin/env bash
# board-render-auto.sh - kosmos#9929: the BOARD RENDERS release gate in one command. A real (headless) browser opens
# the staged build's own board and checks its page ran, which no other promote gate does: they all talk HTTP.
#
#   1. read the pointer, download its tarball (<base-url>/<artifact>, or --tarball <file>), check its sha256, unpack it;
#   2. boot it as the FULLY SANDBOXED throwaway board tools/plus-signin-auto.sh boots (tools/lib/throwaway-board.sh):
#      every data root and HOME in a fresh work folder, tmux on its own socket, auto-update and the agents' browser off;
#   3. tools/board-render-check.js opens it in a fresh browser context and writes the record for the pointer's sha
#      (tools/lib/board-render-record.js: KOSMOS_PLUS_VERIFY_DIR, else ~/.local/state/kosmos/release-verify, beside
#      the first Kosmos+ sign-in record);
#   4. ALWAYS stop the board and its tmux server and remove the work folder (--keep leaves the folder).
#
# Needs no seed, no mailbox and no network beyond the download. The promote reads the record on the cut box, so copy
# it there after a run (as for the sign-in record).
#
# What it does NOT cover, said so it is not read as more: the throwaway board is sandboxed, so it does not enforce the
# board token; the page reaching /api/* here is the page's own script working, not the #2023 cookie path. That path
# is tools/staging-experience-check.sh's (a browser-open nonce redeemed for the cookie, on an enforcing board).
#
# Usage:
#   bash tools/board-render-auto.sh --pointer <latest-staging.json> [--port 16978] [--base-url https://installkosmos.com/dist]
#        [--tarball <file>] [--keep]
#
# Exit: board-render-check.js's contract. 0 = the record says pass; 1 = it says fail (the gate refuses); 2 = nothing
#       was recorded (a bad download, a board that did not come up, no Playwright). Seams for tests:
#       KOSMOS_RENDER_CHECK_JS (the checker), KOSMOS_RENDER_BOARD_UP_S (seconds to wait for the board, default 90).
set -uo pipefail

say() { printf 'board-render-auto: %s\n' "$*"; }
die() { say "$*"; exit 2; }

POINTER="" PORT=16978 BASE_URL="https://installkosmos.com/dist" TARBALL="" KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in --pointer|--port|--base-url|--tarball) [ $# -ge 2 ] || die "$1 needs a value" ;; esac
  case "$1" in
    --pointer) POINTER="${2:-}"; shift 2 ;;
    --port) PORT="${2:-}"; shift 2 ;;
    --base-url) BASE_URL="${2:-}"; shift 2 ;;
    --tarball) TARBALL="${2:-}"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    *) die "unknown argument $1 (see the usage at the top of this file)" ;;
  esac
done

command -v node >/dev/null 2>&1 || die "node is required"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK="${KOSMOS_RENDER_CHECK_JS:-$HERE/board-render-check.js}"
[ -f "$CHECK" ] || die "no board-render-check.js at $CHECK"
case "$PORT" in *[!0-9]*|'') die "port $PORT is not numeric" ;; esac
[ -n "$POINTER" ] && [ -f "$POINTER" ] || die "no staging pointer at ${POINTER:-(none)}"

field() { node -e 'try{process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]||""))}catch{}' "$POINTER" "$1" 2>/dev/null; }
V="$(field version)"; SHA="$(field sha256)"; ART="$(field artifact)"
[ -n "$V" ] || die "$POINTER names no version"
[[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || die "$POINTER names no sha256"
case "$ART" in */*|'') [ -n "$TARBALL" ] || die "$POINTER names no artifact file name" ;; esac
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then die "something already answers on port $PORT: pick another with --port"; fi

TB_LABEL=krendergate TB_UP_S="${KOSMOS_RENDER_BOARD_UP_S:-90}"
. "$HERE/lib/throwaway-board.sh" || die "could not read $HERE/lib/throwaway-board.sh"
tb_init
cleanup() { tb_stop; tb_remove; }
trap cleanup EXIT
trap 'exit 2' INT TERM
tb_fetch
tb_boot

node "$CHECK" --url "$(tb_url)" --pointer "$POINTER" --board "$TB_UP"
exit $?
