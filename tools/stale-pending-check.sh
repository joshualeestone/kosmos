#!/usr/bin/env bash
# kosmos#10902: name a check GitHub left "pending" after its job finished. Report only: it never treats one as passed.
# Usage, exit codes and output: see tools/stale-pending-check.js (0 none, 3 stale named on stdout, 2 could not read, 64 usage).
# Only 0 means no stale check: any other exit is "could not tell". With no node on PATH this exits 2.
command -v node >/dev/null 2>&1 || { echo "stale-pending-check: node not found, could not tell" >&2; exit 2; }
exec node "$(dirname "$0")/stale-pending-check.js" "$@"
