#!/usr/bin/env bash
# #2006: a cut runs the whole suite under the load the cut itself creates, so a
# load-sensitive concurrency test can red a release for a reason unrelated to
# the change. run-tests.sh already PRESCRIBES the discriminator beside every red
# ("A red that is green alone is contention, not the change; rerun the failing
# file alone before calling it a defect") -- this ENCODES it so the cut applies
# it automatically, instead of a person doing it by hand. Removing that human
# judgement call is the point: the reasoning "concurrency test, cut-load,
# probably flaky" is available before any rerun is done and is right often
# enough to become a habit, and the day a real regression lands it gets the same
# shrug.
#
# THE ASYMMETRY THAT MAKES THIS SAFE (#2006): contention manufactures false
# REDS, never false greens. A single GREEN when a file is re-run ALONE proves the
# test can pass, so the suite red was starvation, not the change. A red that
# PERSISTS in isolation is real. So the only thing this ever dismisses is a file
# that goes green alone; it aborts on anything that stays red, and on anything it
# cannot isolate (a green under load needs no defence, so it is never touched).
#
# Sourced by release.sh under `set -euo pipefail`, so every command here is
# written to be errexit-safe (no bare command whose non-zero exit should not
# abort). bash 3.2 compatible (macOS system bash): no mapfile/readarray.

# #5073: the locale pin run-tests.sh applies to the suite, so the isolation rerun below judges a red the same way the
# suite saw it. Without it, a cut with no locale (one launched through `tmux run-shell`) re-ran a tmux-reading file
# alone, saw it red again for the locale, and called the red real. Sourced from beside this file: the rerun's $repo
# can be a scratch tree with no tools/lib.
. "$(dirname "${BASH_SOURCE[0]}")/test-locale.sh"

# kosmos#9703: which NODE test files failed, read from the machine-readable report the cut's suite writes beside its
# log (`<log>.failures.json`, by test-support/failing-files-reporter.js from node's reporter EVENTS), not from node's
# spec reporter TEXT. This used to grep "test at <file>" and "ℹ fail N" out of the log; node's wording is not an
# interface, and a wording change would have made every red un-dismissable on a cut night (and it already missed a
# failing group: spec prints no "test at" line for one, so `fail N` exceeded the lines and every such red aborted).
#
# Prints `ok <fail count>` and then each failing file, relative to $repo, one per line. Prints one `bad <reason>` line
# instead when the report cannot prove the failure list complete and re-runnable: there is none (the suite was killed
# before node finished, or a stage before node failed), it is not JSON or not the reporter's shape, a failure names no
# file, or a failing file is not a .test.js under $repo (a test registered from a helper cannot be re-run alone).
# Always returns 0, so a caller under errexit reads the verdict from the text. Needs node, which the suite just ran.
kosmos_failures_report_read() {
  local log="$1" repo="$2" out
  # Beside this file, not in $repo: the rerun's $repo can be a scratch tree (see the locale pin above).
  # stdout only: a node warning on stderr (NODE_OPTIONS, a deprecation) must not become a line of the verdict.
  out="$(node "$(dirname "${BASH_SOURCE[0]}")/failures-report-read.js" "$log.failures.json" "$repo" 2>/dev/null)" || true
  case "$out" in
    "ok "*|"bad "*) printf '%s\n' "$out" ;;
    *) echo "bad the failures report could not be read (its reader printed no verdict)" ;;
  esac
  return 0
}

# kosmos#9708: the gates run-tests.sh runs after node whatever node's verdict (the #3011 LaunchAgent and #4273
# test-leak guards). Each folds a red into the exit only when node was green, so beside a node red a leak shows in no
# exit code, and re-running the node files alone would wave it through as contention. A leak is state left on the
# machine, not load, so no rerun can dismiss it. The suite records them beside its failures report
# (<log>.failures.json.gates): a first line "checked", then one "red <gate> <what>" line per red gate.
# Prints "clean", or "red <the gates>" (one line), or "unchecked <reason>" when the record is missing or cut short.
# Always returns 0, so a caller under errexit reads the verdict from the text.
kosmos_red_gates_read() {
  local f="$1.failures.json.gates" first="" n=0 line reds=""
  if [ ! -f "$f" ]; then echo "unchecked the suite recorded no result for its leak guards"; return 0; fi
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    if [ "$n" -eq 1 ]; then first="$line"; continue; fi
    case "$line" in
      red|"red "*) line="${line#red}"; line="${line# }"; reds="${reds:+$reds; }${line:-(a gate with no name)}" ;;
      "") ;;
      *) echo "unchecked the leak guards' record has a line it does not understand"; return 0 ;;
    esac
  done < "$f"
  if [ "$first" != "checked" ]; then echo "unchecked the leak guards' record is cut short"; return 0; fi
  if [ -n "$reds" ]; then echo "red $reds"; else echo "clean"; fi
  return 0
}

# #2006 (post-node extension): a red that is NOT an isolable node test file
# (the failures report names no file). The node file-by-file rerun below cannot help, so re-run the
# WHOLE `yarn test` gate alone and dismiss only on a green.
#
# Why the whole gate, not just the shell stage. run-tests.sh runs, in order: the
# coverage assertion (BEFORE node), then `node --test`, then -- only if node exited
# 0 -- test:shell through tools/shell-shard.js (its shell tests one after another, several of which
# are the most contention-sensitive tests in the suite because they walk process
# ancestry and count live `bash tools/browser-checks.sh` runs, so an unrelated
# agent's page layer reds them), then the browser-check gate. A fail-0 red is USUALLY
# the shell stage, but node reporting 0 failing tests is not node's EXIT status: node can
# exit non-zero with no failing test named (a top-level
# unhandled rejection, a lingering handle), in which case run-tests.sh stops AT node,
# the shell stage NEVER RAN, and re-running only the shell stage would pass on a
# quiet box and WRONGLY DISMISS a genuine node-stage red. So do not try to guess which
# stage failed from the tally -- re-run the exact gate the cut ran (`yarn test`),
# which reproduces a real red in ANY stage (node process-error, shell test, or the
# browser-check gate) and dismisses only when the whole gate goes green. The coverage
# mismatch fires before node, so node writes no failures report and the guard aborts
# on that (kosmos#9703), so it never reaches here.
#
# The SAME asymmetry the node path relies on holds: contention manufactures false
# REDS, never false greens, so a single GREEN re-run proves the red was starvation.
# Re-running through run-tests.sh is safe from inside the cut: its #1962 machine-claim
# consult is cookie-excluded, so the cut's OWN `yarn test` self-excludes and runs
# rather than refusing (run-tests.sh:54-62). Up to `max` attempts (default 1; its
# caller passes KOSMOS_SUITE_RERUN_MAX), pausing briefly between attempts, which only
# happens when the budget is above 1; dismiss ONLY on a green, abort on a persistent
# red. Returns 0 (contention, dismiss) or 1 (real red, abort).
#
# ISOLATION SCOPE, and how it differs from the file-by-file path: this re-runs the
# WHOLE suite with node's internal file-parallelism INTACT, so it isolates only
# EXTERNAL contention (an unrelated agent's page layer), NOT the cut's own cross-file
# self-contention. That is correct for the fail-0 case -- node's tally is 0, so the
# red is a post-node stage, not a self-contended node file; the file-by-file path
# (which DOES remove cross-file concurrency) owns the fail>0 case. Node self-
# contention on the rerun would red -> abort, the SAFE direction.
#
# COST, and #5907's split: each attempt here is a full `yarn test` (30 to 36 min by
# 10-12, not the ~2 min this was written for), run while the cut holds the box. So
# this path no longer shares the file-by-file `max`; it has its own budget,
# KOSMOS_SUITE_RERUN_MAX, default 1. The measurement and its limits are in
# .claude/plans/rerunbudget-5907.md. KOSMOS_SUITE_RERUN_MAX=3 restores the old budget.
#
# SEAMS (so the test proves both verdicts without running a real suite):
#   KOSMOS_SUITE_RERUN_CMD   the command run in $repo (default `yarn test`); tests only: release.sh refuses a cut with it set (#5932)
#   KOSMOS_SUITE_RERUN_SLEEP seconds to pause between attempts (default 5; 0 in tests)
#   KOSMOS_SUITE_RERUN_MAX   attempts for this path (default 1)
# Written errexit-safe (release.sh sources this under set -euo pipefail): the rerun
# runs in an `if ( ... )` subshell so its non-zero does not abort, and the
# inter-attempt pause is guarded by an `if` (a bare `&&` list could trip errexit).
kosmos_whole_suite_rerun_verdict() {
  local repo="$1" max="${2:-1}" attempt rc
  # #5907: a budget other than 1 to 5 runs once and says so, so a typo is never logged as "red across all N attempts"
  # with no suite run. Each attempt is a full suite held on the box, so more than 5 is treated as a mistake.
  case "$max" in
    [1-5]) ;;
    *) echo "isolation-rerun: whole-suite budget '$max' is not a whole number from 1 to 5; re-running the whole suite once."; max=1 ;;
  esac
  local cmd="${KOSMOS_SUITE_RERUN_CMD:-yarn test}"
  local sleep_s="${KOSMOS_SUITE_RERUN_SLEEP:-5}"
  echo "isolation-rerun: node named no failing test file, so the red is not an isolable node test file (a node process-error with no failing test, the shell stage, or the browser-check gate). Re-running the WHOLE 'yarn test' gate alone reproduces a real red in any of those stages; a tally of 0 is not proof node passed, so guessing the stage is unsafe."
  echo "isolation-rerun: re-running 'yarn test' ALONE (the cut's own claim cookie self-excludes it, run-tests.sh #1962), so an unrelated live page layer has room to clear (contention makes false reds, never false greens; a single green proves the gate passes)."
  attempt=1
  while [ "$attempt" -le "$max" ]; do
    if ( cd "$repo" && eval "$cmd" ) >/dev/null 2>&1; then rc=0; else rc=$?; fi
    if [ "$rc" -eq 0 ]; then
      echo "  whole suite: PASSED alone on attempt $attempt/$max -> contention, not a defect. Dismissed."
      echo "isolation-rerun: the fail-0 red was contention, not the change. The cut proceeds (#2006)."
      return 0
    fi
    echo "  whole suite: still red alone on attempt $attempt/$max (exit $rc)."
    attempt=$((attempt + 1))
    if [ "$attempt" -le "$max" ] && [ "$sleep_s" -gt 0 ]; then sleep "$sleep_s"; fi
  done
  echo "  whole suite: red in isolation across all $max attempts -> a real failure, not contention. The cut aborts."
  # #5907: the budget is 1 by default, so say where the override is, in the log a person reads (not when it is already 3+).
  if [ "$max" -lt 3 ]; then
    echo "  (whole-suite attempts: $max. If you believe this red was contention, re-cut with KOSMOS_SUITE_RERUN_MAX=3 set to allow up to 3.)"
  fi
  return 1
}

# Re-run each failing file ALONE (a single file => no cross-file concurrency =>
# no self-contention) up to `max` attempts. A pass on ANY attempt dismisses that
# file as contention. On this file-by-file path it returns 0 when EVERY failing
# file went green alone AND the suite's shell part, which node's red kept from
# running, is then green (kosmos#9713; the cut may proceed), and 1 otherwise:
# a file that stayed red across all attempts, a named file that is missing, or
# a red shell part.
#
# Two red shapes reach here: a NODE test-file failure (fail_count > 0), handled by
# the file-by-file rerun below; and a non-isolable-node-file red (fail_count == 0),
# handled by re-running the whole gate (#2006 post-node extension,
# kosmos_whole_suite_rerun_verdict). The `max` argument (default 3) is the
# file-by-file budget only; the whole-gate rerun reads KOSMOS_SUITE_RERUN_MAX
# (default 1) instead (#5907). A red with no failures report at all (a
# killed suite, a coverage mismatch that fired before the node suite) still aborts:
# it cannot be proven a dismissable stage. Narrates every rerun and the reason to
# stdout, so the cut's log shows it re-ran and why (the card's acceptance).
kosmos_isolation_rerun_verdict() {
  local log="$1" repo="$2" max="${3:-3}"
  local line files file attempt rc dismissed fail_count report first gates

  # COMPLETENESS, so an incomplete list cannot false-green. The whole safety of
  # dismissing rests on having found EVERY failure: a real regression missing from
  # the list while another failing file is dismissable would sail through as
  # "contention". kosmos#9703: the list comes from node's reporter events (one
  # test:fail per failure, each naming its file), via kosmos_failures_report_read:
  #  - no report, or one that cannot prove every failure is a re-runnable .test.js
  #    file => cannot prove completeness => abort;
  #  - no failing file named (no failing test, and no failing describe() suite,
  #    whose file the report names though node's count leaves suites out) => the
  #    red is NOT an isolable node test file. It is usually a post-node stage (the shell &&-chain, or the browser-
  #    check gate), but a count of 0 is NOT proof node passed -- node can exit
  #    non-zero with no failing test (a top-level unhandled rejection, a lingering
  #    handle), in which case the shell stage never ran. So do not guess the stage:
  #    hand it to kosmos_whole_suite_rerun_verdict, which re-runs the exact
  #    `yarn test` gate the cut ran and reproduces a real red in ANY stage (#2006
  #    post-node extension). A coverage mismatch fires BEFORE node, so node writes
  #    no report and it aborts above, never reaching here.
  # A node red proceeds to the file-by-file rerun only when fully accounted for; a
  # fail-0 red proceeds to the whole-suite rerun. When unsure this aborts exactly as
  # the cut would without the feature: it only ever makes the cut more lenient when
  # PROVEN safe.
  report="$(kosmos_failures_report_read "$log" "$repo")"
  case "$report" in
    "ok "*) ;;
    *)
      echo "isolation-rerun: ${report#bad }, so the failure list cannot be proven complete. Not dismissing; the cut aborts."
      return 1
      ;;
  esac
  # kosmos#9708: a red leak guard is never contention, and an unrecorded one cannot be proven clean.
  gates="$(kosmos_red_gates_read "$log")"
  case "$gates" in
    clean) ;;
    "red "*)
      echo "isolation-rerun: a leak guard was red in this suite (${gates#red }). A leak is state left on the machine, not load, so no rerun can dismiss it. Not dismissing; the cut aborts."
      return 1
      ;;
    *)
      echo "isolation-rerun: ${gates#unchecked }, so a leak cannot be ruled out. Not dismissing; the cut aborts."
      return 1
      ;;
  esac
  line="${report%%$'\n'*}"
  fail_count="${line#ok }"
  files=()
  first=1   # the first line is the count line: skip it by position, not by its "ok " prefix, which a file name could share
  while IFS= read -r line; do
    if [ "$first" -eq 1 ]; then first=0; continue; fi
    [ -n "$line" ] && files+=("$line")
  done <<< "$report"
  # No failing file named (the reader refuses a non-zero count with none): node failed no test and no suite.
  if [ "${#files[@]}" -eq 0 ]; then
    # #2006 post-node extension: the red is not an isolable node test file (a
    # coverage mismatch has no report and aborted above). A count of 0 is not proof
    # node passed, so re-run the whole `yarn test` gate the cut ran: a green
    # reproduces nothing, proving the red was contention in whatever stage.
    # #5907: its own budget, not the file-by-file "$max" (see COST above); the callee checks it.
    if kosmos_whole_suite_rerun_verdict "$repo" "${KOSMOS_SUITE_RERUN_MAX:-1}"; then return 0; else return 1; fi
  fi

  echo "isolation-rerun: the suite was red on ${#files[@]} node test file(s) ($fail_count failing test(s)): ${files[*]}"
  echo "isolation-rerun: re-running each ALONE (contention makes false reds, never false greens, so a single green alone means the suite red was starvation)."

  # The rerun is a bare `node --test <file>` (exactly run-tests.sh:190's "rerun
  # the failing file alone"), so it does NOT inherit run-tests.sh's per-run
  # TMPDIR or coverage-assertion harness. The suite's tests self-sandbox (every
  # store-using test sandboxes before requiring; see run-tests.sh), so this is
  # correct today; a test that depended on harness-provided setup could behave
  # differently alone, which would show as a red that stays red -> abort (safe).
  for file in "${files[@]}"; do
    if [ ! -f "$repo/$file" ]; then
      echo "  $file: NOT FOUND under $repo, so it cannot be re-run in isolation and cannot be dismissed. The cut aborts."
      return 1
    fi
    dismissed=0
    attempt=1
    while [ "$attempt" -le "$max" ]; do
      if ( cd "$repo" && kosmos_test_locale_pin && node --test -- "$file" ) >/dev/null 2>&1; then
        rc=0
      else
        rc=$?
      fi
      if [ "$rc" -eq 0 ]; then
        echo "  $file: PASSED alone on attempt $attempt/$max -> contention, not a defect. Dismissed."
        dismissed=1
        break
      fi
      echo "  $file: still red alone on attempt $attempt/$max (exit $rc)."
      attempt=$((attempt + 1))
    done
    if [ "$dismissed" -ne 1 ]; then
      echo "  $file: red in isolation across all $max attempts -> a real failure, not contention. The cut aborts."
      return 1
    fi
  done

  echo "isolation-rerun: every failing file passed when re-run alone, so the node red was contention, not the change."
  # kosmos#9713: run-tests.sh runs the shell part and the gates after it only when node exited 0, so in THIS cut
  # they never ran. Dismissing the node red alone would ship them untested; run them now and go on only on a green.
  if kosmos_shell_part_rerun_verdict "$repo" "${KOSMOS_SUITE_RERUN_MAX:-1}" "$log.shell-part.log"; then return 0; else return 1; fi
}

# kosmos#9713: the shell part of `yarn test` (test:shell, then the browser-check gates and the leak guards), run once
# after the file-by-file path has dismissed every failing node file. run-tests.sh skips all of it when node is red, so
# without this a cut whose node red was dismissed shipped with its shell tests never run. Only the shell part, not the
# whole gate: the whole gate re-runs node with its file parallelism intact, which is the self-contention the
# file-by-file path exists to take away, so it would abort cuts the node rerun just proved clean.
# This is the shell part's FIRST run in the cut, not a rerun of something seen red. kosmos#10331: a red here still
# gets ONE second run, the same single extra run a shell red gets when node was green (the whole-gate rerun). Without
# it a cut had a way through a node red under load and a way through a shell red under load, but not through both in
# one cut, and that pair cost a whole redo. A red on the second run aborts.
# A LEAK IS NEVER GIVEN A SECOND RUN. The suite's leak guards (#3011, #4273) judge state left on the machine, not
# load, and the node path above refuses to dismiss them (kosmos#9708). Each run here is given its own failures-report
# path, run-tests.sh writes its leak record beside it (<path>.gates, in a shell-only run too), and after a red run
# that record is read: a red guard, or a record that is missing or cut short, ends it there. "Clean" means both guards
# were armed in that run and found nothing: a shell-only run that could not arm one writes no record (review round
# 2), which reads here as "cannot be ruled out" and ends it.
# Attempts: always 2 at most. KOSMOS_SUITE_RERUN_MAX (1 to 5 is read) no longer changes that: 1 is raised to 2 and
# more than 2 is held to 2. A cut runs
# the shell part one command at a time (release.sh exports KOSMOS_SHELL_PARALLEL=1), so one attempt costs at most a cut
# suite's length: measured 2952 s (49 min) for one real attempt on this Mac on 12-02, longer than #5907's 30 to 36
# min for a whole suite, because the shell commands run one at a time. release.sh restarts the #5134 renewer before
# this rerun, which gives it about 2 h: hence the hold to 2 attempts below.
# NOT COVERED (kosmos#10331 review 5): that one 2 h set of renewals has to hold the node file reruns AND both shell
# attempts. 49 min was measured on a quiet night; under the load that causes the red, two attempts can pass 2 h, the
# renewals end, and the machine claim can lapse while the second attempt still runs. Nothing here sees that. The
# renewer is not restarted between attempts because this function runs where release.sh could not stop a renewer it
# started (a pid set in a subshell is lost); that needs its own change in release.sh.
# Leak guards and browser-check gates run too, but they judge only THIS run, not the node run that was dismissed
# (a leak from that run is caught by its leak record before any rerun, kosmos#9708).
# Output: every attempt is appended to $3 (the suite log's name plus .shell-part.log) as it runs, because this part
# never ran in the suite, so the suite log holds nothing about it; the abort names that file. Not bounded in time: like
# the suite's own shell stage, a hung shell test holds the cut (run-tests.sh's file watchdog is for node files only).
# SEAMS (tests only; release.sh refuses KOSMOS_SHELL_RERUN_CMD in a cut, #9713):
#   KOSMOS_SHELL_RERUN_CMD   the command run in $repo (default: run-tests.sh with KOSMOS_TEST_PART=shell)
#   KOSMOS_SUITE_RERUN_SLEEP seconds between attempts (default 5)
# Returns 0 (green, dismiss) or 1 (red, abort). Errexit-safe like the whole-gate function above.
# Environment: the run inherits KOSMOS_TEST_PART=shell and KOSMOS_TEST_PART_LOCAL=1 (run-tests.sh does not unset them),
# which neither a local whole run nor CI exports; every nested run-tests.sh in the shell tests pins its own part.
kosmos_shell_part_rerun_verdict() {
  local repo="$1" max="${2:-1}" out_log="${3:-}" made_log=0 attempt rc why need_proof=0 want="" before started gates rep asked
  case "$max" in
    [1-5]) ;;
    *) echo "isolation-rerun: shell-part budget '$max' is not a whole number from 1 to 5; it is read as 1 (a red with clean leak guards still gets its one second run)."; max=1 ;;
  esac
  # At most 2: one attempt took 49 min on 12-02, and the cut's renewals for this stretch last about 2 h (#5134).
  if [ "$max" -gt 2 ]; then echo "isolation-rerun: shell-part budget $max is more than 2, which would outlast the cut's claim renewals; running it at most 2 times."; max=2; fi
  # kosmos#10331: one second run by default (see the header): a budget of 1 is 2 here. What was asked for is kept:
  # a run that never started is tried again only when 2 or more was asked, as before (each such try can be a whole
  # queue wait, over an hour and a half).
  asked="$max"
  if [ "$max" -lt 2 ]; then max=2; fi
  echo "isolation-rerun: node was red, so the suite never ran its shell part (test:shell and the gates after it). Running that part now, alone; the cut goes on only if it is green (kosmos#9713)."
  # The log must be a real file: the proof below is read from it.
  if [ -z "$out_log" ]; then
    out_log="$(mktemp "${TMPDIR:-/tmp}/cut-shell-part.XXXXXXXXXX")" || out_log=""
    made_log=1
  fi
  if [ -z "$out_log" ] || ! : >> "$out_log" 2>/dev/null; then
    echo "  shell part: could not open a file for its output, so it was not run. The cut aborts."
    return 1
  fi
  local cmd="${KOSMOS_SHELL_RERUN_CMD:-KOSMOS_TEST_PART=shell KOSMOS_TEST_PART_LOCAL=1 KOSMOS_SHELL_PARALLEL=1 bash tools/run-tests.sh}"
  # The real command must show it RAN the WHOLE shell part, not only exit 0. It runs as one shard (the command pins
  # KOSMOS_SHELL_PARALLEL=1, as a cut does, rather than leaning on the cut's export), and tools/shell-shard.js prints "shell-shard 1/1: all N passed" only after all N of its
  # commands passed (it refuses an empty shard). N must equal the count its own `list 1 1` gives, so a line printed by
  # a nested run inside a shell test cannot stand in for it. Whenever the default command runs (an EMPTY seam
  # included), the proof is required; a non-empty seam prints none.
  if [ -z "${KOSMOS_SHELL_RERUN_CMD:-}" ]; then
    need_proof=1
    want="$( (cd "$repo" && node tools/shell-shard.js list 1 1) 2>/dev/null | grep -c . )" || want=""
    case "$want" in
      ''|0|*[!0-9]*)
        echo "  shell part: could not count its commands (tools/shell-shard.js list 1 1), so a pass could not be checked. The cut aborts."
        return 1 ;;
    esac
  fi
  local sleep_s="${KOSMOS_SUITE_RERUN_SLEEP:-5}"
  attempt=1
  while [ "$attempt" -le "$max" ]; do
    echo "=== shell part, attempt $attempt/$max ===" >> "$out_log"
    before="$(wc -c < "$out_log" | tr -d ' ')"
    # Written straight into the log, so it grows while the part runs and survives an interrupted cut.
    # kosmos#10331: this run's own leak record, read below before a second run is allowed.
    rep="$out_log.attempt$attempt.failures.json"
    rm -f "${rep:?}" "${rep:?}.gates"
    if ( cd "$repo" && export KOSMOS_TEST_FAILURES_REPORT="$rep" && eval "$cmd" ) >> "$out_log" 2>&1; then rc=0; else rc=$?; fi
    # Exit status first: a red leak guard or browser-check gate after a green shell-shard still makes this red.
    if [ "$rc" -eq 0 ] && [ "$need_proof" = 1 ] && ! grep -Eqx "shell-shard 1/1: all $want passed" < <(tail -c "+$((before + 1))" "$out_log"); then
      echo "  shell part: exited 0, but this attempt's output has no 'shell-shard 1/1: all $want passed' line, so the whole part cannot be shown to have run. Treated as red."
      rc=1
    fi
    if [ "$rc" -eq 0 ]; then
      echo "  shell part: green on attempt $attempt/$max."
      echo "isolation-rerun: the node red was contention and the shell part is green. The cut proceeds (#2006, #9713)."
      rm -f "${rep:?}" "${rep:?}.gates"
      if [ "$made_log" = 1 ]; then rm -f "${out_log:?}"; fi
      return 0
    fi
    why=""
    if [ "$rc" -eq 126 ] || [ "$rc" -eq 127 ]; then why=": a program could not be run, not a failing test"; fi
    # The real command's shell-shard prints "shell-shard 1/1: N of N test:shell commands" the moment it starts, so an
    # attempt without it never ran a shell test: run-tests.sh refused (its queue wait gave up behind someone else's
    # claim, say) or failed before the part. That is not a red verdict on the part, and saying so is the only record.
    started=1
    if [ "$need_proof" = 1 ] && ! grep -Eq '^shell-shard 1/1: ' < <(tail -c "+$((before + 1))" "$out_log"); then
      started=0
      echo "  shell part: did not start on attempt $attempt/$max (exit $rc$why): run-tests.sh stopped before any shell test, so no shell test ran. Read its log for why."
    else
      echo "  shell part: red on attempt $attempt/$max (exit $rc$why)."
    fi
    # kosmos#10331: a second run only when this run's leak guards were clean. A run that never reached a shell test
    # left no state to judge, so it may be tried again as before.
    if [ "$started" = 1 ] && [ "$attempt" -lt "$max" ]; then
      gates="$(kosmos_red_gates_read "$out_log.attempt$attempt")"
      case "$gates" in
        clean) echo "  shell part: its leak guards were clean, so this red may be the load of the cut. Running it once more; a red there aborts (kosmos#10331)." ;;
        "red "*)
          echo "  shell part: a leak guard was red in that run (${gates#red }). A leak is state left on the machine, not load, so it gets no second run, and the cut aborts. Its output: $out_log"
          rm -f "${rep:?}" "${rep:?}.gates"
          return 1 ;;
        *)
          echo "  shell part: ${gates#unchecked }, so a leak cannot be ruled out: it gets no second run, and the cut aborts. Its output: $out_log"
          rm -f "${rep:?}" "${rep:?}.gates"
          return 1 ;;
      esac
    fi
    rm -f "${rep:?}" "${rep:?}.gates"
    # Only for a FIRST run that did not start: after a second run that did not start, a shell test has run in this cut
    # (the first, red) and asking for 2 would change nothing, so the closing lines below say it (review round 6).
    if [ "$started" = 0 ] && [ "$asked" -lt 2 ] && [ "$attempt" -lt "$max" ]; then
      echo "  shell part: it did not start, so no shell test ran in this cut. It is unverified, and the cut aborts. Its output: $out_log"
      echo "  (A run that does not start is tried again only with KOSMOS_SUITE_RERUN_MAX=2 set before the cut.)"
      return 1
    fi
    attempt=$((attempt + 1))
    if [ "$attempt" -le "$max" ] && [ "$sleep_s" -gt 0 ]; then sleep "$sleep_s"; fi
  done
  echo "  shell part: no green in $max attempt(s) (red, or did not start, as each line above says). It never ran in the suite either, so it is unverified, and the cut aborts. Its output: $out_log"
  echo "  (If you believe this red was contention, re-cut: the next cut's suite runs the shell part again.)"
  return 1
}

# kosmos#9713: which route decided a verdict, for release.sh's cut-suite-runs audit line (the shell part's own log is
# removed on a green, so this is the lasting record of whether it ran). Reads the fixed opening line each rerun function
# prints (after at most a budget correction, before any run), matched anywhere in the output. $1 = the verdict's output,
# $2 = its exit status. Prints one of: files_then_shell, files_then_shell_second_run (red with clean leak guards,
# then green on the second run kosmos#10331 allows; a first try that never started is not this), shell_part_red (a shell test ran and something was red),
# shell_part_not_started (no attempt reached a shell test: refused, or it could not count or log), whole_gate,
# node_files (stopped at the node files or the report, before any shell-part or whole-gate run).
kosmos_isolation_rerun_route() {
  local out="$1" rc="$2"
  case "$out" in
    *"isolation-rerun: node was red, so the suite never ran its shell part"*)
      if [ "$rc" -eq 0 ]; then
        case "$out" in
          *"  shell part: its leak guards were clean"*"  shell part: green on attempt 2/"*) echo files_then_shell_second_run ;;
          *) echo files_then_shell ;;
        esac
      else
        case "$out" in
          *"  shell part: red on attempt"*) echo shell_part_red ;;
          *) echo shell_part_not_started ;;
        esac
      fi ;;
    *"isolation-rerun: node named no failing test file"*) echo whole_gate ;;
    *) echo node_files ;;
  esac
}
