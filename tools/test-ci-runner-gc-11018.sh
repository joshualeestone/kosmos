#!/usr/bin/env bash
# kosmos#11018: .github/workflows/runner-gc.yml compacts ONE self-hosted runner's own checkout. This runs the REAL
# step body, taken from the parsed workflow, under GitHub's own shell flags, against throwaway repositories:
# it acts only on the named runner, stops (changing nothing) on a local-only branch commit, a stash or a foreign
# origin, and otherwise removes objects no ref reaches while every reachable one stays. With a control: the body
# without its gc line leaves the unreachable object, so the removal case can fail. And it pins the wiring.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/runner-gc.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-runner-gc-11018.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1; then
  echo "skip test-ci-runner-gc-11018: no ruby to parse YAML (test-ci-ios-route-8993 skips the same way)"; exit 0
fi
if ! ruby -ryaml -e '
  y = YAML.load_file(ARGV[0])
  on = y["on"] || y[true]
  raise "started by hand only (workflow_dispatch, nothing else)" unless on.keys == ["workflow_dispatch"]
  i = on["workflow_dispatch"]["inputs"]["runner"]
  raise "the runner input is a required choice of the two runners" unless i["type"] == "choice" && i["required"] == true && i["options"] == %w[kosmos-ci-agent1s kosmos-ci-agent1s-2]
  raise "read-only token" unless y["permissions"] == { "contents" => "read" }
  j = y["jobs"]["gc"] or raise "a gc job"
  raise "main only" unless j["if"] == "${{ github.ref == '"'"'refs/heads/main'"'"' }}"
  raise "runs on the self-hosted Mac" unless j["runs-on"] == ["self-hosted", "macOS", "arm64", "kosmos-ci"]
  raise "no checkout step (the job works on the checkout already there)" if j["steps"].any? { |s| s["uses"].to_s.include?("checkout") }
  raise "one step" unless j["steps"].length == 1
  s = j["steps"][0]
  raise "the step reads the runner and origin through env" unless s["env"] == { "WANT" => "${{ inputs.runner }}", "ORIGIN" => "${{ github.server_url }}/${{ github.repository }}" }
  raise "never pastes a value into its script" if s["run"].include?("${{")
  raise "no rm in the step" if s["run"] =~ /\brm\s/
  raise "gc is never --aggressive" if s["run"].include?("--aggressive")
  File.write(ARGV[1], s["run"])
' "$WF" "$T/body.sh" 2>"$T/rb.err"; then
  fail "runner-gc.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "runner-gc.yml wiring (parsed): by hand only, a choice of the two runners, main only, read-only token, the self-hosted Mac, one step, no checkout, no rm, no --aggressive"
fi
cp "$T/body.sh" "$T/body.real"

G() { git -c user.name=t -c user.email=t@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false "$@"; }
ORIGIN_URL=https://github.com/owner/kosmos
# make <dir>: a checkout like a runner's: main from origin, one packed commit no ref reaches (an old PR merge).
make() {
  local d="$1" c
  rm -rf "$d" "$d.origin"
  G init -q --bare "$d.origin"
  G init -q "$d.seed"; (cd "$d.seed" && echo one > a && G add a && G commit -qm one && G push -q "$d.origin" main) || return 1
  G clone -q "$d.origin" "$d" || return 1
  rm -rf "$d.seed"
  (cd "$d" && G remote set-url origin "$ORIGIN_URL") || return 1
  c="$(cd "$d" && echo gone > b && G hash-object -w b)" || return 1
  c="$(cd "$d" && printf 'old merge\n' | G commit-tree "$(G mktree <<EOF
100644 blob $c	b
EOF
)" -p HEAD)" || return 1
  (cd "$d" && G update-ref refs/heads/oldmerge "$c" && G gc -q && G update-ref -d refs/heads/oldmerge && rm -f b) || return 1
  printf '%s\n' "$c" > "$d.gone"
}
# run <dir> <runner-name> [want]: the REAL body as GitHub runs it; prints rc.
run() {
  (cd "$T" && WANT="${3-kosmos-ci-agent1s}" ORIGIN="$ORIGIN_URL" RUNNER_NAME="$2" GITHUB_WORKSPACE="$1" \
    PATH="/usr/bin:/bin:$(dirname "$(command -v git)")" bash --noprofile --norc -eo pipefail "$T/body.sh" >"$T/log" 2>&1)
  echo $?
}
has() { (cd "$1" && G cat-file -e "$2^{commit}" 2>/dev/null); }

D="$T/ws"
make "$D" || { echo "FAIL could not build the fixture"; exit 1; }
gone="$(cat "$D.gone")"; head0="$(cd "$D" && G rev-parse HEAD)"
has "$D" "$gone" && pass "fixture: the old merge commit is in the checkout before" || fail "fixture: the old merge commit was never there, so its removal proves nothing"

rc="$(run "$D" kosmos-ci-agent1s-2)"
[ "$rc" = 0 ] && grep -q '^::warning::this job landed on kosmos-ci-agent1s-2, not kosmos-ci-agent1s: nothing was changed' "$T/log" && has "$D" "$gone" \
  && pass "landed on the other runner: a warning, rc 0, nothing changed" || fail "landed on the other runner: rc $rc, $(head -2 "$T/log")"

(cd "$D" && G remote set-url origin https://github.com/someone/kosmos)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && has "$D" "$gone" && pass "a checkout whose origin is another repo: refused, nothing changed" || fail "foreign origin: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G remote set-url origin "$ORIGIN_URL")

(cd "$D" && echo local > c && G add c && G commit -qm local)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q 'a local branch holds commits no remote-tracking ref has' "$T/log" && has "$D" "$gone" \
  && pass "a local branch commit no remote has: refused, nothing changed" || fail "local-only commit: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G reset -q --hard "$head0")

(cd "$D" && G update-ref refs/stash "$head0")
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q 'this checkout has a stash' "$T/log" && has "$D" "$gone" \
  && pass "a stash: refused, nothing changed" || fail "stash: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G update-ref -d refs/stash)

rc="$(run "$T/nothing-here" kosmos-ci-agent1s)"
[ "$rc" = 0 ] && grep -q 'no checkout at' "$T/log" && pass "no checkout yet on the runner: says so, rc 0" || fail "no checkout: rc $rc, $(head -2 "$T/log")"

rc="$(run "$D" kosmos-ci-agent1s)"
if [ "$rc" = 0 ] && ! has "$D" "$gone" && has "$D" "$head0" && [ "$(cd "$D" && G rev-parse refs/remotes/origin/main)" = "$head0" ] \
  && grep -q '^runner kosmos-ci-agent1s, before: ' "$T/log" && grep -q '^runner kosmos-ci-agent1s, after: ' "$T/log" && grep -q '^freed ' "$T/log"; then
  pass "the named runner: the commit no ref reaches is gone, HEAD and origin/main stay, before and after are printed"
else
  fail "the named runner: rc $rc, gone still there: $(has "$D" "$gone" && echo yes || echo no); $(tail -3 "$T/log")"
fi
(cd "$D" && G fsck --no-dangling >/dev/null 2>&1) && pass "the checkout is whole afterwards (fsck)" || fail "fsck failed after the gc"

# CONTROL: the body without its gc line leaves the unreachable commit, so the removal case above can fail.
grep -v 'git gc --prune=now' "$T/body.real" > "$T/body.sh"
make "$D" || { echo "FAIL could not rebuild the fixture"; exit 1; }
gone="$(cat "$D.gone")"
if cmp -s "$T/body.sh" "$T/body.real"; then fail "CONTROL: the gc line was not found, so the control changed nothing"
else rc="$(run "$D" kosmos-ci-agent1s)"; has "$D" "$gone" && pass "CONTROL: without the gc line the unreachable commit stays (rc $rc), so the removal case can fail" || fail "CONTROL: the commit went without the gc line"; fi
cp "$T/body.real" "$T/body.sh"

if [ "$fails" -ne 0 ]; then echo "test-ci-runner-gc-11018: $fails failed"; exit 1; fi
echo "test-ci-runner-gc-11018: all passed"
