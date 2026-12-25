#!/usr/bin/env bash
# kosmos#1962: "who has the box?" -- one line saying whether a release (or, since #4911,
# an ordinary queued turn) holds the machine, and until when, plus a second line while a
# light run's side turn is live (#4911). Anyone on the fleet can run this to see why
# their gate refused, or to confirm the box is free before a heavy run.
# Before a heavy run (a full suite, browser checks, a screenshot sheet), use
# tools/heavy-gate.sh instead (kosmos#3805): it reads this AND checks for a real
# release.sh, browser-checks.sh or test-install.sh already running (#4410).
#
#   bash tools/who-has-the-box.sh
#
# Read-only. Consulting the claim self-cleans a dead-holder or expired claim (the
# same safe cleanup every gate consult does), so a stale claim left by a crashed
# cut is swept the first time anyone looks. Since kosmos#11851 a cut that is still
# running with no reservation naming it (its reservation ran out, the box went to another
# turn, or it never took one) is read from its own run marker and said, never "free".
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
. "$REPO/tools/lib/cut-guard.sh"
kosmos_machine_claim_status
