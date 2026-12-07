#!/usr/bin/env bash
# kosmos#9526: tools/ci-tree-reuse.sh reuses a green verdict on main ONLY when its pull request's own run tested exactly
# the tree main now has, and prints nothing (= run the suite) on every other shape, including every way it could fail to
# find out. A real git repo (an origin and a clone) with a real merge; `gh` is a stub on PATH.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SUBJECT="$HERE/ci-tree-reuse.sh"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-tree-reuse-9526.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

mkdir -p "$T/bin"
cat > "$T/bin/gh" <<'STUB_END'
#!/usr/bin/env bash
prog() { while [ $# -gt 1 ]; do [ "$1" = --jq ] && { printf '%s' "$2"; return; }; shift; done; }   # the script's own filter, run for real
[ -n "${STUB_FAIL:-}" ] && case " $* " in *"$STUB_FAIL"*) echo "gh: HTTP 403: stub refused" >&2; exit 1 ;; esac
case "$1 ${2:-}" in
  "api repos/o/r/commits/$STUB_SHA/pulls")
    # The real filter, on the real answer's shape: the --jq program runs here through jq.
    printf '%s' "$STUB_PULLS" | jq -r "$(prog "$@")" ;;
  "api repos/o/r/actions/jobs/5/logs")
    # STUB_ESC=1 is the runner's gh (12-01, run 46720385258): it refuses a log with colour codes unless told it may. Unset
    # is an older gh, which has no such flag and refuses it as unknown, so a script passing it there fails. Stricter than
    # the real gh in one way: with STUB_ESC set it refuses ANY log read without the flag, coloured or not (review 1);
    # only the case with a coloured log sets it.
    case " $* " in
      *" --allow-escape-sequences "*) [ -n "${STUB_ESC:-}" ] || { echo "unknown flag: --allow-escape-sequences" >&2; exit 1; }
        [ "${STUB_ESC:-}" != retryfails ] || { printf 'gh: HTTP 502: \033[31mbad gateway\033[0m\n' >&2; exit 1; } ;;
      *) [ "${STUB_ESC:-}" != other ] || { echo "gh: HTTP 502: bad gateway" >&2; exit 1; }   # an unrelated first failure; a retry with the flag would read
         [ -z "${STUB_ESC:-}" ] || [ "${STUB_ESC:-}" = other ] || { echo "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway" >&2; exit 1; } ;;
    esac
    printf '%s\n' "${STUB_LOG:-}" ;;
  "run list")
    for want in " --json databaseId,headSha,createdAt,attempt,conclusion " " --workflow test.yml " " --commit $STUB_HEAD " " --event pull_request "; do
      case " $* " in *"$want"*) ;; *) echo "gh stub: missing '$want' in: $*" >&2; exit 3 ;; esac
    done
    printf '%s' "$STUB_RUNS" | jq -r "$(prog "$@")" ;;
  "run view") [ "$3 $4 $5" = "77 --json jobs" ] || exit 3; printf '%s\n' "$STUB_JOBS" | jq -Rn '{jobs: [inputs | select(length > 0) | capture("^(?<databaseId>[0-9]+) (?<conclusion>[a-z]+) (?<name>.*)$")]}' | jq -r "$(prog "$@")" ;;
  *) echo "gh stub: unexpected: $*" >&2; exit 3 ;;
esac
STUB_END
chmod +x "$T/bin/gh"

g() { git -C "$R" -c user.name=t -c user.email=t@t "$@" >/dev/null 2>&1; }
git init -q --bare -b main "$T/o.git"; R="$T/w"; git init -q -b main "$R"; g remote add origin "$T/o.git"
printf 'a\nb\nc\nd\ne\nf\ng\nh\n' > "$R/f"; echo x > "$R/other"; g add -A; g commit -qm base; B1="$(git -C "$R" rev-parse HEAD)"
g checkout -q -b pr; sed -i.bak 's/^a$/A/' "$R/f"; rm -f "$R/f.bak"; g add -A; g commit -qm pr; HEADSHA="$(git -C "$R" rev-parse HEAD)"
# main moved to B2 before the run; the run merged the head into B2, and the merge rebased it onto B2.
g checkout -q main; echo y > "$R/other"; g commit -qam moved; B2="$(git -C "$R" rev-parse HEAD)"
g cherry-pick "$HEADSHA"; MAIN="$(git -C "$R" rev-parse HEAD)"
# the same merge after main had moved again (B3): another tree than the run tested.
g checkout -q -b moved "$B2"; echo z > "$R/third"; g add -A; g commit -qm b3; g cherry-pick "$HEADSHA"; MAIN3="$(git -C "$R" rev-parse HEAD)"
# a merge commit instead of a rebase: the same tree, two parents.
g checkout -q -b mc "$B2"; g merge -q --no-ff -m merged "$HEADSHA"; MAINMC="$(git -C "$R" rev-parse HEAD)"
g push -q origin main pr moved mc; g checkout -q main
[ -n "$MAIN" ] && [ "$MAIN" != "$B2" ] && [ "$(git -C "$R" rev-parse "$MAIN^{tree}")" = "$(git -C "$R" merge-tree --write-tree "$B2" "$HEADSHA")" ] \
  && pass "CONTROL: the fixture's main has the tree of the head merged into B2" || fail "CONTROL: the fixture is wrong"

JOBS="5 success scope
6 success suite (node)
7 success suite (shell 1/2)
9 success suite (shell macOS)
8 success test"
LOG="2026-11-30T00:00:00Z HEAD is now at 1234567 Merge $HEADSHA into $B2"
pulls() { # <merge sha> [base ref] [head repo] [merged_at] -> the API's answer
  printf '[{"merged_at":%s,"merge_commit_sha":"%s","base":{"ref":"%s","repo":{"full_name":"o/r"}},"head":{"sha":"%s","repo":{"full_name":"%s"}}}]' "${4:-\"t\"}" "$1" "${2:-main}" "$HEADSHA" "${3:-o/r}"
}
runs() { # <age s> [attempt] [head] [another run's conclusion] -> gh run list's answer
  jq -nc --argjson age "$1" --argjson at "${2:-1}" --arg h "${3:-$HEADSHA}" --arg more "${4:-}" '[{databaseId: 77, headSha: $h, createdAt: ((now - $age) | floor | todate), attempt: $at, conclusion: "success"}]
    + (if $more == "" then [] else [{databaseId: 70, headSha: $h, createdAt: ((now - $age - 500) | floor | todate), attempt: 1, conclusion: $more}] end)'
}
decide() { # <sha> [VAR=value ...] -> stdout of the subject, under the stub's defaults and the overrides
  local sha="$1"; shift
  (cd "$R" && PATH="$T/bin:$PATH"; export PATH GH_REPO=o/r STUB_SHA="$sha" STUB_HEAD="$HEADSHA" STUB_JOBS="$JOBS" STUB_LOG="$LOG" STUB_PULLS="$(pulls "$sha")" STUB_RUNS="$(runs 60)"
   for kv in "$@"; do export "${kv%%=*}=${kv#*=}"; done
   bash "$SUBJECT" "$sha" 2>"$T/err"; echo "rc=$?" >> "$T/rc")
}
runs_suite() { # <label> <reason expected on stderr> <sha> [overrides]
  local label="$1" why="$2" out; shift 2; : > "$T/rc"; out="$(decide "$@")"
  if [ -z "$out" ] && [ "$(cat "$T/rc")" = "rc=0" ] && grep -q "$why" "$T/err"; then pass "$label: the suite runs ($why)"
  else fail "$label: must run the suite for '$why', got '$out' $(cat "$T/rc") $(tail -1 "$T/err")"; fi
}

# CONTROL for every "the suite runs" arm: the same inputs, untouched, reuse. Each arm changes one thing.
out="$(decide "$MAIN")"; [ "$out" = 77 ] && pass "the exact tree the PR's run tested: reuse run 77" || fail "must reuse 77, got '$out' $(cat "$T/err")"
out="$(decide "$MAINMC")"; [ "$out" = 77 ] && [ "$(git -C "$R" rev-list --parents -1 "$MAINMC" | wc -w | tr -d " ")" = 3 ] && pass "a merge commit with the tested tree: reuse run 77" || fail "merge commit: got '$out' $(cat "$T/err")"
# 12-01: the runner's gh asks for --allow-escape-sequences before it prints a log with colour codes; given it, the read works.
# The log it then gives is the runner's real shape (job 142866488306's scope log, read here on 12-01: 54 lines carry
# colour codes, the checkout's 'Merge X into Y' line does not), so the parse is tested on those bytes, not a plain log.
ESC=$'\033'
ESCLOG="2026-12-01T18:02:41.9627584Z ${ESC}[36;1mreuse=\"\"${ESC}[0m
$LOG
2026-12-01T18:02:41.9627843Z ${ESC}[36;1mif [ \"\$EVENT_NAME\" = pull_request ] &&${ESC}[0m"
out="$(decide "$MAIN" STUB_ESC=1 "STUB_LOG=$ESCLOG")"; [ "$out" = 77 ] && pass "a gh that asks for --allow-escape-sequences: read with it, parse the coloured log, reuse run 77" || fail "escape-asking gh: must reuse 77, got '$out' $(cat "$T/err")"
# Review 2: the retry with the flag can fail too; the decline names THAT error, without its colour codes.
runs_suite "the retry with --allow-escape-sequences fails too" "could not read run 77's scope log (job 5): gh: HTTP 502: bad gateway: run the suite" "$MAIN" STUB_ESC=retryfails
if grep -q $'\033' "$T/err"; then fail "a control byte from gh's error reached the log line"; else pass "gh's error reaches the log line without control bytes"; fi
# Review 3: only gh's own ask retries. An unrelated failure is not retried with the flag, though a retry would have read.
runs_suite "an unrelated failure is not retried with the flag" "could not read run 77's scope log (job 5): gh: HTTP 502: bad gateway" "$MAIN" STUB_ESC=other
runs_suite "main moved between the run and the merge" "tested another tree" "$MAIN3"
runs_suite "the run merged an older main than the one merged onto" "tested another tree" "$MAIN" "STUB_LOG=Merge $HEADSHA into $B1"
runs_suite "a base that is not in this main" "not in this main's history" "$MAIN" "STUB_LOG=Merge $HEADSHA into $MAIN3"
runs_suite "a log naming two bases" "does not say one base" "$MAIN" "STUB_LOG=Merge $HEADSHA into $B1
Merge $HEADSHA into $B2"
runs_suite "a log naming another head" "does not say one base" "$MAIN" "STUB_LOG=Merge $B1 into $B2"
runs_suite "the log cannot be read, and gh says why" "could not read run 77's scope log (job 5): gh: HTTP 403: stub refused" "$MAIN" "STUB_FAIL=jobs/5/logs"
runs_suite "the log comes back empty" "came back empty" "$MAIN" "STUB_LOG="
runs_suite "a commit inside a pull request, not its last" "not the head of exactly one" "$MAIN" "STUB_PULLS=$(pulls "$B2")"
runs_suite "a pull request into another branch" "not the head of exactly one" "$MAIN" "STUB_PULLS=$(pulls "$MAIN" dev)"
runs_suite "a fork's pull request" "not the head of exactly one" "$MAIN" "STUB_PULLS=$(pulls "$MAIN" main someone/r)"
runs_suite "a pull request that is not merged" "not the head of exactly one" "$MAIN" "STUB_PULLS=$(pulls "$MAIN" main o/r null)"
runs_suite "a direct push, no pull request" "not the head of exactly one" "$MAIN" "STUB_PULLS=[]"
runs_suite "the pull request cannot be read" "could not ask" "$MAIN" "STUB_FAIL=/pulls"
runs_suite "no green run at the head" "no pull request run" "$MAIN" "STUB_RUNS=[]"
runs_suite "the run is green only after a rerun" "no pull request run" "$MAIN" "STUB_RUNS=$(runs 60 2)"
runs_suite "an earlier run at the same head was red" "no pull request run" "$MAIN" "STUB_RUNS=$(runs 60 1 "" failure)"
out="$(decide "$MAIN" "STUB_RUNS=$(runs 60 1 "$HEADSHA" cancelled)")"; [ "$out" = 77 ] && pass "an earlier run that was only cancelled (a newer push) does not count: reuse 77" || fail "cancelled: got '$out' $(cat "$T/err")"
runs_suite "a run at this head still going" "no pull request run" "$MAIN" "STUB_RUNS=$(runs 60 1 "$HEADSHA" "in progress")"
runs_suite "a listed run at another head" "no pull request run" "$MAIN" "STUB_RUNS=$(runs 60 1 "$B1")"
runs_suite "the green run is over six hours old" "over 21600s" "$MAIN" "STUB_RUNS=$(runs 21700)"
runs_suite "a run dated in the future" "unexpected age" "$MAIN" "STUB_RUNS=$(runs -600)"
runs_suite "the run itself reused a verdict (its suite skipped)" "is skipped" "$MAIN" "STUB_JOBS=5 success scope
6 skipped suite (node)"
runs_suite "the run skipped the suite under one unexpanded name" "is skipped" "$MAIN" 'STUB_JOBS=5 success scope
6 skipped suite (${{ matrix.part }})'
runs_suite "a red suite job" "is failure" "$MAIN" "STUB_JOBS=5 success scope
6 success suite (node)
7 failure suite (shell 1/2)"
# kosmos#10135: a pull request run that split the node files (most on ubuntu, the listed ones on a Mac) is never main's
# verdict: main's own run is the full Mac run for that tree. Either split job name alone declines.
runs_suite "a split run (kosmos#10135): node files on ubuntu" "split the node files" "$MAIN" "STUB_JOBS=5 success scope
6 success suite (node linux 1/3)
7 success suite (node linux 2/3)
8 success suite (node linux 3/3)
9 success suite (node macOS)
10 success suite (shell 1/2)"
runs_suite "a split run seen only by its Mac job" "split the node files" "$MAIN" "STUB_JOBS=5 success scope
9 success suite (node macOS)
10 success suite (shell 1/2)
11 success suite (shell macOS)"
# kosmos#9889: a pull request run that left out the macOS shell job (only named plan, list or data files changed) is
# never main's verdict: main's own run is what runs that job on the merged tree. Every other job green is not enough.
runs_suite "a run without the macOS shell job (kosmos#9889)" "ran no 'suite (shell macOS)' job" "$MAIN" "STUB_JOBS=5 success scope
6 success suite (node 1/3)
7 success suite (node 2/3)
8 success suite (node 3/3)
9 success suite (shell 1/2)
10 success suite (shell 2/2)
11 success test"
runs_suite "a run whose macOS shell job has another name's shape" "ran no 'suite (shell macOS)' job" "$MAIN" "STUB_JOBS=5 success scope
6 success suite (node)
7 success suite (shell macOS 2)
8 success suite (shell 1/2)"
runs_suite "no suite jobs at all" "did not run the suite" "$MAIN" "STUB_JOBS=5 success scope
8 success test"
runs_suite "no scope job" "no scope job" "$MAIN" "STUB_JOBS=6 success suite (node)
7 success suite (shell 1/2)
8 success suite (shell macOS)"
runs_suite "the jobs cannot be read" "could not read run 77" "$MAIN" "STUB_FAIL=run view"
runs_suite "no repo named" "GH_REPO is not set" "$MAIN" "GH_REPO="
runs_suite "the age cap is not a number" "not a number" "$MAIN" "KOSMOS_REUSE_MAX_AGE_S=x"
: > "$T/rc"; out="$(cd "$R" && PATH="$T/bin:$PATH" GH_REPO=o/r bash "$SUBJECT" "" 2>"$T/err")"
[ -z "$out" ] && grep -q "no main sha" "$T/err" && pass "no sha given: the suite runs" || fail "no sha: got '$out'"

# The change names a commit: one only the branch had runs the suite; one main has, or a word that is no commit, does not.
named() { # <text put in a file on the branch> [file] -> sets N_HEAD and N_MAIN (the branch's head, and its rebase onto B2)
  g checkout -q -B nm pr; mkdir -p "$R/.claude/plans"; printf '%s\n' "$1" > "$R/${2:-names}"; g add -A; g commit -qm names; N_HEAD="$(git -C "$R" rev-parse HEAD)"
  g checkout -q -B nmain "$B2"; g cherry-pick "$HEADSHA" "$N_HEAD"; N_MAIN="$(git -C "$R" rev-parse HEAD)"
}
ndecide() { decide "$N_MAIN" "STUB_HEAD=$N_HEAD" "STUB_LOG=Merge $N_HEAD into $B2" "STUB_PULLS=$(HEADSHA="$N_HEAD"; pulls "$N_MAIN")" "STUB_RUNS=$(runs 60 1 "$N_HEAD")"; }
SAVED_HEAD="$HEADSHA"
named "replay ${HEADSHA}"; out="$(ndecide)"; [ -z "$out" ] && grep -q "only the pull request's branch had" "$T/err" && pass "the change names a commit of its own branch: the suite runs" || fail "own commit: got '$out' $(cat "$T/err")"
named "replay ${HEADSHA:0:9} short"; out="$(ndecide)"; [ -z "$out" ] && grep -q "only the pull request's branch had" "$T/err" && pass "a short id of its own branch's commit: the suite runs" || fail "short id: got '$out' $(cat "$T/err")"
named "replay $B1 and deadbeefdeadbeef"; out="$(ndecide)"; [ "$out" = 77 ] && pass "CONTROL: a commit main has, and a word that is no commit: reuse 77" || fail "main's commit: got '$out' $(cat "$T/err")"
named "FIXED commit $HEADSHA" .claude/plans/x-pre-challenge.md; out="$(ndecide)"; [ "$out" = 77 ] && pass "a proof file naming the branch's commit: reuse 77" || fail "proof file: got '$out' $(cat "$T/err")"
HEADSHA="$SAVED_HEAD"; g checkout -q main

# The head is not in the clone: it is fetched by sha; when that fails the suite runs.
git -C "$T/o.git" config uploadpack.allowFilter true
git clone -q --filter=blob:none --single-branch -b main "file://$T/o.git" "$T/w2" 2>/dev/null; git -C "$T/o.git" config uploadpack.allowAnySHA1InWant true
R="$T/w2"; GIT_NO_LAZY_FETCH=1 git -C "$R" cat-file -e "$HEADSHA" 2>/dev/null && fail "CONTROL: the clone should not hold the PR head" || pass "CONTROL: the clone does not hold the PR head"
out="$(decide "$MAIN")"; [ "$out" = 77 ] && pass "the PR head is fetched by its sha and reused" || fail "fetch by sha: got '$out' $(cat "$T/err")"
git clone -q --single-branch -b main "file://$T/o.git" "$T/w3" 2>/dev/null; R="$T/w3"; git -C "$R" remote set-url origin "$T/gone.git"
runs_suite "the PR head cannot be fetched" "could not get" "$MAIN"

# The workflow wiring, parsed, and the real decide body on a push.
WF="$HERE/../.github/workflows/test.yml"
if command -v ruby >/dev/null 2>&1; then
  if ruby -ryaml -e '
    y = YAML.load_file(ARGV[0]); s = y["jobs"].fetch("scope"); d = s["steps"].find { |x| x["id"] == "decide" }
    raise "scope may read pull requests" unless s["permissions"] == { "contents" => "read", "actions" => "read", "pull-requests" => "read" }
    raise "scope checks out on a push too" if s["steps"].find { |x| x["uses"].to_s.start_with?("actions/checkout@") }.key?("if")
    raise "the sha, the attempt and the switch arrive through env" unless d["env"]["RUN_ATTEMPT"] == "${{ github.run_attempt }}" && d["env"]["PUSH_SHA"] == "${{ github.sha }}" && d["env"]["MAIN_REUSE"] == "${{ vars.KOSMOS_CI_MAIN_REUSE }}"
    raise "a push here is main only" unless (y["on"] || y[true])["push"] == { "branches" => ["main"] }
    File.write(ARGV[1], d["run"])
  ' "$WF" "$T/decide-step.sh" 2>"$T/rb.err"; then
    pass "test.yml wiring (parsed)"
    mkdir -p "$T/p/tools"; printf '#!/bin/sh\n[ "$1" = abc ] && echo 91\n' > "$T/p/tools/ci-tree-reuse.sh"
    step() { : > "$T/gho"; (cd "$T/p" && EVENT_NAME="$1" MAIN_REUSE="$2" RUN_ATTEMPT="${3:-1}" PUSH_SHA=abc BASE_REF=none RUNNER_TEMP="$T" GITHUB_OUTPUT="$T/gho" bash -e "$T/decide-step.sh" >/dev/null 2>&1); sed -n 's/^reuse=//p' "$T/gho"; }
    [ "$(step push "")" = 91 ] && pass "decide step (real body): a push asks the decider" || fail "push must write reuse=91, got '$(step push "")'"
    [ -z "$(step push off)" ] && pass "decide step: KOSMOS_CI_MAIN_REUSE=off runs the suite" || fail "off must leave reuse empty"
    [ -z "$(step push "" 2)" ] && pass "decide step: a rerun (attempt 2) always runs the suite" || fail "a rerun must leave reuse empty"
    [ -z "$(step pull_request "")" ] && pass "decide step: a pull request never asks this decider" || fail "a pull request must not use it"
    printf '#!/bin/sh\necho "9; x"\n' > "$T/p/tools/ci-tree-reuse.sh"
    [ -z "$(step push "")" ] && pass "decide step: an answer that is not a number is dropped" || fail "a non-number must be dropped"
  else fail "test.yml wiring: $(head -2 "$T/rb.err")"; fi
else echo "skip test.yml wiring: no ruby to parse YAML"; fi

if [ "$fails" -eq 0 ]; then echo "test-ci-tree-reuse-9526: 0 failures"; exit 0; fi
echo "test-ci-tree-reuse-9526: $fails failure(s)"; exit 1
