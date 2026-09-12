#!/bin/bash
# #2858: the node test runner must strip the ambient Codex home, so the suite is
# isolated from whoever invoked it (a Codex/gpt agent's session carries a live
# CODEX_HOME that reds the suite by making tests read real agent state). The card's
# case is that a PER-TEST fix does not hold -- the boundary re-opened after #1412
# fixed it per-test in the other direction -- so the strip lives once at the runner.
# This guard reds if that runner-level strip is ever removed, which is exactly the
# regression the card exists to prevent.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
RT="$HERE/run-tests.sh"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=1; }

[ -f "$RT" ] || { echo "FAIL  run-tests.sh not found at $RT"; exit 1; }

# BOTH names must be stripped: the bare CODEX_HOME is the ambient leak this card is
# about; AGENT_WORKFORCE_CODEX_HOME is the sandbox seam #1412's fix routes through, and
# stripping only one leaves the other inherited path open.
grep -qE '^[[:space:]]*unset[[:space:]].*\bCODEX_HOME\b' "$RT" \
  && pass "run-tests.sh unsets the ambient CODEX_HOME" \
  || fail "run-tests.sh no longer unsets CODEX_HOME (the #2858 boundary re-opened)"
grep -qE '^[[:space:]]*unset[[:space:]].*\bAGENT_WORKFORCE_CODEX_HOME\b' "$RT" \
  && pass "run-tests.sh unsets AGENT_WORKFORCE_CODEX_HOME (the sandbox seam)" \
  || fail "run-tests.sh no longer unsets AGENT_WORKFORCE_CODEX_HOME"

# The strip must precede the node --test invocation, or the tests still inherit the
# ambient value. Assert the unset line comes before the `node --test` line.
uln="$(grep -nE '^[[:space:]]*unset[[:space:]].*\bCODEX_HOME\b' "$RT" | head -1 | cut -d: -f1)"
nln="$(grep -nE 'node --test' "$RT" | head -1 | cut -d: -f1)"
if [ -n "$uln" ] && [ -n "$nln" ] && [ "$uln" -lt "$nln" ]; then
  pass "the strip (line $uln) precedes node --test (line $nln)"
else
  fail "the CODEX_HOME strip does not precede node --test (unset=$uln node=$nln)"
fi

[ "$fails" = 0 ] && { echo "ALL PASS"; exit 0; } || { echo "FAILED"; exit 1; }
