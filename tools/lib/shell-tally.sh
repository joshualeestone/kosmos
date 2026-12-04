#!/usr/bin/env bash
# kosmos#9878: the shell part's own count, for a cut's log, beside the node tally.
#
# Why: step 3 runs `yarn test` (the node part, then test:shell) into a temp file and printed only node's tally
# (`ℹ tests`, `ℹ pass`, `ℹ fail`). Before the 0.8.45 prod GO the release manager asked whether the cut's suite
# includes the shell suite; it does, but the only way to answer was to read the source, and the temp file is gone
# after the cut.
#
# What it reads: tools/shell-shard.js prints "shell-shard <i>/<n>: all <M> passed" only after every one of that
# shard's M commands passed, and "shell-shard <i>/<n>: FAILED (<why>): <command> ..." when one did not. A cut runs
# test:shell as one shard (release.sh exports KOSMOS_SHELL_PARALLEL=1 and refuses any other value), so a cut's log
# holds one "1/1" line. A plain local `yarn test` runs it as several shards at once (tools/lib/shell-parallel.sh prints
# each shard's log into the output), so several pass lines are summed; nothing calls this on that output today, and
# only test-shell-tally-9878.sh's fixtures exercise it. The total they
# must reach is asked of shell-shard.js itself (`list 1 1`, the same count tools/lib/cut-rerun-guard.sh holds a
# whole-part rerun to), so a missing shard reads as short, never as all. Lines are matched whole (grep -x), so a test
# that quotes one inside a longer line is not counted.
#
# Usage, sourced (release.sh) or run:
#   . tools/lib/shell-tally.sh; kosmos_shell_tally <suite output> <repo>
#   bash tools/lib/shell-tally.sh <suite output> <repo>
# Prints one line, starting "shell part: ". Exit 0 when every due command is shown passing, 1 otherwise (red, short,
# not run, or the count could not be read). It reports; it never decides: step 3's own exit and isolation rerun do.
kosmos_shell_tally() {
  local log="${1:-}" repo="${2:-}" want="" passes="" seen=0 sum=0 shards="" idx="" failed="" fails="" line m d i bad_index=0
  if [ -z "$log" ] || [ ! -r "$log" ]; then
    echo "shell part: cannot be read: no readable suite output was given"
    return 1
  fi
  if [ -n "$repo" ] && [ -f "$repo/tools/shell-shard.js" ]; then
    want="$(cd "$repo" && node tools/shell-shard.js list 1 1 2>/dev/null | grep -c .)" || want=""
    case "$want" in ''|0|*[!0-9]*) want="" ;; esac
  fi
  fails="$(grep -Ex 'shell-shard [0-9]+/[0-9]+: FAILED \(.*\): .*' "$log")" || fails=""
  passes="$(grep -Ex 'shell-shard [0-9]+/[0-9]+: all [0-9]+ passed' "$log")" || passes=""
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    m="${line##*: all }"; m="${m% passed}"
    d="${line#shell-shard }"; d="${d%%:*}"; i="$d"; d="${d#*/}"
    # 10#: a count written with a leading zero is still base ten (bash reads 08 as bad octal and stops the caller).
    seen=$((seen + 1)); sum=$((sum + 10#$m))
    # A shard number outside 1..n is no shard of that run.
    [ "$((10#${i%%/*}))" -ge 1 ] && [ "$((10#${i%%/*}))" -le "$((10#$d))" ] || bad_index=1
    # idx holds each line's whole "i/n", to tell a repeated line from a different shard.
    case " $idx " in *" $i "*) ;; *) idx="${idx:+$idx }$i" ;; esac
    case " $shards " in *" $d "*) ;; *) shards="${shards:+$shards }$d" ;; esac
  done <<< "$passes"
  # A shard stops at its first failing command, so it prints a FAILED line or its pass line, never both. A FAILED line
  # whose shard also printed its pass line is therefore not this run's (a nested run's output, say), and is not its red.
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    i="${line#shell-shard }"; i="${i%%:*}"
    case " $idx " in *" $i "*) ;; *) failed="$line"; break ;; esac
  done <<< "$fails"
  if [ -n "$failed" ]; then
    # Not the word "FAILED": step 3's isolation rerun can still dismiss this red, and a scan of a cut log for FAILED
    # must not count it (release.sh says the same of node files).
    i="${failed#shell-shard }"; i="${i%%:*}"
    echo "shell part: red in this run: shard $i ${failed#*: FAILED }"
    return 1
  fi
  if [ "$seen" -eq 0 ]; then
    # A shard prints "shell-shard i/n: M of T test:shell commands" the moment it starts (the
    # guard in tools/lib/cut-rerun-guard.sh asks the same question of any "shell-shard 1/1: " line), so its absence and its presence are different answers.
    if grep -Eqx 'shell-shard [0-9]+/[0-9]+: [0-9]+ of [0-9]+ test:shell commands' "$log"; then
      echo "shell part: started, but no shard printed its pass line, so it did not finish${want:+ ($want test:shell commands were due)}"
    else
      echo "shell part: did not start: no shard line in the suite output${want:+ ($want test:shell commands were due)}"
    fi
    return 1
  fi
  if [ -z "$want" ]; then
    echo "shell part: $sum test:shell commands shown passing in $seen pass line(s); how many were due could not be read (tools/shell-shard.js list 1 1)"
    return 1
  fi
  # "$shards" = "$seen": exactly one denominator, equal to the number of pass lines. One run's shards share one
  # denominator, and each prints one pass line: n different shards of n, adding up to the
  # total. A repeated line (the same shard twice) is not a different shard.
  if [ "$bad_index" -eq 0 ] && [ "$shards" = "$seen" ] && [ "$(printf '%s\n' "$idx" | tr ' ' '\n' | grep -c .)" -eq "$seen" ] && [ "$sum" -eq "$want" ]; then
    echo "shell part: all $sum of $want test:shell commands passed ($seen shard$([ "$seen" -eq 1 ] || echo s))"
    return 0
  fi
  echo "shell part: $sum of $want test:shell commands shown passing ($seen pass line(s), shards of $shards): not the whole part"
  return 1
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  kosmos_shell_tally "$@"
fi
