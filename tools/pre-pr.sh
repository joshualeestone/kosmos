#!/usr/bin/env bash
# kosmos#9486: what a branch runs on this computer before its PR (`yarn test:pre-pr`): the repository guards and the
# tests of what it changed (tools/pre-pr-tests.js), the shell guards, the changed shell scripts' parse and the
# browser-check gates, in one queue turn. CI runs the whole suite, and a PR merges only on its green checks.
# `yarn test` is still the whole suite.
set -uo pipefail
REPO="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"

if [ "${1:-}" != --in-turn ]; then
  # Always through queued-heavy.sh, which runs at once inside a turn whose claim is still held. Never as a light run:
  # run-tests.sh refuses inside a side turn.
  KOSMOS_QUEUE_CLASS=heavy exec bash "$REPO/tools/queued-heavy.sh" "pre-pr $(git -C "$REPO" branch --show-current)" bash "$REPO/tools/pre-pr.sh" --in-turn
fi

unset KOSMOS_AGENT_TOKEN KOSMOS_AGENT_SESSION KOSMOS_AGENT_TOKEN_ONLY   # as run-tests.sh
export KOSMOS_DISK_MIN_GB=0   # kosmos#10262: as run-tests.sh; this turn passed the floor when it began, and the shell tests below start queued-heavy.sh runs of their own
LIST="$(node "$REPO/tools/pre-pr-tests.js")" && SHELL_LIST="$(node "$REPO/tools/pre-pr-tests.js" --shell)" \
  && PARSE_LIST="$(node "$REPO/tools/pre-pr-tests.js" --parse)" \
  || { echo "pre-pr: could not work out which tests to run (it compares with origin/main)" >&2; exit 2; }
FILES=()
while IFS= read -r f; do [ -n "$f" ] && FILES+=("$f"); done <<< "$LIST"
[ "${#FILES[@]}" -gt 0 ] || { echo "pre-pr: no test file was chosen, which cannot be right (the guards are always in it)" >&2; exit 2; }
echo "pre-pr: ${#FILES[@]} test files (kosmos#9486); CI runs the whole suite" >&2

red=()
bash "$REPO/tools/run-tests.sh" --only "${FILES[@]}" || red+=("the test files above")
while IFS= read -r s; do
  [ -n "$s" ] || continue
  out="$(cd "$REPO" && bash "$s" </dev/null 2>&1)" || { printf '%s\n' "$out"; red+=("$s"); }
done <<< "$SHELL_LIST"
while IFS= read -r s; do
  [ -n "$s" ] || continue
  bash -n "$REPO/$s" || red+=("$s does not parse")
done <<< "$PARSE_LIST"
( cd "$REPO" && . tools/lib/browser-check-gate.sh && kosmos_browser_check_gate ) || red+=("the browser-check gate")
( cd "$REPO" && . tools/lib/browser-check-surface-gate.sh && kosmos_browser_check_surface_gate ) || red+=("the browser-check surface gate")
if [ "${#red[@]}" -gt 0 ]; then
  for s in "${red[@]}"; do echo "pre-pr: RED: $s" >&2; done
  exit 1
fi
echo "pre-pr: PASSED what it runs (${#FILES[@]} test files and the gates). CI runs the rest." >&2
