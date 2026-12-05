#!/bin/bash
# check-block-delivery.js, arm by arm, against a fixture fleet.
#
# 🛑 THE ARM THAT MATTERS is the one separating UNDELIVERED from CORRECTLY
# ABSENT. Counting absences alone reported FIVE undelivered blocks on this
# machine when the true number was two, and that wrong count would have argued
# for rewriting seventeen agents' boot instructions (#1071).
#
# The fleet is driven through KOSMOS_WORKERS_DIR. The content side is read from
# the real engine modules and is NOT stubbed, so these arms use `colleagues`,
# which produces an unconditional body -- its absence can only ever mean
# undelivered, which is exactly what makes it a usable probe.
set -u
cd "$(dirname "$0")/.." || exit 1
FAILS=0
ok()  { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; FAILS=$((FAILS+1)); }

T="$(mktemp -d "${TMPDIR:-/tmp}/test-block-delivery.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
# #2259/#2648: the content side (you/policy/doctrine) is read from REAL engine state via
# engine/store.js's data root (AGENT_WORKFORCE_HOME || os.homedir()), NOT a stub, and the arms
# below assume that state is EMPTY (no you record, no policies). That held on a dev
# laptop but NOT on a live cut box (mortals), whose provisioned roster saves a real you.json --
# so the STALE arm read the fixture `you` block as "delivered to all entitled" instead of STALE,
# and every mortals release cut aborted at step 3. Sandbox the data root too (an empty $T/home has
# no .../Kosmos/you.json), so the content side is absent BY CONSTRUCTION on any box. The CONTROL
# arm at the end writes a real you record into a separate home and proves the STALE detection still
# discriminates -- a fix that greened against real you-state would let a genuinely-stale block ship.
# AGENT_WORKFORCE_DATA (the multi-Kosmos data-root switch) WINS OVER AGENT_WORKFORCE_HOME in
# engine/store.js's dataRootFor (it is the first branch), so a cut/dev shell that carries it (a
# world switch, direnv, an exported world) would make the HOME redirect inert and read the real
# you.json again -- the exact recurrence this fix exists to prevent. Unset it so the HOME branch is
# reached. (tools/test-data-root-1511.sh strips AGENT_WORKFORCE_DATA the same way; that harness
# sandboxes a different, shell-side data root, so only the unset idiom is shared, not the machinery.)
unset AGENT_WORKFORCE_DATA
export AGENT_WORKFORCE_HOME="$T/home"; mkdir -p "$AGENT_WORKFORCE_HOME"
run() { KOSMOS_WORKERS_DIR="$1" node tools/check-block-delivery.js 2>&1; }

# --- a fleet that has the colleagues block -----------------------------------
mkdir -p "$T/full/a" "$T/full/b"
for d in a b; do printf '# agent\n<!-- kosmos:colleagues:start -->\nx\n<!-- kosmos:colleagues:end -->\n' > "$T/full/$d/CLAUDE.md"; done
out="$(run "$T/full")"
case "$out" in
  *"colleagues"*"delivered to all entitled"*) ok "a block present on every agent reads as delivered" ;;
  *) bad "delivered case misread: $(printf '%s' "$out" | grep colleagues)" ;;
esac

# --- the same fleet WITHOUT it -----------------------------------------------
mkdir -p "$T/none/a" "$T/none/b"
for d in a b; do printf '# agent\nnothing here\n' > "$T/none/$d/CLAUDE.md"; done
out="$(run "$T/none")"
case "$out" in
  *"colleagues"*"UNDELIVERED to 2"*) ok "an unconditional block absent everywhere reads as UNDELIVERED, with a count" ;;
  *) bad "undelivered case misread: $(printf '%s' "$out" | grep colleagues)" ;;
esac

# --- partial -----------------------------------------------------------------
mkdir -p "$T/part/a" "$T/part/b"
printf '# agent\n<!-- kosmos:colleagues:start -->\nx\n<!-- kosmos:colleagues:end -->\n' > "$T/part/a/CLAUDE.md"
printf '# agent\nnothing\n' > "$T/part/b/CLAUDE.md"
out="$(run "$T/part")"
case "$out" in
  *"colleagues"*"UNDELIVERED to 1"*) ok "a partial rollout names how many are missing, not just that some are" ;;
  *) bad "partial case misread: $(printf '%s' "$out" | grep colleagues)" ;;
esac

# 🔑 CODEX AGENTS BOOT AGENTS.md, NOT CLAUDE.md (#2245/#2259). A CLAUDE.md-only
# reader silently OMITS them -- the exact population #2245 added -- and reports a
# false clean. This arm is the regression guard: a claude agent that HAS the block
# and a codex agent (AGENTS.md, no CLAUDE.md) that LACKS it. The fix must see BOTH,
# so colleagues reads UNDELIVERED to 1. The OLD code saw only the claude agent and
# read "delivered to all entitled" -- vacuously green while blind to the codex agent.
mkdir -p "$T/codex/claudey" "$T/codex/codexy"
printf '# agent\n<!-- kosmos:colleagues:start -->\nx\n<!-- kosmos:colleagues:end -->\n' > "$T/codex/claudey/CLAUDE.md"
printf '# agent\nnothing here\n' > "$T/codex/codexy/AGENTS.md"
out="$(run "$T/codex")"
case "$out" in
  *"(2 agents)"*) ok "a codex agent (AGENTS.md, no CLAUDE.md) is SEEN, not silently omitted" ;;
  *) bad "the codex agent was omitted; fleet count is not 2: $(printf '%s' "$out" | grep '^fleet:')" ;;
esac
# Per-row, not a whole-output glob (the convention this file fixed for `projects`).
row="$(printf '%s' "$out" | grep -E '^  colleagues ')"
case "$row" in
  *"UNDELIVERED to 1"*) ok "a block missing from a codex agent's AGENTS.md is caught, not false-cleaned" ;;
  *) bad "codex undelivered misread (old CLAUDE.md-only code would say delivered-to-all): $row" ;;
esac

# --- a codex agent that HAS the block reads as delivered (AGENTS.md is READ) --
mkdir -p "$T/codexfull/codexy"
printf '# agent\n<!-- kosmos:colleagues:start -->\nx\n<!-- kosmos:colleagues:end -->\n' > "$T/codexfull/codexy/AGENTS.md"
row="$(run "$T/codexfull" | grep -E '^  colleagues ')"
case "$row" in
  *"delivered to all entitled"*) ok "a block present in a codex agent's AGENTS.md reads as delivered (the file is actually read)" ;;
  *) bad "codex AGENTS.md content not read: $row" ;;
esac

# 🔑 THE DISTINCTION THIS TOOL EXISTS FOR. `you` has no record on this machine,
# so its absence must NOT be reported as undelivered. If this arm ever fails,
# the tool has started counting absences again.
out="$(run "$T/none")"
case "$out" in
  *"you"*"correctly absent"*) ok "a block with NOTHING TO DELIVER is not reported as undelivered" ;;
  *) bad "the two-causes distinction is gone -- an empty block read as a failure: $(printf '%s' "$out" | grep ' you ')" ;;
esac

# 🔑 ENTITLEMENT, WHICH IS A THIRD CAUSE OF A ZERO AND THE ONE I MISSED FIRST.
# `projects` is a MEMBERSHIP block. These fixture agents are in no project, so
# their absence is CORRECT, not undelivered. Counting my way to "three
# undelivered" on this machine came from treating fifteen correct absences as
# failures.
# ⚠️ ADDED AFTER A CONTROL FOUND ITS ABSENCE: deleting the entitlement logic
# left this file fully green, so the suite claimed to cover a distinction it
# never tested. Same defect as asserting the fix instead of the property.
# ⚠️ SCOPED TO THE ONE LINE. The first version of this arm globbed the WHOLE
# output for "projects" and "UNDELIVERED" and matched them on DIFFERENT LINES
# -- a false failure on a correct tool. A multi-line glob is not a row test.
row="$(run "$T/none" | grep -E '^  projects ')"
case "$row" in
  *UNDELIVERED*) bad "a MEMBERSHIP block absent from non-members reads as undelivered; entitlement is not being applied ($row)" ;;
  "") bad "no projects row in the output at all; the table shape changed" ;;
  *) ok "a membership block is not 'undelivered' to agents who are not members" ;;
esac

# --- STALE: present where it is not entitled ---------------------------------
mkdir -p "$T/stale/a"
printf '# agent\n<!-- kosmos:you:start -->\nx\n<!-- kosmos:you:end -->\n' > "$T/stale/a/CLAUDE.md"
out="$(run "$T/stale")"
case "$out" in
  *"you"*"STALE on a"*) ok "a block present with nothing to deliver is named STALE, and by agent" ;;
  *) bad "stale case misread: $(printf '%s' "$out" | grep ' you ')" ;;
esac

# --- CONTROL: the sandbox must not blanket-green the STALE arm (#2259/#2648) --------------
# Splinter's requirement: prove the STALE detection still DISCRIMINATES under the sandbox. With a
# REAL you record present, the SAME fixture `you` block must read DELIVERED, not STALE -- so the
# harness still tells a deliverable block from a stale one, and a genuinely-stale block cannot ship
# just because we sandboxed the content state. The setup guard fails LOUDLY if the record could not
# be saved, so a broken control can never masquerade as a passing (or vacuous) detection.
CTRL_HOME="$T/ctrl-home"; mkdir -p "$CTRL_HOME"
# Short-circuit on a setup failure: if the record cannot be saved the control is unusable, so
# emit ONE clear FAIL and skip the verdict check (which would otherwise ALSO fail -- STALE, since
# nothing was saved -- turning one root cause into two confusing FAIL lines).
if ! AGENT_WORKFORCE_HOME="$CTRL_HOME" node -e "require('./engine/you.js').save({name:'You',does:'a thing',know:'a fact'})"; then
  bad "CONTROL SETUP: could not save a you record into the sandbox (control unusable)"
else
  out_ctrl="$(AGENT_WORKFORCE_HOME="$CTRL_HOME" KOSMOS_WORKERS_DIR="$T/stale" node tools/check-block-delivery.js 2>&1)"
  # Extract the `you` row alone before matching (this file's row-test convention -- the projects
  # and codex arms grep '^  <block> ' first), so a stray STALE/delivered token from another row
  # could never flip the verdict if the fixture grows.
  you_ctrl="$(printf '%s' "$out_ctrl" | grep -E '^  you ')"
  case "$you_ctrl" in
    "") bad "CONTROL: no 'you' row in the output at all; the table shape changed" ;;
    *"STALE"*) bad "CONTROL: a you-block with a REAL you record present was still read STALE -- the STALE detection is vacuous under the sandbox" ;;
    *"delivered to all entitled"*) ok "CONTROL: with a real you record present the same block reads DELIVERED, not STALE -- the STALE detection discriminates" ;;
    *) bad "CONTROL: unexpected verdict for a present you record: $you_ctrl" ;;
  esac
fi

# 🔑 THE BLOCK LIST IS THE REGISTRY'S (#1071). The tool once hardcoded seven names and
# was blind to dmfiles and swarm, which projects.ALL_MARKERS() already carried. Every
# registry block must have a row, so a block added later can never be invisible here.
out="$(run "$T/none")"
# ⚠️ COUNT, NOT A NAME LOOP. A loop over names parsed with the tool's own pattern
# inherits its blind spot (a marker the pattern cannot parse drops from both), and
# an enumeration that printed nothing would leave nothing missing and pass.
want="$(node -e "process.stdout.write(String(require('./engine/projects').ALL_MARKERS().length / 2))")"
rows="$(printf '%s\n' "$out" | grep -cE '^  [a-z0-9-]+ +[0-9?]+/[0-9]+ ')"
if [ -z "$want" ] || [ "$want" = "0" ]; then
  bad "could not count the registry (ALL_MARKERS gave nothing), so this arm proves nothing"
elif [ "$rows" = "$want" ]; then
  ok "one row per registry block ($rows of $want, dmfiles and swarm included)"
else
  bad "the table has $rows block rows but projects.ALL_MARKERS() holds $want blocks"
fi

# #7410: CARRIED-NOTES IS SWITCH-ONLY. Entitled exactly where the folder holds carried notes
# (memory/claude-notes/ with a plain .md); the block with no notes there is STALE, and an agent
# that never switched is right to lack it. The row must also READ as a row: its 13-letter name
# once ran into the count column and dropped out of the table.
mkdir -p "$T/cn/with/memory/claude-notes" "$T/cn/without" "$T/cn/never"
CN='<!-- kosmos:carried-notes:start -->\nx\n<!-- kosmos:carried-notes:end -->\n'
printf "# agent\n$CN" > "$T/cn/with/CLAUDE.md"
printf 'a note\n' > "$T/cn/with/memory/claude-notes/MEMORY.md"
printf "# agent\n$CN" > "$T/cn/without/CLAUDE.md"
printf '# agent\n' > "$T/cn/never/CLAUDE.md"
cn_row="$(run "$T/cn" | grep -E '^  carried-notes +[0-9?]+/[0-9]+ ')"
case "$cn_row" in
  "") bad "no carried-notes row in the output (or it does not read as a row: name run into the count)" ;;
  *UNDELIVERED*) bad "an agent that never switched read as undelivered for carried-notes ($cn_row)" ;;
  *"STALE on without"*) ok "carried-notes: STALE only where the pointer has no notes behind it, delivered where it has ($cn_row)" ;;
  *) bad "carried-notes verdict misread: $cn_row" ;;
esac

# 🔑 SWARM IS A ROLE, NOT UNIVERSAL: only an agent made as a swarm is entitled. Three
# agents: a lead without the block (UNDELIVERED), a non-swarm agent with a saved
# profile that carries it (STALE), and the same block on an agent whose profile could
# not be read (CANNOT TELL, never a STALE built on a read that did not happen).
SW_HOME="$T/swarm-home"; mkdir -p "$SW_HOME"
if ! AGENT_WORKFORCE_HOME="$SW_HOME" node -e "const s=require('./engine/store'); s.writeProfile('lead',{kind:'swarm',swarm:{maxHelpers:2}}); s.writeProfile('plain',{role:'x'})"; then
  bad "SWARM SETUP: could not write fixture profiles (arm unusable)"
else
  mkdir -p "$T/swarm/lead" "$T/swarm/plain"
  printf '# agent\n' > "$T/swarm/lead/CLAUDE.md"
  printf '# agent\n<!-- kosmos:swarm:start -->\nx\n<!-- kosmos:swarm:end -->\n' > "$T/swarm/plain/CLAUDE.md"
  row="$(AGENT_WORKFORCE_HOME="$SW_HOME" KOSMOS_WORKERS_DIR="$T/swarm" node tools/check-block-delivery.js 2>&1 | grep -E '^  swarm ')"
  case "$row" in
    *"UNDELIVERED to 1"*"STALE on plain"*) ok "a swarm lead without the block is UNDELIVERED; a non-swarm agent carrying it is STALE" ;;
    *) bad "swarm entitlement misread: $row" ;;
  esac
  # A lead whose profile FILE exists but cannot be read: not "no lead here". A second,
  # readable lead without the block is still reported: one bad profile names that agent
  # and does not blank the row.
  mkdir -p "$T/swarm3/lead" "$T/swarm3/lead2"; printf '# agent\n' > "$T/swarm3/lead/CLAUDE.md"; printf '# agent\n' > "$T/swarm3/lead2/CLAUDE.md"
  AGENT_WORKFORCE_HOME="$SW_HOME" node -e "require('./engine/store').writeProfile('lead2',{kind:'swarm',swarm:{maxHelpers:2}})" \
    || bad "SWARM SETUP: could not write the second lead's profile (the next verdict is unusable)"
  PF="$(AGENT_WORKFORCE_HOME="$SW_HOME" node -e "const s=require('./engine/store'),p=require('path');process.stdout.write(p.join(s.PROFILES,s.profileFileName('lead')))")"
  cp "$PF" "$T/lead.json.bak" && printf '{ not json' > "$PF"
  row="$(AGENT_WORKFORCE_HOME="$SW_HOME" KOSMOS_WORKERS_DIR="$T/swarm3" node tools/check-block-delivery.js 2>&1 | grep -E '^  swarm ')"
  cp "$T/lead.json.bak" "$PF"
  case "$row" in
    *"CANNOT TELL on lead"*"UNDELIVERED to 1"*) ok "a lead whose profile cannot be read is named CANNOT TELL, and the readable lead is still counted" ;;
    *) bad "unreadable lead profile misread: $row" ;;
  esac
  mkdir -p "$T/swarm2/ghost"
  printf '# agent\n<!-- kosmos:swarm:start -->\nx\n<!-- kosmos:swarm:end -->\n' > "$T/swarm2/ghost/CLAUDE.md"
  row="$(AGENT_WORKFORCE_HOME="$SW_HOME" KOSMOS_WORKERS_DIR="$T/swarm2" node tools/check-block-delivery.js 2>&1 | grep -E '^  swarm ')"
  case "$row" in
    *"CANNOT TELL"*) ok "a swarm block on an agent with no profile at all is CANNOT TELL, not STALE" ;;
    *) bad "unreadable-profile swarm case misread: $row" ;;
  esac
fi

# 🔑 DOCTRINE IS MEASURED, NOT ASSUMED EMPTY (#1071). The tool called doctrine.read(),
# which does not exist, so every agent's working rules read "nothing to deliver" and
# three agents carrying them were named STALE. Behind is its own verdict (consented
# refresh, #539), never STALE and never counted undelivered.
row="$(run "$T/none" | grep -E '^  doctrine ')"
case "$row" in
  *"behind on 2"*"awaiting"*) ok "agents missing the working rules read as behind and awaiting consent" ;;
  *) bad "doctrine behind case misread: $row" ;;
esac
mkdir -p "$T/doct/a"
node -e "process.stdout.write(require('./engine/doctrine').planFor('# agent\n').fileNext)" > "$T/doct/a/CLAUDE.md"
row="$(run "$T/doct" | grep -E '^  doctrine ')"
case "$row" in
  *"current on all"*) ok "an agent carrying the whole composed working rules reads current" ;;
  *) bad "doctrine current case misread (fixture is doctrine.planFor's own composition): $row" ;;
esac
case "$row" in
  *STALE*) bad "doctrine read STALE again: the missing-read() defect is back ($row)" ;;
  *) ok "working rules present on an agent are never called STALE" ;;
esac

# 🔑 AN UNREADABLE you RECORD IS CANNOT TELL, never "something to deliver" (#1071).
BAD_HOME="$T/bad-home"; mkdir -p "$BAD_HOME"
YOUFILE="$(AGENT_WORKFORCE_HOME="$BAD_HOME" node -e "process.stdout.write(require('./engine/you').FILE)")"
if [ -z "$YOUFILE" ] || ! { mkdir -p "$(dirname "$YOUFILE")" && printf '{ not json' > "$YOUFILE"; }; then
  bad "UNREADABLE-YOU SETUP: could not place a corrupt you record (arm unusable)"
else
  row="$(AGENT_WORKFORCE_HOME="$BAD_HOME" KOSMOS_WORKERS_DIR="$T/stale" node tools/check-block-delivery.js 2>&1 | grep -E '^  you ')"
  case "$row" in
    *"CANNOT TELL"*) ok "an unreadable you record reads CANNOT TELL, not STALE or delivered" ;;
    *) bad "unreadable you record misread: $row" ;;
  esac
fi

# 🔑 TWO WORKING-RULES BLOCKS IN ONE FILE: planFor refuses, and the row says CANNOT TELL
# and names the agent, rather than calling it behind or current.
mkdir -p "$T/doct2/dup" "$T/doct2/plain"
printf '# agent\n' > "$T/doct2/plain/CLAUDE.md"
printf '# agent\n<!-- kosmos:doctrine:start -->\nx\n<!-- kosmos:doctrine:end -->\n\n<!-- kosmos:doctrine:start -->\ny\n<!-- kosmos:doctrine:end -->\n' > "$T/doct2/dup/CLAUDE.md"
row="$(run "$T/doct2" | grep -E '^  doctrine ')"
case "$row" in
  *"CANNOT TELL on dup"*"behind on"*) ok "an ambiguous working-rules file is named CANNOT TELL, and the others behind are still counted" ;;
  *) bad "ambiguous doctrine misread: $row" ;;
esac

# --- #9975: the community block ----------------------------------------------
# It once had no case here and read CANNOT TELL on every machine. What the board-start refresh writes depends on the
# switch (community.json) and the org policy (org-policy-applied.json), both under the data root, so each mode gets its
# own sandbox home. The default sandbox home has neither file: the switch reads ON (no file is on), and with no policy
# file the community is allowed.
# cfile <file> rules|stopped|family|none: an agent file whose community section holds the real rules (blockBody), the
# real stopped lines in the policy's form or the family's (stoppedBody), or no section. The two are told apart by content, so a placeholder body would not do.
cfile() {
  node -e '
    const fs = require("fs"); const p = require("./engine/projects"); const cb = require("./engine/communityblock");
    const [file, kind] = process.argv.slice(1);
    const rules = cb.blockBody();
    const body = kind === "rules" ? rules : kind === "stopped" ? cb.stoppedBody(false)
      : kind === "old" ? rules.slice(0, rules.indexOf(cb.SAFETY) + cb.SAFETY.length) + "\nAn older rule since rewritten.\n"
      : kind === "family" ? cb.stoppedBody(true) : null;
    fs.writeFileSync(file, body === null ? "# agent\n" : p.spliceBlock("# agent\n", body, cb.START, cb.END));
  ' "$1" "$2"
}
root_of() { AGENT_WORKFORCE_HOME="$1" node -e "process.stdout.write(require('./engine/store').ROOT)"; }
crow() { KOSMOS_WORKERS_DIR="$2" AGENT_WORKFORCE_HOME="$1" node tools/check-block-delivery.js 2>&1 | grep -E '^  community '; }

# A test seat, named from the engine's own prefix so this file never spells the reserved name (#4392: a test must
# never name an agent with it). These are folders in a temp dir, never agents, and the control below proves the
# engine reads the name as a seat.
SEAT="$(node -e "process.stdout.write(require('./engine/communityswitch.js').TEST_SEAT_PREFIX + 's')")"
if [ -n "$SEAT" ] && node -e "process.exit(require('./engine/communityswitch.js').isTestSeat(process.argv[1]) ? 0 : 1)" "$SEAT"; then
  ok "community: the seat fixture is a test seat to the engine"
else
  bad "community: could not name a test seat from the engine (got [$SEAT])"
fi

mkdir -p "$T/cm-all/a" "$T/cm-all/b" "$T/cm-all/$SEAT"
for d in a b; do cfile "$T/cm-all/$d/CLAUDE.md" rules; done
cfile "$T/cm-all/$SEAT/CLAUDE.md" none
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-all")"
case "$row" in
  "") bad "community: no row at all" ;;
  *"CANNOT TELL"*) bad "community: still CANNOT TELL with a readable switch and no policy (the #9975 case is gone): $row" ;;
  *"2/3      2 "*"delivered to all entitled"*) ok "community ON: every agent of ours carries it, and a test seat without it is not counted as missing ($row)" ;;
  *) bad "community ON, all delivered, misread: $row" ;;
esac

mkdir -p "$T/cm-part/a" "$T/cm-part/b"
cfile "$T/cm-part/a/CLAUDE.md" rules; cfile "$T/cm-part/b/CLAUDE.md" none
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-part")"
case "$row" in
  *"UNDELIVERED to 1"*) ok "community ON: an agent without the block is UNDELIVERED" ;;
  *) bad "community ON, one missing, misread: $row" ;;
esac

mkdir -p "$T/cm-seat/a" "$T/cm-seat/$SEAT"
for d in a "$SEAT"; do cfile "$T/cm-seat/$d/CLAUDE.md" rules; done
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-seat")"
case "$row" in
  *"STALE on $SEAT"*) ok "community ON: a test seat carrying the block is STALE (the refresh takes a seat's section out)" ;;
  *) bad "community ON, seat carrying it, misread: $row" ;;
esac

# ON, but an agent still holds the stopped lines: the markers are there and the rules are not.
mkdir -p "$T/cm-onwrong/a" "$T/cm-onwrong/b"
cfile "$T/cm-onwrong/a/CLAUDE.md" rules; cfile "$T/cm-onwrong/b/CLAUDE.md" stopped
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-onwrong")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community ON: an agent holding the stopped lines has not got the rules (UNDELIVERED)" ;;
  *) bad "community ON, one holding the stopped lines, misread: $row" ;;
esac

# ON, and a test seat still holds the stopped lines (left from an earlier stop): the refresh takes a seat's section out
# whatever it holds, so it is STALE, not hidden by the kind check.
mkdir -p "$T/cm-seatstop/a" "$T/cm-seatstop/$SEAT"
cfile "$T/cm-seatstop/a/CLAUDE.md" rules; cfile "$T/cm-seatstop/$SEAT/CLAUDE.md" stopped
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-seatstop")"
case "$row" in
  *"STALE on $SEAT"*) ok "community ON: a test seat holding the stopped lines is STALE too" ;;
  *) bad "community ON, seat holding the stopped lines, misread: $row" ;;
esac

# ON, and an agent holds an EMPTY community section: the markers are there and the rules are not.
mkdir -p "$T/cm-onempty/a" "$T/cm-onempty/b"
cfile "$T/cm-onempty/a/CLAUDE.md" rules
printf '# agent\n<!-- kosmos:community:start -->\n<!-- kosmos:community:end -->\n' > "$T/cm-onempty/b/CLAUDE.md"
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-onempty")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community ON: an empty community section is not the rules (UNDELIVERED)" ;;
  *) bad "community ON, one holding an empty section, misread: $row" ;;
esac

# ON, and an agent holds only the heading: it opens like the rules but carries none of them.
mkdir -p "$T/cm-onhead/a" "$T/cm-onhead/b"
cfile "$T/cm-onhead/a/CLAUDE.md" rules
printf '# agent\n<!-- kosmos:community:start -->\n## The Kosmos+ community\n<!-- kosmos:community:end -->\n' > "$T/cm-onhead/b/CLAUDE.md"
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-onhead")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community ON: a section holding only the heading is not the rules (UNDELIVERED)" ;;
  *) bad "community ON, one holding only the heading, misread: $row" ;;
esac

# The ON check reads one line of the rules, and the report says so; switch off, there is nothing to say.
on_out="$(KOSMOS_WORKERS_DIR="$T/cm-all" node tools/check-block-delivery.js 2>&1)"
case "$on_out" in
  *"community is judged by one line of its rules"*) ok "community ON: the report says the rules are judged by one line" ;;
  *) bad "community ON: the one-line note is missing" ;;
esac

# Switch OFF, policy allowing: the refresh writes nothing, so a carried block is STALE and an absent one is correct.
OFF_HOME="$T/cm-off-home"; mkdir -p "$(root_of "$OFF_HOME")"
printf '{"on":false}\n' > "$(root_of "$OFF_HOME")/community.json"
row="$(crow "$OFF_HOME" "$T/cm-part")"
case "$row" in
  *"STALE on a"*"nothing to deliver"*) ok "community OFF: an agent still carrying the block is STALE, nothing to deliver" ;;
  *) bad "community OFF, one carrying it, misread: $row" ;;
esac
mkdir -p "$T/cm-none/a"; cfile "$T/cm-none/a/CLAUDE.md" none
row="$(crow "$OFF_HOME" "$T/cm-none")"
case "$row" in
  *"correctly absent"*) ok "community OFF: no agent carrying it is correctly absent" ;;
  *) bad "community OFF, none carrying it, misread: $row" ;;
esac
off_out="$(KOSMOS_WORKERS_DIR="$T/cm-none" AGENT_WORKFORCE_HOME="$OFF_HOME" node tools/check-block-delivery.js 2>&1)"
case "$off_out" in
  *"community is judged by one line"*) bad "community OFF: the one-line note printed with nothing judged" ;;
  *) ok "community OFF: no one-line note when nothing is judged" ;;
esac

# Policy STOPS outside contact: every agent of ours, test seats included, is written the stopped lines.
STOP_HOME="$T/cm-stop-home"; mkdir -p "$(root_of "$STOP_HOME")"
printf '{"version":1,"policy":{"outside_contact":{"enabled":false}}}\n' > "$(root_of "$STOP_HOME")/org-policy-applied.json"
mkdir -p "$T/cm-stop/a" "$T/cm-stop/$SEAT"
cfile "$T/cm-stop/a/CLAUDE.md" stopped; cfile "$T/cm-stop/$SEAT/CLAUDE.md" none
row="$(crow "$STOP_HOME" "$T/cm-stop")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community STOPPED by policy: a test seat is entitled to the stopped lines, so one without them is UNDELIVERED" ;;
  *) bad "community STOPPED, seat without the stopped lines, misread: $row" ;;
esac
mkdir -p "$T/cm-stopall/a" "$T/cm-stopall/$SEAT"
for d in a "$SEAT"; do cfile "$T/cm-stopall/$d/CLAUDE.md" stopped; done
row="$(crow "$STOP_HOME" "$T/cm-stopall")"
case "$row" in
  *"2/2      2 "*"delivered to all entitled"*) ok "community STOPPED by policy: every agent holding the stopped lines is delivered" ;;
  *) bad "community STOPPED, all holding the stopped lines, misread: $row" ;;
esac
# STOPPED, but an agent still holds the full rules: exactly what the stop exists to take away.
mkdir -p "$T/cm-stopwrong/a" "$T/cm-stopwrong/b"
cfile "$T/cm-stopwrong/a/CLAUDE.md" stopped; cfile "$T/cm-stopwrong/b/CLAUDE.md" rules
row="$(crow "$STOP_HOME" "$T/cm-stopwrong")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community STOPPED by policy: an agent still holding the rules has not got the stopped lines (UNDELIVERED)" ;;
  *) bad "community STOPPED, one still holding the rules, misread: $row" ;;
esac

# STOPPED by the policy, but an agent holds the FAMILY's wording: the refresh rewrites it to the policy's, so not delivered.
mkdir -p "$T/cm-stopfam/a" "$T/cm-stopfam/b"
cfile "$T/cm-stopfam/a/CLAUDE.md" stopped; cfile "$T/cm-stopfam/b/CLAUDE.md" family
row="$(crow "$STOP_HOME" "$T/cm-stopfam")"
case "$row" in
  *"1/2      2 "*"UNDELIVERED to 1"*) ok "community STOPPED by policy: the family's stopped wording is not the policy's (UNDELIVERED)" ;;
  *) bad "community STOPPED, one holding the family wording, misread: $row" ;;
esac

# An org policy file that cannot be read is CANNOT TELL: never 'stopped' (every rules carrier would read UNDELIVERED)
# and never 'allowed'.
BADPOL_HOME="$T/cm-badpol-home"; mkdir -p "$(root_of "$BADPOL_HOME")"
printf 'not json' > "$(root_of "$BADPOL_HOME")/org-policy-applied.json"
row="$(crow "$BADPOL_HOME" "$T/cm-all")"
case "$row" in
  *"CANNOT TELL -- could not read its source"*) ok "community: an unreadable org policy is CANNOT TELL" ;;
  *) bad "community, unreadable org policy, misread: $row" ;;
esac

# A FAMILY's Kosmos (no policy): stopped, in the family's wording. Every agent holding that wording is delivered. (A
# fixture mixing the two wordings would read "UNDELIVERED to 1" whichever form the tool expected, so it proves nothing.)
FAM_HOME="$T/cm-fam-home"; mkdir -p "$(root_of "$FAM_HOME")"
printf '{"org":{"kind":"family"}}\n' > "$(root_of "$FAM_HOME")/org-enrollment.json"
mkdir -p "$T/cm-fam/a" "$T/cm-fam/b"
for d in a b; do cfile "$T/cm-fam/$d/CLAUDE.md" family; done
row="$(crow "$FAM_HOME" "$T/cm-fam")"
case "$row" in
  *"2/2      2 "*"delivered to all entitled"*) ok "community on a FAMILY's Kosmos: agents holding the family's stopped wording are delivered" ;;
  *) bad "community on a family's Kosmos misread: $row" ;;
esac

# STOPPED by policy with the switch explicitly OFF: the stop still writes the stopped lines, so they are delivered,
# not STALE. Fails if the switch is read before the policy.
STOPOFF_HOME="$T/cm-stopoff-home"; mkdir -p "$(root_of "$STOPOFF_HOME")"
cp "$(root_of "$STOP_HOME")/org-policy-applied.json" "$(root_of "$STOPOFF_HOME")/"
printf '{"on":false}\n' > "$(root_of "$STOPOFF_HOME")/community.json"
row="$(crow "$STOPOFF_HOME" "$T/cm-stopall")"
case "$row" in
  *"2/2      2 "*"delivered to all entitled"*) ok "community STOPPED by policy with the switch off: the stopped lines are still delivered" ;;
  *) bad "community STOPPED with the switch off, misread: $row" ;;
esac

# STOPPED by policy with an unreadable switch: the stop decides it, so the row still answers.
STOPBAD_HOME="$T/cm-stopbad-home"; mkdir -p "$(root_of "$STOPBAD_HOME")"
cp "$(root_of "$STOP_HOME")/org-policy-applied.json" "$(root_of "$STOPBAD_HOME")/"
printf 'not json' > "$(root_of "$STOPBAD_HOME")/community.json"
row="$(crow "$STOPBAD_HOME" "$T/cm-stopall")"
case "$row" in
  *"2/2      2 "*"delivered to all entitled"*) ok "community STOPPED by policy: an unreadable switch does not matter, the stopped lines are still judged" ;;
  *) bad "community STOPPED with an unreadable switch, misread: $row" ;;
esac

# While ON only the rules' first safety line is read, by design (the board rewrites the block at each start): older
# wording around it reads delivered. Pinned so that tightening or loosening this is a deliberate change.
mkdir -p "$T/cm-old/a" "$T/cm-old/b"
cfile "$T/cm-old/a/CLAUDE.md" rules; cfile "$T/cm-old/b/CLAUDE.md" old
if grep -q "An older rule since rewritten" "$T/cm-old/b/CLAUDE.md" && ! cmp -s "$T/cm-old/a/CLAUDE.md" "$T/cm-old/b/CLAUDE.md"; then
  row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-old")"
  case "$row" in
    *"2/2      2 "*"delivered to all entitled"*) ok "community ON: older wording beside the safety line reads delivered (by design, one line is judged)" ;;
    *) bad "community ON, older wording, misread: $row" ;;
  esac
else
  bad "community ON: the older-wording fixture did not differ from the rules"
fi

# Two community sections in one file: the refresh refuses to touch it, so it is named, not counted.
mkdir -p "$T/cm-dup/a" "$T/cm-dup/b"
cfile "$T/cm-dup/a/CLAUDE.md" rules
cfile "$T/cm-dup/b/CLAUDE.md" rules
cat "$T/cm-dup/a/CLAUDE.md" >> "$T/cm-dup/b/CLAUDE.md"
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-dup")"
case "$row" in
  *"UNDELIVERED"*) bad "community ON, a doubled section is also reported undelivered: $row" ;;
  *"CANNOT TELL on b"*) ok "community ON: a file with two community sections is CANNOT TELL, not delivered" ;;
  *) bad "community ON, a doubled section, misread: $row" ;;
esac

# A test seat with two community sections while ON: not entitled, but the refresh refuses the file, so it is named.
mkdir -p "$T/cm-seatdup/a" "$T/cm-seatdup/$SEAT"
cfile "$T/cm-seatdup/a/CLAUDE.md" rules
cfile "$T/cm-seatdup/$SEAT/CLAUDE.md" rules
cat "$T/cm-seatdup/a/CLAUDE.md" >> "$T/cm-seatdup/$SEAT/CLAUDE.md"
row="$(crow "$AGENT_WORKFORCE_HOME" "$T/cm-seatdup")"
case "$row" in
  *"CANNOT TELL on $SEAT"*) ok "community ON: a test seat with two community sections is CANNOT TELL, not STALE" ;;
  *) bad "community ON, a seat with a doubled section, misread: $row" ;;
esac

# A switch file that cannot be read is CANNOT TELL, never "nothing to deliver" (which would call every carrier STALE).
BAD_HOME="$T/cm-bad-home"; mkdir -p "$(root_of "$BAD_HOME")"
printf 'not json' > "$(root_of "$BAD_HOME")/community.json"
row="$(crow "$BAD_HOME" "$T/cm-all")"
case "$row" in
  *"CANNOT TELL -- could not read its source"*) ok "community: an unreadable switch is CANNOT TELL, not STALE" ;;
  *) bad "community, unreadable switch, misread: $row" ;;
esac

# --- the population floor ----------------------------------------------------
mkdir -p "$T/empty"
KOSMOS_WORKERS_DIR="$T/empty" node tools/check-block-delivery.js >/dev/null 2>&1
[ $? -eq 2 ] && ok "an empty fleet REFUSES (exit 2) instead of reporting everything delivered" \
             || bad "an empty fleet did not refuse; every verdict would be vacuous"

KOSMOS_WORKERS_DIR="$T/does-not-exist" node tools/check-block-delivery.js >/dev/null 2>&1
[ $? -eq 2 ] && ok "an unreadable fleet dir refuses (exit 2), never 'all delivered'" \
             || bad "an unreadable dir did not refuse"

echo "block-delivery: $FAILS failures"
exit $([ "$FAILS" -eq 0 ] && echo 0 || echo 1)
