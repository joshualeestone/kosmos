#!/bin/bash
# kosmos#10252: four releases in a row (0.8.47 to 0.8.50) were cut with KOSMOS_CUT_NO_WHATS_NEW=1 and reached
# production with no "Kosmos has been updated" window, and nobody was told: the opt-out was a switch in a cut
# wrapper, its one line sat at step 1b-ii of a seven-thousand-line log, and no one who approved a promote read it.
# Two things, sourced by tools/release.sh and tools/release-step8-rerun.sh:
#
#   kosmos_whats_new_optout_reason_missing
#       0 (missing) when the opt-out is set and KOSMOS_CUT_NO_WHATS_NEW_WHY has nothing but spaces in it.
#       The cut refuses on it before it marks itself.
#   kosmos_whats_new_optout_reason_line
#       Prints the reason on one line, for the cut's log, at step 1b-ii.
#   kosmos_whats_new_last_line <tree> <version> [what to say when no reason is in this run's environment]
#       Prints the line a person reads before a promote, from the highlights file IN THE TREE THAT SHIPS, with
#       the tree's own check. It does not read the opt-out switch: what ships decides.

kosmos_whats_new_optout_reason_missing() {
  [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" = "1" ] || return 1
  case "${KOSMOS_CUT_NO_WHATS_NEW_WHY:-}" in
    *[![:space:]]*) return 1 ;;
  esac
  return 0
}

# The reason, on one line, for the cut's log: printed where the opt-out is first announced (step 1b-ii), so a cut that
# dies later still has it on record and a rerun can point at that log.
kosmos_whats_new_optout_reason_line() {
  echo "KOSMOS_CUT_NO_WHATS_NEW=1, the reason given: $(printf '%s' "${KOSMOS_CUT_NO_WHATS_NEW_WHY:-}" | tr '\n\r\t' '   ')"
}

kosmos_whats_new_last_line() {
  local tree="$1" v="$2" unsaid="${3:-No reason was given at the cut.}" rc=0 why given=""
  node "$tree/tools/whats-new-check.js" "$v" "$tree/web/whats-new.json" --platform=mac >/dev/null 2>&1 || rc=$?
  why="$(printf '%s' "${KOSMOS_CUT_NO_WHATS_NEW_WHY:-}" | tr '\n\r\t' '   ')"
  case "$why" in *[![:space:]]*) why="Reason given at the cut: $why"; given=" This cut opted out of What's New. $why" ;; *) why="$unsaid" ;; esac
  case "$rc" in
    0) echo "What's New: $v shows the \"Kosmos has been updated\" window on the Mac." ;;
    3) echo "THIS RELEASE SHIPS WITH NO WHAT'S NEW WINDOW: nobody who updates to $v on the Mac is shown what changed. $why" ;;
    *) echo "WHETHER THIS RELEASE SHOWS A WHAT'S NEW WINDOW IS NOT KNOWN: the highlights check could not run on what shipped (exit $rc). Read web/whats-new.json at the cut's commit before any promote of $v.$given" ;;
  esac
}
