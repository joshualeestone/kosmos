#!/usr/bin/env bash
# test-bc-ci-triage-2518.sh - bc-ci-triage.sh's verdicts, including every way a run can fail
# to be trustworthy (which must never read as green).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; T="$HERE/bc-ci-triage.sh"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
fails=0
check() { # <label> <want-exit> <want-substring> <results-content or @absent> [fragile-content]
  local label="$1" want="$2" sub="$3" res="$4" frag="${5:-# none}" out rc
  printf '%s\n' "$frag" > "$TMP/fragile"
  if [ "$res" = @absent ]; then rm -f "$TMP/results"; else printf '%s\n' "$res" > "$TMP/results"; fi
  out="$(bash "$T" "$TMP/results" "$TMP/fragile" 2>&1)"; rc=$?
  if [ "$rc" -eq "$want" ] && printf '%s' "$out" | grep -qF -- "$sub"; then printf 'ok   %s\n' "$label"
  else printf 'FAIL %s: rc=%s(want %s) out=%s\n' "$label" "$rc" "$want" "$out"; fails=$((fails + 1)); fi
}
check "all green" 0 "no red outside" $'complete\nran 190'
check "a red on the fragile list is explained" 0 "runner-fragile" $'complete\nran 190\nfailed render-anim' 'render-anim https://example/run/1 paint timing'
check "a red outside the list is the PR's" 1 "RED, not explained by the runner: render-fields" $'complete\nran 190\nfailed render-anim\nfailed render-fields' 'render-anim https://example/run/1 paint timing'
check "a name that only PREFIXES a fragile entry is not on the list" 1 "render-field" $'complete\nran 190\nfailed render-field' 'render-fields https://example/run/1 x'
check "a commented-out entry does not count" 1 "render-anim" $'complete\nran 190\nfailed render-anim' '# render-anim https://example/run/1 retired'
check "a missing results file is not a pass" 2 "NOT a pass" @absent
check "a run without the complete line is not a pass" 2 "cut short" $'ran 190\nfailed x'
check "zero checks is not a pass" 2 "zero checks" $'complete\nran 0'
[ "$fails" -eq 0 ] && { echo "test-bc-ci-triage-2518: all passed"; exit 0; }
echo "test-bc-ci-triage-2518: $fails failed"; exit 1
