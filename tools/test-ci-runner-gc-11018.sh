#!/usr/bin/env bash
# kosmos#11018: .github/workflows/runner-gc.yml compacts ONE self-hosted runner's own checkout. This runs the REAL
# step body, taken from the parsed workflow, under the flags GitHub gives `shell: bash` (bash --noprofile --norc
# -eo pipefail; the wiring pins that key), against throwaway repositories:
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
  raise "one concurrency group per runner, never cancelling" unless y["concurrency"] == { "group" => "runner-gc-${{ inputs.runner }}", "cancel-in-progress" => false }
  raise "read-only token" unless y["permissions"] == { "contents" => "read" }
  j = y["jobs"]["gc"] or raise "a gc job"
  raise "main only" unless j["if"] == "${{ github.ref == '"'"'refs/heads/main'"'"' }}"
  raise "runs on the self-hosted Mac" unless j["runs-on"] == ["self-hosted", "macOS", "arm64", "kosmos-ci"]
  raise "no checkout step (the job works on the checkout already there)" if j["steps"].any? { |s| s["uses"].to_s.include?("checkout") }
  raise "one step" unless j["steps"].length == 1
  s = j["steps"][0]
  raise "the step runs under shell: bash (-eo pipefail, as this test runs it)" unless s["shell"] == "bash"
  raise "the step reads the runner and origin through env" unless s["env"] == { "WANT" => "${{ inputs.runner }}", "ORIGIN" => "${{ github.server_url }}/${{ github.repository }}" }
  raise "never pastes a value into its script" if s["run"].include?("${{")
  raise "no rm in the step" if s["run"] =~ /\brm\s/
  raise "gc is never --aggressive" if s["run"].include?("--aggressive")
  File.write(ARGV[1], s["run"])
' "$WF" "$T/body.sh" 2>"$T/rb.err"; then
  fail "runner-gc.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "runner-gc.yml wiring (parsed): by hand only, a choice of the two runners, one concurrency group per runner, main only, read-only token, the self-hosted Mac, one step under shell: bash, no checkout, no rm, no --aggressive"
fi
cp "$T/body.sh" "$T/body.real"

G() { git -c user.name=t -c user.email=t@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false "$@"; }
ORIGIN_URL=https://github.com/owner/kosmos
# No https for any git here: a lazy fetch of a missing object (a partial clone's promisor remote is ORIGIN_URL)
# would fail, so a gc or fsck that reached for the network shows up red instead of quietly fetching.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=protocol.https.allow GIT_CONFIG_VALUE_0=never
# make <dir>: a checkout like a runner's, a partial clone (filter blob:none, gc.auto 0, as both runners' were on
# 12-13): main from origin, and one locally packed commit no ref reaches.
make() {
  local d="$1" c
  rm -rf "$d" "$d.origin" "$d.seed"
  G init -q --bare "$d.origin" && G -C "$d.origin" config uploadpack.allowFilter true || return 1
  G init -q "$d.seed"; (cd "$d.seed" && echo one > a && G add a && G commit -qm one && G push -q "$d.origin" main) || return 1
  G clone -q --filter=blob:none "file://$d.origin" "$d" || return 1
  (cd "$d" && G config gc.auto 0 && G remote set-url origin "$ORIGIN_URL") || return 1
  c="$(cd "$d" && echo gone > b && G hash-object -w b)" || return 1
  c="$(cd "$d" && printf 'old merge\n' | G commit-tree "$(G mktree <<EOF
100644 blob $c	b
EOF
)" -p HEAD)" || return 1
  (cd "$d" && G update-ref refs/heads/oldmerge "$c" && G gc -q && G update-ref -d refs/heads/oldmerge && rm -f b) || return 1
  printf '%s\n' "$c" > "$d.gone"
}
# runnerize <dir>: the rest of a real runner's shape (measured on both runners 12-13: 1847 refs/remotes/pull/*,
# 1611 of 1618 packs promisor packs, holding 6.1 million object copies of 532 thousand distinct objects). Pull
# merges are fetched from origin into promisor packs: #1 stays with HEAD detached at it, #2's ref is deleted
# afterwards (an old pull request). It adds a commit only HEAD's reflog holds, and two extra promisor packs copying
# every object, so the same objects sit in several packs.
runnerize() {
  local d="$1" m r n
  # #3 stays with its blob never fetched: a reachable missing blob, as most of a runner's history is.
  for n in 1 2 3; do
    (cd "$d.seed" && echo "pr $n" > "p$n" && G add "p$n" && G commit -qm "pr $n" && G push -q "$d.origin" "HEAD:refs/pull/$n/merge" && G reset -q --hard HEAD~1) || return 1
    # Through origin, the promisor remote, as a runner fetches (a fetch by bare URL writes no .promisor pack).
    (cd "$d" && G remote set-url origin "file://$d.origin" && G fetch -q origin "+refs/pull/$n/merge:refs/remotes/pull/$n/merge") || return 1
  done
  m="$(cd "$d" && G rev-parse refs/remotes/pull/1/merge)" || return 1
  # The checkout fetches the blobs it needs, as a runner's checkout step does; then origin is GitHub's URL again.
  (cd "$d" && G rev-parse refs/remotes/pull/2/merge > "$d.oldpr" && G update-ref -d refs/remotes/pull/2/merge && G checkout -q --detach "$m" \
    && G remote set-url origin "$ORIGIN_URL") || return 1
  r="$(cd "$d" && echo flog > f && G add f && G commit -qm reflog-only && G rev-parse HEAD)" || return 1
  (cd "$d" && G checkout -q --detach "$m") || return 1
  # Two different selections, since identical contents would make one pack under one name.
  # Copies of what the refs reach only (a commit made by hand is never in a fetched pack).
  # Each copy pack also holds one marker blob of its own, so it is always a new pack, never one already there.
  for n in 1 2; do
    h="$(cd "$d" && set -o pipefail && { G rev-list --objects --all --missing=allow-promisor; echo "copy $n" | G hash-object -w --stdin; } \
      | G pack-objects -q .git/objects/pack/pack)" || return 1
    [ -e "$d/.git/objects/pack/pack-$h.promisor" ] || : > "$d/.git/objects/pack/pack-$h.promisor"
  done
  printf '%s\n' "$m" > "$d.merge"; printf '%s\n' "$r" > "$d.reflog"
}
packs() { (cd "$1" && G count-objects -v | sed -n 's/^packs: //p'); }
inpack() { (cd "$1" && G count-objects -v | sed -n 's/^in-pack: //p'); }
missing() { (cd "$1" && G rev-list --objects --all --missing=print | grep -c '^?'); }
distinct() { (cd "$1" && G cat-file --batch-all-objects --batch-check='%(objectname)' | sort -u | wc -l | tr -d ' '); }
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
[ "$rc" = 1 ] && grep -q '^::error::NOT RUN: this job landed on kosmos-ci-agent1s-2, not kosmos-ci-agent1s, and changed nothing' "$T/log" && has "$D" "$gone" \
  && pass "landed on the other runner: red (NOT RUN), rc 1, nothing changed" || fail "landed on the other runner: rc $rc, $(head -2 "$T/log")"

(cd "$D" && G remote set-url origin https://github.com/someone/kosmos)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q "^::error::this checkout's origin (https://github.com/someone/kosmos) is not" "$T/log" && has "$D" "$gone" && pass "a checkout whose origin is another repo: refused, nothing changed" || fail "foreign origin: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G remote set-url origin "$ORIGIN_URL")

(cd "$D" && echo local > c && G add c && G commit -qm local)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q 'a local branch holds commits no remote-tracking ref or tag has' "$T/log" && has "$D" "$gone" \
  && pass "a local branch commit no remote has: refused, nothing changed" || fail "local-only commit: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G reset -q --hard "$head0")

(cd "$D" && G checkout -q --detach && echo detached > c && G add c && G commit -qm detached)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q 'HEAD or a local branch holds commits no remote-tracking ref or tag has' "$T/log" && has "$D" "$gone" \
  && pass "a detached HEAD at a commit no remote has: refused, nothing changed" || fail "detached local commit: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G checkout -q main && G reset -q --hard "$head0")

# A tag checkout: HEAD detached at a commit only a tag reaches. gc keeps it (the tag is a root), so the local-work
# stop must not fire. Run on a throwaway copy, so the case below still sees the untouched fixture.
rm -rf "$T/tagcase" && cp -R "$D" "$T/tagcase"
(cd "$T/tagcase" && G checkout -q --detach && echo tagged > c && G add c && G commit -qm tagged && G tag v0.0.1 && G checkout -q --detach v0.0.1)
tagged="$(cd "$T/tagcase" && G rev-parse HEAD)"
rc="$(run "$T/tagcase" kosmos-ci-agent1s)"
[ "$rc" = 0 ] && has "$T/tagcase" "$tagged" && ! grep -q 'holds commits no remote-tracking ref' "$T/log" \
  && pass "a HEAD left on a tag checkout: not refused, the tagged commit kept" || fail "tag checkout: rc $rc, $(tail -2 "$T/log")"
rm -rf "$T/tagcase"

echo "$T/elsewhere/objects" > "$D/.git/objects/info/alternates"
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q '^::error::this checkout borrows objects from another' "$T/log" && has "$D" "$gone" \
  && pass "objects borrowed from another clone (alternates): refused, nothing changed" || fail "alternates: rc $rc, $(tail -2 "$T/log")"
rm -f "$D/.git/objects/info/alternates"

(cd "$D" && G worktree add -q --detach "$T/wt2" HEAD)
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q '^::error::this checkout has 2 worktrees, not 1' "$T/log" && has "$D" "$gone" \
  && pass "a second worktree: refused, nothing changed" || fail "second worktree: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G worktree remove --force "$T/wt2")

for l in packed-refs.lock index.lock; do
  : > "$D/.git/$l"
  rc="$(run "$D" kosmos-ci-agent1s)"
  [ "$rc" = 1 ] && grep -q "^::error::.git/$l is present" "$T/log" && has "$D" "$gone" \
    && pass "a leftover .git/$l: refused, nothing changed" || fail "a leftover $l: rc $rc, $(tail -2 "$T/log")"
  rm -f "$D/.git/$l"
done

(cd "$D" && G update-ref refs/stash "$head0")
rc="$(run "$D" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q 'this checkout has a stash' "$T/log" && has "$D" "$gone" \
  && pass "a stash: refused, nothing changed" || fail "stash: rc $rc, $(tail -2 "$T/log")"
(cd "$D" && G update-ref -d refs/stash)

rc="$(run "$T/nothing-here" kosmos-ci-agent1s)"
[ "$rc" = 1 ] && grep -q '^::error::NOT RUN: no checkout at' "$T/log" && pass "no checkout yet on the runner: red NOT RUN, rc 1" || fail "no checkout: rc $rc, $(head -2 "$T/log")"

runnerize "$D" || { echo "FAIL could not shape the fixture as a runner's"; exit 1; }
merge="$(cat "$D.merge")"; rlog="$(cat "$D.reflog")"; oldpr="$(cat "$D.oldpr")"; p0="$(packs "$D")"; i0="$(inpack "$D")"; n0="$(distinct "$D")"
m0="$(missing "$D")"
[ "$p0" -ge 3 ] && [ "$i0" -gt "$n0" ] && [ "$m0" -ge 1 ] && has "$D" "$rlog" && has "$D" "$oldpr" && [ -n "$(cd "$D" && ls .git/objects/pack/*.promisor)" ] && pass "fixture: $p0 packs with $i0 object copies of $n0 objects, $m0 reachable blob(s) never fetched, a reflog-only commit, HEAD detached at a pull merge" \
  || fail "fixture: packs $p0, copies $i0, objects $n0; the duplicate and reflog cases would prove nothing"
rc="$(run "$D" kosmos-ci-agent1s)"
if [ "$rc" = 0 ] && ! has "$D" "$gone" && ! has "$D" "$rlog" && has "$D" "$head0" && has "$D" "$merge" \
  && [ "$(cd "$D" && G rev-parse HEAD)" = "$merge" ] && [ "$(cd "$D" && G rev-parse refs/remotes/pull/1/merge)" = "$merge" ] \
  && [ "$(cd "$D" && G rev-parse refs/remotes/origin/main)" = "$head0" ] && [ "$(packs "$D")" = 1 ] && [ "$(missing "$D")" = "$m0" ] && [ "$(inpack "$D")" = "$(distinct "$D")" ] \
  && grep -q '^runner kosmos-ci-agent1s, before: ' "$T/log" && grep -q '^runner kosmos-ci-agent1s, after: ' "$T/log" && grep -q '^freed ' "$T/log" \
  && grep -q "^reachable objects not on disk: $m0 before, $m0 after (commits: 0 before, 0 after)$" "$T/log" && grep -q '^git version ' "$T/log" \
  && ! grep -q 'left the disk' "$T/log"; then
  pass "the named runner: one pack, no duplicate copies; the unreachable and reflog-only commits gone; the pull merge, detached HEAD and origin/main stay; before and after printed; no network"
else
  fail "the named runner: rc $rc, packs $(packs "$D"), copies $(inpack "$D") of $(distinct "$D"), gone kept $(has "$D" "$gone" && echo yes || echo no), reflog-only kept $(has "$D" "$rlog" && echo yes || echo no), merge kept $(has "$D" "$merge" && echo yes || echo no); $(tail -3 "$T/log")"
fi
(cd "$D" && G fsck --connectivity-only --no-dangling >/dev/null 2>&1) && pass "the checkout is whole afterwards (fsck)" || fail "fsck failed after the gc"
# Recorded, not wanted: git keeps an object in a promisor pack even when no ref reaches it (an old pull request's
# merge), so the saving is the duplicate copies. If git ever prunes these, this line goes red and the header changes.
has "$D" "$oldpr" && pass "an old pull merge in a promisor pack, no ref left: kept (git keeps promisor objects)" || fail "an old pull merge in a promisor pack was pruned; update the header and plan"

# CONTROL: the body without its gc line leaves the unreachable commit and the duplicate packs, so the removal and
# one-pack arms of the case above can fail.
grep -v 'git gc --prune=now' "$T/body.real" > "$T/body.sh"
make "$D" && runnerize "$D" || { echo "FAIL could not rebuild the fixture"; exit 1; }
gone="$(cat "$D.gone")"
if cmp -s "$T/body.sh" "$T/body.real"; then fail "CONTROL: the gc line was not found, so the control changed nothing"
else rc="$(run "$D" kosmos-ci-agent1s)"; has "$D" "$gone" && [ "$(packs "$D")" -ge 3 ] && pass "CONTROL: without the gc line the unreachable commit and the $(packs "$D") packs stay (rc $rc), so those arms can fail" || fail "CONTROL: without the gc line: packs $(packs "$D"), gone kept $(has "$D" "$gone" && echo yes || echo no)"; fi

# CONTROL: the body without its reflog expire keeps the reflog-only commit, so that arm of the case above can fail.
grep -v 'git reflog expire' "$T/body.real" > "$T/body.sh"
make "$D" && runnerize "$D" || { echo "FAIL could not rebuild the fixture"; exit 1; }
rlog="$(cat "$D.reflog")"
if cmp -s "$T/body.sh" "$T/body.real"; then fail "CONTROL: the reflog expire line was not found, so the control changed nothing"
else rc="$(run "$D" kosmos-ci-agent1s)"; has "$D" "$rlog" && pass "CONTROL: without the reflog expire the reflog-only commit stays (rc $rc), so that arm can fail" || fail "CONTROL: the reflog-only commit went without the reflog expire"; fi
cp "$T/body.real" "$T/body.sh"

# kosmos#11018 run 49189170771: the gc can drop reachable objects a partial clone fetches again. A missing() that
# counts 3 before and 10 after stands in for it: the job still passes, prints the size after, and says how many.
sed 's/^ *missing() {.*/          missing() { c=$(cat "$GITHUB_WORKSPACE.misscalls" 2>\/dev\/null || echo 0); echo $((c + 1)) > "$GITHUB_WORKSPACE.misscalls"; if [ "$c" = 0 ]; then echo 3; else echo 10; fi; }/' "$T/body.real" > "$T/body.sh"
make "$D" && runnerize "$D" || { echo "FAIL could not rebuild the fixture"; exit 1; }
rm -f "$D.misscalls"
if cmp -s "$T/body.sh" "$T/body.real"; then fail "the missing() line was not found, so the rise case changed nothing"
else rc="$(run "$D" kosmos-ci-agent1s)"
  [ "$rc" = 0 ] && grep -q '^reachable objects not on disk: 3 before, 10 after' "$T/log" && grep -q '^runner kosmos-ci-agent1s, after: ' "$T/log" \
    && grep -q '^::notice::7 reachable objects left the disk on kosmos-ci-agent1s' "$T/log" \
    && [ "$(grep -n '^runner kosmos-ci-agent1s, after: ' "$T/log" | cut -d: -f1)" -lt "$(grep -n '^::notice::' "$T/log" | cut -d: -f1)" ] \
    && pass "reachable objects left the disk: noted with the count, the size after still printed, the job passes" \
    || fail "a rise in reachable objects not on disk: rc $rc, $(tail -3 "$T/log")"
fi
rm -f "$D.misscalls"
cp "$T/body.real" "$T/body.sh"

# A reachable COMMIT leaving the disk still fails the job (test.yml reads history, #1794): a mcommits() counting 0
# before and 2 after stands in for it.
sed 's/^ *mcommits() {.*/          mcommits() { c=$(cat "$GITHUB_WORKSPACE.mccalls" 2>\/dev\/null || echo 0); echo $((c + 1)) > "$GITHUB_WORKSPACE.mccalls"; if [ "$c" = 0 ]; then echo 0; else echo 2; fi; }/' "$T/body.real" > "$T/body.sh"
make "$D" && runnerize "$D" || { echo "FAIL could not rebuild the fixture"; exit 1; }
rm -f "$D.mccalls"
if cmp -s "$T/body.sh" "$T/body.real"; then fail "the mcommits() line was not found, so the commit case changed nothing"
else rc="$(run "$D" kosmos-ci-agent1s)"
  [ "$rc" = 1 ] && grep -q '^::error::2 reachable commits left the disk on kosmos-ci-agent1s' "$T/log" && grep -q '^runner kosmos-ci-agent1s, after: ' "$T/log" \
    && pass "reachable commits left the disk: the job fails with the count, after printing the size after" \
    || fail "a rise in reachable commits not on disk: rc $rc, $(tail -3 "$T/log")"
fi
rm -f "$D.mccalls"
cp "$T/body.real" "$T/body.sh"

# The REAL mcommits() line from the workflow, on a repo with one reachable commit deleted: it counts 1 (and 0 on
# the same repo before the delete), so the commit check above is not only a stub's.
mcl="$(grep -E '^ *mcommits\(\) \{' "$T/body.real")"
R="$T/mcrepo"; rm -rf "${R:?}"; mkdir -p "$R"
if [ -z "$mcl" ]; then fail "the mcommits() line was not found in the workflow body"
elif ! (cd "$R" && G init -q && G commit -q --allow-empty -m a && G commit -q --allow-empty -m b && G commit -q --allow-empty -m c); then fail "could not build the missing-commit repo"
else
  c0="$(cd "$R" && GIT_NO_LAZY_FETCH=1 bash -eo pipefail -c "$mcl"'; mcommits')"
  mid="$(cd "$R" && G rev-parse HEAD~1)"; rm -f "$R/.git/objects/${mid:0:2}/${mid:2}"
  c1="$(cd "$R" && GIT_NO_LAZY_FETCH=1 bash -eo pipefail -c "$mcl"'; mcommits')"
  [ "$c0" = 0 ] && [ "$c1" = 1 ] && pass "the real mcommits() counts a deleted reachable commit (0 before, 1 after)" || fail "real mcommits(): $c0 before the delete, $c1 after"
fi

if [ "$fails" -ne 0 ]; then echo "test-ci-runner-gc-11018: $fails failed"; exit 1; fi
echo "test-ci-runner-gc-11018: all passed"
