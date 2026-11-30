#!/bin/bash
# The three quiet paths of #561, arm by arm, plus the silent control.
#
# 🛑 WHY THIS FILE EXISTS. `install/kosmos-report-hook.sh` carries a "loud
# check" whose entire job is to make sure Kosmos NEVER REPORTS SILENCE WHEN IT
# CANNOT REPORT AT ALL. #561 states the reason: a board with no reports looks
# exactly like a board of idle agents, so a hook that fails quietly is worse
# than no hook.
#
# ⚠️ AND UNTIL THIS FILE, THE GUARD ITSELF HAD NO TEST. Measured before writing
# it: the three loud sentences appeared in exactly ONE file in the repo, the
# hook, with a passing control (10 files mention the hook by name). So the one
# mechanism protecting against invisible failure was itself unwatched.
#
# ⭐ THAT IS THE SAME SHAPE `test-report-hook-source.sh` was written for, in its
# own words: "#1058 shipped as 30 lines of shell with NO TEST. The behaviour it
# changes is invisible." Shell, untested, and the failure mode is silence.
#
# Driven through KOSMOS_REPORT_CLI, the hook's own seam, with stub CLIs.
# Nothing here touches a real board.
set -u
FAILS=0
ok()  { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; FAILS=$((FAILS+1)); }

HOOK="$(cd "$(dirname "$0")/.." && pwd)/install/kosmos-report-hook.sh"
[ -r "$HOOK" ] || { echo "FAIL  $HOOK not found"; exit 1; }

T="$(mktemp -d "${TMPDIR:-/tmp}/test-report-hook-loud.XXXXXXXXXX")"
trap 'rm -rf "$T"' EXIT

# A CLI that speaks the verb and delivers. The `report` probe must mention
# needs_you or the version guard refuses before the code under test runs.
cat > "$T/good" <<'STUB'
#!/bin/bash
[ "$#" -eq 1 ] && [ "$1" = "report" ] && { echo "usage: kosmos report <started|working|idle|needs_you|blocked|stopped>"; exit 2; }
exit 0
STUB

# A CLI from before the verb: its generic list never contains needs_you.
cat > "$T/old" <<'STUB'
#!/bin/bash
echo "usage: kosmos <start|stop|restart|status|open|version|msg|post|reply>"
exit 2
STUB

# A CLI that speaks the verb and cannot land the line.
cat > "$T/nodeliver" <<'STUB'
#!/bin/bash
[ "$#" -eq 1 ] && [ "$1" = "report" ] && { echo "usage: kosmos report <started|working|idle|needs_you|blocked|stopped>"; exit 2; }
echo "the board is not running on this computer" >&2
exit 1
STUB
chmod +x "$T/good" "$T/old" "$T/nodeliver"

# Each arm gets its own throttle dir and pane so the once-per-session marker
# from one cannot suppress the next.
fire() { # $1 = CLI path -> echoes the hook's stdout
  KOSMOS_REPORT_CLI="$1" TMPDIR="$T/tmp.$RANDOM.$$" TMUX_PANE="%$RANDOM" \
    bash "$HOOK" <<< '{"hook_event_name":"SessionStart","source":"startup"}' 2>/dev/null
}

# kosmos#9422: every loud output is ONE valid JSON object whose agent copy (additionalContext, what reaches the model)
# is the person's sentence (systemMessage) exactly.
jsonok() { # $1 = the hook's stdout, $2 = arm name
  if printf '%s' "$1" | node -e 'const o=JSON.parse(require("fs").readFileSync(0,"utf8"));const h=o.hookSpecificOutput||{};const n=require(process.argv[1]).REPORT_OFF_NOTICE;process.exit(typeof o.systemMessage==="string"&&o.systemMessage&&h.hookEventName==="SessionStart"&&h.additionalContext===n+o.systemMessage?0:1)' "$(cd "$(dirname "$0")/.." && pwd)/engine/kosmos-report-hook.js" 2>/dev/null
  then ok "$2: one valid JSON object, the agent told the same sentence"
  else bad "$2: not one valid JSON object carrying the sentence for both: $1"; fi
}

# ---- arm 1: no CLI at all ------------------------------------------------
out="$(fire "$T/does-not-exist")"
case "$out" in
  *"reporting is OFF"*"no runnable kosmos CLI"*)
    ok "no CLI: says so loudly" ;;
  "") bad "no CLI: SILENT -- the board will read this as an idle agent" ;;
  *)  bad "no CLI: said something else: $out" ;;
esac

# ---- arm 2: a CLI older than the report verb ------------------------------
out="$(fire "$T/old")"
case "$out" in
  *"reporting is OFF"*"does not support the report verb"*)
    ok "stale CLI: says so loudly" ;;
  "") bad "stale CLI: SILENT -- this is the #561 trap, every report no-ops" ;;
  *)  bad "stale CLI: said something else: $out" ;;
esac

# ---- arm 3: the delivery failure the first two guards cannot see ----------
out="$(fire "$T/nodeliver")"
case "$out" in
  *"reporting is OFF"*"could not be recorded"*)
    ok "undeliverable: says so loudly" ;;
  "") bad "undeliverable: SILENT -- the chain is broken past the CLI and nobody is told" ;;
  *)  bad "undeliverable: said something else: $out" ;;
esac
# ⭐ And it must carry the CLI's OWN reason, not a genericised one: the person
# needs to read "the board is not running" rather than "something went wrong".
case "$out" in
  *"the board is not running on this computer"*)
    ok "undeliverable: surfaces the CLI's own sentence" ;;
  *)  bad "undeliverable: swallowed the real reason, leaving a generic message: $out" ;;
esac
jsonok "$out" "undeliverable"
jsonok "$(fire "$T/does-not-exist")" "no CLI"
jsonok "$(fire "$T/old")" "stale CLI"

# ---- kosmos#9422: text that would break a hand-built JSON string -----------
# A CLI path with a quote and a backslash in it (arm 1 names the path it looked at).
QB="$T/q\"b\\c"
mkdir -p "$QB"
jsonok "$(fire "$QB/kosmos")" "no CLI at a path with a quote and a backslash"
# A CLI whose reason carries quotes, backslashes and an escape character, and is long enough to be cut at 300.
cat > "$T/nastyreason" <<'STUB'
#!/bin/bash
[ "$#" -eq 1 ] && [ "$1" = "report" ] && { echo "usage: kosmos report <started|working|idle|needs_you|blocked|stopped>"; exit 2; }
pad=$(printf 'x%.0s' $(seq 1 280))
printf 'refused "%s" \\ \033[31mred\033[0m \\\\\\\\"""' "$pad" >&2
exit 1
STUB
chmod +x "$T/nastyreason"
jsonok "$(fire "$T/nastyreason")" "undeliverable with quotes, backslashes, an escape character and a cut"
# A reason of two-byte characters, so the 300-byte cut lands inside one, under a UTF-8 locale (macOS's tr and sed stop
# at a half character there unless they run byte-wise): the object parses AND the sentence still ends as it should.
cat > "$T/wide" <<'STUB'
#!/bin/bash
[ "$#" -eq 1 ] && [ "$1" = "report" ] && { echo "usage: kosmos report <started|working|idle|needs_you|blocked|stopped>"; exit 2; }
printf 'x' >&2   # one byte first, so the 300-byte cut falls in the middle of a two-byte character
printf 'é%.0s' $(seq 1 200) >&2
exit 1
STUB
chmod +x "$T/wide"
# These two arms prove something only where a UTF-8 locale really takes effect (macOS's tools are the ones that stop
# at a bad byte). Where en_US.UTF-8 is not installed the C library falls back to C silently, so say so instead.
UTF8_OK=""; [ "$(LC_ALL=en_US.UTF-8 locale charmap 2>/dev/null)" = "UTF-8" ] && UTF8_OK=1
[ -n "$UTF8_OK" ] || echo "SKIP  the two UTF-8 arms below test nothing here: en_US.UTF-8 does not take effect on this computer"
out="$(LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 fire "$T/wide")"
jsonok "$out" "undeliverable with a cut inside a two-byte character"
case "$out" in
  *'The board is falling back to reading the screen."'*) ok "undeliverable with a cut inside a two-byte character: the sentence is whole" ;;
  *) bad "undeliverable with a cut inside a two-byte character: the sentence was cut short: $out" ;;
esac

# A reason with a byte that is not UTF-8 at all (Latin-1), under a UTF-8 locale: the reason itself must survive
# (macOS's sed stops at such a byte unless it runs byte-wise, and the sentence would then say the CLI gave no reason).
cat > "$T/latin1" <<'STUB'
#!/bin/bash
[ "$#" -eq 1 ] && [ "$1" = "report" ] && { echo "usage: kosmos report <started|working|idle|needs_you|blocked|stopped>"; exit 2; }
printf '   caf\351 refused: the board said no\n' >&2
exit 1
STUB
chmod +x "$T/latin1"
out="$(LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 fire "$T/latin1")"
jsonok "$out" "undeliverable with a byte that is not UTF-8"
case "$out" in
  *'refused: the board said no'*) ok "undeliverable with a byte that is not UTF-8: the CLI's reason survives" ;;
  *) bad "undeliverable with a byte that is not UTF-8: the reason was lost: $out" ;;
esac

# ---- arm 4: THE CONTROL, and the file is worthless without it -------------
# A guard that shouts on every path is not a guard, it is noise. This proves
# the check can stay quiet, so the three PASSes above mean something.
out="$(fire "$T/good")"
case "$out" in
  "") ok "working CLI: silent (the control)" ;;
  *)  bad "working CLI: shouted anyway, so the loud arms prove nothing: $out" ;;
esac

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL PASS (every arm, and the control)"; else echo "$FAILS FAILED"; fi
exit "$FAILS"
