#!/usr/bin/env bash
# kosmos#9486: what a branch runs on this computer before its PR (`yarn test:pre-pr`): the repository guards and the
# tests of what it changed (tools/pre-pr-tests.js), the shell guards and the browser-check gates, in one queue turn.
# CI runs the whole suite, and a PR merges only on its green checks. `yarn test` is still the whole suite.
set -uo pipefail
REPO="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"

if [ "${1:-}" != --in-turn ]; then
  # Already inside a queue turn (its claim's cookie is in the environment): that turn is this run's.
  [ -z "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ] || exec bash "$REPO/tools/pre-pr.sh" --in-turn
  exec bash "$REPO/tools/queued-heavy.sh" "pre-pr $(git -C "$REPO" branch --show-current)" bash "$REPO/tools/pre-pr.sh" --in-turn
fi

NOTES="$(mktemp "${TMPDIR:-/tmp}/kosmos-prepr.XXXXXX")" || exit 2
trap 'rm -f "$NOTES"' EXIT
LIST="$(node "$REPO/tools/pre-pr-tests.js" 2>"$NOTES")" && SHELL_LIST="$(node "$REPO/tools/pre-pr-tests.js" --shell)" \
  && PARSE_LIST="$(node "$REPO/tools/pre-pr-tests.js" --parse)" \
  || { cat "$NOTES" >&2; echo "pre-pr: could not work out which tests to run (it compares with origin/main)" >&2; exit 2; }
cat "$NOTES" >&2
LEFT="$(grep -c 'left to CI' "$NOTES")"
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
if [ "$LEFT" -gt 0 ]; then echo "pre-pr: PASSED, with $LEFT changed files not fully covered here and left to CI (named above)" >&2; else echo "pre-pr: PASSED" >&2; fi
