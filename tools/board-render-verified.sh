#!/usr/bin/env bash
# board-render-verified.sh - kosmos#9929: the BOARD RENDERS gate for the Mac promote.
#
# promote-channel.sh runs it after the first Kosmos+ sign-in gate, on the snapshot of the staging pointer. It reads
# the record tools/board-render-auto.sh leaves after a real browser opened the staged build's board (record location
# and shape: one place, tools/lib/board-render-record.js).
#
# Exit contract (the Mac gates'):
#   0  a record names the pointer's sha256 AND version, and says pass;
#   1  the record says fail, or is ambiguous, or exists and cannot be read -> refuse (never forceable);
#   2  cannot tell: no record for this sha, the pointer cannot be read, or node or the record spec is missing.
#      promote-channel.sh WARNS, logs it to promote-render-unverified.log and promotes anyway, as for the sign-in
#      record (#3940): a missing check is not a measured break.
#
#   bash tools/board-render-verified.sh <site>/dist/latest-staging.json
set -uo pipefail

say() { printf '%s\n' "$*"; }
POINTER="${1:-}"
[ -n "$POINTER" ] || { say "board-render-verified: usage: board-render-verified.sh <latest-staging.json> - cannot tell"; exit 2; }
[ -f "$POINTER" ] || { say "board-render-verified: no staging pointer at $POINTER - cannot tell"; exit 2; }
command -v node >/dev/null 2>&1 || { say "board-render-verified: node is required - cannot tell"; exit 2; }
SPEC="$(cd "$(dirname "$0")" && pwd)/lib/board-render-record.js"
[ -f "$SPEC" ] || { say "board-render-verified: the record spec $SPEC is missing - cannot tell"; exit 2; }

field() { node -e 'try{process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]||""))}catch{}' "$POINTER" "$1" 2>/dev/null || true; }
V="$(field version)"; SHA="$(field sha256)"
[ -n "$V" ] || { say "board-render-verified: $POINTER names no version - cannot tell"; exit 2; }
case "$SHA" in *[!0-9a-f]*|'') say "board-render-verified: $POINTER names no sha256 - cannot tell"; exit 2 ;; esac
[ "${#SHA}" = 64 ] || { say "board-render-verified: $POINTER's sha256 is not 64 hex - cannot tell"; exit 2; }

node "$SPEC" check "$V" "$SHA"
