#!/usr/bin/env bash
# kosmos#2518: the PR-time browser-check DIFF gates must stay ARMED in CI.
#
# 🛑 WHAT THIS IS AND WHY. #2518 built a precise, no-browser surface->check gate
# (tools/lib/browser-check-surface-gate.sh, kosmos_browser_check_surface_gate) and
# its coarser sibling #1720 (tools/lib/browser-check-gate.sh, kosmos_browser_check_gate).
# Both run inside tools/run-tests.sh, which .github/workflows/test.yml runs on every PR.
# Together they refuse a web/index.html change that stales a browser-check BEFORE it
# merges -- the cut-time-only gap that cost 4 cut attempts on 0.6.49.
#
# ⚠️ BUT BOTH GATES ARE DIFF GATES: they compute `git diff origin/main...HEAD`. They
# are FAIL-SOFT by design -- if they cannot resolve that range they return 0 (a gate
# that reds a checkout it cannot read is worse than the gap). That fail-soft is safe
# LOCALLY, where an agent's clone has origin/main. It is a TRAP in CI: if the checkout
# does not create refs/remotes/origin/main, the range is unresolvable, BOTH gates
# fail-soft, and CI goes green having gated NOTHING -- the deepest form of the #2518
# gap, invisible because the guard reads as coverage (a-test-nothing-runs-is-an-
# unarmed-guard; can-they-see-it-at-the-moment-they-act).
#
# 🔑 THE LOAD-BEARING FACT, MEASURED. actions/checkout@v4 with `fetch-depth: 0` fetches
# with the all-heads refspec `+refs/heads/*:refs/remotes/origin/*`, so origin/main IS
# created; with the default depth it fetches only the single triggering branch and
# origin/main is ABSENT. Confirmed in a real run (test.yml run 35013011226,
# members-avatar-circle-3110): the checkout log shows `main -> origin/main` and the
# surface gate executed against the branch diff. So `fetch-depth: 0` is the one line
# keeping the gates non-vacuous in CI -- and test.yml's own comment (tagged #1794) explains
# that line only as #1025's range resolution, so a future refactor of that range logic could
# "safely" drop it and silently disarm both gates with all-green CI. Nothing guarded that. This
# does (a-fix-to-the-update-path-cannot-arrive-through-it).
#
# EXECUTED, NOT MERELY MENTIONED. Static checks only (no run, no network); it runs in
# test:shell on EVERY PR, so a PR that disarms the gate is caught even when it does not
# itself touch the rendered surface. Part B PERTURBS temp copies of the two files to
# prove each assertion actually reds when the invariant is broken -- so this guard
# cannot itself pass vacuously.
#
#   bash tools/test-ci-gate-armed-2518.sh
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WF="$REPO/.github/workflows/test.yml"
RUNTESTS="$REPO/tools/run-tests.sh"
COARSE_LIB="$REPO/tools/lib/browser-check-gate.sh"
SURFACE_LIB="$REPO/tools/lib/browser-check-surface-gate.sh"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
pass() { printf 'ok   %s\n' "$*"; }

# The load-bearing invariants, as anchored patterns so a PROSE mention in a comment
# cannot false-pass (the comment-false-pass class the sibling #2445 guard documents):
#  - the checkout's fetch-depth is exactly 0 (a bare `key: 0` line, not "fetch-depth 0"
#    in prose, which has no colon and carries surrounding words)
#  - the workflow RUNS run-tests.sh (the harness that invokes the gates)
#  - run-tests.sh SOURCES-AND-CALLS each gate (the `&& <fn> )` invocation shape; prose
#    never contains `&& kosmos_...`)
FETCH_DEPTH_RE='^[[:space:]]*fetch-depth:[[:space:]]*0[[:space:]]*(#.*)?$'
# The gates only run on a PR/branch push if test.yml actually TRIGGERS the suite there. The
# invariant holds if it triggers on pull_request OR on push with a branch filter that includes
# feature branches (`["**"]`). Two separate patterns, checked as a disjunction below, so
# narrowing ONE trigger while the other stays broad does not false-RED, but narrowing BOTH
# (the real disarm, which would leave the gates running only post-merge on main) reds.
PR_TRIGGER_RE='^[[:space:]]*pull_request:'
PUSH_ALL_BRANCHES_RE='^[[:space:]]*branches:[[:space:]]*\[.*"\*\*".*\]'
# The run-tests.sh invocation, matched on ANY line (not anchored to `run:`), so both
# `run: bash tools/run-tests.sh` and a multiline `run: |` block that calls it on its own
# line satisfy it. Comment mentions are excluded separately (grep -qvE '^[[:space:]]*#')
# at the use site, so a `#`-prose reference to run-tests.sh cannot false-pass.
RUNTESTS_CALL_RE='bash[[:space:]]+tools/run-tests\.sh'
COARSE_CALL_RE='&&[[:space:]]*kosmos_browser_check_gate[[:space:]]*\)'
SURFACE_CALL_RE='&&[[:space:]]*kosmos_browser_check_surface_gate[[:space:]]*\)'

# ---------------------------------------------------------------------------
# Part A -- the real files hold every invariant.
# ---------------------------------------------------------------------------

[ -f "$WF" ] || fail ".github/workflows/test.yml is missing -- the CI that runs the gates is gone"
pass "test.yml exists"

# It is PARSEABLE YAML. A broken-indentation edit is a DIFFERENT disarming than a
# string drop (it reds only at GitHub's parser on the PR run); catch it statically.
# ruby ships on the dev Macs + the macos-latest runner test:shell runs on.
if command -v ruby >/dev/null 2>&1; then
  ruby -ryaml -e "YAML.load_file(ARGV[0])" "$WF" >/dev/null 2>&1 \
    || fail "test.yml is not parseable YAML (a broken-indentation edit would disarm CI silently)"
  pass "test.yml parses as YAML"
fi

# CONTROL: the grep instrument discriminates, so a clean run below means the assertions
# found populated lines rather than an empty/unreadable file.
grep -qE '^name:[[:space:]]*test[[:space:]]*$' "$WF" || fail "test.yml is not named test (or is empty; the grep instrument is dead)"
grep -q 'this-string-must-never-appear-in-test-yml-xyzzy' "$WF" && fail "CONTROL: an absent string was found; the grep matches too much"
pass "the grep instrument discriminates (present hits, absent misses)"

# 1. The checkout does a FULL fetch (fetch-depth: 0), so origin/main resolves and the
#    diff gates are non-vacuous in CI. This is THE line keeping the gates armed.
grep -qE "$FETCH_DEPTH_RE" "$WF" \
  || fail "test.yml checkout does not set 'fetch-depth: 0' -- origin/main would be ABSENT in CI, so BOTH browser-check diff gates (#1720 + #2518) fail-soft to a vacuous pass and gate nothing. Do not drop this line even if #1025's range resolution no longer needs it."
pass "test.yml checks out with fetch-depth: 0 (origin/main resolves -> the diff gates are armed)"

# 1b. The workflow still TRIGGERS the suite on feature/PR branches, or the gates would only run
#     post-merge on main (too late to gate a PR). Disjunction: pull_request OR push:[**].
if grep -qE "$PR_TRIGGER_RE" "$WF" || grep -qE "$PUSH_ALL_BRANCHES_RE" "$WF"; then
  pass "test.yml triggers the suite on feature/PR branches (pull_request or push:[**]) -> the gates run before merge"
else
  fail "test.yml no longer triggers the suite on feature/PR branches (no pull_request trigger and no push:[**]) -- the gates would run only post-merge on main, too late to gate a PR"
fi

# 2. The workflow actually RUNS run-tests.sh (the harness the gates live inside). Match on a
#    NON-comment line, so both `run: bash tools/run-tests.sh` and a multiline `run: |` block
#    satisfy it, while a `#`-prose mention of run-tests.sh does not (the comment-false-pass
#    class). pipefail makes an empty first grep fail the pipeline -> the fail branch.
if grep -E "$RUNTESTS_CALL_RE" "$WF" | grep -qvE '^[[:space:]]*#'; then
  pass "test.yml runs tools/run-tests.sh on a non-comment line (the harness that invokes the gates)"
else
  fail "test.yml does not run 'bash tools/run-tests.sh' on a non-comment line -- the gates would never execute in CI"
fi

# 3. run-tests.sh SOURCES-AND-CALLS both gates. Removing either call stops that gate
#    running in CI while CI stays green -- the un-arming this guard exists to catch.
[ -f "$RUNTESTS" ] || fail "tools/run-tests.sh is missing"
# Match on a NON-comment line, same reason as assertion 2 and the comment-false-pass class the
# preamble names: commenting out a gate call (`# ( . ... && kosmos_browser_check_gate )`) leaves
# the `&& <fn> )` substring in the file, so a bare grep would still match and falsely report the
# gate as invoked while it no longer executes. The `^[[:space:]]*#` filter excludes that.
if grep -E "$COARSE_CALL_RE" "$RUNTESTS" | grep -qvE '^[[:space:]]*#'; then
  pass "run-tests.sh invokes the #1720 coarse gate (kosmos_browser_check_gate) on a non-comment line"
else
  fail "run-tests.sh does not invoke kosmos_browser_check_gate (#1720 coarse gate) on a non-comment line -- a web change with no check update would no longer be refused at PR time"
fi
if grep -E "$SURFACE_CALL_RE" "$RUNTESTS" | grep -qvE '^[[:space:]]*#'; then
  pass "run-tests.sh invokes the #2518 surface gate (kosmos_browser_check_surface_gate) on a non-comment line"
else
  fail "run-tests.sh does not invoke kosmos_browser_check_surface_gate (#2518 surface gate) on a non-comment line -- a web change staling a SPECIFIC mapped check would no longer be refused at PR time"
fi

# 4. Sanity: the gate libs the calls source actually exist and parse, so a green CI is
#    not sourcing a missing/broken script (which would fail-soft or error, not gate).
for lib in "$COARSE_LIB" "$SURFACE_LIB"; do
  [ -f "$lib" ] || fail "gate lib is missing: ${lib#$REPO/} -- run-tests.sh would source nothing"
  bash -n "$lib" || fail "gate lib does not parse: ${lib#$REPO/}"
done
pass "both gate libs exist and parse (the sourced-and-called scripts are real)"

# ---------------------------------------------------------------------------
# Part B -- RED-CAPABILITY. Perturb temp copies of the real files and prove each
# key assertion FLIPS to a miss when the invariant is broken. Without this, a
# pattern that silently never matches (a typo, a dialect slip) would let Part A
# pass for the wrong reason (negative-control-before-destructive-check).
# ---------------------------------------------------------------------------
tmp="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-gate-armed-2518.XXXXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT

# 4a. Drop fetch-depth: 0 from a copy of test.yml -> assertion 1 must now MISS.
sed -E "/${FETCH_DEPTH_RE#^}/d" "$WF" > "$tmp/test.yml"
if grep -qE "$FETCH_DEPTH_RE" "$tmp/test.yml"; then
  fail "RED-CAPABILITY: fetch-depth check still matched after the line was removed -- the assertion cannot see its own disarming"
fi
pass "RED-CAPABILITY: removing fetch-depth: 0 reds the fetch-depth assertion"

# 4b. Set fetch-depth to 1 -> assertion 1 must still MISS (only 0 is armed).
sed -E "s/${FETCH_DEPTH_RE#^}/          fetch-depth: 1/" "$WF" > "$tmp/test-d1.yml"
if grep -qE "$FETCH_DEPTH_RE" "$tmp/test-d1.yml"; then
  fail "RED-CAPABILITY: fetch-depth check matched 'fetch-depth: 1' -- a shallow clone would disarm the gates and pass"
fi
pass "RED-CAPABILITY: fetch-depth: 1 (shallow) reds the fetch-depth assertion"

# 4b-bis. Narrow BOTH triggers in a copy of test.yml (drop pull_request + push:[**] -> [main])
#         -> the trigger disjunction must MISS.
sed -E -e "/${PR_TRIGGER_RE#^}/d" -e 's/\[[[:space:]]*"\*\*"[[:space:]]*\]/["main"]/' "$WF" > "$tmp/test-narrow-triggers.yml"
if grep -qE "$PR_TRIGGER_RE" "$tmp/test-narrow-triggers.yml" || grep -qE "$PUSH_ALL_BRANCHES_RE" "$tmp/test-narrow-triggers.yml"; then
  fail "RED-CAPABILITY: trigger assertion still matched after both triggers were narrowed -- it cannot see the suite being scoped off feature/PR branches"
fi
pass "RED-CAPABILITY: narrowing both triggers (drop pull_request + push:[main]) reds the trigger assertion"

# 4c. COMMENT OUT the run-tests.sh invocation in a copy of test.yml -> assertion 2 must MISS.
#     Comment-out (not full-line removal) is the representative disarm: it leaves the
#     invocation substring in the file, so it is what proves the non-comment filter works
#     (symmetric with the gate perturbations in 4d).
# `\|...|` delimits the address with `|` instead of `/`, because RUNTESTS_CALL_RE contains
# `tools/run-tests.sh` and a `/` there would prematurely close a `/`-delimited sed address.
sed -E "\|${RUNTESTS_CALL_RE}| s/^/# /" "$WF" > "$tmp/test-comment-runtests.yml"
if grep -E "$RUNTESTS_CALL_RE" "$tmp/test-comment-runtests.yml" | grep -qvE '^[[:space:]]*#'; then
  fail "RED-CAPABILITY: run-tests invocation still matched after the call was COMMENTED OUT -- it would false-pass a workflow that no longer runs the harness"
fi
pass "RED-CAPABILITY: commenting out the run-tests.sh invocation reds the harness-call assertion"

# 4d. COMMENT OUT each gate call in a copy of run-tests.sh -> its assertion must MISS. This is
#     the REPRESENTATIVE disarm: the `&& <fn> )` substring survives a comment-out, so this is
#     what proves the non-comment filter in Part A actually works. A full-line removal would red
#     even WITHOUT the filter, so it could not catch the comment-false-pass gap the filter closes.
sed -E "/${SURFACE_CALL_RE}/ s/^/# /" "$RUNTESTS" > "$tmp/run-tests-comment-surface.sh"
if grep -E "$SURFACE_CALL_RE" "$tmp/run-tests-comment-surface.sh" | grep -qvE '^[[:space:]]*#'; then
  fail "RED-CAPABILITY: surface-gate assertion still matched after the call was COMMENTED OUT -- it would false-pass a disarmed gate (the comment-false-pass class)"
fi
pass "RED-CAPABILITY: commenting out the surface-gate call reds the surface assertion"

sed -E "/${COARSE_CALL_RE}/ s/^/# /" "$RUNTESTS" > "$tmp/run-tests-comment-coarse.sh"
if grep -E "$COARSE_CALL_RE" "$tmp/run-tests-comment-coarse.sh" | grep -qvE '^[[:space:]]*#'; then
  fail "RED-CAPABILITY: coarse-gate assertion still matched after the call was COMMENTED OUT -- it would false-pass a disarmed gate (the comment-false-pass class)"
fi
pass "RED-CAPABILITY: commenting out the coarse-gate call reds the coarse assertion"

# 5. kosmos#9889: the suite job is a partial clone (past file contents are fetched when read), and the surface gate
#    stands down when it cannot read the merge base's web/index.html. So a step IN THE SUITE JOB must read that copy
#    before the suite runs, and must be able to fail the job: a failed fetch is then a red, not a gate that quietly
#    judged nothing. Only the suite job's own lines are judged (a read in another job protects nothing here).
suite_job() { awk '/^  suite:[[:space:]]*$/ { on = 1; next } on && /^  [A-Za-z0-9_-]+:[[:space:]]*$/ { on = 0 } on' "$1"; }
prefetch_step() {   # the suite job's step that reads the page: from its "- name:" to the next step or comment
  suite_job "$1" | awk '/^      (- |#)/ { on = 0 } /^      - name: fetch the merge base.s web\/index\.html/ { on = 1 } on'
}
# Each read below takes its text from a variable, never from a pipe: under pipefail, grep -q closing a pipe early
# makes the writer fail, and the whole test would read "not found" for a line that is there.
# ANY filter on the suite job's checkout counts as a partial clone (blob:none, tree:0, a quoted or computed value):
# review 2 respelled the filter and the arm stood down while the job was still a partial clone.
suite_is_partial() { local job; job="$(suite_job "$1")"; grep -qE '^[[:space:]]*filter:' <<<"$job"; }
# The step is pinned WHOLE, line for line. Checking that its four lines exist let review 2 add `set +e` or `exit 0`
# between them. To change the step, change this text with it and say on the card why it can still fail the job.
prefetch_expected() {
  cat <<'STEP_END'
      - name: fetch the merge base's web/index.html, which the surface gate diffs against (kosmos#9889)
        shell: bash
        run: |
          set -euo pipefail
          bases="$(git merge-base --all origin/main HEAD)"
          [ -n "$bases" ] || { echo "::error::no merge base with origin/main: the surface gate could not judge this change"; exit 1; }
          for mb in $bases; do
            git cat-file blob "${mb}:web/index.html" > /dev/null
            echo "read web/index.html at $mb"
          done
STEP_END
}
PREFETCH_STEP="$(prefetch_expected)"
prefetch_armed() {   # $1 = a workflow file; 0 when the suite job has exactly that step, above its suite step
  local job pre suite step
  job="$(suite_job "$1")"; step="$(prefetch_step "$1")"
  pre="$(grep -nE '^      - name: fetch the merge base.s web/index\.html' <<<"$job" | head -1 | cut -d: -f1)"
  suite="$(grep -nE "^      - name: this job's part of the suite" <<<"$job" | head -1 | cut -d: -f1)"
  [ -n "$pre" ] && [ -n "$suite" ] && [ "$pre" -lt "$suite" ] || return 1
  [ "$step" = "$PREFETCH_STEP" ]
}
[ "$(suite_job "$WF" | grep -c .)" -gt 50 ] || fail "CONTROL: the suite job's lines were not found in test.yml, so arm 5 could not judge it"
grep -qE '^[[:space:]]*scope:[[:space:]]*$' <<<"$(suite_job "$WF")" && fail "CONTROL: the suite job's lines include another job"
if suite_is_partial "$WF"; then
  prefetch_armed "$WF" \
    || fail "test.yml's suite job is a partial clone, but it has no step that reads the merge base's web/index.html before the suite and can fail the job: a failed fetch would leave the surface gate (#2518) judging nothing, silently (kosmos#9889)"
  pass "the suite job is a partial clone and reads the merge base's web/index.html before the suite runs (kosmos#9889)"
  mut() {   # $1 = label, $2 = a perl edit of the whole file; the edited copy must differ and must NOT be armed
    perl -0pe "$2" "$WF" > "$tmp/test-arm5.yml"
    cmp -s "$WF" "$tmp/test-arm5.yml" && fail "CONTROL: arm 5's '$1' edit changed nothing"
    if prefetch_armed "$tmp/test-arm5.yml"; then fail "RED-CAPABILITY: arm 5 still passed with $1"; fi
  }
  mut "the read removed" 's/^ *git cat-file blob "\$\{mb\}:web\/index\.html" > \/dev\/null\n//m'
  mut "the read commented out" 's/^( *)(git cat-file blob "\$\{mb\}:web\/index\.html")/$1# $2/m'
  mut "the read made non-fatal" 's/(git cat-file blob "\$\{mb\}:web\/index\.html" > \/dev\/null)/$1 || true/'
  mut "the loop emptied" 's/for mb in \$bases; do/for mb in ; do/'
  mut "continue-on-error on the step" 's/^( *)(- name: fetch the merge base.s web\/index\.html[^\n]*\n)/$1$2$1  continue-on-error: true\n/m'
  mut "the step moved below the suite step" 's/(      - name: fetch the merge base.s web\/index\.html.*?\n)(?=      - )(.*?)(      - name: this job.s part of the suite.*?\n)(?=      - )/$2$3$1/s'
  # (the next one leaves the suite job with no such step: a look-alike elsewhere is not counted)
  mut "the step moved into the scope job" 's/(      - name: fetch the merge base.s web\/index\.html.*?\n)(?=      - )//s; s/(\n  suite:\n)/\n      - name: fetch the merge base\x27s web\/index.html (moved)\n        run: |\n          set -euo pipefail\n          bases="\$(git merge-base --all origin\/main HEAD)"\n          for mb in \$bases; do\n            git cat-file blob "\${mb}:web\/index.html" > \/dev\/null\n          done$1/'
  mut "set +e before the loop" 's/^( *)(for mb in \$bases; do\n)/$1set +e\n$1$2/m'
  mut "an exit 0 before the read" 's/^( *)(bases="\$\(git merge-base)/$1exit 0\n$1$2/m'
  mut "if: false on the step" 's/^( *)(- name: fetch the merge base.s web\/index\.html[^\n]*\n)/$1$2$1  if: false\n/m'
  pass "RED-CAPABILITY: ten ways of disarming the read each red arm 5 (removed, commented, non-fatal, empty loop, continue-on-error, below the suite, in another job, set +e, exit 0, if: false)"
  # A respelled filter is still a partial clone: the arm must not stand down for it.
  for spelling in 'tree:0' '"blob:none"' 'blob:none # why' "\${{ matrix.part && 'blob:none' }}"; do
    SPELL="$spelling" perl -0pe 's/(\n  suite:\n.*?\n *filter: )blob:none\n/$1$ENV{SPELL}\n/s' "$WF" > "$tmp/test-arm5.yml"
    cmp -s "$WF" "$tmp/test-arm5.yml" && fail "CONTROL: the suite job's filter was not respelled in the copy"
    suite_is_partial "$tmp/test-arm5.yml" || fail "arm 5 stood down for the filter spelled '$spelling', which is still a partial clone"
  done
  pass "arm 5 treats any filter on the suite job's checkout as a partial clone (four spellings)"
  # The scope job's own filter must not decide this: drop it, and the suite job is still seen as a partial clone.
  perl -0pe 's/(\n  scope:\n.*?)\n *filter: blob:none\n/$1\n/s' "$WF" > "$tmp/test-arm5.yml"
  cmp -s "$WF" "$tmp/test-arm5.yml" && fail "CONTROL: the scope job's filter was not removed from the copy"
  suite_is_partial "$tmp/test-arm5.yml" || fail "arm 5 stopped seeing the suite job's partial clone when the scope job's filter was removed"
  pass "arm 5 reads the suite job's own filter, not the scope job's"
else
  # Not a promise about a self-hosted runner's reused folder: one that an earlier partial run left partial stays so.
  pass "the suite job's checkout asks for no filter, so arm 5 has no step to guard"
fi

echo "ci-gate-armed (#2518): all arms passed -- the PR-time browser-check gates are armed in CI and guarded against silent disarming"
