#!/usr/bin/env bash
# kosmos#10902: name a check GitHub left "pending" after its job finished. Report only: it never treats one as passed.
# Usage, exit codes and output: see tools/stale-pending-check.js (0 none, 3 stale named on stdout, 2 could not read, 64 usage).
exec node "$(dirname "$0")/stale-pending-check.js" "$@"
