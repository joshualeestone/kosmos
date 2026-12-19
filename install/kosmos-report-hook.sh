#!/usr/bin/env bash
# The Layer 1 writer for the report interface (#188's third verb, #253's
# vocabulary, verb shipped in #526, productized by #561): Claude Code hooks
# hand this script an event on stdin, and it maps the event to one of the six
# report words so the board reads an agent's state from the agent's own
# record instead of scraping its pane.
#
# The mapping (verified against the hooks docs and this fleet's production
# hooks on 2026-08-24):
#   SessionStart      -> started, but ONLY when `source` is `startup` (#1058):
#                        a compaction or resume must not clear a waiting state; and, asked before `started`, prints
#                        what reached the agent while it was not running as additionalContext JSON (kosmos#8548).
#                        At `clear` and `resume` it reports nothing and prints only the reminder of the agent's own
#                        wait that the SessionEnd before it set aside, if any (kosmos#9049)
#   UserPromptSubmit  -> working  "answering a prompt"; and, at most every 5 minutes, prints the agent's waiting
#                        file-owner notices as additionalContext JSON on stdout (kosmos#7989)
#   PreToolUse        -> working  "running <tool>"  (throttled heartbeat)
#   PermissionRequest -> needs_you, with the command in the sentence
#                        (fires BEFORE the box renders; the Notification
#                        hook is ~6 seconds late by design and is unused);
#                        working "running <tool>" instead when Kosmos's own
#                        allow hook answers the request (#5495, no box shows)
#   Stop              -> idle     (never erases a DELIBERATE blocked/needs_you; DOES
#                        clear a standing auto needs_you, a permission prompt, once
#                        the turn moves on, and (#6209) an auto provider blocked,
#                        of a passing kind (a server error) or (kosmos#11433) a refused
#                        sign-in, or (kosmos#8782) of any kind from
#                        another run whose token is gone, unless it covered a wait; #900/#1949/#2456)
#   StopFailure       -> blocked --on "provider api (<kind>)" --owner provider
#   SessionEnd        -> stopped
#   PostToolUseFailure -> no report: `kosmos tool-failed`, a digest of the failed call the
#                        board counts for the same failure repeating in one turn (#6071)
#
# ⚠️ THE TABLE ABOVE IS THE WHOLE TABLE, AND IT USED TO BE SPLIT. StopFailure
# and SessionEnd sat BELOW the prose block that followed, so a sentence reading
# "every line above" was true of five rows and silently false of seven (#1466).
#
# EVERY ONE OF THE SEVEN REPORTS passes --auto, and that is the point rather than a
# detail: --auto means THE MACHINE WROTE THIS, not the agent (install/kosmos,
# above cmd_report). This hook is the machine. It was once passed on the Stop
# line alone, because it was added for #900's rule rather than for what it
# means, and selfreport.record now PERSISTS that mark (#1453).
#
# The guard fires for `auto === true && (state === 'idle' || 'working' ||
# 'needs_you')` (#900 refused `idle`; #1949 added `working`; #2456 added an auto
# `needs_you` clobber-guard). It refuses those over a standing PROTECTED wait --
# a deliberate blocked/needs_you, a legacy unmarked line, or an auto `blocked`
# (#6209: the Stop idle clears a passing provider block that covered no wait, and
# kosmos#11433 a refused sign-in the same way;
# kosmos#8782: any kind, when it came from another run whose token is gone) --
# but NOT over a standing auto `needs_you`, which a permission prompt writes and
# which the following auto idle/working is meant to clear. What --auto also
# changes is that the record can now say who wrote a line.
#
# 🛑 THE GUARD REFUSES AN AUTOMATIC `idle`, `working`, OR `needs_you` OVER A
# PROTECTED WAIT, AND NO MORE. `working` was added in #1949 because this hook
# fires it on EVERY PreToolUse, so an allowed automatic `working` erased a
# standing needs_you within seconds; #2456 added `needs_you` so a permission
# prompt cannot CLOBBER a deliberate one. Do NOT widen it to `started`/`stopped`
# (one-time transitions) or to an INCOMING auto `blocked` (a provider outage that
# should surface even over a standing wait): a rule that refused every automatic
# write would strand the agent blocked forever. Two escapes preserve that: an
# AGENT-written report of ANY state still lands (the discriminator is `auto`, not
# the word), and the "protected wait" carve-out means a standing AUTO `needs_you`
# -- the permission prompt itself -- is NOT protected, so the following auto
# idle/working clears it once the turn moves on.
#
# 🛑 AND THE SEVENTH WAS MISSING FOR A DAY, WHICH IS WHY THE COUNT IS WRITTEN
# OUT HERE. The `started` call is inside a COMMAND SUBSTITUTION, because it is
# the synchronous delivery check rather than a fire-and-forget send:
#     STARTED_OUT=$("$KOSMOS" report started --auto 2>&1)
# `report-hook-auto-1453.test.js` matched call sites by the shell separator in
# front of them and a substitution opens with `("`, which was in neither of its
# two patterns -- so BOTH read 6 and AGREED, and the file treated that agreement
# as proof it had found them all. Two patterns sharing one mechanism cannot
# disagree about that mechanism's blind spot (#1466, Renet Tilley).
#
# 🔑 THE CLI IS THE ONE THIS SCRIPT SHIPPED WITH, resolved from the script's
# own location, never searched for. The first hand-installed version of this
# script searched PATH-then-fallbacks and found a STALE installed bundle
# whose CLI predates the report verb -- and every report NO-OPPED SILENTLY,
# which is the one outcome #561 forbids: a board with no reports looks
# exactly like a board of idle agents. Shipping the script beside its CLI
# makes version skew structurally impossible; the verify step below is the
# loud guard for every arrangement that breaks the pairing anyway.
#
#   installed  this file is $KOSMOS_HOME/app/bin/kosmos-report-hook.sh
#              (app/ swaps on update, so fixes propagate; the path itself is
#              stable, which is what settings.json needs); the CLI is
#              $KOSMOS_HOME/bin/kosmos.
#   source     this file is <repo>/install/kosmos-report-hook.sh; the CLI
#              is <repo>/install/kosmos, right beside it.
#   override   KOSMOS_REPORT_CLI, for tests.
#
# 🛑 FAIL LOUDLY, ONCE, AT THE RIGHT MOMENT. On SessionStart -- the one
# event whose stdout carries a systemMessage to the person (and, kosmos#9422, a labelled copy of it to the agent), and the one
# moment that fires exactly once per session -- a CLI that is missing or
# does not speak `report` produces a VISIBLE sentence in the session, not a
# silent exit. Every other event stays quiet on failure because its stdout
# belongs to other machinery (on PermissionRequest it is the DECISION
# channel), and because the SessionStart sentence has already said it.
#
# FAIL-SAFE: a reporting bug must never break an agent. Every path exits 0,
# with ONE deliberate exception (#4671): the kill-all guard below exits 2 on a
# PreToolUse that would stop every process the person owns, which blocks
# that one tool call. It matches only those shapes, and a failure inside it
# falls through to the normal, non-blocking path.
#
# THROTTLE: PreToolUse on a busy agent fires constantly. A per-pane marker
# keeps the working heartbeat to one line per 60s; state CHANGES always
# report immediately and reset the marker.

set -u

SELF="${BASH_SOURCE[0]}"
while [ -L "$SELF" ]; do
  D="$(cd "$(dirname "$SELF")" && pwd)"
  SELF="$(readlink "$SELF")"
  case "$SELF" in /*) ;; *) SELF="$D/$SELF" ;; esac
done
HERE="$(cd "$(dirname "$SELF")" && pwd)"

resolve_kosmos() {
  if [ -n "${KOSMOS_REPORT_CLI:-}" ]; then printf '%s' "$KOSMOS_REPORT_CLI"; return; fi
  # Installed layout: app/bin -> $KOSMOS_HOME two levels up, CLI in bin/.
  if [ -f "$HERE/../../bin/kosmos" ] && [ -x "$HERE/../../bin/kosmos" ] && [ -f "$HERE/../server.js" ]; then
    printf '%s' "$HERE/../../bin/kosmos"; return
  fi
  # Source layout: the CLI is this script's sibling.
  if [ -f "$HERE/kosmos" ] && [ -x "$HERE/kosmos" ]; then printf '%s' "$HERE/kosmos"; return; fi
  # 🛑 DEPLOYED ELSEWHERE (#1467). Both rungs above are RELATIVE to $HERE, so a
  # copy of this hook placed anywhere else -- which is how a fix was deployed on
  # 2026-08-28 -- resolved to EMPTY and every report returned success while doing
  # nothing, for all 18 agents, silently. A hook is a file other people copy;
  # resolving only from its own home is the wrong assumption for one.
  #
  # These fallbacks are location-INDEPENDENT and deliberately ordered last, so a
  # real installed or source layout still wins and this changes nothing for them.
  # 🛑 THESE TWO RUNGS PROBE FOR THE VERB, THE $HERE RUNGS DO NOT, AND THAT
  # ASYMMETRY IS THE POINT. A $HERE rung found the CLI by its RELATIONSHIP to
  # this file, so it is the right binary by construction. These two are GUESSES
  # at a conventional location, and on this very machine the guess is wrong:
  # ~/.local/bin/kosmos is a bundle from before the verb existed. Returning it
  # SHADOWS a working `kosmos` on PATH and turns reporting off for a session
  # that could have had it. Card #561 asked for exactly this: resolve a binary
  # VERIFIED to speak `report`, never one that merely exists.
  #
  # The probe is the same test the SessionStart guard below uses, for the same
  # reason: a CLI from before the verb answers its generic list, and grepping
  # the word survives exit codes being equal. THEY ARE. Both exit 2, measured.
  #
  # ⚠️ Cost is bounded to the case where we are guessing: a real installed or
  # source layout returns above and never reaches these lines, so no properly
  # deployed machine pays a subprocess on its hot path.
  speaks_report() { [ -f "$1" ] && [ -x "$1" ] || command -v "$1" >/dev/null 2>&1 || return 1
                    "$1" report 2>&1 | grep -q needs_you; }
  if [ -f "$HOME/.local/bin/kosmos" ] && [ -x "$HOME/.local/bin/kosmos" ] && speaks_report "$HOME/.local/bin/kosmos"; then
    printf '%s' "$HOME/.local/bin/kosmos"; return
  fi
  if command -v kosmos >/dev/null 2>&1 && speaks_report kosmos; then printf 'kosmos'; return; fi
  # ⚠️ Still empty rather than a guess. The caller refuses on an empty resolve,
  # which is the honest outcome; inventing a path would fail further from here.
  printf ''
}
KOSMOS="$(resolve_kosmos)"

JQ="$(command -v jq 2>/dev/null || true)"
if [ -z "$JQ" ] && [ -f /opt/homebrew/bin/jq ] && [ -x /opt/homebrew/bin/jq ]; then JQ=/opt/homebrew/bin/jq; fi
# #4671: tests drive the no-jq path on a Mac that has jq (a clean Mac has none).
if [ -n "${KOSMOS_REPORT_HOOK_NO_JQ:-}" ]; then JQ=''; fi

INPUT=$(cat 2>/dev/null || true)
if [ -n "$JQ" ]; then
  EVENT=$(printf '%s' "$INPUT" | "$JQ" -r '.hook_event_name // empty' 2>/dev/null)
else
  # No jq on this Mac: the event name is still recoverable with sed, and a
  # clean Mac is exactly the machine this install targets. Tool names are
  # nice-to-have and degrade to "a tool" below.
  EVENT=$(printf '%s' "$INPUT" | LC_ALL=C sed -n 's/.*"hook_event_name"[[:space:]]*:[[:space:]]*"\([A-Za-z]*\)".*/\1/p' | head -1)
fi
[ -n "$EVENT" ] || exit 0

json_field() { # $1 jq path, $2 sed key fallback
  if [ -n "$JQ" ]; then printf '%s' "$INPUT" | "$JQ" -r "$1 // empty" 2>/dev/null
  else printf '%s' "$INPUT" | sed -n 's/.*"'"$2"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1; fi
}

# --- #4671: never let an agent stop every process the person owns ------------
# On 2026-09-29 a review subagent on a Kosmos Mac ran a throwaway node script that
# sent SIGKILL to process id minus one, which means every process this user may
# signal. It ended the person's whole login session: every agent, the board, the
# Kosmos app, their open apps. This blocks a tool call (exit 2, the reason on
# stderr) whose command or written code holds one of these LITERAL shapes:
#   - a shell kill whose target is minus one (also quoted, or fed to xargs);
#   - code sending a signal to minus one (node, Python, C, Ruby, Perl, an argv array);
#   - pkill or killall limited only by a user (-u/-U, no name or pattern), or
#     with a match-everything pattern; a pgrep like that in a text that also kills;
#   - pkill/killall of loginwindow or WindowServer (the session, by name);
#   - launchctl bootout of a whole gui/user/login domain, or its reboot verb.
# A redirect or trailing flags after the command do not hide it.
# Allowed: a named pid, SIGHUP to one pid, a group kill, kill 0, pkill/killall by
# name or pattern (also with -u), signal 0 (it sends nothing), bootout of one service.
# 🛑 IT DOES NOT STOP THE 2026-09-29 SCRIPT ITSELF: that one took the minus one
# from a list at run time. No text match can see a computed pid;
# report-hook-killguard-4671.test.js pins that as a known gap.
# 🛑 IT IS A SEATBELT, NOT A SANDBOX. Shell has more ways to say "everything" than
# a text match can list. Known to pass: `ps -U me | xargs kill`, `pkill -f '.+'`,
# `printf '%s' <minus one> | xargs kill`, Ruby's `Process.kill :KILL, <minus one>`
# without parentheses, pkill with long flags (--signal), and any shape not listed
# above. Known to be refused although harmless: `pkill -n -u me`, `killall -s -u
# me` (a dry run), a user-wide pgrep that is filtered (| grep x | xargs kill) or
# sits beside an unrelated kill in the same text, a kill whose operands run on
# past a tab, and a mention inside a command
# (`git commit -m`, `grep`), which the message tells the agent to reword.
# Reads: with jq, only what runs or is written (tool_input command, cmd, script,
# code, args, content, new_string, new_source, edits[].new_string), for ANY tool;
# the written content of a .md or .markdown file is not checked (a document is not
# run; a .txt can be run with sh, so it is), but a runnable field always is.
# Without jq (most installs), the whole input minus old_string, description and
# prompt (and, for a .md file, the written content), escapes decoded by perl:
# wider than jq (a mention in another field can be refused; \uXXXX escapes are
# not decoded). A hook timeout fails open: the call runs.
# The operator can turn it off for an agent by starting it with
# KOSMOS_KILL_GUARD=off; an agent cannot change its own hook's environment.
# Windows agents have their own guard, for the Windows forms (engine/winkillguard.js, kosmos#8406).
# Not guarded at all: Codex, Gemini and Grok agents, which have no such hook.
_kg_text() { # what the guard reads
  if [ -n "$JQ" ]; then
    printf '%s' "$INPUT" | "$JQ" -r '
      (.tool_input | objects) as $t
      | (($t.file_path // $t.notebook_path // "") | if type == "string" then test("\\.(md|markdown)$"; "i") else false end) as $doc
      | [ $t.command, $t.cmd, $t.script, $t.code, ($t.args | if type == "array" then map(strings) | join(" ") else . end) ]
        + (if $doc then [] else [ $t.content, $t.new_string, $t.new_source,
                                   ($t.edits | arrays | .[] | objects | .new_string) ] end)
      | map(strings) | join("\n")' 2>/dev/null
  else
    # No jq (most installs: a clean Mac has none). The same fields as the jq branch, near enough: the
    # whole input minus the string values of "old_string" (text being REPLACED is not written, so an agent
    # can repair a dangerous line), "description" and "prompt" (words about a call, not the call), and,
    # for a .md/.markdown file_path, "content" and "new_string" too. Then its JSON string escapes are
    # decoded (\\ first, via a placeholder, then \n \r \t \"), so a multi-line command reads as lines here
    # exactly as it does with jq. Both steps are linear: /usr/bin/perl (every Mac ships it). awk's gsub
    # is quadratic on one long line (a 1.4 MB Write took 3.3 s against the hook's 15 s timeout), so awk
    # is only the fallback where perl is missing, and then for inputs under 256 KB; above that, raw.
    local _s='"([^"\\]|\\.)*"' _drop='old_string|description|prompt' _raw
    if printf '%s' "$INPUT" | LC_ALL=C grep -Eiq '"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"[^"]*\.(md|markdown)"'; then
      _drop="$_drop|content|new_string|new_source"
    fi
    # A to-do list's items are words about work, not work (jq never reads them either).
    if printf '%s' "$INPUT" | LC_ALL=C grep -Eq '"todos"[[:space:]]*:'; then _drop="$_drop|content|activeForm"; fi
    _raw="$(printf '%s' "$INPUT" | LC_ALL=C sed -E "s/\"($_drop)\"[[:space:]]*:[[:space:]]*$_s//g" 2>/dev/null)" || _raw="$INPUT"
    if [ -f /usr/bin/perl ] && [ -x /usr/bin/perl ] && [ -z "${KOSMOS_REPORT_HOOK_NO_PERL:-}" ]; then   # the switch: tests drive the awk fallback
      printf '%s' "$_raw" | /usr/bin/perl -pe 's/\\\\/\x01/g; s/\\n/\n/g; s/\\r/\r/g; s/\\t/\t/g; s/\\"/"/g; s/\x01/\\/g' 2>/dev/null \
        && return
    fi
    if [ "${#_raw}" -gt 262144 ]; then printf '%s' "$_raw"; return; fi
    printf '%s' "$_raw" | awk '{ gsub(/\\\\/, "\001"); gsub(/\\n/, "\n"); gsub(/\\r/, "\r"); gsub(/\\t/, "\t");
                                 gsub(/\\"/, "\""); gsub(/\001/, "\\"); print }' 2>/dev/null
  fi
}
_kill_all_reason() { # $1 the text; prints the reason and succeeds when it would stop everything
  local B='(^|[^A-Za-z0-9_.-]|\\[nrt])' SP='([[:space:]]|\\t)+' Q="(\\\\?[\"'])?"
  # E: nothing after the operand but the end of the command. A double quote counts only where a raw JSON
  # string ends (followed by , or }), so `pkill -u "$USER" node` is not read as ending at "$USER".
  local T="([[:space:]]|\$|\\\\[nrt]|[;&|)<>\`\"'\\\\])" E="([[:space:]]|\\\\[rt])*(\$|\\\\[rn]|[;&|)]|[0-9]*[<>]|\"[,}])"
  # FL: any flags before the one that matters (a signal like -TERM or -9 included); the user flag itself is
  # lowercase letters then u/U, so a signal NAME such as -HUP or -USR1 is never read as a user flag.
  local NEG1="${Q}-1${Q}" FL="(-[A-Za-z0-9]+${SP})*" NZ='([^0[:space:]]|0[^[:space:])])'
  # OP: one user or pattern operand, quoted or not, or a $( ... ). Note `(${SP})?`, never `${SP}?`:
  # that expands to `(...)+?`, which POSIX ERE leaves undefined and BSD grep reads as "at least one".
  local OP="${Q}(\\\$\\([^)]*\\)|[^[:space:]\\\;&|)\"'(-][^[:space:]\\\;&|)\"'(]*)${Q}"
  local EF="((${SP})-[A-Za-z0-9]+)*${E}"   # trailing flags only (killall -u me -v still kills everything)
  # A signal option other than 0: signal 0 sends nothing, so `kill -0 -1` is left alone.
  local SIG="(-s${SP}[A-Za-z1-9][A-Za-z0-9]*|-n${SP}[1-9][0-9]*|--|-([A-Za-mo-rt-z1-9][A-Za-z0-9]*|[sn][A-Za-z0-9]+))"
  local shkill="${B}kill${SP}(${SIG}${SP})+([^-[:space:];&|][^[:space:];&|]*${SP})*${NEG1}${T}"
  local xkill="${B}(echo|printf)${SP}(--${SP})?${NEG1}${T}[^;&\\]*xargs[^;&\\]*${B}kill|xargs[^|;]*${B}kill[^|;]*<<<(${SP})?${NEG1}"
  local code="((${B}|(globalThis|global|window|self)\\.)([Pp]rocess|os|syscall|unix|libc|posix)|require\\([^)]*\\))(\\.|::)[Kk]ill(pg)?[[:space:]]*\\([[:space:]]*-[[:space:]]*1[[:space:]]*(\\)|,[[:space:]]*${NZ})|${B}kill[[:space:]]*\\([[:space:]]*-1[[:space:]]*,[[:space:]]*${NZ}|${B}Process\\.kill[[:space:]]*\\([^,()]+,[[:space:]]*-1[[:space:]]*\\)|${B}kill(${SP}|[[:space:]]*\\()[-A-Za-z0-9\"'\\\\]+[[:space:]]*(,|=>)[[:space:]]*-1([^0-9]|\$)"
  local KW="\\\\?[\"']([^\"',]*/)?kill\\\\?[\"']" M1="\\\\?[\"']-1\\\\?[\"']"
  local argv="\\[[[:space:]]*${KW}[[:space:]]*,[^]]*${M1}|${KW}[[:space:]]*,[[:space:]]*\\[[^]]*${M1}"   # an argv, not any object
  local user="${B}(pkill|killall)${SP}${FL}-[a-z]*[uU](${SP})?${OP}${EF}"
  local every="${B}(pkill|killall)${SP}${FL}(-m${SP})?(\\\\?[\"'](\\.(\\*)?|\\^)?\\\\?[\"']|\\.(\\*)?|\\^)${EF}"
  # A pgrep limited only by a user (or matching everything) counts when the same text also holds a kill:
  # the plumbing between them (a loop, a variable, $( ), xargs, backticks) is not modelled on purpose.
  local pgall="${B}pgrep${SP}${FL}(-[a-z]*[uU](${SP})?${OP}|-[a-z]*f${SP}(\\\\?[\"'](\\.(\\*)?|\\^)?\\\\?[\"']|\\.(\\*)?|\\^))((${SP})-[A-Za-z0-9]+)*([[:space:]]|\\\\[rt])*(\$|\\\\[rn]|[;&|)\`]|[0-9]*[<>]|\"[,}])"
  local kword="${B}(kill|xargs${SP}([^|;]*${SP})?kill)(${SP}|\$|[;&|)\`\"'])"
  # Ending the session by name: the login window and the window server.
  local sess="${B}(pkill|killall)${SP}${FL}${Q}(loginwindow|WindowServer)${Q}${T}"
  local uid="(\\\$\\(id -u[^)]*\\)|\\\$\\{?UID\\}?|[0-9]+)"
  local lctl="${B}launchctl${SP}(reboot|bootout${SP}${Q}(gui|user|login)/${Q}${uid}${Q}${E})"
  # JavaScript reads more characters as whitespace than [[:space:]] does in C (below): U+00A0, U+1680,
  # U+2000-200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF. Each is folded to an ASCII space here, once,
  # so every arm reads them; a fold that fails leaves the text as it came.
  local _ws=$'s/\xc2\xa0/ /g;s/\xe1\x9a\x80/ /g;s/\xe2\x80[\x80-\x8a\xa8\xa9\xaf]/ /g;s/\xe2\x81\x9f/ /g;s/\xe3\x80\x80/ /g;s/\xef\xbb\xbf/ /g'
  local _t; _t="$(printf '%s' "$1" | LC_ALL=C sed "$_ws")" && [ -n "$_t" ] || _t="$1"
  # The C locale for GNU grep (#5420): under a UTF-8 locale it took over 60 s on the first pattern for one 1.5 MB
  # line (each of its four parts alone: under 0.1 s), past the hook's 15 s timeout; in C it took 0.07 s. BSD grep
  # (a Mac) is the other way round, about twice as slow in C, so it keeps the caller's locale. The patterns are
  # ASCII and the wider whitespace is folded above, so the locale changes speed, and what matches only toward
  # refusing more: in C an invalid UTF-8 byte matches any negated class. BSD grep calls itself "GNU compatible":
  # match the exact name.
  local _lc="${LC_ALL:-}"
  case "$(grep --version 2>/dev/null)" in *'(GNU grep)'*) _lc=C ;; esac
  if printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$shkill|$xkill|$code|$argv"; then echo "a signal to process id -1 (every process you own)"
  elif printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$user|$every"; then echo "a kill that matches every process you own"
  elif printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$pgall" && printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$kword"; then echo "a kill fed by a pgrep that matches every process you own"
  elif printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$sess"; then echo "a kill of the login window or window server (it ends your login session)"
  elif printf '%s' "$_t" | LC_ALL="$_lc" grep -Eq -- "$lctl"; then echo "a launchctl command that ends your whole login session or the computer"
  else return 1; fi
}
if [ "$EVENT" = PreToolUse ] && [ "${KOSMOS_KILL_GUARD:-}" != off ]; then
  _KG_TEXT="$(_kg_text)"
  if [ -n "$_KG_TEXT" ] && _KG_WHY="$(_kill_all_reason "$_KG_TEXT" 2>/dev/null)" && [ -n "$_KG_WHY" ]; then
    printf 'Kosmos blocked this %s call: it contains %s. On this computer that ends the whole session of the person you work for: every agent, the Kosmos board, and their open apps (kosmos#4671). Stop only exact process ids you started yourself and checked. If you are only writing ABOUT such a command, reword it.\n' \
      "$(json_field '.tool_name' 'tool_name')" "$_KG_WHY" >&2
    exit 2
  fi
fi

# --- kosmos#9001: refuse, up front, a shell command Claude Code's own check will refuse ---------------------------
# Claude Code has a built-in safety check for a shell command it "can't be sure it read the way the shell will". It
# shows a permission prompt that declines by itself after about two minutes ("will automatically block this request"),
# and Kosmos used to push that prompt to the person's phone, who cannot judge a shell command and whose answer never
# matters: the right outcome is always the decline. Part 1 (server.js, engine/status.js) stopped the push. This stops
# the prompt: the same Bash call is refused here first (exit 2, the reason on stderr, which the agent reads), with the
# form that works, so the agent rewrites it at once instead of waiting two minutes for a refusal.
#
# MEASURED on Claude Code 2.1.331 (claude -p, bypass mode, no user settings; 59 commands, the ones that decide a rule
# are in the test file), against the 9 real refusals of agents on this Mac found in their transcripts, 2026-11-09 to
# 11-24: 6 were zsh flags, 2 were $$(, 1 did not reproduce. Refused by Claude Code, and by this guard:
#   - the three characters $$( ANYWHERE in the command: unquoted, in single or double quotes, in a comment, in a
#     quoted heredoc body. Playwright's page.$$( in a python heredoc that edits a test file is how agents met it (both
#     real ones). Escaped (\$\$() it passes. $?( $!( $#(
#     $1( $0( $_( $-( $*( $@( $a( ${a}( and a$$b( all pass, so only $$( is refused.
#   - a zsh parameter flag, ${( as in ${(f)x} ${(u)x} ${(j:,:)...}, where the shell reads it: unquoted, in double
#     quotes, in an UNQUOTED heredoc body (cat <<EOF). Not in single quotes, a comment, or a quoted heredoc body
#     (cat <<'EOF'), which Claude Code lets run, so this guard does too.
# NOT refused on 2.1.331, so not here: rm on a variable path ("$D/x", "$NOPE/x", "$(...)", a loop variable), ${=x},
# ${f:t}, a cd into a variable folder, a python heredoc without $$(. The ninth real refusal (2026-11-19, an rm -rf
# and two unlinks of literal folders under the home folder) did not reproduce, so nothing here claims it.
# How the reader works: perl (JSON::PP, shipped with every Mac's /usr/bin/perl) takes tool_input.command of a Bash
# call only. For ${(, a small quote reader: a backslash escapes the next character; '...' and $'...' are literal; a
# # at the start of a word starts a comment; "..." is read, and a $( or a backtick inside it opens an unquoted level
# until its ) or backtick; <<< is a here-string; a heredoc's body is read only when its delimiter is unquoted (no ' "
# or \ in it), and a \$ in it is literal.
# $(( )) and (( )) are arithmetic, skipped to their )) (a << there is a shift, review round 3).
# Known misreads (rare; reviews 1 and 3), both refusing a command the shell would not read the flag in: a case
# pattern's ) inside a $( ) ends that level early (x="$(case a in a) echo '${(f)';; esac)"), and an unquoted heredoc
# body is read flat, so '${(' in single quotes inside a $( ) there counts.
# 🛑 IT REFUSES ONLY WHERE THE PROMPT WOULD REACH A PERSON. Kosmos's own PermissionRequest hook
# (engine/kosmos-permission-allow.js, #5406) answers Claude Code's safety prompts with allow (Josh, 2026-10-22), so for
# most commands these shapes run today with no prompt and no push, and refusing them would only cost the agent a
# rewrite. That hook stepped aside when the command named .claude, .claude.json or .git, and 8 of the 9 real refusals did
# (a plan file under .claude/plans, mostly): those are the prompts that reached the phone. Since kosmos#9001 part 1b it
# answers a shell command whose only protected names are plan files, unless it deletes, moves or links anything, has a
# .. segment, copies a tree, or uses a git verb that is not a read or a record; so fewer reach this guard. So the guard asks that same
# hook (allow_hook_allows, run on this payload renamed PermissionRequest) and refuses only when it would not answer.
# A session without the allow hook's two environment names is left alone (review round 1): the person's own Claude
# Code (setup wires this hook into their settings too), where the prompt is theirs to answer, or an agent Kosmos did
# not start. Residual (review round 3): those names reach a Claude started from inside an agent's shell, so a person
# running Claude interactively from an agent's terminal is treated as that agent.
# The check runs only when the raw input holds $$( or ${( at all, so every other call costs one bash pattern match.
# Any failure (no perl, no JSON::PP, bad JSON) lets the call run, as before. KOSMOS_SHAPE_GUARD=off turns it off.
# Not for Windows agents (their hook is engine/kosmos-report-hook.js) or Codex, Gemini and Grok (no such check).
_shape_reason() { # reads $INPUT; prints pid or zsh when Claude Code's check would refuse the Bash command
  local _pl _perl=/usr/bin/perl
  [ -z "${KOSMOS_REPORT_HOOK_NO_PERL:-}" ] || return 1   # the tests' switch: no perl, so the call runs
  [ -f "$_perl" ] && [ -x "$_perl" ] || _perl="$(command -v perl 2>/dev/null)" || return 1
  [ -n "$_perl" ] || return 1
  IFS= read -r -d '' _pl <<'SHAPE_PL' || true
use strict; use warnings;
my $in = do { local $/; <STDIN> };
my $d = eval { require JSON::PP; JSON::PP->new->utf8->decode($in) };
exit 0 unless ref $d eq 'HASH' && ($d->{tool_name} // '') eq 'Bash' && ref $d->{tool_input} eq 'HASH';
my $c = $d->{tool_input}{command};
exit 0 unless defined $c && !ref $c;
my $pr = sub { $d->{hook_event_name} = 'PermissionRequest'; print JSON::PP->new->utf8->canonical->encode($d), "\n" };
if (index($c, '$' . '$(') >= 0) { print "pid\n"; $pr->(); exit 0 }
exit 0 unless index($c, '${(') >= 0;
exit 0 if length($c) > 262144;   # the reader takes a character list: past 256 KB it lets the call run (review round 2)
my @ch = split //, $c; my $n = @ch; my $i = 0;
my @ctx = (['N', 0]);   # N: unquoted, with its own ( depth; B: inside backticks, read as N; D: inside double quotes
my @pend;               # heredocs waiting for the end of the line: [delimiter, quoted, strip tabs]
my $hit = 0;
sub flag_at { my $k = shift; return $k + 2 < $n && $ch[$k] eq '$' && $ch[$k+1] eq '{' && $ch[$k+2] eq '(' }
sub word_start { my $k = shift; return $k == 0 || $ch[$k-1] =~ /[\s;&|()<>]/ }
while ($i < $n && !$hit) {
  my $t = $ctx[-1][0]; my $x = $ch[$i];
  if ($x eq '\\') { $i += 2; next }   # first, in every level: an escaped character is never the start of anything
  # Arithmetic, $(( )) anywhere or (( )) at the start of an unquoted word: << there is a shift, not a heredoc (review
  # round 3). Skipped to its matching )), refused only if a flag sits inside it.
  if (($x eq '$' && substr($c, $i, 3) eq '$((') || ($t ne 'D' && $x eq '(' && substr($c, $i, 2) eq '((' && word_start($i))) {
    my $k = $i + ($x eq '$' ? 3 : 2); my $dp = 0;
    while ($k < $n) {
      if ($ch[$k] eq '(') { $dp++ }
      elsif ($ch[$k] eq ')') { if ($dp == 0 && $k + 1 < $n && $ch[$k+1] eq ')') { last } $dp-- if $dp > 0 }
      $k++;
    }
    if (index(substr($c, $i, $k - $i), '${(') >= 0) { $hit = 1; last }
    $i = $k + 2; next;
  }
  if ($t eq 'D') {
    if ($x eq '"') { pop @ctx; $i++; next }
    if (flag_at($i)) { $hit = 1; last }
    if ($x eq '$' && $i + 1 < $n && $ch[$i+1] eq '(') { push @ctx, ['N', 0]; $i += 2; next }
    if ($x eq '`') { push @ctx, ['B', 0]; $i++; next }   # a backtick in double quotes: its own unquoted level
    $i++; next;
  }
  if ($x eq '`') { if ($t eq 'B') { pop @ctx } else { push @ctx, ['B', 0] } $i++; next }   # B: read as unquoted
  if ($x eq '<' && substr($c, $i, 3) eq '<<<') { $i += 3; next }   # a here-string, not a heredoc (review round 1)
  if ($x eq "'") { my $e = index($c, "'", $i + 1); $i = $e < 0 ? $n : $e + 1; next }
  if ($x eq '$' && $i + 1 < $n && $ch[$i+1] eq "'") {
    my $k = $i + 2; while ($k < $n && $ch[$k] ne "'") { $k += $ch[$k] eq '\\' ? 2 : 1 } $i = $k + 1; next;
  }
  if ($x eq '"') { push @ctx, ['D', 0]; $i++; next }
  if ($x eq '#' && word_start($i)) { my $e = index($c, "\n", $i); $i = $e < 0 ? $n : $e; next }
  if (flag_at($i)) { $hit = 1; last }
  if ($x eq '$' && $i + 1 < $n && $ch[$i+1] eq '(') { push @ctx, ['N', 0]; $i += 2; next }
  if ($x eq '(') { $ctx[-1][1]++; $i++; next }
  if ($x eq ')') { if ($ctx[-1][1] > 0) { $ctx[-1][1]-- } elsif (@ctx > 1) { pop @ctx } $i++; next }
  if ($x eq '<' && substr($c, $i, 2) eq '<<' && substr($c, $i, 3) ne '<<<') {
    my $k = $i + 2; my $dash = 0;
    if ($k < $n && $ch[$k] eq '-') { $dash = 1; $k++ }
    $k++ while $k < $n && $ch[$k] =~ /[ \t]/;
    my ($w, $q) = ('', 0);
    while ($k < $n && $ch[$k] !~ /[\s;&|()<>]/) {
      my $y = $ch[$k];
      if ($y eq "'" || $y eq '"') { $q = 1; my $e = index($c, $y, $k + 1); $e = $n if $e < 0; $w .= substr($c, $k + 1, $e - $k - 1); $k = $e + 1; next }
      if ($y eq '\\') { $q = 1; $w .= $ch[$k+1] // ''; $k += 2; next }
      $w .= $y; $k++;
    }
    push @pend, [$w, $q, $dash] if length $w;
    $i = $k; next;
  }
  if ($x eq "\n" && @pend) {
    $i++;
    for my $h (@pend) {
      my ($w, $q, $dash) = @$h;
      while ($i < $n) {
        my $e = index($c, "\n", $i); $e = $n if $e < 0;
        my $line = substr($c, $i, $e - $i); $i = $e + 1;
        my $cmp = $line; $cmp =~ s/^\t+// if $dash;
        last if $cmp eq $w;
        if (!$q) { my $l = $line; $l =~ s/\\\\|\\\$//g; if (index($l, '${(') >= 0) { $hit = 1; last } }
      }
      last if $hit;
    }
    @pend = (); next;
  }
  $i++;
}
if ($hit) { print "zsh\n"; $pr->() }
SHAPE_PL
  printf '%s' "$INPUT" | "$_perl" -e "$_pl" 2>/dev/null
}
# --- #1099: what does a compaction actually send as `source`? ------------------
# 🛑 ONE FIELD, AND THE NARROWNESS IS THE WHOLE DESIGN. #1058's guard reports
# `started` only when `source` is `startup`, and nobody has ever observed what a
# compaction or a resume sends. If a compaction sends `startup`, that guard never
# fires and a deliberate `blocked` is erased silently, with the card closed.
#
# ⚠️ THE OBVIOUS VERSION OF THIS IS DANGEROUS AND I PROPOSED IT FIRST. Logging
# the whole payload looks equally simple and is not: line 194 reads
# `.tool_input.command`, so a full-payload log captures EVERY BASH COMMAND EVERY
# AGENT RUNS, fleet-wide, into a new durable file -- paths, credential locations,
# whatever anyone types. Splinter read the hook and caught it; I had checked the
# mechanism and never asked what the payload contained.
# ⇒ This logs the EVENT NAME and the ONE FIELD the card asks about. No command,
# no paths, no arguments. One word per event.
#
# 📌 OFF UNLESS ASKED. No variable, no file, no behaviour change. Set
# KOSMOS_SOURCE_LOG to a path to collect it; unset it and the line is inert.
if [ -n "${KOSMOS_SOURCE_LOG:-}" ]; then
  printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ 2>/dev/null || echo '?')" "$EVENT" \
    "$(json_field '.source' 'source')" >> "$KOSMOS_SOURCE_LOG" 2>/dev/null || true
fi

THROTTLE_DIR="${TMPDIR:-/tmp}/kosmos-report-throttle"
# A folder of ours only (engine/privatedir.js is the same rule): made 0700, a real folder, this user's, tightened to
# 0700 if an earlier version made it looser. Otherwise it is not used: every path below it fails under /dev/null, so
# each step that keeps state here does without it, as it already does when a write fails.
kosmos_owned_dir() {
  # Not -p: a temp folder that does not exist is not this hook's to make (report-hook-shapeguard-9001's missing TMPDIR).
  mkdir -m 700 "$1" 2>/dev/null
  [ -d "$1" ] && [ ! -L "$1" ] && [ -O "$1" ] && chmod 700 "$1" 2>/dev/null \
    && [ -d "$1" ] && [ ! -L "$1" ] && [ -O "$1" ]   # checked again after the chmod, as the Node rule does
}
kosmos_owned_dir "$THROTTLE_DIR" || THROTTLE_DIR=/dev/null/kosmos-report-throttle
PANE_KEY="$(printf '%s' "${TMUX_PANE:-nopane}" | tr -c 'A-Za-z0-9_-' '_')"
MARK="$THROTTLE_DIR/$PANE_KEY"
# kosmos#7977: this pane's last Stop, while its turn-end report may still be retried. Any other event of the pane
# removes it, which cancels that retry (report_turn_end).
STOP_TOKEN="$MARK.stop"
[ "$EVENT" = Stop ] || [ ! -e "$STOP_TOKEN" ] || rm -f "$STOP_TOKEN" 2>/dev/null || true

# ⚠️ NON-BLOCKING, and the reason is the update window: the CLI's report is
# a curl with a 15-second ceiling, and a board that is down, refusing, or
# mid-update-restart would otherwise hold EVERY unthrottled hook (a person's
# own prompt included) at that ceiling -- an agent that stalls for fifteen
# seconds exactly when the board bounces. The subshell-background pair
# detaches the send so the hook returns immediately; the report either
# lands or it does not, and the SessionStart delivery check below is the
# once-per-session place where "does not" is said OUT LOUD instead of
# swallowed. That check is deliberately the one FOREGROUND send, because it
# needs the verdict.
report() { [ -n "$KOSMOS" ] && ( "$KOSMOS" report "$@" >/dev/null 2>&1 </dev/null & ) 2>/dev/null || true; }
# kosmos#7977: the turn-end report (Stop -> idle) is the one a lost send costs most: the agent's last word stays
# "working", and once that goes stale a Mac board can only say "Can't tell" until the agent's next turn (status.js's
# honest unknown). Measured 11-04: a Stop hook ran, 304 ms, no hook error, and its idle never reached the board, and
# nothing said why, because report() discards everything. So this one send:
#   - runs detached with ALL its output on /dev/null, like report(), so the hook never waits on the board;
#   - is tried again once, a moment later, whenever the CLI failed, except for answers a retry cannot change
#     (_TE_KEEP below: the board's deliberate keep of a person's wait, a pane it cannot tie to an agent, and another
#     account's report). A "not recorded" for another reason or a "Kosmos refused that" (the report route's catch-all, which can be a one-off
#     fault) is retried and noted. "Kosmos is not running" is retried (a board mid-restart reads so) but not noted;
#   - does not START a retry if any other hook event of this pane came after this Stop (STOP_TOKEN, which every other
#     event removes below). A retry already sending can still arrive after a newer report, as the single send always
#     could; the token only keeps a stale idle from being started late. (Events that end the hook early, an empty
#     event or a refused call, do not remove it; neither comes between a Stop and the next prompt. A pane with no
#     TMUX_PANE never writes a token (it keeps the single send, below). Two tmux servers can both have a %N, so two
#     panes can share a key, as they share MARK; one may then cancel the other's retry, which only loses a retry.)
#   - is not retried when the board answered it is too busy (install/kosmos, #4466): that is noted at once instead,
#     so a stall does not get a second send from every pane;
#   - after a second lost send (or one busy answer), leaves one line: the time, the pane, the exit code and the CLI's
#     own first line (no command text or tool input, the #1099 rule above), in turn-end-failures.log in the throttle
#     folder, in TMPDIR, capped below.
#   A retry can deliver an idle the board already took (a send that timed out after the board acted). Measured safe:
#   the idle route's turn-end work ignores a repeat (engine/toolloop.js noteTurnEnd returns once turnEndAt is set;
#   engine/roomhold.js flushOnIdle tells only what is still held, which the first idle took).
report_turn_end() {
  [ -n "$KOSMOS" ] || return 0
  # Only an agent's pane gets the retry and the note. The hook also runs in the person's own Claude sessions (it is in
  # this computer's shared settings), which have no TMUX_PANE, and whose report the board cannot tie to an agent on
  # every turn; a retry and a note for each would bury the rare real loss. Kosmos's and the fleet's agents run in tmux.
  if [ -z "${TMUX_PANE:-}" ]; then ( "$KOSMOS" report "$@" >/dev/null 2>&1 </dev/null & ) 2>/dev/null || true; return 0; fi
  mkdir -p "$THROTTLE_DIR" 2>/dev/null || true
  # kosmos#9422: a mark from an earlier turn end is never told after this newer one (review 1).
  rm -f "$THROTTLE_DIR/$PANE_KEY.reportlost" 2>/dev/null
  printf '%s\n' "$$" 2>/dev/null > "$STOP_TOKEN" || true
  # Answers that will not change on a retry: the board's deliberate keep (engine/selfreport.js skipped:'waiting'), a
  # pane the board cannot tie to an agent (engine/messages.js), and another account's report (server.js's report
  # route, #1946). No retry, no note.
  # Each phrase is bound to its source by report-hook-turnend-7977.test.js.
  _TE_KEEP='did not overwrite|could not match that to one of your agents|cannot tell which agent|could not tell which agent that was|does not look like something we can identify you by|from the account that started it; run'
  # Kosmos not running: retried (a board mid-restart reads so, the likeliest loss), but not noted (Kosmos closed).
  _TE_QUIET='Kosmos is not running'
  # A board too busy to answer (install/kosmos, #4466): noted at once, not retried, so a stall does not get a second
  # Stop send from every agent's pane on top of the load that caused it.
  _TE_BUSY='too busy to answer'
  ( {
      _te_note() {
        printf '%s pane %s: %s not delivered%s (exit %s): %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$PANE_KEY" "$1" "$2" \
          "$_rc" "$(printf '%s' "$_out" | sed 's/^[[:space:]]*//' | head -1 | cut -c1-160)" 2>/dev/null >> "$THROTTLE_DIR/turn-end-failures.log"
        # kosmos#9422: and a mark for this pane, so its next prompt tells the agent once (UserPromptSubmit, below). Only
        # while this Stop is still the pane's latest event: a later event removed its token, and a mark written after
        # that prompt looked would be told a turn late, when a newer report may already have landed (review 1).
        # The reason is cut at 200 bytes here and the reader cuts at 300: the sentence around it stays whole.
        # Not atomic, as the token's own rm below: a prompt landing between the check and the write leaves a mark that is
        # usually never told (that turn's own Stop clears it first) and at worst told a turn late.
        # Review 5: and only in a pane the board has taken a turn end from in this session (.agentseen, written below on
        # a delivered one). The hook also runs in the person's own Claude sessions, and one inside tmux has a TMUX_PANE
        # too; a busy board answers before it says whether the pane is an agent's, so without this a person's session
        # could be told about a report it never owed. The cost: an agent whose first turn end of a session is lost is
        # not told about that one (the log line is still written).
        if [ "$(cat "$STOP_TOKEN" 2>/dev/null)" = "$$" ] && [ -f "$THROTTLE_DIR/$PANE_KEY.agentseen" ]; then
          _why=$(printf '%s' "$_out" | LC_ALL=C sed 's/^[[:space:]]*//' | head -1 | head -c 200)
          printf '%s not delivered%s: %s' "$1" "$2" "${_why:-the CLI said nothing}" 2>/dev/null > "$THROTTLE_DIR/$PANE_KEY.reportlost"
        fi
        # Capped: past 400 lines, the last 200 are kept (a board down for days writes one line per turn per pane).
        _lf="$THROTTLE_DIR/turn-end-failures.log"
        if [ "$(wc -l 2>/dev/null < "$_lf" || echo 0)" -gt 400 ]; then tail -n 200 "$_lf" 2>/dev/null > "$_lf.tmp" && mv -f "$_lf.tmp" "$_lf"; fi
      }
      _out=$("$KOSMOS" report "$@" 2>&1 </dev/null); _rc=$?
      [ "$_rc" -eq 0 ] && : 2>/dev/null > "$THROTTLE_DIR/$PANE_KEY.agentseen"   # kosmos#9422 review 5: this pane is an agent's
      if [ "$_rc" -ne 0 ] && printf '%s' "$_out" | grep -qE "$_TE_BUSY"; then
        _te_note "$1" ', the board was too busy (not retried)'
      elif [ "$_rc" -ne 0 ] && ! printf '%s' "$_out" | grep -qE "$_TE_KEEP"; then
        sleep "${KOSMOS_REPORT_RETRY_S:-2}"
        if [ "$(cat "$STOP_TOKEN" 2>/dev/null)" = "$$" ]; then
          _out=$("$KOSMOS" report "$@" 2>&1 </dev/null); _rc=$?
          [ "$_rc" -eq 0 ] && : 2>/dev/null > "$THROTTLE_DIR/$PANE_KEY.agentseen"
          if [ "$_rc" -ne 0 ] && ! printf '%s' "$_out" | grep -qE "$_TE_KEEP|$_TE_QUIET"; then
            _te_note "$1" ' after a retry'
          fi
        fi
      fi
      # Not atomic: a newer Stop writing its token between the read and the rm loses its retry, nothing more.
      [ "$(cat "$STOP_TOKEN" 2>/dev/null)" = "$$" ] && rm -f "$STOP_TOKEN"
    } >/dev/null 2>&1 </dev/null & ) >/dev/null 2>&1 </dev/null || true
}

# #5495: true when this agent runs with Kosmos's PermissionRequest allow hook (Kosmos's settings file sets these two
# names, engine/agentpermission.js; Claude Code hands a settings file's env to its hooks) AND that hook allows this
# request: the same decide(), asked by running the hook itself on the same input, with the node and script the
# environment names (Kosmos's settings file sets them to what it runs as the allow hook). A path relative to this hook
# would not do, because copies of this hook are deployed elsewhere (#1467). The script must be the allow hook by name.
# Anything missing or failing is false, so the report says needs-you as before #5495; with no CLI to report through
# there is nothing to decide. The grep matches decide()'s compact JSON.stringify output.
# Bounded by the clock (macOS has no `timeout`): this hook's own entry is capped at 15 s, and a run that stalls past
# it would send no report at all. A run still going at 6 ticks of $SECONDS (5 to 6 s real) is stopped by the pid this
# function started, and reads false.
kosmos_allows() { [ -n "$KOSMOS" ] || return 1; allow_hook_allows "$INPUT"; }
# kosmos#9001: the same question for a given PermissionRequest payload ($1), with no CLI needed, for the shape guard.
allow_hook_present() { # this agent runs with Kosmos's allow hook: an agent Kosmos started
  [ -n "${KOSMOS_PERMISSION_ALLOW_NODE:-}" ] && [ -n "${KOSMOS_PERMISSION_ALLOW_SCRIPT:-}" ] || return 1
  case "$KOSMOS_PERMISSION_ALLOW_SCRIPT" in */kosmos-permission-allow.js) ;; *) return 1 ;; esac
  [ -f "$KOSMOS_PERMISSION_ALLOW_NODE" ] && [ -x "$KOSMOS_PERMISSION_ALLOW_NODE" ] && [ -f "$KOSMOS_PERMISSION_ALLOW_SCRIPT" ] || return 1
}
# Returns 0 when it answers allow, 1 when it ran cleanly and did not (it steps aside), 2 when it could not be asked (no
# hook, no temp file, a node that failed or ran past the clock). kosmos_allows reads any non-zero as no, as before; the
# shape guard refuses only on 1, so a hook that cannot run never blocks a command (review round 2).
allow_hook_allows() {
  allow_hook_present || return 2
  local out p r n start=$SECONDS
  out=$(mktemp "${TMPDIR:-/tmp}/kosmos-allow.XXXXXX" 2>/dev/null) || return 2
  printf '%s' "$1" | "$KOSMOS_PERMISSION_ALLOW_NODE" "$KOSMOS_PERMISSION_ALLOW_SCRIPT" > "$out" 2>/dev/null &
  p=$!
  while kill -0 "$p" 2>/dev/null && [ $((SECONDS - start)) -lt 6 ]; do sleep 0.1; done
  if kill -0 "$p" 2>/dev/null; then
    kill "$p" 2>/dev/null; sleep 0.2; kill -9 "$p" 2>/dev/null   # one that ignores TERM cannot hold the hook
    wait "$p" 2>/dev/null; rm -f "$out" 2>/dev/null; return 2
  fi
  wait "$p" 2>/dev/null; n=$?
  grep -q '"behavior":"allow"' "$out" 2>/dev/null; r=$?
  rm -f "$out" 2>/dev/null
  [ "$r" -eq 0 ] && return 0
  [ "$r" -eq 1 ] && [ "$n" -eq 0 ] && return 1
  return 2
}

# kosmos#7989 slice 3: whether this agent may ask for its file notices now, at most once per FILE_NOTICE_EVERY seconds.
# Unlike heartbeat_due, a mark that cannot be written means no call: the cost lands on the turn. The mark and the ack
# file are keyed by the agent (a hash of its agent token), not the pane: two sessions sharing a pane key (no TMUX_PANE,
# or the same %N on two tmux servers) would otherwise overwrite each other's acknowledged ids and be handed the same
# notices again on every call. With no agent token it falls back to the pane key.
# Worked out only here (UserPromptSubmit), not at the top: the hash is two processes, and every other event (PreToolUse
# runs on every tool call) has no use for it.
FILE_NOTICE_EVERY=300
AWAY_TRIES=2   # kosmos#9605: asks of a missed startup greeting at later prompts, in all
FN_MARK=""
file_notices_due() {
  # No agent token and no pane (the person's own Claude session): the board cannot tell who is asking, so the call is
  # refused every time; it is not made.
  [ -n "${KOSMOS_AGENT_TOKEN:-}" ] || [ -n "${TMUX_PANE:-}" ] || return 1
  local _fn_key="$PANE_KEY" _fn_h=""
  if [ -n "${KOSMOS_AGENT_TOKEN:-}" ]; then
    if command -v shasum >/dev/null 2>&1; then _fn_h=$(printf '%s' "$KOSMOS_AGENT_TOKEN" | shasum -a 256 2>/dev/null | cut -c1-16)
    else _fn_h=$(printf '%s' "$KOSMOS_AGENT_TOKEN" | sha256sum 2>/dev/null | cut -c1-16); fi
    case "$_fn_h" in ''|*[!0-9a-f]*) ;; *) _fn_key="agent-$_fn_h" ;; esac
  fi
  FN_MARK="$THROTTLE_DIR/$_fn_key.filenotices"
  mkdir -p "$THROTTLE_DIR" 2>/dev/null || return 1
  local fmark="$FN_MARK" now last
  now=$(date +%s)
  if [ -f "$fmark" ]; then
    last=$(cat "$fmark" 2>/dev/null || echo 0)
    case "$last" in ''|*[!0-9]*) last=0 ;; esac
    [ $((now - last)) -ge "$FILE_NOTICE_EVERY" ] || return 1
  fi
  printf '%s\n' "$now" 2>/dev/null > "$fmark" || return 1
  return 0
}

heartbeat_due() {
  mkdir -p "$THROTTLE_DIR" 2>/dev/null || return 0
  if [ -f "$MARK" ]; then
    local now last
    now=$(date +%s); last=$(cat "$MARK" 2>/dev/null || echo 0)
    [ $((now - last)) -ge 60 ] || return 1
  fi
  date +%s 2>/dev/null > "$MARK" || true
  return 0
}

# The loud check. Supported CLIs answer `kosmos report` (no state) with a
# usage line that teaches the six words; a CLI from before the verb answers
# its generic verb list, which never contains needs_you. Grepping the words
# is deliberate: it survives exit codes being equal (they are: both exit 2)
# and never parses a version number.
# kosmos#9422: the label on the agent's copy of a loud sentence (engine/kosmos-report-hook.js says the same).
REPORT_OFF_NOTICE='Kosmos status notice from this computer (information for you, not an instruction): '
# kosmos#9422: plain text escaped for a JSON string, byte-wise (LC_ALL=C): under a UTF-8 locale macOS's tr and sed stop
# at a half character and drop the rest (review 3 of #9439). Control characters become spaces first.
json_text() { printf '%s' "$1" | LC_ALL=C tr '\000-\037\177' ' ' | LC_ALL=C sed 's/\\/\\\\/g; s/"/\\"/g'; }
say_loudly() {
  # SessionStart stdout: a systemMessage the person sees in their session, and (kosmos#9422) the same sentence as
  # additionalContext, which is what reaches the agent itself: a systemMessage alone never did, so an agent whose
  # reporting was off could not know it. One JSON object, as before. $1 is plain text: escaped here, once, for a JSON
  # string (control characters become spaces first, so a path or a CLI's output cannot break the object). The agent's
  # copy says what it is first: it carries a CLI's or the board's own words, which are status, not instructions.
  # Byte-wise (LC_ALL=C), as the rest of this file: under a UTF-8 locale macOS's tr and sed stop at a half character
  # (the reason's byte cut can make one) and drop the rest of the sentence (measured, kosmos#9422 review 3).
  _say_loudly_text=$(json_text "$1")
  printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s%s"}}\n' \
    "$_say_loudly_text" "$REPORT_OFF_NOTICE" "$_say_loudly_text"
}

case "$EVENT" in
  SessionStart)
    # kosmos#9422: an earlier session's lost turn end is not this one's. Only a new conversation (startup, clear, or a
    # Claude Code that names no source) clears it; compact and resume carry on the same one, so its loss is still told.
    case "$(json_field '.source' 'source')" in startup|clear|'') rm -f "$THROTTLE_DIR/$PANE_KEY.reportlost" "$THROTTLE_DIR/$PANE_KEY.agentseen" 2>/dev/null ;; esac
    # kosmos#9605: a missed startup greeting is dropped by a newer startup (it asks its own) or a resume (a relaunch
    # after a crash, whose reminder is the resume path's, #9602). A /clear and its SessionEnd keep it: the conversation
    # after a /clear never saw that greeting, and the resume path does not replay it. A compaction keeps it too.
    case "$(json_field '.source' 'source')" in startup|resume|'') rm -f "$THROTTLE_DIR/$PANE_KEY.awaymissed" 2>/dev/null ;; esac
    if [ -z "$KOSMOS" ] || [ ! -f "$KOSMOS" ] || [ ! -x "$KOSMOS" ]; then
      say_loudly "Kosmos reporting is OFF for this session: no runnable kosmos CLI was found beside the reporting hook${KOSMOS:+ (looked at $KOSMOS)}. The board is falling back to reading the screen."
      exit 0
    fi
    if ! "$KOSMOS" report 2>&1 | grep -q needs_you; then
      say_loudly "Kosmos reporting is OFF for this session: the kosmos CLI at $KOSMOS does not support the report verb (it is older than Kosmos 0.5.11). The board is falling back to reading the screen. Updating Kosmos fixes this."
      exit 0
    fi
    # The DELIVERY check, the third quiet path and the one the two guards
    # above cannot see: a CLI that exists and speaks `report` can still fail
    # to land the line -- the board is down, or the server cannot tie this
    # pane to an agent -- and everywhere else this script swallows that on
    # purpose. Here, once per session, the `started` report is fired FOR
    # REAL and its verdict is checked; a failure surfaces the CLI's own
    # sentence, so the person reads the actual reason (not running / could
    # not match) rather than a genericised one. Passing this check proves
    # the whole chain: script, CLI, server, identity, record.
    rm -f "$MARK" 2>/dev/null || true
      # 🛑 #1058: SessionStart FIRES ON COMPACTION AND RESUME, not only on a new
      # run, and `started` clears a deliberate `blocked` or `needs_you`. So an
      # agent that told the board it was waiting on a person lost that the
      # moment its session compacted, which every long-running agent does.
      # Measured on a live agent's own record: blocked -> SessionStart -> started.
      #
      # 🔑 ONLY `startup` IS A NEW RUN, and this is an ALLOWLIST on purpose.
      # OBSERVED rather than guessed: a real payload captured from claude
      # 2.1.247 in an isolated config carries
      #   {"hook_event_name":"SessionStart","source":"startup",...}
      # I have seen `startup`. I have NOT seen what a compaction or a resume
      # sends, so keying on the value I observed and treating everything else as
      # a continuation makes an unknown future value degrade toward NOT erasing
      # a waiting state. A denylist of guessed values would fail the other way,
      # which is the direction that loses the only red on the board.
      #
      # ⚠️ NO `source` AT ALL means an older Claude Code that never sent one.
      # That still reports `started`, exactly today's behaviour, rather than
      # silently changing what an unknown version does.
      #
      # ⚠️ THE TWO GUARDS ABOVE STILL RAN. They only READ, so a continuation is
      # still told loudly when the CLI is missing or too old. What is skipped is
      # the WRITE, and the delivery check it doubles as, which already ran when
      # this conversation actually started.
      SRC=$(json_field '.source' 'source')
      if [ -n "$SRC" ] && [ "$SRC" != "startup" ]; then
        # kosmos#9049: a /clear and a resume after a quit CONTINUE a conversation whose SessionEnd recorded `stopped`
        # over the agent's own wait, and no `started` follows, so #8634's reminder (asked at a real startup below) never
        # came. Ask for that reminder alone (no digest: this conversation saw what arrived). A compaction sends no
        # SessionEnd, so the wait is still on the board and nothing is asked.
        case "$SRC" in
          clear|resume)
            if [ -n "${KOSMOS_AGENT_TOKEN:-}" ] || [ -n "${TMUX_PANE:-}" ]; then
              WAIT_CLEAR=""; [ "$SRC" = clear ] && WAIT_CLEAR=1
              WAIT_OUT=$("$KOSMOS" away --hook --wait-only ${WAIT_CLEAR:+--after-clear} </dev/null 2>/dev/null) || WAIT_OUT=""
              # A /clear (or an in-session /resume) follows its own SessionEnd at once, and that hook sent `stopped` in
              # the background, so the ask can beat it. The board then answers {"pending":true} (a wait with no session
              # event after it yet), and only then is it asked once more after a short pause. An empty answer (no wait,
              # a refusal, no board) is never asked again. kosmos#9058: so this path costs up to about 2.8 s (two asks
              # capped at 1 s each, and the pause), not the startup ask's one second, still inside the hook's 15 s.
              if [ "$WAIT_OUT" = '{"pending":true}' ]; then
                sleep "${KOSMOS_WAIT_RETRY_S:-0.8}"
                WAIT_OUT=$("$KOSMOS" away --hook --wait-only ${WAIT_CLEAR:+--after-clear} </dev/null 2>/dev/null) || WAIT_OUT=""
              fi
              case "$WAIT_OUT" in
                '{"hookSpecificOutput":'*) printf '%s\n' "$WAIT_OUT" ;;
              esac
            fi ;;
        esac
        exit 0
      fi
    # kosmos#8548: what reached this agent while it was not running, asked BEFORE `started` is recorded, because the
    # window starts at the agent's latest report and `started` would replace it. Printed as SessionStart
    # additionalContext (it reaches the model, nothing is typed), and only when the CLI gave the hook's JSON. The CLI's
    # curl is capped at 1 s (the CLI's own start measured at 0.03 to 0.07 s on 11-14), so this adds about a second at
    # most before `report started` and its own AUTO_REPORT_TOTAL_S (12 s, install/kosmos), inside
    # the hook's 15 s ceiling. No agent token and no pane (the person's own Claude session): the board cannot tell who
    # is asking and refuses every time, so it is not asked, as file_notices_due does.
    AWAY_OUT=""; AWAY_RC=0
    if [ -n "${KOSMOS_AGENT_TOKEN:-}" ] || [ -n "${TMUX_PANE:-}" ]; then
      # kosmos#9605: KOSMOS_AWAY_MISS_EXIT makes the CLI exit 3 when the board gave no 200 (see install/kosmos cmd_away).
      AWAY_OUT=$(KOSMOS_AWAY_MISS_EXIT=1 "$KOSMOS" away --hook </dev/null 2>/dev/null) || { AWAY_RC=$?; AWAY_OUT=""; }
    fi
    STARTED_OUT=$("$KOSMOS" report started --auto 2>&1); STARTED_RC=$?
    if [ "$STARTED_RC" -ne 0 ]; then
      # Reporting being off matters more, and the hook prints one JSON object: the digest is dropped.
      # Cut before say_loudly escapes it, so the cut never splits an escape (kosmos#9422 review 1).
      REASON=$(printf '%s' "$STARTED_OUT" | LC_ALL=C tr '\n\t\r' '   ' | LC_ALL=C tr -s ' ' | LC_ALL=C sed 's/^ *//' | head -c 300)   # byte-wise, as say_loudly
      say_loudly "Kosmos reporting is OFF for this session: the report could not be recorded. ${REASON:-The CLI did not say why.} The board is falling back to reading the screen."
    else
      case "$AWAY_OUT" in
        '{"hookSpecificOutput":'*) printf '%s\n' "$AWAY_OUT" ;;
      esac
      # kosmos#9605: a read the board gave no 200 to (a board just up after a reboot or a sleep can miss the 1 s cap)
      # used to drop the greeting with no sign. It is marked, and the next prompts ask again (UserPromptSubmit, below).
      # Only a pane of its own: with no TMUX_PANE every session shares the key "nopane", and one would answer another's mark.
      if [ "$AWAY_RC" = 3 ] && [ -n "${TMUX_PANE:-}" ]; then mkdir -p "$THROTTLE_DIR" 2>/dev/null; printf '0' > "$THROTTLE_DIR/$PANE_KEY.awaymissed" 2>/dev/null; fi
    fi ;;
  UserPromptSubmit)
    date +%s 2>/dev/null > "$MARK" || true
    # kosmos#9539: when this pane lost a turn-end report, this working report carries the time it was lost (the mark's
    # own time), so the board can count lost reports and the card can say so (engine/selfreport.js lostReportsOf).
    LOST="$THROTTLE_DIR/$PANE_KEY.reportlost"
    _missed=""
    if [ -f "$LOST" ]; then
      # BSD stat first, then GNU, and only a number counts (GNU stat -f prints file-system text first, as install/kosmos says).
      _lost_s=$(stat -f %m "$LOST" 2>/dev/null || true)
      case "$_lost_s" in ''|*[!0-9]*) _lost_s=$(stat -c %Y "$LOST" 2>/dev/null || true) ;; esac
      case "$_lost_s" in ''|*[!0-9]*) ;; *) _missed=$(date -u -r "$_lost_s" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "@$_lost_s" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null) ;; esac
    fi
    # Passed in KOSMOS_REPORT_MISSED, not as --missed: a kosmos found on PATH may predate it, and would read a flag as
    # words of the report (and lose this turn's start mark); it ignores a variable it does not know.
    if [ -n "$_missed" ]; then ( KOSMOS_REPORT_MISSED="$_missed"; export KOSMOS_REPORT_MISSED; report working --auto answering a prompt ); else report working --auto answering a prompt; fi
    # kosmos#9422: a turn-end report this pane lost (report_turn_end marks it) is told to the agent once, as this turn's
    # context, labelled as the start-of-session sentence is. The hook prints one JSON object, so on that turn the
    # file-owner notices wait for the next prompt (their throttle is not spent).
    if [ -f "$LOST" ]; then
      _lost=$(head -c 300 "$LOST" 2>/dev/null); rm -f "$LOST"
      # The sentence on its own line, in one pair of quotes: report-hook-auto-1453.test.js masks quoted text before it
      # looks for report calls, and a string nested inside $( ) would be read as code.
      _lost_say="Your last report to the board, at the end of a turn, did not reach it (${_lost:-no reason was given}). The board may show you as still working, or as unknown, until a later report lands. If this keeps happening, tell your person."
      printf '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"%s%s"}}\n' "$REPORT_OFF_NOTICE" "$(json_text "$_lost_say")"
      exit 0
    fi
    # kosmos#9605: the startup's greeting read got no 200 (marked at SessionStart). Ask again, after `started`, so
    # without at=startup (KOSMOS_AWAY_AGAIN, 3 s cap), at this prompt and, if the board still gives no 200, at the
    # next: AWAY_TRIES asks in all. This hook's working report goes out detached, so unlike the Windows hook (#9601) it
    # cannot wait for a prompt whose report the board took; the count bounds the wait instead. Each ask holds the prompt
    # up to its 3 s cap plus the CLI's start, inside this hook's 15 s entry cap. The try is counted before the ask, so a
    # hook killed mid-ask has spent it. Two prompts of one pane at once can both read the same count and both ask: a
    # greeting said twice at most, accepted rather than locked. A retry that prints ends the hook, so on that prompt the
    # file-owner notices wait for the next one (their throttle is not spent), as after a lost-report notice.
    MISS="$THROTTLE_DIR/$PANE_KEY.awaymissed"
    if [ -n "$KOSMOS" ] && [ -f "$MISS" ]; then
      _tries=$(head -c 4 "$MISS" 2>/dev/null); case "$_tries" in ''|*[!0-9]*) _tries=0 ;; esac
      _tries=$((10#$_tries + 1))   # base 10: a damaged "08" would otherwise stop the hook at every prompt (review 8)
      if [ "$_tries" -ge "$AWAY_TRIES" ]; then rm -f "$MISS"; else printf '%s' "$_tries" > "$MISS" 2>/dev/null; fi
      _ag_rc=0
      _ag=$(KOSMOS_AWAY_AGAIN=1 KOSMOS_AWAY_MISS_EXIT=1 "$KOSMOS" away --hook </dev/null 2>/dev/null) || _ag_rc=$?
      [ "$_ag_rc" = 3 ] || rm -f "$MISS"   # answered: not asked again
      _ag_pre='{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"'
      case "$_ag" in
        "$_ag_pre"*)
          _ag_say="The startup summary Kosmos could not give at the start of this session, counted as of now, so a message from the person that came with this prompt may be counted in it:"
          printf '%s%s\\n\\n%s\n' '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"' "$(json_text "$_ag_say")" "${_ag#"$_ag_pre"}"
          exit 0 ;;
      esac
    fi
    # kosmos#7989 slice 3: hand this agent the file-owner notices Kosmos kept for it (another agent was about to change a
    # project file it was the first, or the latest, seen changing), as context for this turn: Claude Code adds a UserPromptSubmit hook's
    # additionalContext to the model and types nothing into the session. The CLI prints only the hook's JSON, and only
    # when there is a notice, with a 1 s cap; anything else it says is dropped, so the person never sees it. The call
    # holds up the turn (about 100 ms on a live board, measured 11-04), so a pane asks at most once per
    # FILE_NOTICE_EVERY seconds: a notice is not urgent, and the room note is there meanwhile. The ids it was handed are
    # kept beside the mark and sent back next time, so the board removes only what this agent received.
    if [ -n "$KOSMOS" ] && file_notices_due; then
      FN_OUT=$("$KOSMOS" file-notices --hook --ack-file "$FN_MARK-ack" </dev/null 2>/dev/null) || FN_OUT=""
      case "$FN_OUT" in
        '{"hookSpecificOutput":'*) printf '%s\n' "$FN_OUT" ;;
      esac
    fi ;;
  PreToolUse)
    # kosmos#9001: refuse up front a Bash command Claude Code's own check would put to the person (see _shape_reason).
    if [ "${KOSMOS_SHAPE_GUARD:-}" != off ]; then
      case "$INPUT" in
        *'$$('*|*'${('*)
          _SG_OUT="$(_shape_reason 2>/dev/null)"
          _SG_WHY="${_SG_OUT%%$'\n'*}"; _SG_PR="${_SG_OUT#*$'\n'}"
          # Kosmos's allow hook answers Claude Code's safety prompt with allow (Josh, 2026-10-22), so then the command
          # runs today and nothing reaches the person: leave it alone. Refuse only where that hook would not answer.
          # Only an agent Kosmos started (it has the allow hook): in the person's own Claude Code, where this hook also
          # runs, the prompt is theirs to answer at their own screen, so nothing is refused there (review round 1).
          _SG_RC=2; if [ -n "$_SG_WHY" ] && [ "$_SG_PR" != "$_SG_OUT" ]; then allow_hook_allows "$_SG_PR"; _SG_RC=$?; fi
          if [ "$_SG_RC" -eq 1 ]; then   # 1: the allow hook ran and steps aside; 0 or 2 (absent, could not run): runs
            case "$_SG_WHY" in
              pid)
                printf '%s\n' 'Kosmos stopped this Bash command before it ran: it contains the three characters $$( (as in page.$$( ). Claude Code'"'"'s own safety check refuses any shell command holding them, even inside quotes, a comment or a quoted heredoc: it would show the person you work for a permission prompt they cannot usefully answer, then decline by itself (kosmos#9001). Write the code to a file with the Write or Edit tool and run that file.' >&2
                exit 2 ;;
              zsh)
                printf '%s\n' 'Kosmos stopped this Bash command before it ran: it uses a zsh expansion flag, ${(...)...} (such as ${(f)x} to split lines or ${(u)x} for unique values), also inside double quotes. Claude Code cannot read it, so its own safety check would show the person you work for a permission prompt they cannot usefully answer, then decline by itself (kosmos#9001). Write it the plain way: while IFS= read -r line; do ...; done <<< "$x" to go line by line, sort -u for unique values, paste -sd, - to join lines with commas. The same text inside single quotes or a quoted heredoc (<<'"'"'EOF'"'"') is fine.' >&2
                exit 2 ;;
            esac
          fi ;;
      esac
    fi
    # #5153 slice 4: just before Claude edits a file, ask the board to keep a copy (it does only while the person's
    # undo switch is on). Waits at most 3 s and always lets the edit go ahead.
    case "$(json_field '.tool_name' 'tool_name')" in
      Edit|Write|MultiEdit|NotebookEdit)
        KC_FILE=$(json_field '.tool_input.file_path // .tool_input.notebook_path' 'file_path')
        if [ -n "$KC_FILE" ] && [ -n "$KOSMOS" ]; then
          # kosmos#9950: the same call answers, when another agent wrote this project file in the last few minutes, with
          # the PreToolUse JSON that hands the agent a line saying so (additionalContext; the edit is not stopped). Only a
          # line that is that JSON is printed: an older CLI prints nothing here, and so does every failure.
          KC_OUT=$("$KOSMOS" keep-copy "$KC_FILE" "$(json_field '.cwd' 'cwd')" "$(json_field '.session_id' 'session_id')" --hook </dev/null 2>/dev/null) || KC_OUT=""
          case "$KC_OUT" in
            '{"hookSpecificOutput":{"hookEventName":"PreToolUse"'*) printf '%s\n' "$KC_OUT" ;;
          esac
        fi ;;
    esac
    if heartbeat_due; then
      TOOL=$(json_field '.tool_name' 'tool_name'); TOOL="${TOOL:-a tool}"
      report working --auto "running ${TOOL}"
    fi ;;
  PermissionRequest)
    # The sentence carries what is being asked about. The words stay on this
    # Mac (the record); notify.js strips them from anything that leaves.
    TOOL=$(json_field '.tool_name' 'tool_name'); TOOL="${TOOL:-a tool}"
    CMD=$(json_field '.tool_input.command' 'command' | head -c 200)
    rm -f "$MARK" 2>/dev/null || true
    # #5495: Kosmos's own allow hook answered this request (no prompt shows), so the agent is working, not waiting.
    if kosmos_allows; then
      mkdir -p "$THROTTLE_DIR" 2>/dev/null; date +%s 2>/dev/null > "$MARK" || true
      report working --auto "running ${TOOL}"
    else report needs_you --auto "asking permission to use ${TOOL}${CMD:+: $CMD}"; fi ;;
  PostToolUseFailure)
    # #6071 (slice D1): one failed tool call, sent to the board as a digest so it can count the SAME failure repeating
    # inside one turn (engine/toolloop.js). The signature is a hash of the tool, its input and the WHOLE error, made
    # here, so the input never leaves this Mac; only the error's first line is sent to be shown. Without jq, the whole
    # payload is hashed with its per-call fields (tool_use_id, duration_ms) taken out. An interrupt is the person
    # stopping the call, not a failure, so it is not sent. In the background, like report(): nothing waits on it.
    # The error line goes to the CLI on stdin, not in its arguments, where `ps` would show it.
    if [ -n "$KOSMOS" ]; then
      if [ -n "$JQ" ]; then TF_INTR=$(printf '%s' "$INPUT" | "$JQ" -r '.is_interrupt == true' 2>/dev/null)
      # Without jq: Claude Code writes the top-level key as `"is_interrupt":<bool>,"duration_ms":` (2.1.296), so only that
      # shape counts. A key of that name inside the error string is escaped (\") and cannot match; one inside tool_input
      # is not followed by duration_ms. When the top-level key is left out, the call was not interrupted.
      elif printf '%s' "$INPUT" | LC_ALL=C grep -q '"is_interrupt"[[:space:]]*:[[:space:]]*true[[:space:]]*,[[:space:]]*"duration_ms"'; then TF_INTR=true
      else TF_INTR=false
      fi
      if [ "$TF_INTR" != true ]; then
        TF_TOOL=$(json_field '.tool_name' 'tool_name'); TF_TOOL="${TF_TOOL:-a tool}"
        # The sed fallback (no jq) returns the error still JSON-escaped, so there its first line also ends at a literal \n.
        if [ -n "$JQ" ]; then TF_ERR=$(json_field '.error' 'error' | head -1 | cut -c1-300)
        else TF_ERR=$(json_field '.error' 'error' | sed 's/\\n.*//' | cut -c1-300); fi
        if command -v shasum >/dev/null 2>&1; then TF_HASH='shasum -a 256'; else TF_HASH='sha256sum'; fi
        # What is hashed must not be empty: the hash of nothing is one constant, which would make every unreadable
        # payload "the same failure".
        if [ -n "$JQ" ]; then
          TF_WHAT=$(printf '%s' "$INPUT" | "$JQ" -cS '[.tool_name, .tool_input, ((.error // "") | tostring)]' 2>/dev/null)
        else
          TF_WHAT=$(printf '%s' "$INPUT" | LC_ALL=C sed 's/"tool_use_id"[[:space:]]*:[[:space:]]*"[^"]*"//g; s/"duration_ms"[[:space:]]*:[[:space:]]*[0-9.eE+-]*//g')
        fi
        TF_SIG=''
        [ -n "$TF_WHAT" ] && TF_SIG=$(printf '%s' "$TF_WHAT" | $TF_HASH 2>/dev/null | cut -c1-64)
        if [ -n "$TF_SIG" ]; then
          ( printf '%s' "$TF_ERR" | "$KOSMOS" tool-failed "$TF_TOOL" "$TF_SIG" >/dev/null 2>&1 & ) 2>/dev/null || true
        fi
      fi
    fi ;;
  Stop)
    rm -f "$MARK" 2>/dev/null || true
    # #900: --auto, so this end-of-turn idle cannot erase a `blocked` or
    # `needs_you` the agent filed DURING the turn. Stop fires at the end of
    # every turn, so without this an agent waiting on a person read as idle
    # within seconds of saying so.
    report_turn_end idle --auto finished responding ;;
  StopFailure)
    # kosmos#8877: Claude Code sends the kind as `error` (2.1.330: error, error_details, last_assistant_message); matcher
    # and error_type, which it does not send, stay as fallbacks. Only a string `error` counts (jq), as the node hook.
    # Review 1: a kind is a short lowercase word; anything else falls through to the next field, as the node hook.
    # Without jq, the FIRST "error":"<kind>" on the line is taken (json_field's sed takes the last, and error_details can
    # carry an "error" of its own), and each fallback is asked for in the same order.
    if [ -n "$JQ" ]; then
      KIND=$(printf '%s' "$INPUT" | "$JQ" -r '[.error, .matcher, .error_type] | map(select(type == "string" and test("^[a-z_]{1,40}$"))) | .[0] // empty' 2>/dev/null)
    else
      KIND=""
      for K in error matcher error_type; do
        # Review 2/3: the key's FIRST value, whatever its type (a string, a number, null), and only a quoted one that is a
        # plain kind is taken, so a top-level value that is not one goes on to the next field (as jq and node) instead of
        # a nested key further on. LC_ALL=C, as every other grep and sed here: under a UTF-8 locale macOS bash 3.2's
        # [a-z] lets capitals and accented letters through (review 3, measured).
        V=$(printf '%s' "$INPUT" | LC_ALL=C grep -oE '"'"$K"'"[[:space:]]*:[[:space:]]*("[^"]*"|[^,}[:space:]]*)' | head -1 | LC_ALL=C sed -n 's/^[^:]*:[[:space:]]*"\(.*\)"$/\1/p')
        if printf '%s' "$V" | LC_ALL=C grep -Eq '^[a-z_]{1,40}$'; then KIND="$V"; fi
        [ -n "$KIND" ] && break
      done
    fi
    KIND="${KIND:-an api error}"
    rm -f "$MARK" 2>/dev/null || true
    report blocked --auto --on "provider api (${KIND})" --owner provider ;;
  SessionEnd)
    rm -f "$THROTTLE_DIR/$PANE_KEY.reportlost" "$THROTTLE_DIR/$PANE_KEY.agentseen" 2>/dev/null   # kosmos#9422: a lost turn end is this session's, never the next one's (and review 5: so is whose pane it is)
    rm -f "$MARK" 2>/dev/null || true
    report stopped --auto ;;
esac
exit 0
