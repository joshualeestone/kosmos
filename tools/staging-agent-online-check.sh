#!/usr/bin/env bash
# staging-agent-online-check.sh - kosmos#2036 / #2129, the AGENT-SPAWN half of the
# staging gate.
#
# 🔑 WHY THIS EXISTS. The #2063 board-experience gate (tools/staging-experience-check.sh)
# proves a fresh no-token BROWSER can reach the board after an update - it closes the
# #2023 outage class (a cookieless session 403ing every /api/*). It does NOT exercise
# AGENT SPAWN. #2129 was exactly that gap: Kosmos-spawned agents wedged at the Claude
# Code trust-folder prompt and never came online, while the board itself served fine.
# The board gate would have PASSED a #2129 build. This check closes that gap: on a
# staging build, in a fresh state, it CREATES a Claude agent and an OpenAI agent and
# confirms each comes ONLINE (reachable), never wedged at trust. Promote only if it
# passes. That is the honest fix-forward: staging did not catch #2129 as-built; this
# EXTENDS it so it would.
#
# kosmos#6906: THIS CREATES REAL AGENTS ON THE TARGET BOARD, one per provider, named
# verify2129-<claude|openai>-<time>-<pid> so they never collide with a person's agent, and REMOVES them when it ends
# (DELETE /api/agent/<name>/removal, the board's own Remove agent), then clears what removal keeps with the board's own
# delete-leftover (DELETE /api/agent/<name>/leftover, #514): the job file and worker folder go to the Trash, and the
# Removed list loses its row (#6922, #6915). A removal or clear that fails is said, with what to do by hand. So it runs on a
# populated board too: the boards releases are promoted from are fleet boards, and the old refusal there meant this
# gate never ran at a promote. Each arm must also ANSWER a first message in its own thread (a stored entry `from` its
# session name, after the send): online alone does not show an agent can take a turn.
#
#   bash tools/staging-agent-online-check.sh [port]
#
# Exit codes are CENTERED ON THE CLAUDE ARM (Splinter, 2026-09-04): #2129 fixes the Claude
# spawn wedge definitively; a separate OpenAI/Codex spawn issue may remain and must NOT block
# shipping the Claude fix + the OpenAI-only gating.
# Exit 0 both providers came ONLINE (state idle|working, confirmed on 2 consecutive polls) and answered a first message.
#        Or (kosmos#11050) the Claude agent stopped at Claude Code's external imports question, which Kosmos leaves to the
#        person, and the OpenAI agent answered a first message; the verdict says Claude's first message was not tested.
#      1 DO-NOT-PROMOTE (proven bad build, non-forceable): the CLAUDE agent wedged at the trust
#        prompt (#2129) or another first-run question (anything but a usage or rate limit; on the usual Claude account, see 2), stayed stopped, hit auth_failed, or its create
#        was refused with a real provider sign-in failure. The #2129 Claude fix is not working.
#      2 cannot-tell (HOLD, forceable after a hand check): no enforcing board (no board.token),
#        a provider not signed in (kosmos#10207: or with no account, or one the board still answers as 'unknown'
#        after the accounts were read again, or an accounts answer that cannot be read: each said apart),
#        a board whose agents cannot be counted, a non-numeric port, an
#        unexpected create-400, or an agent that NEVER appeared in /api/status (a shape mismatch
#        / contract drift), or an agent that came online but did not answer its first message in
#        time (slow, rate-limited, or the thread unreadable), or an agent still waiting on a usage or rate limit (or
#        rate_limited) when the online window ends: the account, not the build. Or (kosmos#10086) a first-run question
#        that is not the trust prompt, met on a Claude account the check fell back to. Also: the Claude arm is online but the
#        OpenAI arm could not be determined. Stopped by INT, TERM, HUP or PIPE part way (its agents are still removed).
#        The invariant: cannot-tell never reads as a pass.
#        kosmos#11050: the Claude agent stopped at Claude Code's external imports question and the OpenAI arm did not
#        answer a first message.
#      3 PARTIAL - the CLAUDE arm is ONLINE but the OpenAI/Codex arm FAILED to come online. This
#        may be a separate codex-spawn issue #2129 does not fix. The promoter SURFACES which arm
#        failed and routes the decision (forceable); it must NOT auto-hold the whole promote,
#        because the Claude fix + OpenAI gating are net-positive and shippable on their own.
set -uo pipefail

PORT="${1:-${KOSMOS_PORT:-}}"
say() { printf '%s\n' "$*"; }
# kosmos#11050: the board's words for Claude Code's external imports question (engine/status.js IMPORTS_BECAUSE).
IMPORTS_BECAUSE='it is asking whether its instructions may import files from outside its folder'
# kosmos#11061: the board's reason code for that question (engine/status.js, the imports entry's reason). A board that
# sends it is matched on the code, whatever its words; the sentence decides only for a board that gives no code for
# it (0.8.60 and earlier sent the sentence alone).
IMPORTS_REASON='external_imports'

# --- store.ROOT + board.token, resolved the same way setup.sh / staging-experience-check
# do (bundled node reading engine/store) so it cannot drift. Overridable for the test. ---
ROOT="${KOSMOS_STORE_ROOT:-}"
NODE="${KOSMOS_HOME:-}/runtime/bin/node"
[ -x "$NODE" ] || NODE="$(command -v node 2>/dev/null || true)"
STORE="${KOSMOS_HOME:-}/app/engine/store"
[ -f "$STORE.js" ] || STORE="$(cd "$(dirname "$0")/.." && pwd)/engine/store"
if [ -z "$ROOT" ]; then
  if [ -n "$NODE" ] && [ -x "$NODE" ]; then
    ROOT="$("$NODE" -e 'process.stdout.write(require(process.argv[1]).ROOT)' "$STORE" 2>/dev/null || true)"
  fi
fi
if [ -z "$ROOT" ]; then
  say "cannot resolve store.ROOT (no bundled node / store module) - cannot tell"; exit 2
fi
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  say "no usable node to parse board JSON - cannot tell"; exit 2
fi

TOKEN="$(cat "$ROOT/board.token" 2>/dev/null || true)"
if [ -z "$TOKEN" ]; then
  say "no board.token at $ROOT -> not an enforcing installed board."
  say "  (a from-source / sandbox board cannot test the update experience - #2036's blind spot)"
  exit 2
fi

# --- per-account port: uid 501 -> 16180, else 16180+1+(uid%3999); KOSMOS_PORT/arg win. ---
if [ -z "$PORT" ]; then
  _uid="$(/usr/bin/id -u 2>/dev/null || echo 501)"
  if [ "$_uid" = "501" ]; then PORT=16180; else PORT=$((16180 + 1 + (_uid % 3999))); fi
fi
# A non-numeric PORT (a fat-fingered KOSMOS_PORT/arg) would be interpolated into the curl
# URL and fail obscurely; refuse it as cannot-tell up front (promote validates the positional
# port too, but a direct KOSMOS_PORT env reaches here unchecked).
case "$PORT" in ''|*[!0-9]*) say "port '${PORT}' is not numeric - cannot tell"; exit 2 ;; esac
URL="http://127.0.0.1:${PORT}"

# --- token OFF argv (a mode-600 header file); argv is world-readable via ps (#1970). ---
HF=""; CREATED_NAMES=""; MAYBE_NAMES=""
cleanup() {
  # kosmos#6906: remove every agent this check created, BEFORE the token file goes. A removal
  # that fails is said loudly with the name to remove by hand; it does not change the verdict.
  trap '' INT TERM HUP PIPE   # a signal, a dropped ssh, or a reader that has gone (a promote's tee on Ctrl-C) must not abandon the rest
  local nm todo="$CREATED_NAMES" maybe="$MAYBE_NAMES"
  CREATED_NAMES=""; MAYBE_NAMES=""   # once only: an INT/TERM runs this, then the EXIT trap runs it again
  for nm in $todo; do remove_agent "$nm"; done
  for nm in $maybe; do remove_agent "$nm" if-listed; done
  [ -n "$HF" ] && rm -f "$HF" 2>/dev/null
  [ -n "${_BODYF:-}" ] && rm -f "$_BODYF" 2>/dev/null
}
trap cleanup EXIT
# Stopped part way: its agents are still removed, and the answer is cannot-tell. HUP (a dropped ssh) and PIPE (the reader
# gone) too, or they exit 129 and 141, which an unqueued KOSMOS_PROMOTE_AGENT_GATE_CMD reads as a refusal (#6922).
trap 'cleanup; exit 2' INT TERM HUP PIPE
HF="$(mktemp 2>/dev/null || echo "/tmp/kaoc.$$.hdr")"
: > "$HF"; chmod 600 "$HF" 2>/dev/null
printf 'x-kosmos-board-token: %s\n' "$TOKEN" > "$HF"

# The HTTP transport. Defaults to real curl; a test injects a file-backed fixture via
# KOSMOS_AOC_CURL (a DI seam, like KOSMOS_STORE_ROOT above). It receives curl's exact
# argv and must: write the body to the -o file and print the HTTP code to stdout.
#
# 🛑 These set the GLOBALS HTTP_CODE and RESP_BODY; they do NOT print the body. Callers
# MUST invoke them as a plain statement (`api_get /x`) and then read $HTTP_CODE / $RESP_BODY
# - NEVER as `V="$(api_get /x)"`. A command substitution runs the function in a SUBSHELL,
# so the HTTP_CODE it sets there never reaches the caller and every fetch reads as <none>.
CURL="${KOSMOS_AOC_CURL:-curl}"
HTTP_CODE=""; RESP_BODY=""
_BODYF="$(mktemp 2>/dev/null || echo "/tmp/kaoc.$$.body")"
# A transient transport blip (a busy board, or this host's known localhost-TCP flake)
# must not read as "board unreachable" and abort the whole gate - retry a no-code / 000
# result a few times before believing it. A real down board still fails after the tries.
api_get() {
  local route="$1" tries=0
  while :; do
    : > "$_BODYF"
    HTTP_CODE="$("$CURL" -sS --max-time 20 -H @"$HF" -o "$_BODYF" -w '%{http_code}' "$URL$route" 2>/dev/null || true)"
    case "$HTTP_CODE" in ""|000) ;; *) break ;; esac
    tries=$((tries+1)); [ "$tries" -ge 4 ] && break; sleep 1
  done
  RESP_BODY="$(cat "$_BODYF" 2>/dev/null)"
}
api_post() {
  local route="$1" json="$2"
  # NO retry here (unlike api_get): POST /api/agents is NOT idempotent - a retry after a lost
  # response could create a DUPLICATE agent. A lost/empty POST response leaves HTTP_CODE
  # empty, which the caller reads as non-200 -> cannot-tell (2), the safe direction.
  : > "$_BODYF"
  HTTP_CODE="$("$CURL" -sS --max-time 30 -H @"$HF" -H 'content-type: application/json' \
    -X POST --data "$json" -o "$_BODYF" -w '%{http_code}' "$URL$route" 2>/dev/null || true)"
  RESP_BODY="$(cat "$_BODYF" 2>/dev/null)"
}

# kosmos#6906: "yes" / "no" / "?" for whether the last /api/status read (RESP_BODY) lists session name $1.
listed() {
  printf '%s' "$RESP_BODY" | "$NODE" -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch{process.stdout.write("?");return}
      const a=j.agents||j.cards||j.fleet||(Array.isArray(j)?j:null);if(!a){process.stdout.write("?");return}
      process.stdout.write(a.some(c=>(c.sessionName||c.session||c.name||"")===process.argv[1])?"yes":"no")})' "$1"
}
# kosmos#6922: after its removal, clear what is left of one of THIS gate's throwaway agents with the board's own
# delete-leftover (DELETE /api/agent/<name>/leftover, #514): its launchd job file and worker folder go to the Trash, the
# Removed list loses its row, and the name is free. The board's Remove agent deletes nothing (engine/remove.js: removal is
# reversible), and a job file left in ~/Library/LaunchAgents is what a full validation's #3011 guard reads. The name is
# sent as the typed confirmation: the route asks for it only when the Trash cannot take the files, and these are the
# gate's own throwaway agents, which hold nothing. Only a name this gate makes is ever cleared.
# The two paths (job file, worker folder) this machine's engine gives a gate agent, one per line; empty if it cannot say.
# Used only when the board cannot clear it: to delete the files here instead, or to say which to delete by hand.
paths_of() {
  "$NODE" -e 'const c=require(process.argv[1]+"/create");if(typeof c.plistPath!=="function")process.exit(3);process.stdout.write(c.plistPath(process.argv[2])+"\n"+c.workerDir(process.argv[2]))' "$(dirname "$STORE")" "$1" 2>/dev/null
}
# One field of the JSON in $_BODYF ('' if absent or unreadable). job.label is the launchd label, and only for a launchd job.
body_field() {
  "$NODE" -e 'let j;try{j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))||{}}catch{process.exit(0)}
    const f=process.argv[2];let v=f==="label"?(j.job&&!j.job.unit&&!j.job.task?j.job.label:""):f==="steps"?(Array.isArray(j.steps)?"yes":""):f==="planconfirm"?(j.plan&&j.plan.confirm):f==="planreadfailed"?(j.plan&&j.plan.readFailed):j[f];
    if(v===undefined||v===null)process.exit(0);
    // The typed words and the plan confirm (kosmos#8477) go back exactly as the board gave them; everything else is
    // for a message, so one line.
    process.stdout.write(f==="typeToConfirm"||f==="confirm"||f==="planconfirm"?String(v):String(v).replace(/\s+/g," ").slice(0,300))' "$_BODYF" "$1" 2>/dev/null
}
# The DELETE body: the typed words, and (kosmos#8477) the plan's confirm, which the board needs before it runs the full
# delete; without it the board refuses, deleting nothing. An empty confirm (no plan read) is left out, and the board refuses.
delete_body() {
  "$NODE" -e 'const b={typed:process.argv[1]};if(process.argv[2])b.confirmed=process.argv[2];process.stdout.write(JSON.stringify(b))' "$1" "$2"
}
# Removal disabled the job's launchd label (that is how it stays off) and a clear does not re-enable it; a gate name is
# never made again, so flip the override back rather than leave it disabled. The label is the BOARD's (its leftover
# plan), never one derived here, so a board under another world or launch folder cannot make this enable a stranger.
# Never in a sandboxed run (AGENT_WORKFORCE_LAUNCH set, as the tests do): `enable` writes launchd's own database.
reenable_label() {
  case "$1" in com.kosmos.agent.verify2129-*) ;; *) return ;; esac
  if [ -z "${AGENT_WORKFORCE_LAUNCH:-}" ] && command -v launchctl >/dev/null 2>&1; then
    launchctl enable "gui/$(id -u)/$1" >/dev/null 2>&1
  fi
}
# kosmos#8477 review 12: a `changed` refusal in this script's own words (the board's are written for a person at the
# page). Reads $_BODYF and the loop's `changes` and `readok`.
changed_words() {
  if [ "$(body_field unconfirmed)" = true ]; then printf '%s' "the board deletes only a plan it was sent back, and this script had none to send"
  elif [ "$(body_field planreadfailed)" = true ]; then printf '%s' "the board could not read part of what is left of it"
  elif [ -n "$readok" ] && [ "$changes" -ge 2 ]; then printf '%s' "the board's plan for it kept changing between this script's plan read and its delete"
  else printf '%s' "the board's plan for it was not the one this script sent"; fi
}
# kosmos#8477 review 11: how many plan-read-then-DELETE attempts the tidy makes. Main's two, plus one to learn the
# board's plan from a refusal when every plan read fails (the board now deletes only a plan it was sent back), plus one
# to act on it. It runs in cleanup, where signals are ignored, so the bound is part of the contract.
TIDY_ATTEMPTS=4
tidy_agent() {
  local nm="$1" code="" outcome because toTrash steps pp plist dir label="" typed="" confirm="" gcode c
  case "$nm" in verify2129-claude-*|verify2129-openai-*) ;; *) return ;; esac
  case "${nm#verify2129-*-}" in *[!0-9-]*|'') return ;; esac
  # ONE bounded loop (kosmos#8477 review 11). Each attempt reads the board's plan afresh (the label it will boot out, the
  # words it wants typed, and the confirm it needs before it deletes), then sends one DELETE. The confirm is the newest
  # the board gave: this read's, or, when the read fails, the one the last refusal sent back with its plan. The answer:
  #   deleted, or "nothing of" it: stop (checked below).
  #   a safety refusal (no steps, not `changed`: the pane still running, a move holding it, tmux unreadable): as main,
  #     the first waits 3 s and tries again, a second stops. It is remembered, and the files are then never deleted here.
  #   `changed` (the board refused only because the confirm was missing or out of date; it sends its plan): wait 3 s, as
  #     main waits after a refusal, and try again.
  #   no answer: wait 1 s, as main does, and try again (a DELETE that landed finds "nothing of" it next time).
  #   anything else (a refusal with steps, a PARTIAL, 404, 409, 5xx): stop.
  local attempt=0 refusal="" safety=0 lost="" lostrun=0 changes=0 readok="" changedwhy=""
  while [ "$attempt" -lt "$TIDY_ATTEMPTS" ]; do
    attempt=$((attempt+1))
    : > "$_BODYF"
    gcode="$("$CURL" -sS --max-time 20 -H @"$HF" -o "$_BODYF" -w '%{http_code}' "$URL/api/agent/$nm/leftover" 2>/dev/null || true)"
    if [ "$gcode" = 200 ]; then
      label="$(body_field label)"; typed="$(body_field typeToConfirm)"
      c="$(body_field confirm)"; [ -n "$c" ] && { confirm="$c"; readok=1; }
    fi
    : > "$_BODYF"
    code="$("$CURL" -sS --max-time 60 -H @"$HF" -H 'Content-Type: application/json' -X DELETE --data "$(delete_body "${typed:-$nm}" "$confirm")" -o "$_BODYF" -w '%{http_code}' "$URL/api/agent/$nm/leftover" 2>/dev/null || true)"
    c="$(body_field planconfirm)"; [ -n "$c" ] && confirm="$c"
    local pause=0
    case "$code" in
      ""|000) lost=1; lostrun=$((lostrun+1)); pause=1 ;;
      400) lostrun=0
           [ -n "$(body_field steps)" ] && break
           case "$(body_field because)" in "nothing of "*) break ;; esac
           if [ "$(body_field changed)" = true ]; then
             changes=$((changes+1)); changedwhy="$(changed_words)"
           else
             refusal="$(body_field because)"; safety=$((safety+1))
             [ "$safety" -ge 2 ] && break
           fi
           pause=3 ;;
      *) lostrun=0; break ;;
    esac
    [ "$attempt" -lt "$TIDY_ATTEMPTS" ] && sleep "$pause"   # none after the last attempt (review 12)
  done
  outcome="$(body_field outcome)"; because="$(body_field because)"; toTrash="$(body_field toTrash)"; steps="$(body_field steps)"
  # The board's words for its `changed` refusals are written for a person at the page; the script says its own.
  local lastchanged=""
  if [ "$code" = 400 ] && [ -z "$steps" ] && [ "$(body_field changed)" = true ]; then
    lastchanged=1; because="$changedwhy, so it deleted nothing"
  fi
  # What came before the last answer, so a lost answer at the end does not hide a refusal (review 12).
  local before=""
  [ -n "$refusal" ] && [ "$refusal" != "$because" ] && before="the board refused: $refusal"
  [ -n "$changedwhy" ] && [ -z "$lastchanged" ] && before="${before:+$before; }$changedwhy"
  # No plan (its GET failed, or an old board): the label this machine's engine gives the name, which reenable_label
  # still requires to be a gate agent's.
  if [ -z "$label" ] && [ -z "${AGENT_WORKFORCE_LAUNCH:-}" ]; then pp="$(paths_of "$nm")" && label="$(basename "${pp%%$'\n'*}" .plist)"; fi
  if [ "$code" = 200 ] && [ "$outcome" = deleted ]; then
    reenable_label "$label"
    case "$toTrash" in
      true)  say "cleared '$nm': its files are in the Trash, and the name is free." ;;
      false) say "cleared '$nm': its files are deleted (the Trash could not take them), and the name is free." ;;
      *)     say "cleared '$nm', and the name is free." ;;   # an answer without toTrash says neither (review 7)
    esac
    return
  fi
  local here=""
  case "$because" in
    "nothing of "*)
      # The board finds nothing. If this machine's engine finds the files, the board looks elsewhere (another world or
      # launch folder): they are deleted here, below. Only an empty disk on both sides is cleared (review 5).
      pp="$(paths_of "$nm")" || pp=""; plist="${pp%%$'\n'*}"; dir="${pp#*$'\n'}"
      if [ -n "$pp" ] && { [ -e "$plist" ] || [ -e "$dir" ]; }; then here=1
      elif [ -n "$lost" ]; then
        # A DELETE landed and its answer was lost: a later one finds it already cleared.
        reenable_label "$label"
        say "cleared '$nm' (an answer was lost; the next try found nothing left), and the name is free."
        return
      else
        # The board answered 200 for this one, so it wrote files somewhere: none found means the board looks elsewhere.
        say "WARNING: the board made '$nm' but finds nothing of it left on disk: check ~/Library/LaunchAgents for com.kosmos.agent.$nm*"
        return
      fi ;;
  esac
  local why="DELETE leftover -> HTTP ${code:-<none>}, ${outcome:-no outcome}${because:+: $because}${before:+; before that $before}"
  # Only these let the gate delete the files itself (below), as on main: two lost answers in a row, a board without this
  # route (404), an error part way (5xx), a PARTIAL, or a refusal carrying `steps`, which del() gives only once its plan passed and an act failed
  # (every move, or the community standing). A refusal WITHOUT steps is the plan's own judgement, and some are safety
  # ones the gate cannot see (the session still running, tmux unreadable, an account move holding it), so its files
  # are left alone (reviews 2 and 3); so is any other answer (401, 409, a 200 it cannot read), and nothing after any
  # refusal in the run, `changed` ones included (review 12): main had no such answer to act on.
  local act="$here"
  case "$code" in
    # Main's triggers exactly (review 12): two lost answers in a row, a 404 or a 5xx; never after any refusal in the run.
    ""|000) [ "$lostrun" -ge 2 ] && [ "$safety" = 0 ] && [ "$changes" = 0 ] && act=1 ;;
    404|5[0-9][0-9]) [ "$safety" = 0 ] && [ "$changes" = 0 ] && act=1 ;;
    200) [ "$outcome" = partial ] && act=1 ;;
    400) [ -n "$steps" ] && act=1 ;;
  esac
  if [ -z "$act" ]; then
    pp="$(paths_of "$nm" | tr '\n' ' ')"
    if [ "$code" = 200 ]; then
      # Only deleted and partial answer 200, so the board acted, but its answer is not one the gate can read.
      say "WARNING: the board answered 200 for '$nm' but the gate could not read what it did (${outcome:-no outcome}), so its files were left: check ${pp:-its com.kosmos.agent plist and worker folder}, and delete what is still there."
      return
    fi
    say "WARNING: could not clear '$nm' ($why), so its files were left: ${refusal:+once it is not running, }on its page, Delete what is left, or delete ${pp:-its com.kosmos.agent plist and worker folder} by hand."
    return
  fi
  # No answer, a board without this route (404), an error part way (5xx), or a PARTIAL: the board did not judge the
  # agent unsafe to clear, and the job file must not stay in LaunchAgents (the #3011 guard), so the gate deletes what is
  # still there itself, as before #6922: the paths from this machine's engine, each checked against the name.
  pp="$(paths_of "$nm")" || pp=""
  plist="${pp%%$'\n'*}"; dir="${pp#*$'\n'}"
  local had=""
  if [ -n "$pp" ]; then
    case "${plist##*/}" in "com.kosmos.agent.$nm"*.plist) [ -f "$plist" ] && { had=1; rm -f "$plist"; } ;; esac
    [ "${dir##*/}" = "$nm" ] && [ -d "$dir" ] && { had=1; rm -rf "$dir"; }
  fi
  if [ -z "$pp" ] || [ -e "$plist" ] || [ -e "$dir" ]; then
    say "WARNING: could not clear '$nm' ($why), and could not delete its files here: on its page, Delete what is left, or delete ${plist:-its com.kosmos.agent plist} and ${dir:-its worker folder} by hand."
  elif [ -n "$had" ]; then
    # No plan from the board (an older board, or its GET failed): the job file just checked against the name gives it.
    reenable_label "${label:-$(basename "$plist" .plist)}"
    if [ "$outcome" = partial ]; then say "WARNING: could not clear '$nm' fully ($why), so its job file and worker folder were deleted here instead."
    else say "WARNING: could not clear '$nm' ($why), so its job file and worker folder were deleted here instead. Its row stays in the Removed list."; fi
  elif [ "$outcome" = partial ]; then
    # Nothing on disk: the board got as far as the files and stopped after them (tokens, or the community account).
    reenable_label "$label"
    say "WARNING: could not clear '$nm' fully ($why). Its files are gone; what is left is what that sentence names."
  else
    # No answer, 404 or 5xx, and nothing at this machine's paths: the board's files may be elsewhere (review 5).
    say "WARNING: could not clear '$nm' ($why), and found no files at $plist or $dir: check ~/Library/LaunchAgents for com.kosmos.agent.$nm* and delete it by hand."
  fi
}
# kosmos#6906: remove one agent this check created, and say whether it is gone from /api/status.
remove_agent() {
  local nm="$1" code still
  # if-listed: a create whose answer never came (lost, timed out, interrupted) may or may not have made the agent, so
  # it is removed only when the board lists it. A create that answered 200 is removed whatever the list says.
  if [ "${2:-}" = if-listed ]; then
    local tries=0 seen=""
    # A create whose answer was lost may still be finishing: ask for a minute (KOSMOS_AOC_LOST_TRIES x _GAP, for tests).
    local ltries="${KOSMOS_AOC_LOST_TRIES:-6}" lgap="${KOSMOS_AOC_LOST_GAP:-10}"
    case "$ltries" in ''|*[!0-9]*) ltries=6 ;; esac; case "$lgap" in ''|*[!0-9]*) lgap=10 ;; esac
    while [ "$tries" -lt "$ltries" ]; do
      api_get /api/status
      [ "$HTTP_CODE" = "200" ] && [ "$(listed "$nm")" = "yes" ] && { seen=1; break; }
      tries=$((tries + 1)); [ "$tries" -lt "$ltries" ] && sleep "$lgap"
    done
    # Never seen: it may not exist, or the board may not have listed it yet. Its files are left alone (deleting them under
    # a live agent is worse than leaving them), and said.
    if [ -z "$seen" ]; then
      local pp; pp="$(paths_of "$nm" | tr '\n' ' ')"
      say "WARNING: a create of '$nm' got no answer and the board never listed it; it may still be made. Check for it on the board and at ${pp:-its com.kosmos.agent plist and worker folder}."
      return
    fi
  fi
  : > "$_BODYF"
  code="$("$CURL" -sS --max-time 60 -H @"$HF" -X DELETE -o "$_BODYF" -w '%{http_code}' "$URL/api/agent/$nm/removal" 2>/dev/null || true)"
  local outcome; outcome="$("$NODE" -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).outcome||""))}catch{}' "$_BODYF")"
  if [ "$code" = "200" ] && [ "$outcome" != "removed" ]; then
    # The board answers 200 for a PARTIAL removal too (it could not stop it, or stop it starting again): the agent may
    # still run, so its files are left alone.
    local pp; pp="$(paths_of "$nm" | tr '\n' ' ')"
    say "WARNING: could not remove '$nm' fully (outcome '${outcome:-?}'): it may still run. Remove it on its page under Remove, then delete ${pp:-its com.kosmos.agent plist and worker folder}."
    return
  fi
  if [ "$code" != "200" ]; then
    local pp; pp="$(paths_of "$nm" | tr '\n' ' ')"
    say "WARNING: could not remove '$nm' (DELETE removal -> HTTP ${code:-<none>}): remove it by hand, on its page under Remove, then delete ${pp:-its com.kosmos.agent plist and worker folder}."
    return
  fi
  api_get /api/status
  still="$(listed "$nm")"
  # Files only once the board CONFIRMS it no longer lists the agent: an unreadable list is not a confirmation.
  [ "$still" = "no" ] && tidy_agent "$nm"
  case "$still" in
    no)  say "removed '$nm' (gone from /api/status)." ;;
    yes) say "WARNING: removed '$nm' (HTTP 200) but it is still listed in /api/status: check it on the board." ;;
    *)   local pp; pp="$(paths_of "$nm" | tr '\n' ' ')"
         say "WARNING: removed '$nm' (HTTP 200) but /api/status could not be read to confirm it is gone, so its files were left: delete ${pp:-its com.kosmos.agent plist and worker folder} once it is off the board." ;;
  esac
}

# kosmos#6906: send the agent one message and wait for its answer in its own thread (an entry `from` its session
# name; the person's own message has from null). 0 answered / 2 cannot tell (not sent, or no answer in time).
REPLY_SECS="${KOSMOS_AGENT_REPLY_TIMEOUT:-180}"
case "$REPLY_SECS" in ''|*[!0-9]*) REPLY_SECS=180 ;; esac
REPLY_SECS=$((10#$REPLY_SECS))   # kosmos#9384 review 2: a leading zero is not octal (08 would end the script)
# kosmos#9384: a first message the board records as placed can still never reach a just-started Claude agent (6 of 55
# on Mortals, kosmos#9398: no prompt hook, no transcript). With no answer this many seconds after a PLACED send, the
# same message is sent once more, inside the same REPLY_SECS. An answer then passes, with a WARNING naming the loss,
# because what this gate checks is that the build makes an agent that answers; the loss is the board's card.
# 0 turns the second send off.
RESEND_SECS="${KOSMOS_AGENT_RESEND_AFTER:-60}"
case "$RESEND_SECS" in ''|*[!0-9]*) RESEND_SECS=60 ;; esac
RESEND_SECS=$((10#$RESEND_SECS))
# The board's verdict for the last POST (RESP_BODY): placed / unconfirmed / could_not, "held" for a held could_not,
# or "?" when the answer carries none (an older board).
delivery_state() {
  printf '%s' "$RESP_BODY" | "$NODE" -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch{process.stdout.write("?");return}
      const d=j&&j.delivery;if(!d||typeof d.state!=="string"){process.stdout.write("?");return}
      process.stdout.write((d.held===true?"held":d.state).replace(/[^a-z_]/g,"").slice(0,20)||"?")})'
}
first_reply() {
  local prov="$1" sess="$2" body sent_ms got end verdict resend_at resent=""
  body="$("$NODE" -e 'process.stdout.write(JSON.stringify({text:"A release check (kosmos#6906): reply here with the single word ready, and do nothing else: no posts, no files, no other messages."}))')"
  sent_ms="$("$NODE" -e 'process.stdout.write(String(Date.now()))')"
  api_post "/api/agent/$sess/thread" "$body"
  if [ "$HTTP_CODE" != "200" ]; then
    say "  [$prov] could not send '$sess' its first message (HTTP ${HTTP_CODE:-<none>}) - cannot tell"; return 2
  fi
  verdict="$(delivery_state)"
  local again=""; [ "$RESEND_SECS" -gt 0 ] && [ "$RESEND_SECS" -lt "$REPLY_SECS" ] && [ "$verdict" = placed ] && again=", a second send after ${RESEND_SECS}s with none"
  say "  [$prov] sent '$sess' its first message (the board says: $verdict) - waiting for an answer (up to ${REPLY_SECS}s${again})..."
  end=$(( $(date +%s) + REPLY_SECS ))   # wall clock: each read can itself take up to its --max-time
  resend_at=$(( $(date +%s) + RESEND_SECS ))
  while [ "$(date +%s)" -lt "$end" ]; do
    api_get "/api/agent/$sess/thread"
    if [ "$HTTP_CODE" = "200" ]; then
      # Only a STORED reply counts: a row from the agent with no `kind` (the board adds kind:"question" rows from the
      # agent while it waits on a prompt, engine/chat.js withQuestionRow), dated at or after the send (5 s of slack
      # for second-rounded stamps), so an old row or a question on screen never reads as an answer.
      got="$(printf '%s' "$RESP_BODY" | "$NODE" -e '
        let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch{return}
          const since=Number(process.argv[2])-5000;
          const m=(Array.isArray(j.messages)?j.messages:[]).filter(x=>x&&x.from===process.argv[1]&&!x.kind&&Date.parse(x.at)>=since);
          if(m.length)process.stdout.write(String(m[m.length-1].text||"").replace(/\s+/g," ").slice(0,80)||"(an empty answer)")})' "$sess" "$sent_ms")"
      if [ -n "$got" ]; then
        say "  [$prov] '$sess' ANSWERED its first message: '$got'"
        if [ "$resent" = placed ]; then
          say "WARNING: [$prov] '$sess' answered only after its first message was sent again: the board recorded the first as placed and it was not answered in ${RESEND_SECS}s, which is either the loss kosmos#9398 tracks or a slow first answer. This does not fail the check."
        fi
        return 0
      fi
    fi
    # After the read (review 2): sent before it, an answer to the first message would read as an answer to the second.
    # Only after a PLACED send: an unconfirmed one may still sit in the box, where a second copy would join it.
    if [ -z "$resent" ] && [ "$RESEND_SECS" -gt 0 ] && [ "$verdict" = placed ] && [ "$(date +%s)" -ge "$resend_at" ]; then
      resent=1
      api_post "/api/agent/$sess/thread" "$body"
      if [ "$HTTP_CODE" = "200" ]; then
        resent="$(delivery_state)"; [ -n "$resent" ] || resent='?'   # never empty: empty would send again on every poll
        if [ "$resent" = placed ]; then
          say "  [$prov] no answer ${RESEND_SECS}s after a placed first message, so it was sent once more (kosmos#9398)"
        else
          say "  [$prov] no answer ${RESEND_SECS}s after a placed first message; sending it once more did not go (the board says: $resent); still waiting"
        fi
      else
        resent=notsent
        say "  [$prov] no answer ${RESEND_SECS}s after a placed first message, and sending it once more failed (HTTP ${HTTP_CODE:-<none>}); still waiting"
      fi
    fi
    sleep "$POLL_INT"
  done
  say "  [$prov] '$sess' came online but did not answer its first message within ${REPLY_SECS}s (slow, rate-limited, or the thread unreadable) - cannot tell"
  return 2
}

# kosmos#10207: THE ACCOUNTS ARE READ MORE THAN ONCE WHEN THE BOARD SAYS IT DOES NOT KNOW YET.
# GET /api/accounts never waits for a ChatGPT sign-in's live check (server.js, #3997/#1921): on a cold read it starts
# the check and answers that row at once as connection.state "unknown" ("checking this sign-in with ChatGPT now",
# liveCheckPending true), and keeps the answer for 30 s once it has one. This check read the list ONCE and kept only
# "connected", so on a board nobody had looked at in the last 30 s it said "no signed-in account for: openai", and
# passed when run again a minute later with nothing changed (the 0.8.49 promote's control run, 2026-12-06).
# So: while a provider has NO usable account but has one the board answers as "unknown", read again, a bounded number
# of times (KOSMOS_AOC_ACCT_READS reads in all, KOSMOS_AOC_ACCT_GAP seconds apart: 7 x 5 s by default, past the 20 s
# the board gives its own check), saying so each time. Nothing else is read again: a provider with no account, or one
# the board says is NOT signed in (state "none"), is decided on the first read. And a provider that is still
# "unknown" at the end is said as that, never as "not signed in".
ACCT_READS="${KOSMOS_AOC_ACCT_READS:-7}"; case "$ACCT_READS" in ''|*[!0-9]*|?????*) ACCT_READS=7 ;; esac
ACCT_READS=$((10#$ACCT_READS)); [ "$ACCT_READS" -ge 1 ] || ACCT_READS=1; [ "$ACCT_READS" -le 30 ] || ACCT_READS=30
ACCT_GAP="${KOSMOS_AOC_ACCT_GAP:-5}"; case "$ACCT_GAP" in ''|*[!0-9]*|?????*) ACCT_GAP=5 ;; esac
ACCT_GAP=$((10#$ACCT_GAP)); [ "$ACCT_GAP" -le 60 ] || ACCT_GAP=60
# (awk reads to the end, no early exit: kosmos#8195, a reader that stops early under pipefail.)
acct_field() { printf '%s\n' "$PROV_DIRS" | awk -F'\t' -v k="$1" -v p="$2" -v f="$3" '$1==k && $2==p && !d{print $f; d=1}'; }
ACCT_N=0
while :; do
ACCT_N=$((ACCT_N+1))
# --- confirm the board answers at all ---
api_get /api/accounts; ACCTS="$RESP_BODY"
if [ "$HTTP_CODE" != "200" ]; then
  _earlier=""; [ "$ACCT_N" -le 1 ] || _earlier=" on read $ACCT_N of the accounts; the earlier read(s) were answered, so the board stopped answering part-way"
  say "GET /api/accounts -> HTTP ${HTTP_CODE:-<none>} (board not reachable/authorized here)$_earlier - cannot tell"; exit 2
fi
# kosmos#10086 item 3: the Claude accounts this board's own agents run on, as "<count>\t<folder>" lines (most first).
# When the machine's usual Claude account cannot be used, the agent is made on the one most of them use: it is signed
# in, and Claude Code has already asked it its first-run questions (on Mortals 12-05 to 12-07 the first-listed
# fall-back sat 180 s on one and the gate read that as a broken build). Read once, after the board has answered the
# accounts (so a board that does not answer is still told at once); an answer that is not 200 means no preference,
# and the first usable account is used as before. Only agents the board reads as idle or working count (and not a
# verify2129- agent an earlier run of this check left): a stopped or stuck agent says nothing about its account. Never used while the usual account can be used.
if [ "$ACCT_N" = 1 ]; then
  api_get /api/status
  AGENT_DIRS=""
  [ "$HTTP_CODE" = 200 ] && AGENT_DIRS="$(printf '%s' "$RESP_BODY" | "$NODE" -e '
let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
  let j; try{ j=JSON.parse(s) }catch{ process.exit(0) }
  const n={};
  for (const a of (j && Array.isArray(j.agents) ? j.agents : [])) {
    const acct = a && a.account;
    // A vendor or Qwen agent names its provider; an OpenAI, Gemini or Grok agent does not, but its folder never equals a Claude row.
    if (!acct || typeof acct.dir !== "string" || !acct.dir || acct.provider) continue;
    if (a.state !== "idle" && a.state !== "working") continue;
    if (String(a.sessionName || "").startsWith("verify2129-")) continue;   // a gate agent an earlier run left behind
    const d = acct.dir.replace(/[\t\n\r]/g, " ");
    n[d] = (n[d] || 0) + 1;
  }
  for (const [d,c] of Object.entries(n).sort((x,y)=>y[1]-x[1])) process.stdout.write(c+"\t"+d+"\n");
})' 2>/dev/null || true)"
fi

# --- discover one CONNECTED account dir per provider (node parses the JSON) ---
# Prints "anthropic\t<dir>" and/or "openai\t<dir>" for providers with a live-connected
# account. A provider with no connected account is omitted -> we cannot test it fresh.
# Feed the board body to node via a printf pipe (not an unquoted heredoc): printf never
# interprets its argument, so a hostile field in a build-under-test's response cannot be
# expanded by the shell. Same pattern as the create/status parses below.
PROV_DIRS="$(printf '%s' "$ACCTS" | AOC_AGENT_DIRS="$AGENT_DIRS" "$NODE" -e '
let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
  // kosmos#10207: an answer that is not the account list is SAID ("unparsed"), never read as "no accounts".
  let j; try{ j=JSON.parse(s) }catch{ process.stdout.write("unparsed\t-\n"); process.exit(0) }
  const rows = Array.isArray(j) ? j : (j && typeof j==="object" ? (Array.isArray(j.accounts) ? j.accounts : (Array.isArray(j.rows) ? j.rows : null)) : null);
  if (!rows) { process.stdout.write("unparsed\t-\n"); process.exit(0) }
  const seen={};
  // kosmos#10207: what was read for each provider (every row, usable or not), and whether any row is one the board
  // itself answers as "unknown" (it does not know yet, or could not check).
  const read={anthropic:[],openai:[]}, unknown={anthropic:false,openai:false}, nofolder={anthropic:false,openai:false};
  // kosmos#10086: the Claude account this check usually runs on (the default row, or with no row marked default the
  // first signed-in one listed), and why it was not used. Said only when another account is used in its place.
  let usual=null, used=null, firstSkipped=null, idx=-1;
  const cands=[];   // kosmos#10086 item 3: every usable Claude row, in list order
  const agentCount={};
  for (const l of String(process.env.AOC_AGENT_DIRS || "").split("\n")) { const t=l.indexOf("\t"); if (t>0) agentCount[l.slice(t+1)]=Number(l.slice(0,t))||0; }
  const clean = (v) => String(v || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "not given";
  for (const r of rows) {
    idx++;
    if (!r || typeof r!=="object") continue;   // kosmos#10207 review 1: a null row is no account, and must not end this step
    const prov = r.provider || r.kind || "";
    if (prov!=="anthropic" && prov!=="openai") continue;
    // The real GET /api/accounts connection shape (server.js /api/accounts + subscription.js
    // STATE.CONNECTED="connected"): connection.state is the cross-provider signal
    // ("connected"/"none"/"unknown"); Claude rows also carry a derived badge (observed.js:
    // "working"/"signed_in_unverified" mean live). There is NO `connected` boolean and no
    // badge value "connected". Key on state, accepting the Claude live badges too.
    const conn = r.connection || {};
    const st = String(conn.state || "");
    const badge = String(conn.badge || "");
    const ok = st==="connected" || badge==="working" || badge==="signed_in_unverified";
    const named = !!String(r.dir || r.account || r.accountDir || "");
    read[prov].push("state "+clean(st)+(badge ? ", badge "+clean(badge) : "")+(conn.liveCheckPending===true ? ", being checked now" : "")
      // review 2: for a row the board does not know, its own reason (it tells "checking now" from "could not reach").
      +(st==="unknown" && conn.because ? ", the board says "+(String(conn.because).replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 90) || "nothing") : "")
      +(named ? "" : ", no folder named"));
    if (ok && !named) nofolder[prov]=true;
    // review 2: a row the board has SEEN refused (badge rejected or signed_out, or a login that ended) is not one it
    // is unsure of, whatever its state reads: it is never read again for, and is said as not signed in.
    if (!ok && st==="unknown" && badge!=="rejected" && badge!=="signed_out" && conn.loginEnded!==true) unknown[prov]=true;
    if (prov==="anthropic" && (r.isDefault===true ? !(usual && usual.isDefault) : (!usual && ok))) {
      const d0 = String(r.dir || r.account || r.accountDir || "").replace(/[\t\n\r]/g, " ") || "(no folder named)";
      usual = { idx, dir: d0, isDefault: r.isDefault===true,
        why: ok ? "" : "the board reads it as not signed in (state "+clean(st)+", badge "+clean(badge)+")" };
    }
    if (!ok) continue;
    // kosmos#9079 review 3: no tab or newline from the board can reach the tab- and line-split output below.
    const dir = String(r.dir || r.account || r.accountDir || "").replace(/[\t\n\r]/g, " ");
    // kosmos#9079: skip a SECONDARY Claude row the board itself marks dead (badge rejected or signed_out, or
    // connection.loginEnded), which can still read state "connected". NEVER the default row: its dead mark comes from
    // the build under test (Check now runs the same probe as the create), so a build that wrongly marks the default
    // dead would otherwise pass on another account. The default is tested as it is, and its create answer stands.
    // Nothing is ever skipped on what a create answers.
    if (prov==="anthropic" && r.isDefault!==true && (badge==="rejected" || badge==="signed_out" || conn.loginEnded===true)) {
      const dead = conn.loginEnded===true ? "its login has ended" : "the board marks it "+badge;
      if (usual && usual.idx===idx && !usual.why) usual.why = dead;
      if (firstSkipped===null) firstSkipped = idx;
      process.stdout.write("skipped\t"+(dir || "(no folder named)")+"\t"+dead+"\n");
      continue;
    }
    if (prov==="anthropic") { seen[prov]=1; cands.push({ idx, dir }); continue; }   // seen: #10207 reads it below
    if (!seen[prov]) { seen[prov]=1; process.stdout.write(prov+"\t"+dir+"\n"); }
  }
  // The first usable Claude row, as always; but when the usual account is not among them, the one most of this
  // agents on this board run on (the most of them; on a tie, the first listed), kosmos#10086 item 3.
  let pick = cands.length ? cands[0] : null, onAgents = 0;
  if (pick && usual && usual.why) {
    for (const c of cands) if ((agentCount[c.dir]||0) > onAgents) { onAgents = agentCount[c.dir]; pick = c; }
  }
  if (pick) { used = pick.idx; process.stdout.write("anthropic\t"+pick.dir+"\n"); }
  if (onAgents > 0) process.stdout.write("onagents\t"+onAgents+"\n");
  // The row the agent is made on: the first usable one, or (every one skipped) the first skipped, tested anyway below.
  const made = used!==null ? used : firstSkipped;
  if (usual && made!==null && usual.idx!==made && usual.why) process.stdout.write("fellback\t"+usual.dir+"\t"+usual.why+"\n");
  // A signed-in account listed before a signed-in default: the first is used, as always; the note names the default.
  else if (usual && made!==null && usual.idx!==made && usual.isDefault) process.stdout.write("defaultlater\t"+usual.dir+"\n");
  // kosmos#10207: "read <provider> <rows> <each row>", and "unsure <provider>" when no row of it can be used (for
  // Claude: none usable and none skipped, since a skipped one is tested anyway) but one reads "unknown".
  for (const p of ["anthropic","openai"]) {
    process.stdout.write("read\t"+p+"\t"+read[p].length+"\t"+read[p].slice(0,8).join("; ")+"\n");
    const usable = !!seen[p] || (p==="anthropic" && firstSkipped!==null);
    if (!usable && unknown[p]) process.stdout.write("unsure\t"+p+"\n");
    if (nofolder[p]) process.stdout.write("nofolder\t"+p+"\n");
  }
})')"
ACCT_UNSURE="$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="unsure"{printf " %s", $2}')"
[ -n "$ACCT_UNSURE" ] || break
[ "$ACCT_N" -lt "$ACCT_READS" ] || break
for _p in $ACCT_UNSURE; do
  say "  [$_p] the board does not know yet whether this provider is signed in (read $ACCT_N of $ACCT_READS: $(acct_field read "$_p" 4)); reading the accounts again in ${ACCT_GAP}s"
done
sleep "$ACCT_GAP"
done

get_dir() { printf '%s\n' "$PROV_DIRS" | awk -F'\t' -v p="$1" '$1==p{print $2; exit}'; }
# kosmos#9079: list every secondary Claude row the board marks dead, with why.
while IFS="$(printf '\t')" read -r k d why; do
  if [ "$k" = skipped ]; then say "  [anthropic] skipped account $d: $why"; fi
done <<EOF_SKIPPED
$PROV_DIRS
EOF_SKIPPED
ANTHROPIC_DIR="$(get_dir anthropic)"
# kosmos#9079 review 3: when the skips leave no Claude account at all, test the first skipped one anyway, as main
# does. Otherwise a build that wrongly marks every account dead would read cannot-tell (2) where main reads 1.
if [ -z "$ANTHROPIC_DIR" ]; then
  ANTHROPIC_DIR="$(get_dir skipped)"
  [ -z "$ANTHROPIC_DIR" ] || say "  [anthropic] every connected Claude account is marked dead by the board, so the first is tested anyway: $ANTHROPIC_DIR"
fi
OPENAI_DIR="$(get_dir openai)"
# kosmos#10086: which Claude account the agent is made on, and, when it is not this machine's usual one, which was
# expected and why it was not used. Said here and again at the verdict, so a red or held check names the sign-in.
FELLBACK_FROM="$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="fellback"{print $2; exit}')"
DEFAULT_LATER=""
FELLBACK_WHY="$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="fellback"{print $3; exit}')"
if [ -n "$FELLBACK_FROM" ] && [ -n "$ANTHROPIC_DIR" ]; then
  ACCOUNT_NOTE="SIGN-IN: this machine's usual Claude account ($FELLBACK_FROM) was not used: $FELLBACK_WHY. The Claude agent is made on $ANTHROPIC_DIR instead."
  ON_AGENTS="$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="onagents"{print $2; exit}')"
  [ -z "$ON_AGENTS" ] || ACCOUNT_NOTE="$ACCOUNT_NOTE It is the account that $ON_AGENTS of this board's own agents run on (kosmos#10086)."
else
  FELLBACK_FROM=""
  DEFAULT_LATER="$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="defaultlater"{print $2; exit}')"
  ACCOUNT_NOTE=""
  [ -z "$ANTHROPIC_DIR" ] || ACCOUNT_NOTE="The Claude agent is made on $ANTHROPIC_DIR."
  [ -z "$ACCOUNT_NOTE" ] || [ -z "$DEFAULT_LATER" ] || ACCOUNT_NOTE="The Claude agent is made on $ANTHROPIC_DIR, the first signed-in Claude account listed; the default account ($DEFAULT_LATER) is listed after it."
fi
[ -z "$ACCOUNT_NOTE" ] || say "  [anthropic] $ACCOUNT_NOTE"

MISSING=""
[ -z "$ANTHROPIC_DIR" ] && MISSING="$MISSING anthropic"
[ -z "$OPENAI_DIR" ] && MISSING="$MISSING openai"
if [ -n "$MISSING" ]; then
  # kosmos#10207: several different things were one sentence ("no signed-in account for: X - sign both providers in"),
  # which sent a release author looking for a sign-in fault on a signed-in machine. Each is now said as what it is,
  # with what was read. All of them stay cannot-tell (2): none of them is evidence about the build.
  if [ -n "$(printf '%s\n' "$PROV_DIRS" | awk -F'\t' '$1=="unparsed" && !d{print 1; d=1}')" ]; then
    say "COULD NOT READ THE ACCOUNTS: the board answered GET /api/accounts (HTTP 200, ${#ACCTS} characters) with something this check cannot read as its list of accounts."
    say "  This says nothing about whether anyone is signed in. - cannot tell"
    exit 2
  fi
  for _p in $MISSING; do
    _n="$(acct_field read "$_p" 3)"; _what="$(acct_field read "$_p" 4)"
    case "$_n" in ''|*[!0-9]*) _n=0 ;; esac
    if [ "$_n" = 0 ]; then
      say "NO ACCOUNT for $_p: the board's list of accounts has no $_p account at all. Sign $_p in on this machine first."
    elif [ -n "$(acct_field unsure "$_p" 2)" ]; then
      _apart=""; [ "$ACCT_N" -le 1 ] || _apart=", ${ACCT_GAP}s apart"
      say "COULD NOT READ WHETHER $_p IS SIGNED IN: the board lists $_n $_p account(s) and still answers 'unknown' after $ACCT_N read(s)$_apart ($_what)."
      say "  That is the board not knowing (its own check did not finish, or could not reach the provider), not a sign-out."
      say "  Open Settings > Accounts on this board and press Check now, then run this again."
    elif [ -n "$(acct_field nofolder "$_p" 2)" ]; then
      # reviews 1 and 2: a signed-in row with no folder cannot be used here (either provider), and is not a sign-out.
      say "NO FOLDER NAMED for $_p: the board lists a signed-in $_p account but names no folder for it, so this check cannot make an agent on it ($_what)."
    else
      say "NOT SIGNED IN: $_p. The board lists $_n $_p account(s) and none reads as signed in ($_what). Sign $_p in on this machine first."
    fi
  done
  say "  (this gate needs a connected Claude AND OpenAI account to create one agent each) - cannot tell"
  exit 2
fi

# --- count the board's agents (fail closed when they cannot be counted) ---
api_get /api/status; STATUS0="$RESP_BODY"
if [ "$HTTP_CODE" != "200" ]; then
  say "GET /api/status -> HTTP ${HTTP_CODE:-<none>} - cannot tell"; exit 2
fi
# Count existing agents. Emit ERR (not 0) when the body does not parse OR carries no
# recognized agent list, so an unreadable /api/status FAILS CLOSED below rather than reading
# as "0 agents" on a board we cannot actually count.
N_EXISTING="$(printf '%s' "$STATUS0" | "$NODE" -e '
let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
  let j; try{ j=JSON.parse(s) }catch{ process.stdout.write("ERR"); return }
  let a;
  if (Array.isArray(j)) a=j;
  else if (Array.isArray(j.agents)) a=j.agents;
  else if (Array.isArray(j.cards)) a=j.cards;
  else if (Array.isArray(j.fleet)) a=j.fleet;
  else { process.stdout.write("ERR"); return }
  process.stdout.write(String(a.length));
})')"
# FAIL CLOSED: a 200 we cannot count (contract drift, unparseable) is refused - never spawn test
# agents on a board whose agents we cannot read, since the removal check reads the same list.
case "$N_EXISTING" in
  ''|*[!0-9]*)
    say "GET /api/status returned 200 but no readable agent list (got '${N_EXISTING}') - cannot count the fleet."
    say "  refusing to create test agents on a board we cannot read (fail closed) - cannot tell"; exit 2 ;;
esac
say "this board carries ${N_EXISTING} agent(s); the agents this check creates are removed when it ends."

# --- create one agent per provider and confirm it comes ONLINE ---
STAMP="$(date +%s)"
POLL_SECS="${KOSMOS_AGENT_ONLINE_TIMEOUT:-180}"
POLL_INT="${KOSMOS_AGENT_ONLINE_POLL_INT:-5}"
# Numeric-guard the poll vars (same discipline as PORT). A non-numeric TIMEOUT
# is only safer, but a non-numeric OR ZERO POLL_INT makes `waited=$((waited + POLL_INT))` never
# advance -> the poll loops forever (a hang). Fall back to the defaults on anything invalid.
case "$POLL_SECS" in ''|*[!0-9]*) POLL_SECS=180 ;; esac
case "$POLL_INT"  in ''|0|*[!0-9]*) POLL_INT=5 ;; esac

# home_imports <account-dir>: 0 when this machine's own instructions import a file, so they, not the build, explain Claude
# Code's external imports question (kosmos#11050). Two files: the account's own CLAUDE.md (its user instructions; the
# home .claude when the board names no account folder), and the home folder's .claude/CLAUDE.md, which Claude Code reads
# for an agent folder under the home folder (the board's home: AGENT_WORKFORCE_HOME first, as engine/importsfrom.js).
# The import lines matched are a narrower subset of Claude Code's own: a line that is only @<path>, the path holding a
# / or ending .md, outside a ``` fence. An inline import is not counted, which can only refuse, never excuse.
home_imports() {
  local f acct="${1:-${HOME:+$HOME/.claude}}" home="${AGENT_WORKFORCE_HOME:-$HOME}"
  for f in "${acct:+$acct/CLAUDE.md}" "${home:+$home/.claude/CLAUDE.md}"; do
    [ -n "$f" ] && [ -f "$f" ] || continue
    awk '/^[[:space:]]*```/ { fence = !fence; next }
         !fence && /^[[:space:]]*@[^[:space:]]+[[:space:]]*$/ && ($0 ~ /\// || $0 ~ /\.md[[:space:]]*$/) { found = 1; exit }
         END { exit !found }' "$f" && return 0
  done
  return 1
}

# create_and_wait <provider> <account-dir> -> echoes verdict, returns 0 online / 1 red / 2 cannot / 4 Claude on the
# external imports question (kosmos#11050)
create_and_wait() {
  local prov="$1" dir="$2" nm body sess
  # kosmos#6906: at most 32 characters. The board refuses a name over 32 ("keep it to 32 characters or fewer"), and the
  # old verify2129-<provider>-<time>-<pid> was longer, so every create here was refused as a 400 and read cannot-tell.
  local short; case "$prov" in anthropic) short=claude ;; *) short="$prov" ;; esac
  nm="verify2129-${short}-${STAMP}-$(( $$ % 1000 ))"   # at most 32, and two runs never share a name
  # notifyCreated:false: a gate agent is not one of the person's, so it must not raise the public agents-created count.
  # community:false (#6908): nor take part in the community (no account to retire, no posts).
  body="$("$NODE" -e 'process.stdout.write(JSON.stringify({name:process.argv[1],provider:process.argv[2],account:process.argv[3],role:"pm",notifyCreated:false,community:false}))' "$nm" "$prov" "$dir")"
  # Registered BEFORE the create as a MAYBE: a lost or interrupted response may still have made it, and cleanup removes
  # a maybe only when the board lists it (only this run makes a name with this STAMP and pid).
  MAYBE_NAMES="$MAYBE_NAMES $nm"
  local resp; api_post /api/agents "$body"; resp="$RESP_BODY"
  # A 400 is the board refusing: nothing was made. A 200 made it: confirmed at once (before anything else can be
  # interrupted), and removed whatever the list says.
  case "$HTTP_CODE" in
    200) CREATED_NAMES="$CREATED_NAMES $nm"; MAYBE_NAMES="${MAYBE_NAMES% $nm}" ;;
    400) MAYBE_NAMES="${MAYBE_NAMES% $nm}" ;;
  esac
  if [ "$HTTP_CODE" = "400" ]; then
    local err400; err400="$(printf '%s' "$resp" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).error||s)}catch{process.stdout.write(s)}})')"
    # A 400 is only a DO-NOT-PROMOTE signal when it names a real provider sign-in failure
    # (#1903/#2128/#2130). Any other 400 is more likely a gate/board contract drift (an
    # unexpected body/role/field) than a broken build, so it is cannot-tell (forceable),
    # never a non-forceable refusal on what may be a bug in this gate.
    # case-insensitive: case is the fleet's most-repeated false-zero, and a mis-cased match
    # here would misroute a real sign-in refusal (1) to cannot-tell (2).
    # #9701: the board names a sign-in refusal with code "sign_in" (server.js, the #1903 liveness check); route on that.
    # The words below decide only a 400 with no code: a board from before #9701, or any other 400.
    local code400; code400="$(printf '%s' "$resp" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const c=JSON.parse(s).code;process.stdout.write(typeof c==="string"?c:"")}catch{}})')"
    if [ "$code400" = sign_in ]; then
      say "  [$prov] create REFUSED (HTTP 400, code sign_in): $err400 - a real provider sign-in failure (#2128/#2130 class)"; return 1
    fi
    local err_lc; err_lc="$(printf '%s' "$err400" | tr '[:upper:]' '[:lower:]')"
    [ -n "$code400" ] && err_lc=""   # a coded 400 that is not sign_in is never read as a sign-in from its words
    case "$err_lc" in
      *sign-in*|*"sign in"*|*signin*)
        say "  [$prov] create REFUSED (HTTP 400): $err400 - a real provider sign-in failure (#2128/#2130 class)"; return 1 ;;
      *)
        say "  [$prov] create got HTTP 400 for an unexpected reason: $err400"
        say "    -> more likely a gate/board contract drift than a broken build - cannot tell"; return 2 ;;
    esac
  fi
  if [ "$HTTP_CODE" != "200" ]; then
    say "  [$prov] create -> HTTP ${HTTP_CODE:-<none>} (not the #2129 class; board/create erroring)"; return 2
  fi
  # session slug the board assigned (fall back to the name we asked for).
  sess="$(printf '%s' "$resp" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch{return};process.stdout.write((j.result&&j.result.name)||j.name||"")})')"
  [ -z "$sess" ] && sess="$nm"
  # The gate removes only the name it asked for. A board that answers with another name is not trusted with a removal,
  # and what it made cannot be told apart from an agent somebody else has: cannot-tell.
  if [ "$sess" != "$nm" ]; then
    say "  [$prov] the board answered '$sess' for a create of '$nm' - cannot tell (only '$nm' is removed)"; return 2
  fi
  say "  [$prov] created '$sess' - polling for online (up to ${POLL_SECS}s)..."

  # online_streak: require idle|working on TWO CONSECUTIVE polls before calling it online. This
  # guards the one path where a #2129 build could read as PASS - a trust-wedged agent whose card
  # shows a transient idle/working for one poll BEFORE the trust prompt registers as needs_you.
  # A genuinely online agent stays online across a poll interval; a transient-idle-then-wedge
  # shows needs_you on the next poll and is caught. Any non-online read resets the streak.
  local waited=0 st because reason="" coded=0 rest seen=0 online_streak=0 ever_online=0
  while [ "$waited" -lt "$POLL_SECS" ]; do
    local snap; api_get /api/status; snap="$RESP_BODY"
    # find this session's card; print "state\tcoded\treason\tbecause". #9701: coded is 1 when the card has a reason
    # key at all (a board that sends codes, even when this card's code is null), 0 for a board from before #9701; the
    # routing below falls back to words only when it is 0. A separate flag, so no code the board sends can be mistaken
    # for "no key". because goes last: it is a sentence and could in principle hold a tab.
    local line; line="$(printf '%s' "$snap" | "$NODE" -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
        let j;try{j=JSON.parse(s)}catch{return}
        const a=j.agents||j.cards||j.fleet||(Array.isArray(j)?j:[]);
        const want=process.argv[1];
        for(const c of (a||[])){
          const sn=c.sessionName||c.session||c.name||"";
          if(sn===want){ const cl=c.classify||c; const k=("reason" in cl)?"1":"0"; process.stdout.write((cl.state||"")+"\t"+k+"\t"+(cl.reason||"")+"\t"+(cl.because||"")); return }
        }
      })' "$sess")"
    st="${line%%$'\t'*}"; rest="${line#*$'\t'}"; coded="${rest%%$'\t'*}"; rest="${rest#*$'\t'}"
    reason="${rest%%$'\t'*}"; because="${rest#*$'\t'}"
    [ "$coded" = 1 ] || coded=0
    [ -n "$st" ] && seen=1   # we found this session's card at least once
    case "$st" in
      idle|working)
        online_streak=$((online_streak + 1)); ever_online=1
        if [ "$online_streak" -ge 2 ]; then
          say "  [$prov] ONLINE (state=$st, confirmed on 2 consecutive polls) - the #2129 class is not present."
          first_reply "$prov" "$sess"; return $?
        fi
        say "  [$prov] reads $st - confirming it stays online across a poll (guards a transient idle before a trust wedge)..." ;;
      needs_you)
        online_streak=0
        # case-insensitive trust match (case is the fleet's most-repeated false-zero); a
        # mis-cased "Trust"/"Folder" must still be recognised as the #2129 wedge.
        # #9701: a board that sends reason codes is routed on the code; the words decide only for an older board.
        if [ "$reason" = trust_prompt ]; then
          say "  [$prov] WEDGED at the trust prompt (#2129): '$because'"; return 1
        elif [ "$coded" = 1 ]; then
          say "  [$prov] needs_you (not trust, reason '${reason:-none}'): '$because' - treating as not-online"
        else
          local because_lc; because_lc="$(printf '%s' "$because" | tr '[:upper:]' '[:lower:]')"
          case "$because_lc" in
            *trust*|*folder*)
              say "  [$prov] WEDGED at the trust prompt (#2129, read from an older board's words): '$because'"; return 1 ;;
            *)
              say "  [$prov] needs_you (not trust): '$because' - treating as not-online"; ;;
          esac
        fi ;;
      auth_failed)
        online_streak=0
        say "  [$prov] auth_failed: '$because' (a sign-in failure, e.g. #2128/#2130 class)"; return 1 ;;
      rate_limited)
        online_streak=0 ;;   # the account's limit, not the build: judged at the end of the window (cannot-tell)
      *)
        online_streak=0 ;;
    esac
    sleep "$POLL_INT"; waited=$((waited + POLL_INT))
  done
  # Distinguish the two timeouts so a shape mismatch is self-diagnosing rather than a
  # silent, un-forceable exit 1: an agent that NEVER appeared in /api/status is far more
  # likely a board-shape mismatch (this gate reads agents[] cards keyed on sessionName
  # with a top-level state field) than a real #2129 wedge. Say which, so an operator can tell a
  # broken gate from a broken build.
  if [ "$seen" = 0 ]; then
    # The card NEVER matched (or matched with no readable state). That is ambiguous between a
    # board-shape mismatch / gate-vs-board contract drift and a build so broken the agent never
    # spawns - NOT a proven #2129 trust wedge (a real wedge appears as a needs_you card). So it
    # is cannot-tell (HOLD, forceable after a hand check), never a non-forceable refusal on what
    # may be a bug in this gate.
    say "  [$prov] created agent '$sess' NEVER appeared in /api/status within ${POLL_SECS}s."
    say "    -> a board-shape mismatch / contract drift, or an agent that never spawned - NOT a proven"
    say "       #2129 wedge (that appears as a needs_you card). This gate expects an agents[] card with"
    say "       sessionName + a top-level state. Cannot tell - verify the shape on the running board."
    return 2
  fi
  # It appeared and reached idle/working at least once, but never on TWO consecutive polls
  # within the window - a slow or flapping come-online, NOT a proven bad build. Treat it as
  # cannot-tell (HOLD, forceable): a genuinely-good-but-slow build must not get a refusal that
  # --force cannot clear. (A longer KOSMOS_AGENT_ONLINE_TIMEOUT gives it more room.)
  if [ "$ever_online" = 1 ]; then
    say "  [$prov] reached ${st:-online} but never on 2 consecutive polls within ${POLL_SECS}s (slow/flapping) - cannot tell (HOLD)."
    return 2
  fi
  # kosmos#6906: still waiting on a question at the end. A usage or rate limit is the account on a working fleet board,
  # not the build: cannot-tell (forceable).
  if [ "$st" = "rate_limited" ]; then
    say "  [$prov] its account is rate-limited at ${POLL_SECS}s: '$because' - the account, not the build: cannot tell (HOLD)."
    return 2
  fi
  # Only a usage or rate limit: any other first-run prompt a build brings in is the #2129 class itself (a refusal),
  # except on a Claude account the check fell back to (kosmos#10086, below).
  # #9701: on a board that sends reason codes, a usage or rate limit arrives as state rate_limited (above), so a
  # needs_you is never routed on its words there; the phrasings below decide only for a board from before #9701.
  if [ "$st" = "needs_you" ]; then
    if [ "$coded" = 0 ]; then
      case "$(printf '%s' "$because" | tr '[:upper:]' '[:lower:]')" in
        *"usage limit"*|*"rate limit"*|*"out of usage"*|*"quota ran out"*)   # the older board's phrasings (engine/status.js)
          say "  [$prov] still waiting on a usage or rate limit at ${POLL_SECS}s: '$because' - the account, not the build: cannot tell (HOLD)."
          return 2 ;;
      esac
    fi
    # kosmos#10086: met on an account the check fell back to, that question does not show that this build cannot bring
    # a fresh agent online: the usual account was never tried. Cannot-tell (a HOLD a hand check can pass), not a refusal.
    # The trust prompt is still a refusal on any account (it returned 1 above, inside the window).
    # The cost, taken on purpose: "the usual account is not signed in" is read from this board, the build under test.
    # A build that wrongly reads it so AND brings in a new first-run question is held here, where it was refused.
    # A signed-in default listed after the account used (defaultlater) is not a fallback: FELLBACK_FROM stays empty.
    if [ "$prov" = anthropic ] && [ -n "$FELLBACK_FROM" ]; then
      say "  [$prov] still waiting on a question that is not the trust prompt at ${POLL_SECS}s: '$because' - on an account the check fell back to, so this is not shown to be the build: cannot tell (HOLD)."
      return 2
    fi
    # kosmos#11050: Claude Code's own "Allow external CLAUDE.md file imports?" question, which Kosmos leaves to the
    # person by design (#6063; #8039 shows it on the agent's card). Meeting it shows the board made the agent, Claude
    # started in its folder, and the board raised the question; it does not show a first message answered. Its own
    # verdict (4), never answered here. Matched on the board's reason code (IMPORTS_REASON, kosmos#11061), or on its
    # own sentence (engine/status.js IMPORTS_BECAUSE) when it gives no code; the test pins both to that file. After the
    # fallback check above: on an account the check fell back to it stays cannot-tell, as any first-run question there.
    # On a board without reason codes the words "its folder" read as the trust prompt (a refusal, inside the window)
    # and never reach here; every board this gate promotes sends codes.
    # Excused only where this machine's own instructions import files (an @ line in the account's or the home folder's
    # CLAUDE.md): with none, the build itself raised the question, and that is a wedge. A pass here leaves Claude's first
    # message, and any Claude first-run step after this question, untested (kosmos#11063 tracks testing them again).
    # kosmos#11061: the code first; the exact sentence only when the board gave no code, so a board that names
    # another question with these words is not excused.
    local is_imports=0
    if [ "$reason" = "$IMPORTS_REASON" ]; then is_imports=1
    elif [ -z "$reason" ] && [ "$because" = "$IMPORTS_BECAUSE" ]; then is_imports=1; fi
    if [ "$prov" = anthropic ] && [ "$coded" = 1 ] && [ "$is_imports" = 1 ]; then
      if ! home_imports "$dir"; then
        say "  [$prov] waiting on Claude Code's external imports question at ${POLL_SECS}s, but neither the account's nor the home folder's CLAUDE.md imports any file, so this build raised it itself - a first-run wedge: do not promote."
        return 1
      fi
      say "  [$prov] waiting on Claude Code's external imports question at ${POLL_SECS}s: '$because' - Claude started and the board raised the question, which Kosmos leaves to the person (kosmos#6063). Not answered here; its first message was not tested."
      return 4
    fi
    say "  [$prov] still waiting on a question that is not the trust prompt at ${POLL_SECS}s: '$because' - a first-run wedge: do not promote."
    return 1
  fi
  # It appeared but NEVER reached idle/working (stuck 'stopped') - a real not-online, a do-not-promote.
  say "  [$prov] did NOT come online within ${POLL_SECS}s (last state='${st:-<none>}')"; return 1
}

say "staging-agent-online-check: creating one Claude + one OpenAI agent on $URL, confirming each comes online and answers a first message, then removing them."
create_and_wait anthropic "$ANTHROPIC_DIR"; CLAUDE_RC=$?
create_and_wait openai "$OPENAI_DIR"; OPENAI_RC=$?

# Aggregation, CENTERED ON THE CLAUDE ARM (Splinter, 2026-09-04): Angel's #2129 fix
# definitively fixes the CLAUDE spawn wedge; it may NOT fix a separate OpenAI/Codex ("Susan")
# spawn issue, which is chased as its own card and must NOT block shipping the Claude fix +
# the OpenAI-only gating. So a Claude-arm failure hard-refuses, but a Claude-OK / OpenAI-FAIL
# result is a distinct exit 3 that the promoter SURFACES and routes (forceable), never an
# auto-hold. Precedence:
#   CLAUDE_RC 1  -> exit 1  (the Claude fix did not work: proven bad build, non-forceable)
#   CLAUDE_RC 2  -> exit 2  (cannot tell if the Claude fix works: HOLD, forceable)
#   CLAUDE_RC 0:
#     OPENAI_RC 0 -> exit 0 (both online: promote)
#     OPENAI_RC 1 -> exit 3 (Claude ONLINE, OpenAI/Codex FAILED: a possible separate codex
#                            issue #2129 does not fix - SURFACE + route, do not auto-hold)
#     OPENAI_RC 2 -> exit 2 (Claude ONLINE, OpenAI cannot-tell: HOLD, forceable)
#   CLAUDE_RC 4 (kosmos#11050: Claude waiting on its external imports question):
#     OPENAI_RC 0 -> exit 0, said plainly: the OpenAI arm answered its first message on this run, so the board's send
#                    path was shown; Claude's own first message was not
#     otherwise   -> exit 2 (cannot tell: neither arm answered a first message)
[ -z "$ACCOUNT_NOTE" ] || say "$ACCOUNT_NOTE"
if   [ "$CLAUDE_RC" -eq 1 ]; then
  say "FAIL: the CLAUDE agent did not come online (trust wedge / auth / timeout). DO NOT PROMOTE - the #2129 Claude fix is not working in this build."
  exit 1
elif [ "$CLAUDE_RC" -eq 4 ]; then
  if [ "$OPENAI_RC" -eq 0 ]; then
    say "PASS (Claude first message NOT tested): the Claude agent started and stopped at Claude Code's own external imports question, which Kosmos leaves to the person (kosmos#6063, kosmos#11050); the OpenAI agent came ONLINE and answered a first message. Claude's first message was not tested on this run."
    exit 0
  fi
  say "CANNOT-TELL: the Claude agent stopped at Claude Code's external imports question (kosmos#11050), and the OpenAI arm did not answer a first message, so no arm showed a first message answered. Not a pass; not a proven failure."
  exit 2
elif [ "$CLAUDE_RC" -eq 2 ]; then
  say "CANNOT-TELL: could not determine the CLAUDE arm (board/create error, shape mismatch, no enforcing board, or a first-run question on an account the check fell back to). Not a pass; not a proven failure."
  [ -z "$FELLBACK_FROM" ] || say "  This machine's usual Claude account was not used ($FELLBACK_FROM: $FELLBACK_WHY). Sign it in again and run the check again, or check by hand."
  exit 2
else
  case "$OPENAI_RC" in
    0) say "PASS: both a Claude and an OpenAI agent came ONLINE and answered a first message. The #2129 agent-spawn class is not present in this build."; exit 0 ;;
    1) say "PARTIAL: the CLAUDE arm is ONLINE (the #2129 fix works), but the OpenAI/Codex arm FAILED to come online."
       say "  This may be a SEPARATE codex-spawn issue that #2129 does not fix - NOT a reason to auto-hold the whole promote."
       say "  Surface to the operator with WHICH arm failed; the Claude fix + OpenAI gating are shippable. Promote is a routed decision (--force --hand-check \"<the ruling and what you checked>\" after a ruling)."
       exit 3 ;;
    *) say "CANNOT-TELL: the CLAUDE arm is ONLINE but the OpenAI arm could not be determined (board/create error, shape mismatch). HOLD."
       exit 2 ;;
  esac
fi
