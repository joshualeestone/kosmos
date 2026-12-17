#!/usr/bin/env bash
# test-staging-agent-online-check.sh - red-capable, hermetic coverage for the
# #2036/#2129 agent-spawn gate. This gate's whole value is the create -> online ->
# wedge discrimination, so every arm is proven here:
#   - both agents online (idle/working)            -> PASS  (exit 0)   <- positive control
#   - agents wedged at the trust prompt (#2129)    -> FAIL  (exit 1)   <- the red-capable arm
#   - auth_failed / never-online-in-window         -> FAIL  (exit 1)
#   - create refused (400)                          -> FAIL  (exit 1)
#   - a populated board                             -> PASS  (exit 0), its agents removed (kosmos#6906)
#   - online but no answer to the first message     -> CANNOT-TELL (2) (kosmos#6906)
#   - every created agent is removed, pass or fail; a failed removal is said (kosmos#6906)
#   - the CALLER exports the fixture's variables    -> same answers (#5849 control)
#   - a provider not signed in                      -> CANNOT-TELL (2)
#   - a first-run question on a Claude account the check fell back to -> CANNOT-TELL (2); on the usual one -> FAIL (1);
#     the trust prompt, auth_failed and a refused create stay FAIL (1) there; the account used is named (kosmos#10086)
#   - no board.token                                -> CANNOT-TELL (2)
#
# The board is faked by a file-backed transport injected through the gate's KOSMOS_AOC_CURL
# seam (no network, no PATH shimming, no listener). The fixture builds canned JSON with
# pure bash/printf - deliberately NO node subprocess - and tracks created agents in a
# per-case state file, exactly as a real board would across the POST -> /api/status calls.
# Hermetic: immune to this host's localhost-TCP flake and to any sandbox that blocks a
# nested subprocess from reaching a sibling listener.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK="$HERE/staging-agent-online-check.sh"
fail=0
pass() { printf 'PASS  %s\n' "$*"; }
bad()  { printf 'FAIL  %s\n' "$*"; fail=1; }

# --- the file-backed transport fixture (curl-argv in; body to -o, http code to stdout) ---
FIXDIR="$(mktemp -d "${TMPDIR:-/tmp}/aoc-fix.XXXXXX")"
cat > "$FIXDIR/fakeboard" <<'SH'
#!/usr/bin/env bash
# Fake transport for the agent-online gate. Parses curl's argv, writes the body to the
# -o file and prints the HTTP code to stdout. Pure bash - no node. Scenario via env
# (MOCK_ACCOUNTS/MOCK_AGENT_STATE/MOCK_CREATE/MOCK_PREEXISTING/MOCK_REPLY/MOCK_SEND/MOCK_REMOVE) + created-names
# in MOCK_STATE.
out=""; method="GET"; data=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2;;
    -X) method="$2"; shift 2;;
    --data) data="$2"; shift 2;;
    -H) shift 2;;
    -w) shift 2;;
    --max-time) shift 2;;
    http://*|https://*) url="$1"; shift;;
    -*) shift;;
    *) shift;;
  esac
done
route="/${url#*://*/}"
STATE="${MOCK_STATE:-/tmp/aoc-fakecurl.state}"
emit() { [ -n "$out" ] && printf '%s' "$1" > "$out"; printf '%s' "$2"; }
card() {  # <name> -> a status card JSON for the scenario state
  local nm="$1" st state because reason="-"
  st="${MOCK_AGENT_STATE:-idle}"
  # Per-provider mode: the created agent names carry the provider (verify2129-claude-... /
  # verify2129-openai-...). claude-ok-openai-wedge = Claude online, OpenAI wedged -> exit 3.
  # kosmos#10086 review 5: claude-ok-openai-firstrun = Claude online, OpenAI still on a first-run question at the end.
  if [ "$st" = claude-ok-openai-firstrun ]; then
    case "$nm" in
      *openai*) st=needs-you-firstrun ;;
      *)        st=idle ;;
    esac
  fi
  # kosmos#11050: the Claude agent on Claude Code's external imports question; the OpenAI arm idle, wedged, or on it too.
  case "$st" in
    openai-imports-claude-ok)
      case "$nm" in *openai*) st=imports ;; *) st=idle ;; esac ;;
    claude-imports-openai-ok|claude-imports-openai-wedge|claude-imports-openai-limit|imports-both)
      case "$nm" in
        *openai*) case "$st" in claude-imports-openai-ok) st=idle ;; claude-imports-openai-wedge) st=trust-wedge ;;
                    claude-imports-openai-limit) st=needs-you-other ;; *) st=imports ;; esac ;;
        *)        st=imports ;;
      esac ;;
  esac
  if [ "$st" = claude-ok-openai-wedge ]; then
    case "$nm" in
      *openai*) st=trust-wedge ;;
      *)        st=idle ;;
    esac
  fi
  # Transition modes driven by POLLNUM (the Nth poll after create; the pre-create fleet-count
  # call does not count). These are the RED-CAPABLE tests for the two-consecutive-online guard:
  #  flip-wedge = idle on poll 1 then a trust wedge -> under a 1-poll guard the agent would be
  #    declared online (a #2129 build ships); the 2-consecutive guard catches it (exit 1 WEDGED).
  #  idle-once  = idle on poll 1 then stopped -> reached online once but never 2-in-a-row ->
  #    slow/flapping -> cannot-tell (exit 2), not a hard refuse.
  case "$st" in
    flip-wedge) if [ "${POLLNUM:-1}" -le 1 ]; then st=idle; else st=trust-wedge; fi ;;
    idle-then-imports) if [ "${POLLNUM:-1}" -le 1 ]; then st=idle; else st=imports; fi ;;
    idle-once)  if [ "${POLLNUM:-1}" -le 1 ]; then st=idle; else st=stopped-forever; fi ;;
  esac
  case "$st" in
    working)         state=working;     because="working";;
    trust-wedge)     state=needs_you;   because="it is asking whether to trust its folder, and the default answer exits";;
    trust-wedge-caps) state=needs_you;  because="It Is Asking Whether To TRUST Its FOLDER";;
    auth)            state=auth_failed; because="its Claude sign-in is not working";;
    stopped-forever) state=stopped;     because="Claude is not running for this one";;
    needs-you-other) state=needs_you;   because="it has hit its usage limit";;
    needs-you-firstrun) state=needs_you; because="it is asking whether to turn on bypass permissions mode";;
    # kosmos#11050: a board that sends reason codes (#9701), as every board this gate promotes does: the older-board word
    # match reads "its folder" as the trust prompt, which is a refusal and never reaches the imports verdict.
    # kosmos#11061: MOCK_IMPORTS_KIND gives the question its code (coded), the code with other words (coded-reworded),
    # or the sentence under another code (wrongcode); unset, the sentence alone, as 0.8.60 sends it.
    imports)         state=needs_you;   reason=""; because="it is asking whether its instructions may import files from outside its folder"
                     case "${MOCK_IMPORTS_KIND:-}" in
                       coded) reason=external_imports ;;
                       coded-reworded) reason=external_imports; because="it wants to know whether outside files may be read in" ;;
                       wrongcode) reason=some_other_question ;;
                     esac ;;
    imports-near)    state=needs_you;   reason=""; because="it is asking whether its instructions may import files from outside its folder.";;
    imports-oldboard) state=needs_you; because="it is asking whether its instructions may import files from outside its folder";;
    rate-limited)    state=rate_limited; because="its account reported a usage limit";;
    # #9701: a board that sends reason codes. The words are deliberately NOT what the older-board fallback matches, so
    # each case shows the gate deciding on the code: reworded trust prompt, trust words on another question, limit words.
    coded-trust-reworded) state=needs_you; reason=trust_prompt; because="it wants a yes before it starts";;
    coded-other-trustwords) state=needs_you; reason=""; because="it is asking whether to trust its folder";;
    coded-limit-words) state=needs_you; reason=""; because="it has hit its usage limit";;
    coded-idle) state=idle; reason=""; because="it is sitting at its prompt";;
    # #9711: a null code and a because with a TAB in it (the JSON escape \t, decoded by the gate's own node reader), so the
    # gate's tab split is exercised on the one field that can hold one: because comes last and must keep its tail.
    coded-null-tab) state=needs_you; reason=""; because='it asked one thing\tthen another';;
    *)               state=idle;        because="it is sitting at its prompt";;
  esac
  # The REAL /api/status card is TOP-LEVEL sessionName/state/because (server.js status route),
  # not nested under classify. Emit that so the gate's real read path (c.classify||c -> c) is
  # what's exercised, not the defensive nested-classify fallback.
  if [ "$reason" = "-" ]; then
    printf '{"sessionName":"%s","state":"%s","because":"%s"}' "$nm" "$state" "$because"   # a board from before #9701
  elif [ -z "$reason" ]; then
    printf '{"sessionName":"%s","state":"%s","because":"%s","reason":null}' "$nm" "$state" "$because"
  else
    printf '{"sessionName":"%s","state":"%s","because":"%s","reason":"%s"}' "$nm" "$state" "$because" "$reason"
  fi
}
case "$route" in
  /api/accounts)
    # The REAL /api/accounts shape (server.js): a row is {provider, dir, connection:{state,...}}.
    # connection.state ("connected"/"none"/"unknown") is the cross-provider signal; Claude rows
    # also carry a derived badge (working/signed_in_unverified/signed_out/...). NOT a `connected`
    # boolean, NOT badge:"connected". This fixture emits the real shape so the parser is tested.
    a="${MOCK_ACCOUNTS:-both}"; rows=""; first=1
    # kosmos#10207: accounts answers that CHANGE between reads, or that are not the account list at all. AR is the
    # Nth read of /api/accounts in this case (kept beside the scenario state, removed with it).
    case "$a" in openai-checking-then-ok|openai-unknown-forever|openai-none|claude-unknown-then-ok|accounts-garbage|accounts-null|accounts-noshape|accounts-nullrow|openai-nofolder|claude-unknown-rejected|claude-nofolder|accounts-503-second|openai-none-and-unknown|openai-unknown-claude-out)
      _ar="${STATE}.acctreads"; AR=$(cat "$_ar" 2>/dev/null || echo 0); AR=$((AR+1)); printf '%s' "$AR" > "$_ar"
      cl='{"provider":"anthropic","dir":"/x/.claude","connection":{"state":"connected","badge":"working"}}'
      oa='{"provider":"openai","dir":"/x/.codex","connection":{"state":"connected"}}'
      case "$a" in
        accounts-garbage) emit 'not json' 200; exit 0;;
        accounts-null) emit 'null' 200; exit 0;;
        accounts-noshape) emit '{"unexpected":"shape"}' 200; exit 0;;
        # The real cold read of a ChatGPT sign-in (server.js + engine/openaiaccounts.js): unknown, being checked; the
        # third read has the answer.
        openai-checking-then-ok) [ "$AR" -ge 3 ] || oa='{"provider":"openai","dir":"/x/.codex","authMode":"chatgpt","connection":{"state":"unknown","because":"checking this sign-in with ChatGPT now","liveCheckPending":true}}';;
        openai-unknown-forever) oa='{"provider":"openai","dir":"/x/.codex","authMode":"chatgpt","connection":{"state":"unknown","because":"we could not reach ChatGPT to check this sign-in"}}';;
        accounts-nullrow) cl="null,$cl";;
        claude-unknown-rejected) cl='{"provider":"anthropic","dir":"/x/.claude","connection":{"state":"unknown","badge":"rejected","because":"we could not reach Claude Code"}}';;
        claude-nofolder) cl='{"provider":"anthropic","connection":{"state":"connected","badge":"working"}}';;
        accounts-503-second) if [ "$AR" -ge 2 ]; then emit '' 503; exit 0; fi; oa='{"provider":"openai","dir":"/x/.codex","connection":{"state":"unknown"}}';;
        openai-nofolder) oa='{"provider":"openai","connection":{"state":"connected"}}';;
        # two OpenAI accounts, one signed out and one the board answers on the second read
        openai-none-and-unknown) oa='{"provider":"openai","dir":"/x/.codex-out","connection":{"state":"none"}}'; if [ "$AR" -ge 2 ]; then oa="$oa,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"; else oa="$oa,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"unknown\"}}"; fi;;
        openai-unknown-claude-out) cl='{"provider":"anthropic","dir":"/x/.claude","connection":{"state":"none","badge":"signed_out"}}'; oa='{"provider":"openai","dir":"/x/.codex","connection":{"state":"unknown"}}';;
        openai-none) oa='{"provider":"openai","dir":"/x/.codex","connection":{"state":"none"}}';;
        claude-unknown-then-ok) [ "$AR" -ge 2 ] || cl='{"provider":"anthropic","dir":"/x/.claude","connection":{"state":"unknown"}}';;
      esac
      emit "{\"accounts\":[$cl,$oa]}" 200; exit 0;;
    esac
    # claude-signedout: Claude present but NOT connected (state none / badge signed_out) - the
    # parser must reject it -> MISSING anthropic -> cannot-tell. Proves the connection check.
    if [ "$a" = claude-signedout ]; then
      rows='{"provider":"anthropic","dir":"/x/.claude","connection":{"state":"none","badge":"signed_out"}}'
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-default-out ]; then
      # kosmos#10086: the 0.8.48 promote on Mortals. The machine's default Claude account is no longer signed in (state
      # none), a secondary one is, and the check makes its agent there.
      rows='{"provider":"anthropic","dir":"/x/.claude-gone","isDefault":true,"connection":{"state":"none","badge":"signed_out"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-default-out-rest-ended ] || [ "$a" = claude-default-out-rest-dead ]; then
      # kosmos#10086 review 1: the default not signed in and the only other Claude account skipped (its login ended),
      # so that one is tested anyway. -rest-dead names the folder this mock refuses a create on, as a real board would.
      other=/x/.claude-ended; [ "$a" = claude-default-out-rest-dead ] && other=/x/.claude-dead
      rows='{"provider":"anthropic","dir":"/x/.claude-gone","isDefault":true,"connection":{"state":"none"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"$other\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\",\"loginEnded\":true}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-none-first ]; then
      # kosmos#10086 review 5: no row marked default; the first Claude row is not signed in (a leftover), the second is.
      rows='{"provider":"anthropic","dir":"/x/.claude-left","connection":{"state":"none","badge":"signed_out"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-default-second ]; then
      # kosmos#10086 review 2: a signed-in account listed before the signed-in default.
      rows='{"provider":"anthropic","dir":"/x/.claude-other","connection":{"state":"connected","badge":"working"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude\",\"isDefault\":true,\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-default-first ]; then
      # review 3: the real board order, the connected default first and a dead secondary after it.
      rows='{"provider":"anthropic","dir":"/x/.claude","isDefault":true,"connection":{"state":"connected","badge":"working"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude-dead\",\"connection\":{\"state\":\"connected\",\"badge\":\"rejected\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-ok-plus-unknown ]; then
      # kosmos#10086 review 1: a usable Claude row plus a Claude row the board does not know yet (state unknown).
      rows='{"provider":"anthropic","dir":"/x/.claude","isDefault":true,"connection":{"state":"connected","badge":"working"}}'
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude-later\",\"connection\":{\"state\":\"unknown\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-usual-out ] || [ "$a" = claude-usual-ok ]; then
      # kosmos#10086 item 3: the default row (/x/.claude) not signed in (claude-usual-out) or signed in (claude-usual-ok),
      # then two signed-in rows: the first listed, and the one the board's agents run on (MOCK_PRE_ACCOUNT).
      if [ "$a" = claude-usual-out ]; then
        rows='{"provider":"anthropic","dir":"/x/.claude","isDefault":true,"connection":{"state":"none","badge":"signed_out"}}'
      else
        rows='{"provider":"anthropic","dir":"/x/.claude","isDefault":true,"connection":{"state":"connected","badge":"working"}}'
      fi
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude-first\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude-agents\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    elif [ "$a" = claude-dead-first ] || [ "$a" = claude-ended-first ] || [ "$a" = claude-dead-only ] || [ "$a" = claude-default-dead ] || [ "$a" = claude-signedout-first ]; then
      # kosmos#9079: a Claude row the board marks dead, listed FIRST, still reading state "connected": badge "rejected",
      # or loginEnded under badge "working". The create refuses /x/.claude-dead (below), so picking it reads red.
      # claude-default-dead (review 1 BLOCKER): the DEFAULT row marked dead, as a build like 0.8.23 can mark it (Check now
      # runs the same probe as the create). The gate must test it anyway, never pass on the secondary.
      if [ "$a" = claude-signedout-first ]; then
        # review 2: badge signed_out on a row that still reads state connected, so it reaches the skip itself.
        rows='{"provider":"anthropic","dir":"/x/.claude-dead","connection":{"state":"connected","badge":"signed_out"}}'
      elif [ "$a" = claude-default-dead ]; then
        rows='{"provider":"anthropic","dir":"/x/.claude-dead","isDefault":true,"connection":{"state":"connected","badge":"rejected"}}'
      elif [ "$a" = claude-ended-first ]; then
        rows='{"provider":"anthropic","dir":"/x/.claude-dead","connection":{"state":"connected","badge":"working","loginEnded":true}}'
      else
        rows='{"provider":"anthropic","dir":"/x/.claude-dead","connection":{"state":"connected","badge":"rejected"}}'
      fi
      [ "$a" = claude-dead-only ] || rows="$rows,{\"provider\":\"anthropic\",\"dir\":\"/x/.claude\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"
      rows="$rows,{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      emit "{\"accounts\":[$rows]}" 200
    else
      if [ "$a" = both ] || [ "$a" = no-openai ]; then
        rows="{\"provider\":\"anthropic\",\"dir\":\"${MOCK_CLAUDE_DIR:-/x/.claude}\",\"connection\":{\"state\":\"connected\",\"badge\":\"working\"}}"; first=0
      fi
      if [ "$a" = both ]; then
        [ "$first" = 1 ] || rows="$rows,"
        rows="$rows{\"provider\":\"openai\",\"dir\":\"/x/.codex\",\"connection\":{\"state\":\"connected\"}}"
      fi
      emit "{\"accounts\":[$rows]}" 200
    fi;;
  /api/status)
    # status-garbage: a 200 with NO recognized agent list - the gate must FAIL CLOSED (exit 2),
    # never read it as "0 agents" and let the fleet guard pass.
    if [ "${MOCK_AGENT_STATE:-idle}" = status-garbage ]; then emit '{"unexpected":"shape"}' 200; exit 0; fi
    # kosmos#10086 review 2: MOCK_STATUS_FIRST=<code> answers the FIRST /api/status read (the account preference) with it.
    if [ -n "${MOCK_STATUS_FIRST:-}" ] && [ ! -e "${STATE}.status1" ]; then : > "${STATE}.status1"; emit '{"agents":[{"sessionName":"x","state":"idle","because":"pre","account":{"dir":"/x/.claude-agents"}}]}' "$MOCK_STATUS_FIRST"; exit 0; fi   # a body that WOULD count: only the code keeps it out
    # kosmos#6906: unreadable once something has been removed (the gate must then keep that agent's files, and say so).
    if [ "${MOCK_STATUS_AFTER_RM:-}" = garbage ] && [ -s "${STATE}.removed" ]; then emit 'not json' 200; exit 0; fi
    # POLLNUM = the Nth /api/status poll AFTER at least one agent was created. The pre-create
    # fleet-count call sees an empty STATE and does not advance it, so poll 1 is the first real
    # poll (transition modes above rely on this).
    POLLNUM=1
    if [ -s "$STATE" ]; then
      _pc="${STATE}.polls"; POLLNUM=$(cat "$_pc" 2>/dev/null || echo 0); POLLNUM=$((POLLNUM+1)); printf '%s' "$POLLNUM" > "$_pc"
    fi
    pre="${MOCK_PREEXISTING:-0}"; parts=""; first=1; i=0
    while [ "$i" -lt "$pre" ]; do
      [ "$first" = 1 ] || parts="$parts,"; first=0
      # kosmos#10086 item 3: MOCK_PRE_ACCOUNT gives each pre-existing agent the account folder it runs on, as the real
      # /api/status row does (account.dir); MOCK_PRE_PROVIDER adds account.provider, as a vendor or Qwen agent has.
      # MOCK_PRE_ACCOUNT_LAST gives the LAST one another folder; MOCK_PRE_STATE their state (default idle).
      pa="${MOCK_PRE_ACCOUNT:-}"; [ -z "${MOCK_PRE_ACCOUNT_LAST:-}" ] || [ "$i" != "$((pre-1))" ] || pa="$MOCK_PRE_ACCOUNT_LAST"
      acct=""; [ -z "$pa" ] || acct=",\"account\":{\"dir\":\"$pa\"${MOCK_PRE_PROVIDER:+,\"provider\":\"$MOCK_PRE_PROVIDER\"}}"
      parts="$parts{\"sessionName\":\"${MOCK_PRE_NAME:-pre}-$i\",\"state\":\"${MOCK_PRE_STATE:-idle}\",\"because\":\"pre\"$acct}"
      i=$((i+1))
    done
    # noshow: emit NO card for the created agents (a board-shape mismatch / never-spawned
    # agent), so the gate's card never matches and the poll times out with seen=0.
    if [ -f "$STATE" ] && [ "${MOCK_AGENT_STATE:-idle}" != noshow ]; then
      while IFS= read -r nm; do
        [ -z "$nm" ] && continue
        [ "$first" = 1 ] || parts="$parts,"; first=0
        parts="$parts$(card "$nm")"
      done < "$STATE"
    fi
    emit "{\"agents\":[$parts]}" 200;;
  /api/agents)
    if [ "$method" = POST ]; then
      # kosmos#9079: the board refuses a create on an account whose sign-in is dead.
      case "$data" in *'"account":"/x/.claude-dead"'*) emit '{"error":"that account'"'"'s Claude sign-in is not working, so an agent created on it would not be able to run"}' 400; exit 0;; esac
      if [ "${MOCK_CREATE:-ok}" = refuse400 ]; then
        emit '{"error":"its sign-in is not working"}' 400
      elif [ "${MOCK_CREATE:-ok}" = refuse400-coded ]; then
        emit '{"error":"that account cannot be used right now","code":"sign_in"}' 400   # #9701: no sign-in words, the code says it
      elif [ "${MOCK_CREATE:-ok}" = refuse400-coded-other ]; then
        emit '{"error":"that account cannot be used: sign in again","code":"account_unusable"}' 400   # #9701: sign-in words, the board's other code
      elif [ "${MOCK_CREATE:-ok}" = refuse400-other ]; then
        emit '{"error":"that is not a name we can read"}' 400
      else
        nm="$(printf '%s' "$data" | sed -n 's/.*"name":"\([^"]*\)".*/\1/p')"
        # kosmos#6906: a gate agent must not raise the public agents-created count (the real board pings unless the
        # body says notifyCreated:false). This fake refuses a create without it, so dropping it turns every arm red.
        case "$data" in *'"notifyCreated":false'*) ;; *) emit '{"error":"the gate must send notifyCreated:false"}' 400; exit 0;; esac
        # kosmos#6908: nor take part in the community; the fake refuses a create without community:false.
        case "$data" in *'"community":false'*) ;; *) emit '{"error":"the gate must send community:false"}' 400; exit 0;; esac
        # The REAL board refuses a name over 32 characters (kosmos#6906: the gate's old names were longer).
        if [ "${#nm}" -gt 32 ]; then emit '{"outcome":"refused","because":"keep it to 32 characters or fewer","field":"name"}' 400; exit 0; fi
        printf '%s\n' "$nm" >> "$STATE"
        # kosmos#6906: what the real create writes to disk (in the case's sandbox): a launchd job file and a worker folder.
        if [ "${MOCK_NO_FILES:-}" = 1 ]; then :   # kosmos#6922: the board wrote its files where the gate does not look
        elif [ -n "${AGENT_WORKFORCE_LAUNCH:-}" ] && [ -n "${AGENT_WORKFORCE_WORKERS:-}" ]; then
          mkdir -p "$AGENT_WORKFORCE_LAUNCH" "$AGENT_WORKFORCE_WORKERS/$nm"; : > "$AGENT_WORKFORCE_LAUNCH/com.kosmos.agent.$nm.plist"
        elif [ "${MOCK_WRITE_HOME:-}" = 1 ]; then
          # kosmos#6922: unsandboxed, the engine's default layout under the case's own throwaway HOME.
          mkdir -p "$HOME/Library/LaunchAgents" "$HOME/work/workers/$nm"; : > "$HOME/Library/LaunchAgents/com.kosmos.agent.$nm.plist"
        fi
        # kosmos#6906: lost = the board made the agent but the answer never arrived (a timeout): no body, code 000.
        if [ "${MOCK_CREATE:-ok}" = lost ]; then printf '000'; exit 0; fi
        # kosmos#6906: othername = the board made the agent but answers with ANOTHER agent's name (one already on it).
        if [ "${MOCK_CREATE:-ok}" = othername ]; then emit '{"outcome":"created","name":"someone-else"}' 200; exit 0; fi
        # The REAL board returns the result object at TOP LEVEL (server.js sendJson(res,code,result)
        # -> {outcome, name, ...}), NOT nested under a `result` key. Emit that so the gate's
        # top-level `j.name` read path is exercised (its `j.result.name||j.name` fallback stays
        # non-vacuous), matching the /api/status and /api/accounts real-shape fixtures.
        emit "{\"outcome\":\"created\",\"name\":\"$nm\"}" 200
      fi
    else emit '{}' 404; fi;;
  /api/agent/*/thread)
    # kosmos#6906: the first message and its answer. The REAL GET shape is {messages:[{at,text,from}]}: the person's own
    # message has from null, the agent's answer has from = its session name. MOCK_REPLY=none (no answer) / other (an
    # answer from a different name) must not count; MOCK_SEND=refuse refuses the message.
    nm="${route#/api/agent/}"; nm="${nm%/thread}"
    if [ "$method" = POST ]; then
      if [ "${MOCK_SEND:-ok}" = refuse ]; then emit '{"error":"we could not send that"}' 500; exit 0; fi
      # kosmos#9384: resendfail = the first send goes, a second one is refused.
      if [ "${MOCK_SEND:-ok}" = resendfail ] && grep -qx "$nm" "${STATE}.sent" 2>/dev/null; then emit '{"error":"we could not send that"}' 500; exit 0; fi
      printf '%s\n' "$nm" >> "${STATE}.sent"
      # kosmos#9384: unconfirmed = the board could not confirm the line left the box (a second copy could join it).
      if [ "${MOCK_SEND:-ok}" = unconfirmed ]; then emit '{"delivery":{"state":"unconfirmed"},"recorded":true}' 200; exit 0; fi
      # kosmos#9384 review 1: resendheld = the first send is placed, a second one is answered 200 but held.
      if [ "${MOCK_SEND:-ok}" = resendheld ] && [ "$(grep -cx "$nm" "${STATE}.sent")" -ge 2 ]; then emit '{"delivery":{"state":"could_not","held":true},"recorded":true}' 200; exit 0; fi
      emit '{"delivery":{"state":"placed"},"recorded":true}' 200
    else
      msgs=""
      if grep -qx "$nm" "${STATE}.sent" 2>/dev/null; then
        now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
        msgs="{\"at\":\"$now\",\"text\":\"A release check: reply ready.\",\"from\":null}"
        reply="${MOCK_REPLY:-ready}"
        # kosmos#9384 (#9398): afterresend = the first placed message never reached the agent; it answers the second.
        if [ "$reply" = afterresend ]; then
          if [ "$(grep -cx "$nm" "${STATE}.sent" 2>/dev/null)" -ge 2 ]; then reply=ready; else reply=none; fi
        fi
        case "$reply" in
          none) ;;
          other) msgs="$msgs,{\"at\":\"$now\",\"text\":\"ready\",\"from\":\"someone-else\"}" ;;
          # The real thread adds a kind:"question" row FROM the agent while it waits on a prompt: not an answer. Dated, as a
          # REPORTED question's row is (askedAt); an unreported one carries at:null, which the date filter drops anyway.
          question) msgs="$msgs,{\"at\":\"$now\",\"text\":\"Allow this?\",\"from\":\"$nm\",\"kind\":\"question\"}" ;;
          # A row from the agent dated before the message was sent: not an answer to it.
          old) msgs="$msgs,{\"at\":\"2026-01-01T00:00:00Z\",\"text\":\"ready\",\"from\":\"$nm\"}" ;;
          *) msgs="$msgs,{\"at\":\"$now\",\"text\":\"ready\",\"from\":\"$nm\"}" ;;
        esac
      fi
      emit "{\"messages\":[$msgs]}" 200
    fi;;
  /api/agent/*/removal)
    # kosmos#6906: the board's own Remove agent. Takes the agent off the board (out of STATE, so /api/status stops
    # listing it) and records it; MOCK_REMOVE=fail refuses.
    nm="${route#/api/agent/}"; nm="${nm%/removal}"
    if [ "$method" = DELETE ]; then
      if [ "${MOCK_REMOVE:-ok}" = fail ]; then emit '{"error":"we could not remove that"}' 500; exit 0; fi
      # The real route answers 200 for a PARTIAL removal too (the agent may still run): nothing taken off the board.
      if [ "${MOCK_REMOVE:-ok}" = partial ]; then emit '{"outcome":"partial","because":"we could not stop it starting again"}' 200; exit 0; fi
      grep -vx "$nm" "$STATE" > "${STATE}.tmp" 2>/dev/null; mv "${STATE}.tmp" "$STATE"
      printf '%s\n' "$nm" >> "${STATE}.removed"
      emit '{"outcome":"removed"}' 200
    else emit '{}' 404; fi;;
  /api/agent/*/leftover)
    # kosmos#6922: the board's own delete-leftover (#514). GET is the plan, carrying the BOARD's launchd label
    # (MOCK_LABEL_SUFFIX stands for a board under another world, whose label the gate could not derive). DELETE moves the
    # job file and worker folder to the Trash (deleted here, in the case's sandbox) and answers deleted. A stand-in for
    # the real refusal set (a live session, tmux unreadable, a held move), not a model of it: it refuses while the name
    # is still listed. MOCK_LEFTOVER=refuse (files kept) / partial (files kept) / partial-tokens (files gone, tokens
        # stuck) / nothing / notrash (deleted for good) / lost (the first DELETE gets no answer and does nothing) / landed
    # (the first DELETE acts, then its answer is lost) / running and nocheck (the real safety refusals) / noroute (an old board);
    # MOCK_LEFTOVER_TYPED=1 refuses unless the body types the name. kosmos#8477: like the real route, the DELETE refuses
    # (deleting nothing) unless the body carries the plan confirm as "confirmed", and its refusal sends the plan back.
    nm="${route#/api/agent/}"; nm="${nm%/leftover}"
    if [ "$method" = GET ] || [ -z "$method" ]; then
      # kosmos#8477 review 11: MOCK_SEQ, a scripted board for the combination table. The plan has a version (bumped by a
      # `changed` answer); its confirm is 4.v<version>-<name>. MOCK_SEQ_GET: ok, fail (every read), okonce (the first only).
      if [ -n "${MOCK_SEQ:-}" ]; then
        if [ ! -e "${AGENT_WORKFORCE_LAUNCH:-/nonexistent}/com.kosmos.agent.$nm.plist" ] && [ ! -e "${AGENT_WORKFORCE_WORKERS:-/nonexistent}/$nm" ]; then
          emit "{\"ok\":false,\"because\":\"nothing of $nm is left on this computer, so there is nothing to delete.\"}" 200; exit 0
        fi
        case "${MOCK_SEQ_GET:-ok}" in
          fail) emit '{"error":"boom"}' 500; exit 0;;
          okonce) if [ -e "${STATE}.g.$nm" ]; then emit '{"error":"boom"}' 500; exit 0; fi; : > "${STATE}.g.$nm";;
        esac
        v="$(cat "${STATE}.v.$nm" 2>/dev/null || echo 1)"
        emit "{\"ok\":true,\"name\":\"$nm\",\"job\":{\"path\":\"/x/com.kosmos.agent.$nm.plist\",\"label\":\"com.kosmos.agent.$nm${MOCK_LABEL_SUFFIX:-}\"},\"toTrash\":true,\"typeToConfirm\":null,\"confirm\":\"4.v$v-$nm\"}" 200; exit 0
      fi
      # typeToConfirm is the agent's shown name when the route asks for it (MOCK_SHOWN stands for a display name).
      ttc=null; [ "${MOCK_LEFTOVER_TYPED:-}" = 1 ] && ttc="\"${MOCK_SHOWN:-$nm}\""
      if [ "${MOCK_LEFTOVER:-ok}" = noroute ]; then emit '{}' 404; exit 0; fi
      # MOCK_PLAN=refused: the real plan answers 200 with ok:false for a refusal; fail: the GET itself fails.
      # The real plan refuses with ok:false where the DELETE would (running, tmux unreadable).
      case "${MOCK_LEFTOVER:-}" in running|nocheck) emit '{"ok":false,"because":"refused by the plan"}' 200; exit 0;; esac
      # transient: the plan refuses too until the first DELETE has met the closing pane (review 6).
      # (cat, not grep -c on the file: grep -c on a file not made yet prints nothing, not 0, which hid this for the
      # first agent until a mutant showed it.)
      if [ "${MOCK_LEFTOVER:-}" = transient ] && [ "$(cat "${STATE}.leftover" 2>/dev/null | grep -cx "$nm")" = 0 ]; then
        emit "{\"ok\":false,\"because\":\"$nm is running, so there is nothing left over to delete\"}" 200; exit 0
      fi
      if [ "${MOCK_PLAN:-}" = refused ]; then emit '{"ok":false,"because":"we could not check whether it is running right now"}' 200; exit 0; fi
      if [ "${MOCK_PLAN:-}" = fail ]; then emit '{"error":"boom"}' 500; exit 0; fi
      # kosmos#8496: failonce: each name's first plan read fails, later ones answer.
      if [ "${MOCK_PLAN:-}" = failonce ] && [ "$(cat "${STATE}.planget" 2>/dev/null | grep -cx "$nm")" = 0 ]; then
        printf '%s\n' "$nm" >> "${STATE}.planget"; emit '{"error":"boom"}' 500; exit 0
      fi
      emit "{\"ok\":true,\"name\":\"$nm\",\"job\":{\"path\":\"/x/com.kosmos.agent.$nm.plist\",\"label\":\"com.kosmos.agent.$nm${MOCK_LABEL_SUFFIX:-}\"},\"toTrash\":true,\"typeToConfirm\":$ttc,\"confirm\":\"4.mock-$nm\"}" 200
    elif [ "$method" = DELETE ]; then
      printf '%s\n' "$nm" >> "${STATE}.leftover"
      # kosmos#8477 review 11: MOCK_SEQ, the n-th DELETE's answer, one item per DELETE (past the list: ok). Items: ok,
      # lost (no answer, nothing done), landed (done, the answer lost), safety (the pane running), changed (the plan
      # moved on: a new version, sent back), unconfirmed (sent back with the plan). MOCK_SEQ_ENFORCE=1 is the new board:
      # ok and landed need the current confirm, or it refuses as the engine does. Without it (main's board), changed and
      # unconfirmed do not exist and are answered as ok.
      if [ -n "${MOCK_SEQ:-}" ]; then
        sqplist="${AGENT_WORKFORCE_LAUNCH:-/nonexistent}/com.kosmos.agent.$nm.plist"; sqdir="${AGENT_WORKFORCE_WORKERS:-/nonexistent}/$nm"
        if [ ! -e "$sqplist" ] && [ ! -e "$sqdir" ]; then emit "{\"outcome\":\"refused\",\"because\":\"nothing of $nm is left on this computer, so there is nothing to delete.\"}" 400; exit 0; fi
        n="$(grep -cx "$nm" "${STATE}.leftover")"
        item="$(printf '%s,' "$MOCK_SEQ" | cut -d, -f"$n")"; [ -n "$item" ] || item=ok
        v="$(cat "${STATE}.v.$nm" 2>/dev/null || echo 1)"
        plan=",\"plan\":{\"ok\":true,\"name\":\"$nm\",\"confirm\":\"4.v$v-$nm\"}"
        if [ -n "${MOCK_SEQ_ENFORCE:-}" ]; then
          case "$item" in ok|landed)
            case "$data" in *"\"confirmed\":\"4.v$v-$nm\""*) ;;
              *"\"confirmed\":"*) emit "{\"outcome\":\"refused\",\"changed\":true,\"because\":\"What Kosmos would do here is different now, so nothing was deleted. Look at what it says now before deleting.\"$plan}" 400; exit 0;;
              *) emit "{\"outcome\":\"refused\",\"changed\":true,\"unconfirmed\":true,\"because\":\"Kosmos was not told what you agreed to delete, perhaps because this page is from before an update, so nothing was deleted. Reload the page and look again before deleting.\"$plan}" 400; exit 0;;
            esac;;
          esac
        else
          case "$item" in changed|unconfirmed) item=ok;; esac
        fi
        case "$item" in
          ok) rm -f "$sqplist"; rm -rf "$sqdir"; emit "{\"outcome\":\"deleted\",\"toTrash\":true,\"shown\":\"$nm\"}" 200;;
          landed) rm -f "$sqplist"; rm -rf "$sqdir"; printf '000';;
          lost) printf '000';;
          safety) emit "{\"outcome\":\"refused\",\"because\":\"$nm is running, so there is nothing left over to delete\"}" 400;;
          changed) v=$((v+1)); printf '%s' "$v" > "${STATE}.v.$nm"
                   emit "{\"outcome\":\"refused\",\"changed\":true,\"because\":\"What Kosmos would do here is different now, so nothing was deleted. Look at what it says now before deleting.\",\"plan\":{\"ok\":true,\"name\":\"$nm\",\"confirm\":\"4.v$v-$nm\"}}" 400;;
          # review 12: as the engine, `unconfirmed` only when nothing was sent; a confirm that was sent meets `changed`.
          unconfirmed) case "$data" in *'"confirmed":'*)
                         emit "{\"outcome\":\"refused\",\"changed\":true,\"because\":\"What Kosmos would do here is different now, so nothing was deleted. Look at what it says now before deleting.\"$plan}" 400; exit 0;; esac
                       emit "{\"outcome\":\"refused\",\"changed\":true,\"unconfirmed\":true,\"because\":\"Kosmos was not told what you agreed to delete, perhaps because this page is from before an update, so nothing was deleted. Reload the page and look again before deleting.\"$plan}" 400;;
        esac; exit 0
      fi
      if [ "${MOCK_LEFTOVER:-ok}" = lost ] && [ "$(grep -cx "$nm" "${STATE}.leftover")" = 1 ]; then printf '000'; exit 0; fi
      if [ "${MOCK_LEFTOVER:-ok}" = noroute ]; then emit '{}' 404; exit 0; fi
      # err500: the route failed part way; lost2: no answer, twice; lostnothing: the first DELETE is lost and does nothing,
      # and the retry's board looks elsewhere ("nothing of" it) while the files are still at this machine's paths;
      # garbage200: a 200 the gate cannot read.
      case "${MOCK_LEFTOVER:-ok}" in
        err500) emit '{"error":"the delete failed partway and we cannot tell you how far it got"}' 500; exit 0;;
        lost2) printf '000'; exit 0;;
        lostnothing) if [ "$(grep -cx "$nm" "${STATE}.leftover")" = 1 ]; then printf '000'; exit 0; fi
                     emit "{\"outcome\":\"refused\",\"because\":\"nothing of ${MOCK_SHOWN:-$nm} is left on this computer, so there is nothing to delete.\"}" 400; exit 0;;
        garbage200) emit '<html>proxy</html>' 200; exit 0;;
        # runlost (review 7): the board refuses (the pane still running), then every later answer is lost.
        runlost) if [ "$(grep -cx "$nm" "${STATE}.leftover")" = 1 ]; then
                   emit "{\"outcome\":\"refused\",\"because\":\"$nm is running, so there is nothing left over to delete\"}" 400; exit 0
                 fi; printf '000'; exit 0;;
        # notrashfield: a deleted answer from a board that does not say where the files went.
        notrashfield) rm -f "${AGENT_WORKFORCE_LAUNCH:-/nonexistent}/com.kosmos.agent.$nm.plist"; rm -rf "${AGENT_WORKFORCE_WORKERS:-/nonexistent}/$nm"
                      emit "{\"outcome\":\"deleted\",\"shown\":\"$nm\"}" 200; exit 0;;
      esac
      # transient: the first DELETE meets a pane still closing (a plan refusal, no steps); the next one clears.
      if [ "${MOCK_LEFTOVER:-ok}" = transient ] && [ "$(grep -cx "$nm" "${STATE}.leftover")" = 1 ]; then
        emit "{\"outcome\":\"refused\",\"because\":\"$nm is running, so there is nothing left over to delete\"}" 400; exit 0
      fi
      if grep -qx "$nm" "$STATE" 2>/dev/null; then emit "{\"outcome\":\"refused\",\"because\":\"$nm is still on the board\"}" 400; exit 0; fi
      # review 10: the two other `changed` refusals, which are real ones. differs: every DELETE meets a plan that changed;
      # unreadable: every DELETE meets a community read that failed. Both send the plan back, with no `unconfirmed`.
      case "${MOCK_LEFTOVER:-ok}" in
        differs) emit "{\"outcome\":\"refused\",\"changed\":true,\"because\":\"What Kosmos would do here is different now, so nothing was deleted. Look at what it says now before deleting.\",\"plan\":{\"ok\":true,\"name\":\"$nm\",\"confirm\":\"4.other-$nm\"}}" 400; exit 0;;
        unreadable) emit "{\"outcome\":\"refused\",\"changed\":true,\"because\":\"Kosmos could not read part of what is left of this agent just now, so nothing was deleted. Look at what it says now before deleting.\",\"plan\":{\"ok\":true,\"name\":\"$nm\",\"readFailed\":true,\"confirm\":\"4.other-$nm\"}}" 400; exit 0;;
      esac
      planback=",\"plan\":{\"ok\":true,\"name\":\"$nm\",\"confirm\":\"4.mock-$nm\"}"
      case "$data" in *"\"confirmed\":\"4.mock-$nm\""*) ;; *)
        emit "{\"outcome\":\"refused\",\"changed\":true,\"unconfirmed\":true,\"because\":\"Kosmos was not told what you agreed to delete, perhaps because this page is from before an update, so nothing was deleted. Reload the page and look again before deleting.\"$planback}" 400; exit 0;; esac
      if [ "${MOCK_LEFTOVER_TYPED:-}" = 1 ]; then
        case "$data" in *"\"typed\":\"${MOCK_SHOWN:-$nm}\""*) ;; *) emit "{\"outcome\":\"refused\",\"because\":\"type $nm to confirm; nothing was deleted\"}" 400; exit 0;; esac
      fi
      gone() { rm -f "${AGENT_WORKFORCE_LAUNCH:-/nonexistent}/com.kosmos.agent.$nm.plist"; rm -rf "${AGENT_WORKFORCE_WORKERS:-/nonexistent}/$nm"; }
      if [ "${MOCK_LEFTOVER:-ok}" = landed ]; then
        if [ "$(grep -cx "$nm" "${STATE}.leftover")" = 1 ]; then gone; printf '000'; exit 0; fi
        emit "{\"outcome\":\"refused\",\"because\":\"nothing of ${MOCK_SHOWN:-$nm} is left on this computer, so there is nothing to delete.\"}" 400; exit 0
      fi
      case "${MOCK_LEFTOVER:-ok}" in
        running) emit "{\"outcome\":\"refused\",\"because\":\"$nm is running, so there is nothing left over to delete\"}" 400; exit 0;;
        # Refusals from del() AFTER its plan passed carry steps (every move failed; the community standing reset failed).
        movefail) emit '{"outcome":"refused","because":"we could not move its folder or its auto-start file. None of its files were moved.","steps":[{"step":"its community standing","ok":true},{"step":"its folder","ok":false,"because":"EPERM"}]}' 400; exit 0;;
        held409) emit '{"outcome":"refused","because":"an account move is in progress"}' 409; exit 0;;
        nocheck) emit "{\"outcome\":\"refused\",\"because\":\"we could not check whether $nm is running, so nothing was deleted\"}" 400; exit 0;;
        # A real PARTIAL has moved something (gone.length > 0): here the job file went, the folder stayed (review 7).
        partial) rm -f "${AGENT_WORKFORCE_LAUNCH:-/nonexistent}/com.kosmos.agent.$nm.plist"
                 emit '{"outcome":"partial","because":"we could not move its folder. its auto-start file is gone."}' 200; exit 0;;
        partial-tokens) gone; emit '{"outcome":"partial","because":"we could not revoke its sender tokens. its folder and its auto-start file are gone."}' 200; exit 0;;
        # The real board says this only when it finds no files: as if create had written them where the board does not look.
        nothing) gone; emit "{\"outcome\":\"refused\",\"because\":\"nothing of ${MOCK_SHOWN:-$nm} is left on this computer, so there is nothing to delete.\"}" 400; exit 0;;
        notrash) gone; emit "{\"outcome\":\"deleted\",\"toTrash\":false,\"shown\":\"$nm\"}" 200; exit 0;;
      esac
      gone; emit "{\"outcome\":\"deleted\",\"toTrash\":true,\"shown\":\"$nm\"}" 200
    else emit '{}' 404; fi;;
  *) emit '{}' 404;;
esac
SH
chmod +x "$FIXDIR/fakeboard"

has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }

# run_case <label> <expected-exit> [--expect "<substr>"] <VAR=val ...>  (trailing VARs = scenario)
# The optional --expect asserts a substring of the OUTPUT, not just the exit code. This matters
# because several distinct behaviours share an exit code (a trust wedge and a non-trust
# not-online both exit 1; a fail-closed refusal and a never-appeared both exit 2), so an
# exit-code-only assertion is NOT red-capable for the specific branch being tested.
run_case() {
  local label="$1" exp="$2"; shift 2
  local want="" kept="" reject=""
  if [ "${1:-}" = "--kept" ]; then kept=1; shift; fi
  if [ "${1:-}" = "--expect" ]; then want="$2"; shift 2; fi
  # kosmos#8496: --reject "<substr>": the output must NOT contain it (an outcome told apart by what is not said).
  if [ "${1:-}" = "--reject" ]; then reject="$2"; shift 2; fi
  local root state outp rc
  root="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$root/board.token"
  state="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$state"
  # kosmos#5849: the caller's own values for these are cleared before the case's are applied, or a case inherits an
  # exported scenario and goes red with nothing naming why. The "CALLER exports" case below is the control for this
  # list: the caller exports every name on it.
  outp="$(env -u KOSMOS_HOME -u KOSMOS_AGENT_REPLY_TIMEOUT -u KOSMOS_AGENT_RESEND_AFTER -u KOSMOS_WORLD \
    -u KOSMOS_AOC_ACCT_READS -u KOSMOS_AOC_ACCT_GAP -u MOCK_ACCOUNTS -u MOCK_PRE_ACCOUNT -u MOCK_PRE_NAME -u MOCK_PRE_ACCOUNT_LAST -u MOCK_PRE_STATE -u MOCK_STATUS_FIRST -u MOCK_PRE_PROVIDER -u MOCK_AGENT_STATE -u MOCK_IMPORTS_KIND -u MOCK_CLAUDE_DIR -u MOCK_CREATE -u MOCK_PREEXISTING -u MOCK_REPLY -u MOCK_SEND -u MOCK_REMOVE -u MOCK_STATUS_AFTER_RM -u MOCK_LEFTOVER -u MOCK_LEFTOVER_TYPED -u MOCK_LABEL_SUFFIX -u MOCK_SHOWN -u MOCK_WRITE_HOME -u MOCK_PLAN -u MOCK_NO_FILES -u MOCK_SEQ -u MOCK_SEQ_GET -u MOCK_SEQ_ENFORCE \
    AGENT_WORKFORCE_LAUNCH="$root/LaunchAgents" AGENT_WORKFORCE_WORKERS="$root/workers" AGENT_WORKFORCE_DATA="$root/data" \
    `# #7086: before "$@", so a case's own value wins (env keeps the last one)` \
    KOSMOS_AOC_LOST_TRIES=3 KOSMOS_AOC_LOST_GAP=0 \
    `# kosmos#10207: no real wait between two reads of the accounts; a case's own values win` \
    KOSMOS_AOC_ACCT_GAP=0 \
    `# kosmos#9384: a second send 2 s into a 3 s wait (usually met by a case with no answer); a case's own values win` \
    KOSMOS_AGENT_RESEND_AFTER=2 KOSMOS_AGENT_REPLY_TIMEOUT=3 \
    "$@" MOCK_STATE="$state" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" \
    KOSMOS_STORE_ROOT="$root" KOSMOS_PORT=19999 \
    KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=4 \
    bash "$CHECK" 2>&1)"
  rc=$?
  # kosmos#6906: every agent the check created is removed, whatever the verdict (a failed removal is said, and
  # exempts the case from this assertion).
  # ... and nothing of theirs on disk: no job file, no worker folder (kosmos#6906: they broke validations on Mortals).
  local files; files="$(ls "$root/LaunchAgents" "$root/workers" 2>/dev/null | grep verify2129 | tr '\n' ' ')"
  # --kept: the files must still be there (the board refused, and a refusal is never overridden): both agents' job file
  # and worker folder, four entries.
  if [ -n "$kept" ] && [ "$(ls "$root/LaunchAgents" "$root/workers" 2>/dev/null | grep -c verify2129)" != 4 ]; then
    rm -rf "$root" "$state"*; bad "$label: the board refused, but the files did not stay: [$files]"; return
  fi
  if [ -n "$files" ] && ! has "$outp" "could not remove" && ! has "$outp" "so its files were left" && ! has "$outp" "could not delete its files here"; then
    rm -rf "$root" "$state"*; bad "$label: files left on disk after the check: $files"; return
  fi
  if [ -s "$state" ] && ! has "$outp" "could not remove"; then
    local left; left="$(tr '\n' ' ' < "$state" 2>/dev/null)"
    rm -rf "$root" "$state"*; bad "$label: agents left on the board after the check: $left"; return
  fi
  if [ -n "$want" ] && ! has "$outp" "$want"; then
    rm -rf "$root" "$state"*; bad "$label: expected output to contain '$want' | got: $(printf '%s' "$outp" | tr '\n' '~' | tail -c 300)"; return
  fi
  if [ -n "$reject" ] && has "$outp" "$reject"; then
    rm -rf "$root" "$state"*; bad "$label: output must not contain '$reject' | got: $(printf '%s' "$outp" | tr '\n' '~' | tail -c 300)"; return
  fi
  rm -rf "$root" "$state"*
  if [ "$rc" = "$exp" ]; then pass "$label -> exit $rc"; else bad "$label: expected exit $exp, got $rc | out: $(printf '%s' "$outp" | head -3 | tr '\n' '~')"; fi
}

run_case "both agents online (positive control)"        0  MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle
# kosmos#10086 item 3: the usual Claude account cannot be used, so the agent is made on the one the board's agents use.
run_case "#10086: usual account out, two agents on another -> made on the agents' account (0)" 0 --expect "The Claude agent is made on /x/.claude-agents instead. It is the account that 2 of this board's own agents run on" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents
run_case "#10086 review 2: three agents, two on one account and one on the first listed -> the two (0)" 0 --expect "made on /x/.claude-agents instead. It is the account that 2 of" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=3 MOCK_PRE_ACCOUNT=/x/.claude-agents MOCK_PRE_ACCOUNT_LAST=/x/.claude-first
run_case "#10086 review 2: agents on another account but stopped do not count -> the first usable (0)" 0 --expect "made on /x/.claude-first instead." --reject "of this board's own agents" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents MOCK_PRE_STATE=stopped
run_case "#10086 review 2: the first status read answers 503 -> no preference, the first usable (0)" 0 --expect "made on /x/.claude-first instead." --reject "of this board's own agents" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents MOCK_STATUS_FIRST=503
run_case "#10086: usual account out, no agent names an account -> the first usable, as before (0)" 0 --expect "The Claude agent is made on /x/.claude-first instead." MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2
run_case "#10086 review 1: a usable Claude account plus one the board does not know yet is read once (0)" 0 --expect "The Claude agent is made on /x/.claude." --reject "does not know yet" MOCK_ACCOUNTS=claude-ok-plus-unknown KOSMOS_AOC_ACCT_GAP=0
run_case "#10086 review 3: agents on the usual account itself, which is out, are not followed onto it (0)" 0 --expect "made on /x/.claude-first instead." --reject "of this board's own agents" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude
run_case "#10086 review 3: idle gate agents an earlier run left (verify2129-) are not counted (0)" 0 --expect "made on /x/.claude-first instead." --reject "of this board's own agents" MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents MOCK_PRE_NAME=verify2129-old
run_case "#10086: usual account signed in -> it is used, whatever the agents run on (0)" 0 --expect "The Claude agent is made on /x/.claude." MOCK_ACCOUNTS=claude-usual-ok MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents
run_case "#10086: agents on a vendor folder (account names a provider) do not count -> the first usable (0)" 0 --expect "The Claude agent is made on /x/.claude-first instead." MOCK_ACCOUNTS=claude-usual-out MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-agents MOCK_PRE_PROVIDER=deepseek
run_case "#10086: agents on a dead account are not followed onto it, and not named (0)" 0 --expect "made on /x/.claude instead." --reject "of this board's own agents" MOCK_ACCOUNTS=claude-ended-first MOCK_PREEXISTING=2 MOCK_PRE_ACCOUNT=/x/.claude-dead
run_case "both agents WORKING"                           0  MOCK_ACCOUNTS=both MOCK_AGENT_STATE=working
run_case "trust wedge (#2129) -> do-not-promote"        1 --expect "WEDGED at the trust prompt" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=trust-wedge
run_case "trust wedge, MIXED CASE -> still caught (1)"   1 --expect "WEDGED at the trust prompt" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=trust-wedge-caps
run_case "auth_failed -> do-not-promote"                1  MOCK_ACCOUNTS=both MOCK_AGENT_STATE=auth
run_case "never online within window -> do-not-promote" 1  MOCK_ACCOUNTS=both MOCK_AGENT_STATE=stopped-forever
# idle on poll 1 then a trust wedge: a 1-poll guard would declare it ONLINE (a #2129 build
# ships); the 2-consecutive guard catches it. Asserting exit 1 + WEDGED fails under a 1-poll guard.
run_case "transient idle then WEDGE -> caught by 2-consecutive (1)" 1 --expect "WEDGED at the trust prompt" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=flip-wedge
# idle on poll 1 then stopped: reached online once but never 2-in-a-row -> slow/flapping ->
# cannot-tell (2, forceable), not a hard refuse. Fails under the old always-exit-1 timeout.
run_case "slow/flapping online (idle once) -> cannot-tell (2)" 2  MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle-once
run_case "create refused (400, sign-in) -> do-not-promote" 1 MOCK_ACCOUNTS=both MOCK_CREATE=refuse400
run_case "unexpected create-400 (not sign-in) -> cannot-tell" 2 MOCK_ACCOUNTS=both MOCK_CREATE=refuse400-other
# kosmos#9079: a row the board marks dead is skipped; a create refusal is never skipped (the case above still reads 1).
run_case "#9079: a Claude row marked REJECTED, listed first, is skipped (0)" 0 --reject "create REFUSED" MOCK_ACCOUNTS=claude-dead-first MOCK_AGENT_STATE=idle
run_case "#9079: a Claude row with loginEnded, listed first, is skipped (0)" 0 --reject "create REFUSED" MOCK_ACCOUNTS=claude-ended-first MOCK_AGENT_STATE=idle
run_case "#9079 review 1: the DEFAULT row marked dead is NOT skipped: its create refusal stands (1)" 1 --expect "create REFUSED" --reject "skipped account" MOCK_ACCOUNTS=claude-default-dead MOCK_AGENT_STATE=idle
run_case "#9079 review 1: a skipped secondary row is said in the log (0)" 0 --expect "skipped account /x/.claude-dead: the board marks it rejected" MOCK_ACCOUNTS=claude-dead-first MOCK_AGENT_STATE=idle
run_case "#9079 review 2: a SIGNED_OUT secondary row (state connected) is skipped and said (0)" 0 --expect "skipped account /x/.claude-dead: the board marks it signed_out" MOCK_ACCOUNTS=claude-signedout-first MOCK_AGENT_STATE=idle
# review 3: when every connected Claude row is marked dead, the first is tested anyway, as main does: its create
# refusal stands (1), never a forceable cannot-tell.
run_case "#9079 review 3: only a Claude row marked dead -> tested anyway, its create refusal stands (1)" 1 --expect "is tested anyway" MOCK_ACCOUNTS=claude-dead-only MOCK_AGENT_STATE=idle
run_case "#9079 review 3: a connected DEFAULT row first, a dead secondary after: passes on the default (0)" 0 --reject "create REFUSED" MOCK_ACCOUNTS=claude-default-first MOCK_AGENT_STATE=idle
# kosmos#10086: the check says which Claude account it used, and when that is not the machine's usual one it says which
# was expected and why; a first-run question met on such a fallback account is cannot-tell (2), never a refusal (1).
run_case "#10086: the default account signed out: said at the top, passes on the other (0)" 0 --expect "[anthropic] SIGN-IN: this machine's usual Claude account (/x/.claude-gone) was not used: the board reads it as not signed in (state none, badge signed_out). The Claude agent is made on /x/.claude instead." MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=idle
run_case "#10086: a first-run question on the fallback account -> cannot-tell (2)" 2 --expect "on an account the check fell back to" --reject "FAIL: the CLAUDE agent did not come online" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086: ... and the verdict names the sign-in (2)" 2 --expect "This machine's usual Claude account was not used (/x/.claude-gone: the board reads it as not signed in (state none, badge signed_out))" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086: the same on a coded board (2)" 2 --expect "on an account the check fell back to" --reject "FAIL: the CLAUDE agent did not come online" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=coded-other-trustwords
run_case "#10086: a skipped first row is the usual account too: first-run question -> cannot-tell (2)" 2 --expect "usual Claude account (/x/.claude-dead) was not used: its login has ended" MOCK_ACCOUNTS=claude-ended-first MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086: the default out and the other account tested anyway: the sign-in is still named (0)" 0 --expect "SIGN-IN: this machine's usual Claude account (/x/.claude-gone) was not used: the board reads it as not signed in (state none, badge not given). The Claude agent is made on /x/.claude-ended instead." MOCK_ACCOUNTS=claude-default-out-rest-ended MOCK_AGENT_STATE=idle
run_case "#10086: ... and a first-run question there -> cannot-tell (2)" 2 --expect "on an account the check fell back to" --reject "FAIL: the CLAUDE agent did not come online" MOCK_ACCOUNTS=claude-default-out-rest-ended MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086 control: ... and a create the board refuses there for sign-in stays a refusal, with the sign-in named (1)" 1 --expect "SIGN-IN: this machine's usual Claude account (/x/.claude-gone) was not used" MOCK_ACCOUNTS=claude-default-out-rest-dead MOCK_AGENT_STATE=idle
run_case "#10086 control: an agent that stays stopped on a fallback account is still a refusal (1)" 1 --reject "fell back to, so" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=stopped-forever
run_case "#10086 control: the hold is the Claude arm's only: an OpenAI first-run question on a fallback machine is PARTIAL (3)" 3 --expect "PARTIAL" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=claude-ok-openai-firstrun
run_case "#10086 control: a not-signed-in row that is not the default is no usual account: a first-run question stays a refusal (1)" 1 --expect "first-run wedge" --reject "SIGN-IN" MOCK_ACCOUNTS=claude-none-first MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086 control: the trust prompt on a fallback account is still a refusal (1)" 1 --expect "WEDGED at the trust prompt" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=trust-wedge
run_case "#10086 control: an auth failure on a fallback account is still a refusal (1)" 1 --expect "auth_failed" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=auth
run_case "#10086 control: the usual account in use, a first-run question stays a refusal (1)" 1 --expect "first-run wedge" --reject "was not used" MOCK_ACCOUNTS=claude-default-first MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086: a signed-in account listed before the signed-in default: the note names the default (0)" 0 --expect "The Claude agent is made on /x/.claude-other, the first signed-in Claude account listed; the default account (/x/.claude) is listed after it." --reject "SIGN-IN" MOCK_ACCOUNTS=claude-default-second MOCK_AGENT_STATE=idle
run_case "#10086 control: ... and a first-run question there stays a refusal (1)" 1 --expect "first-run wedge" --reject "fell back" MOCK_ACCOUNTS=claude-default-second MOCK_AGENT_STATE=needs-you-firstrun
run_case "#10086: with no Claude account signed in, no account line is said (2)" 2 --reject "The Claude agent is made on" MOCK_ACCOUNTS=claude-signedout MOCK_AGENT_STATE=idle
run_case "#10086: with the usual account in use the check still names it (0)" 0 --expect "The Claude agent is made on /x/.claude." --reject "SIGN-IN" MOCK_ACCOUNTS=claude-default-first MOCK_AGENT_STATE=idle
run_case "agent never appears (shape mismatch) -> cannot-tell" 2 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=noshow
# kosmos#6906: a populated board is checked, not refused: its agents are removed after (the assertion in run_case).
run_case "populated board (5 agents) -> checked, PASS, removed (0)" 0 --expect "removed 'verify2129-openai-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_PREEXISTING=5
run_case "positive control removes the Claude agent too" 0 --expect "removed 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle
run_case "online but NO answer to the first message -> cannot-tell (2)" 2 --expect "did not answer its first message" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=none
run_case "an answer from ANOTHER name does not count -> cannot-tell (2)" 2 --expect "did not answer its first message" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=other
run_case "first message refused -> cannot-tell (2)" 2 --expect "could not send" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEND=refuse
run_case "a question row FROM the agent is not an answer -> cannot-tell (2)" 2 --expect "did not answer its first message" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=question
run_case "an agent row from BEFORE the send is not an answer -> cannot-tell (2)" 2 --expect "did not answer its first message" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=old
# kosmos#9384 (#9398): a placed first message that never reached the agent is sent once more; an answer to that passes,
# with a WARNING naming the loss. The control (no resend inside the wait) shows the resend is what passes it.
run_case "#9384: a placed first message lost, the second answered -> PASS (0) with a WARNING" 0 --expect "answered only after its first message was sent again" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend KOSMOS_AGENT_RESEND_AFTER=1 KOSMOS_AGENT_REPLY_TIMEOUT=8
run_case "#9384 control: the same loss with no resend inside the wait -> cannot-tell (2)" 2 --expect "did not answer its first message" --reject "once more" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend KOSMOS_AGENT_RESEND_AFTER=9
run_case "#9384: an UNCONFIRMED first message is never sent again -> cannot-tell (2)" 2 --expect "the board says: unconfirmed" --reject "once more" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend MOCK_SEND=unconfirmed KOSMOS_AGENT_RESEND_AFTER=1
run_case "#9384: a resend the board refuses is said, and no answer stays cannot-tell (2)" 2 --expect "sending it once more failed" --reject "answered only after" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend MOCK_SEND=resendfail KOSMOS_AGENT_RESEND_AFTER=1
run_case "#9384 review 1: a second send answered 200 but HELD is not a resend; an answer then passes with no WARNING (0)" 0 --expect "sending it once more did not go (the board says: held)" --reject "answered only after" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend MOCK_SEND=resendheld KOSMOS_AGENT_RESEND_AFTER=1 KOSMOS_AGENT_REPLY_TIMEOUT=8
run_case "#9384 review 1: KOSMOS_AGENT_RESEND_AFTER=0 turns the second send off -> cannot-tell (2)" 2 --expect "did not answer its first message" --reject "a second send" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REPLY=afterresend KOSMOS_AGENT_RESEND_AFTER=0
run_case "#9384: an answer to the first message prints the verdict and no resend (0)" 0 --expect "the board says: placed" --reject "sent once more" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle KOSMOS_AGENT_RESEND_AFTER=1
run_case "a create whose answer is lost is still removed (2)" 2 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_CREATE=lost
run_case "waiting on a usage limit -> cannot-tell (2), not a refusal" 2 --expect "usage or rate limit" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=needs-you-other
run_case "waiting on ANOTHER first-run question -> do-not-promote (1)" 1 --expect "first-run wedge" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=needs-you-firstrun
# kosmos#11050: a home folder whose ~/.claude/CLAUDE.md imports a file (as the build Mac's does), and one that does not.
H11050="$FIXDIR/home11050"; mkdir -p "$H11050/imp/.claude" "$H11050/none/.claude"
printf '# rules\n@~/.claude/RULES.md\n' > "$H11050/imp/.claude/CLAUDE.md"
# review 6: an account folder whose own CLAUDE.md imports a file, for a home that imports none.
mkdir -p "$H11050/acct"; printf '@./RULES.md\n' > "$H11050/acct/CLAUDE.md"
# review 5: no import line Claude Code would read: an email, a mention, and an import shown inside a code fence.
printf '# rules, and an email: a@b.c\n@someone said hello\n```\n@~/.claude/RULES.md\n```\n' > "$H11050/none/.claude/CLAUDE.md"
# kosmos#11050: Claude Code's external imports question, which Kosmos leaves to the person (#6063).
run_case "#11050: Claude on the imports question, OpenAI answered -> pass with Claude's first message NOT tested (0)" 0 --expect "PASS (Claude first message NOT tested)" --reject "first-run wedge" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050: Claude on the imports question, OpenAI wedged -> cannot-tell (2)" 2 --expect "no arm showed a first message answered" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-wedge HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050: Claude on the imports question, OpenAI on a usage limit -> cannot-tell (2)" 2 --expect "no arm showed a first message answered" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-limit HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050: the imports question on the OpenAI arm too is not excused there (a refusal), so no arm answered -> cannot-tell (2)" 2 --expect "no arm showed a first message answered" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=imports-both HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050 review 1: the imports question on an account the check fell back to stays cannot-tell (2)" 2 --expect "on an account the check fell back to" --reject "PASS" MOCK_ACCOUNTS=claude-default-out MOCK_AGENT_STATE=claude-imports-openai-ok HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050 review 1: idle on one poll, then the imports question: not two online polls, never a pass (2)" 2 --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle-then-imports HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050 review 2: on a board without reason codes the imports words read as the trust prompt, a refusal (1)" 1 --expect "WEDGED at the trust prompt" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=imports-oldboard
run_case "#11050 review 4: the imports question with no import in the account's or the home's CLAUDE.md is the build's own: a refusal (1)" 1 --expect "this build raised it itself" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok HOME="$H11050/none" AGENT_WORKFORCE_HOME="$H11050/none"
run_case "#11050 review 4: Claude online, the imports question on the OpenAI arm only: not excused there, PARTIAL (3)" 3 --reject "NOT tested" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=openai-imports-claude-ok HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050 review 6: the account's own CLAUDE.md imports a file, the home's does not: excused, Claude NOT tested (0)" 0 --expect "PASS (Claude first message NOT tested)" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok MOCK_CLAUDE_DIR="$H11050/acct" HOME="$H11050/none" AGENT_WORKFORCE_HOME="$H11050/none"
run_case "#11050 review 6: the board's home (AGENT_WORKFORCE_HOME) imports, HOME does not: excused (0)" 0 --expect "PASS (Claude first message NOT tested)" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok HOME="$H11050/none" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11050 control: a near miss of the board's sentence stays a refusal (1)" 1 --expect "first-run wedge" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=imports-near HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
# kosmos#11061: a board that sends the imports code is matched on it; the sentence is only the fallback for a board with none.
run_case "#11061: the imports question with its code external_imports, OpenAI answered -> pass, Claude NOT tested (0)" 0 --expect "PASS (Claude first message NOT tested)" --reject "first-run wedge" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok MOCK_IMPORTS_KIND=coded HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11061: the code with reworded words is still the imports question (0)" 0 --expect "PASS (Claude first message NOT tested)" --reject "first-run wedge" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok MOCK_IMPORTS_KIND=coded-reworded HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11061: the imports sentence under another code is that other question: a refusal (1)" 1 --expect "first-run wedge" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok MOCK_IMPORTS_KIND=wrongcode HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "#11061: the code still needs this machine's own import line: with none it is the build's, a refusal (1)" 1 --expect "this build raised it itself" --reject "PASS" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok MOCK_IMPORTS_KIND=coded HOME="$H11050/none" AGENT_WORKFORCE_HOME="$H11050/none"
# kosmos#11061 review 2: the control for MOCK_IMPORTS_KIND being cleared. The caller exports wrongcode; the case names no
# kind, so it must see the sentence alone (0.8.60's shape) and pass. Left uncleared, the export makes it a refusal.
MOCK_IMPORTS_KIND=wrongcode run_case "#11061 review 2: the CALLER exports MOCK_IMPORTS_KIND=wrongcode; a case naming no kind still sees the sentence alone (0)" 0 --expect "PASS (Claude first message NOT tested)" --reject "first-run wedge" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-imports-openai-ok HOME="$H11050/imp" AGENT_WORKFORCE_HOME="$H11050/imp"
run_case "a rate_limited account -> cannot-tell (2), not a refusal" 2 --expect "rate-limited" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=rate-limited
# #9701: a board that sends reason codes is routed on the code, never on the words.
run_case "coded board: reason null, idle -> online (0)" 0 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=coded-idle
run_case "coded board: trust_prompt with reworded text -> WEDGED (1)" 1 --expect "WEDGED at the trust prompt (#2129):" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=coded-trust-reworded
# #9711: both expect the full timeout sentence (the only line that says "not the trust prompt") and reject the message
# the older-board word path prints, so each names the path it guards in its own assertions.
run_case "coded board: trust words but no trust code -> waits the window, then a first-run refusal (1)" 1 --expect "still waiting on a question that is not the trust prompt at" --reject "WEDGED" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=coded-other-trustwords
run_case "coded board: limit words on a needs_you -> no hold by words, a refusal (1)" 1 --expect "still waiting on a question that is not the trust prompt at" --reject "usage or rate limit" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=coded-limit-words
run_case "coded board: reason null and a tab in because -> the split keeps both halves (1)" 1 --expect "$(printf "reason 'none'): 'it asked one thing\tthen another'")" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=coded-null-tab
run_case "create 400 with code sign_in and no sign-in words -> do-not-promote (1)" 1 --expect "code sign_in" MOCK_ACCOUNTS=both MOCK_CREATE=refuse400-coded
run_case "create 400 with another code and sign-in words -> cannot-tell (2)" 2 --expect "unexpected reason" MOCK_ACCOUNTS=both MOCK_CREATE=refuse400-coded-other
run_case "a PARTIAL removal (200) leaves its files and is said; the verdict stands (0)" 0 --expect "could not remove 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REMOVE=partial
run_case "a FAILED arm still removes its agent (trust wedge, 1)" 1 --expect "removed 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=trust-wedge
run_case "a removal that fails is said, and the verdict stands (0)" 0 --expect "could not remove" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_REMOVE=fail
# kosmos#6922: what removal keeps is cleared by the board's own delete-leftover, not by the gate deleting files itself.
run_case "a removed agent's leftover is cleared by the board (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle
run_case "the clear types the agent's name when the board asks for it (0)" 0 --expect "cleared 'verify2129-openai-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER_TYPED=1
run_case "a board saying the agent is RUNNING: its files are left alone and said (0)" 0 --kept --expect "so its files were left" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=running
run_case "a board that cannot check whether it runs: its files are left alone (0)" 0 --kept --expect "so its files were left" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=nocheck
run_case "any other answer (409) is a refusal: its files are left alone (0)" 0 --kept --expect "so its files were left" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=held409
run_case "a refusal carrying steps (every move failed) is an act that failed: deleted here (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=movefail
run_case "a 5xx from the route: the gate deletes the files itself (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=err500
run_case "no answer, twice: the gate deletes the files itself (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=lost2
run_case "a lost DELETE, then 'nothing of' it while the files are still here: deleted here, not called cleared (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=lostnothing
run_case "a 200 the gate cannot read: its files are left and said (0)" 0 --kept --expect "could not read what it did" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=garbage200
run_case "no route and nothing at this machine's paths: a warning to check LaunchAgents, not 'gone' (0)" 0 --expect "found no files at" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=noroute MOCK_NO_FILES=1
run_case "a refusal, then lost answers: the refusal still holds, files left (0)" 0 --kept --expect "before that the board refused" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=runlost
run_case "a deleted answer without toTrash claims neither Trash nor gone for good (0)" 0 --expect "', and the name is free." MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=notrashfield
run_case "a plan refusal that passes in a moment (a pane closing) is asked once more and clears (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=transient
run_case "after a refusal, the board's typed words from the plan read again (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=transient MOCK_LEFTOVER_TYPED=1 MOCK_SHOWN=Gate-Display
# kosmos#8496: the plan read fails and the first DELETE gets no answer. The next attempt reads the plan again and clears.
run_case "a failed plan read and a lost first DELETE: the next attempt reads the plan again and clears (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_PLAN=failonce MOCK_LEFTOVER=lost
# Every plan read fails and the first DELETE gets no answer: the plan an unconfirmed refusal sends back is used, and it clears.
run_case "a plan never read and a lost first DELETE: the plan a refusal sends back is used, and it clears (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_PLAN=fail MOCK_LEFTOVER=lost
# Both plan reads fail and the first DELETE meets a closing pane: as on main, it clears.
run_case "both plan reads fail and the pane was closing: cleared, as on main (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_PLAN=fail MOCK_LEFTOVER=transient
# "Different now" and "could not read part of it" on every attempt: the files stay, said in this script's own words.
run_case "a plan that changed under every DELETE: the files stay, said in the script's words (0)" 0 --kept --expect "kept changing between this script's plan read and its delete" --reject "before deleting" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=differs
run_case "a board that could not read part of it: the files stay, said in the script's words (0)" 0 --kept --expect "could not read part of what is left of it, so it deleted nothing" --reject "before deleting" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=unreadable
# kosmos#8477 review 11: the scripted board (MOCK_SEQ, MOCK_SEQ_ENFORCE=1 as the engine now answers). The reviewer's three:
# every plan read fails, and the DELETE that carries the board's plan back lands with its answer lost, or is lost.
run_case "plans never read; the DELETE with the plan sent back lands, its answer lost: cleared (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ_GET=fail MOCK_SEQ=ok,landed
run_case "plans never read; the DELETE with the plan sent back is lost: retried, cleared (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ_GET=fail MOCK_SEQ=ok,lost
# ... and the plan changed once, then every read fails: the confirm the refusal sent back (the newer one) is the one used.
run_case "a plan changed once, then every read fails: the newer confirm is sent, cleared (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ_GET=okonce MOCK_SEQ=changed
run_case "a plan changed once and then a lost answer, every later read failing: cleared (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ_GET=okonce MOCK_SEQ=changed,lost
# A safety refusal twice: as main, the files stay and nothing is deleted here.
# review 12: a plan changing three times and then a lost answer: never deleted here (main's fallback needs two lost answers
# in a row and no refusal), and the log says what came before the lost answer.
run_case "changed three times, then lost: the files stay, the earlier refusal said (0)" 0 --kept --expect "before that the board's plan for it kept changing" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ=changed,changed,changed,lost
# Four lost answers: main's trigger (two in a row, no refusal), so the gate deletes the files itself.
run_case "four lost answers: the gate deletes the files itself, as main does after two (0)" 0 --expect "deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ=lost,lost,lost,lost
run_case "two safety refusals: the files stay, never deleted here (0)" 0 --kept --expect "is running" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_SEQ_ENFORCE=1 MOCK_SEQ=safety,safety
run_case "a plan that answers ok:false, then a DELETE that clears, is cleared (0)" 0 --expect "cleared 'verify2129-openai-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_PLAN=refused
run_case "the typed words are the board's (its shown name), not the session name (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER_TYPED=1 MOCK_SHOWN=Gate-Display
run_case "a board with no leftover route (404): the gate deletes the files itself (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=noroute
run_case "a clear that landed but whose answer was lost counts as cleared (0)" 0 --expect "the next try found nothing left" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=landed
run_case "a PARTIAL clear (200) is not read as cleared: the files are deleted here (0)" 0 --expect "were deleted here instead" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=partial
run_case "a PARTIAL clear with its files gone names what is left, not the files (0)" 0 --expect "Its files are gone" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=partial-tokens
run_case "a clear whose first answer is lost is tried again (0)" 0 --expect "cleared 'verify2129-claude-" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=lost
run_case "a clear the Trash could not take says deleted, not in the Trash (0)" 0 --expect "are deleted (the Trash could not take them)" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=notrash
run_case "a made agent with nothing left on disk is a warning (0)" 0 --expect "finds nothing of it left" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle MOCK_LEFTOVER=nothing
# kosmos#5849 control: the CALLER exports every fixture variable and a broken home; a case that names no scenario
# still gets the default one, both agents online and answering.
mkdir -p "$FIXDIR/badhome/runtime/bin"; printf '#!/bin/sh\nexit 0\n' > "$FIXDIR/badhome/runtime/bin/node"; chmod +x "$FIXDIR/badhome/runtime/bin/node"
KOSMOS_HOME="$FIXDIR/badhome" MOCK_ACCOUNTS=no-openai MOCK_AGENT_STATE=auth MOCK_IMPORTS_KIND=wrongcode MOCK_CREATE=refuse400 MOCK_PREEXISTING=5 MOCK_REPLY=none MOCK_SEND=refuse MOCK_REMOVE=fail MOCK_LEFTOVER=running MOCK_LEFTOVER_TYPED=1 MOCK_LABEL_SUFFIX=+x MOCK_SHOWN=Leaked MOCK_WRITE_HOME=1 MOCK_PLAN=fail MOCK_NO_FILES=1 KOSMOS_AGENT_REPLY_TIMEOUT=0 KOSMOS_AGENT_RESEND_AFTER=0 \
  run_case "default scenario, the CALLER exports a broken home and every fixture variable -> still both online, and cleared" 0 --expect "cleared 'verify2129-claude-"
run_case "unreadable /api/status (200, no agent list) -> FAIL CLOSED" 2 --expect "cannot count the fleet" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=status-garbage
run_case "Claude ONLINE, OpenAI WEDGED -> PARTIAL (3, surface not auto-hold)" 3 --expect "PARTIAL" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=claude-ok-openai-wedge
run_case "no openai account -> cannot-tell"             2  MOCK_ACCOUNTS=no-openai MOCK_AGENT_STATE=idle
run_case "Claude present but signed OUT -> cannot-tell"  2  MOCK_ACCOUNTS=claude-signedout MOCK_AGENT_STATE=idle

# kosmos#10207: one cold read of a ChatGPT sign-in said "no signed-in account for: openai" on a signed-in machine.
run_case "#10207: OpenAI being checked on the first two reads, signed in on the third: read again, PASS (0)" 0 --expect "the board does not know yet whether this provider is signed in (read 2 of 7: state unknown, being checked now, the board says checking this sign-in with ChatGPT now)" MOCK_ACCOUNTS=openai-checking-then-ok MOCK_AGENT_STATE=idle
run_case "#10207: ... and the old sentence is not said on the way" 0 --reject "no signed-in account" MOCK_ACCOUNTS=openai-checking-then-ok MOCK_AGENT_STATE=idle
run_case "#10207 CONTROL: the same board with ONE read allowed is the old fault: cannot-tell (2), said as could-not-read" 2 --expect "COULD NOT READ WHETHER openai IS SIGNED IN: the board lists 1 openai account(s) and still answers 'unknown' after 1 read(s) (state unknown, being checked now, the board says checking this sign-in with ChatGPT now)" KOSMOS_AOC_ACCT_READS=1 MOCK_ACCOUNTS=openai-checking-then-ok MOCK_AGENT_STATE=idle
run_case "#10207: OpenAI unknown on every read: cannot-tell (2), could not read, with what was read" 2 --expect "still answers 'unknown' after 7 read(s), 0s apart (state unknown, the board says we could not reach ChatGPT to check this sign-in)" MOCK_ACCOUNTS=openai-unknown-forever MOCK_AGENT_STATE=idle
run_case "#10207: ... and never said as not signed in" 2 --reject "NOT SIGNED IN" MOCK_ACCOUNTS=openai-unknown-forever MOCK_AGENT_STATE=idle
run_case "#10207: ... and no agent is made while a provider is unknown" 2 --reject "created 'verify2129" MOCK_ACCOUNTS=openai-unknown-forever MOCK_AGENT_STATE=idle
run_case "#10207: an OpenAI account the board says is NOT signed in: said as that, with the state (2)" 2 --expect "NOT SIGNED IN: openai. The board lists 1 openai account(s) and none reads as signed in (state none)" MOCK_ACCOUNTS=openai-none MOCK_AGENT_STATE=idle
run_case "#10207 CONTROL: a signed-out account is decided on the first read, never read again" 2 --reject "reading the accounts again" MOCK_ACCOUNTS=openai-none MOCK_AGENT_STATE=idle
run_case "#10207: no OpenAI account at all: said as no account (2)" 2 --expect "NO ACCOUNT for openai: the board's list of accounts has no openai account at all" MOCK_ACCOUNTS=no-openai MOCK_AGENT_STATE=idle
run_case "#10207 CONTROL: ... and not read again" 2 --reject "reading the accounts again" MOCK_ACCOUNTS=no-openai MOCK_AGENT_STATE=idle
run_case "#10207: a Claude account signed out: said as not signed in, with state and badge (2)" 2 --expect "NOT SIGNED IN: anthropic. The board lists 1 anthropic account(s) and none reads as signed in (state none, badge signed_out)" MOCK_ACCOUNTS=claude-signedout MOCK_AGENT_STATE=idle
run_case "#10207: a Claude account unknown on the first read, signed in on the second: read again, PASS (0)" 0 --expect "[anthropic] the board does not know yet" MOCK_ACCOUNTS=claude-unknown-then-ok MOCK_AGENT_STATE=idle
run_case "#10207: an accounts answer that is not JSON: could not read the accounts (2)" 2 --expect "COULD NOT READ THE ACCOUNTS: the board answered GET /api/accounts (HTTP 200, 8 characters)" MOCK_ACCOUNTS=accounts-garbage MOCK_AGENT_STATE=idle
run_case "#10207: ... never said as an account missing or signed out" 2 --reject "NO ACCOUNT" MOCK_ACCOUNTS=accounts-garbage MOCK_AGENT_STATE=idle
run_case "#10207: a JSON null for the accounts: could not read (2), no crash" 2 --expect "COULD NOT READ THE ACCOUNTS" MOCK_ACCOUNTS=accounts-null MOCK_AGENT_STATE=idle
run_case "#10207: JSON with no account list in it: could not read (2)" 2 --expect "COULD NOT READ THE ACCOUNTS" MOCK_ACCOUNTS=accounts-noshape MOCK_AGENT_STATE=idle
run_case "#10207 review 1: a null row in the list is passed over, the rest is read (0)" 0 --reject "NO ACCOUNT" MOCK_ACCOUNTS=accounts-nullrow MOCK_AGENT_STATE=idle
run_case "#10207 review 1: a signed-in OpenAI row with no folder: said as that, never as not signed in (2)" 2 --expect "NO FOLDER NAMED for openai" MOCK_ACCOUNTS=openai-nofolder MOCK_AGENT_STATE=idle
run_case "#10207 review 1: ... the other half" 2 --reject "NOT SIGNED IN" MOCK_ACCOUNTS=openai-nofolder MOCK_AGENT_STATE=idle
run_case "#10207 review 1: one OpenAI account signed out, another unknown then signed in: read again, PASS (0)" 0 --expect "(read 1 of 7: state none; state unknown)" MOCK_ACCOUNTS=openai-none-and-unknown MOCK_AGENT_STATE=idle
run_case "#10207 review 1: OpenAI unknown and Claude signed out: both said, each as what it is (2)" 2 --expect "NOT SIGNED IN: anthropic" MOCK_ACCOUNTS=openai-unknown-claude-out MOCK_AGENT_STATE=idle
run_case "#10207 review 1: ... the OpenAI half" 2 --expect "COULD NOT READ WHETHER openai IS SIGNED IN" MOCK_ACCOUNTS=openai-unknown-claude-out MOCK_AGENT_STATE=idle
run_case "#10207 review 1: one read: no 'apart' is said" 2 --reject "apart" KOSMOS_AOC_ACCT_READS=1 MOCK_ACCOUNTS=openai-unknown-forever MOCK_AGENT_STATE=idle
run_case "#10207 review 1: a 20-digit read count is the default, not an overflow" 2 --expect "after 7 read(s)" KOSMOS_AOC_ACCT_READS=99999999999999999999 MOCK_ACCOUNTS=openai-unknown-forever MOCK_AGENT_STATE=idle
run_case "#10207 review 2: a Claude row unknown but SEEN rejected: said as not signed in, with the badge (2)" 2 --expect "NOT SIGNED IN: anthropic. The board lists 1 anthropic account(s) and none reads as signed in (state unknown, badge rejected" MOCK_ACCOUNTS=claude-unknown-rejected MOCK_AGENT_STATE=idle
run_case "#10207 review 2: ... and it is not read again" 2 --reject "reading the accounts again" MOCK_ACCOUNTS=claude-unknown-rejected MOCK_AGENT_STATE=idle
run_case "#10207 review 2: a signed-in Claude row with no folder: said as that (2)" 2 --expect "NO FOLDER NAMED for anthropic" MOCK_ACCOUNTS=claude-nofolder MOCK_AGENT_STATE=idle
run_case "#10207 review 2: ... never as not signed in" 2 --reject "NOT SIGNED IN" MOCK_ACCOUNTS=claude-nofolder MOCK_AGENT_STATE=idle
run_case "#10207 review 2: the board stops answering on the second read: said as that (2)" 2 --expect "HTTP 503 (board not reachable/authorized here) on read 2 of the accounts; the earlier read(s) were answered" MOCK_ACCOUNTS=accounts-503-second MOCK_AGENT_STATE=idle
run_case "#10207 CONTROL: both signed in on the first read: one read, nothing said about reading again (0)" 0 --reject "reading the accounts again" MOCK_ACCOUNTS=both MOCK_AGENT_STATE=idle

# kosmos#6906: a board answering a create with ANOTHER name: cannot-tell, its own agent removed, the other never touched.
R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"
printf 'someone-else\n' > "$ST"
env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
  MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
  KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=4 KOSMOS_AGENT_REPLY_TIMEOUT=3 MOCK_ACCOUNTS=both MOCK_CREATE=othername \
  bash "$CHECK" >/dev/null 2>&1; rc=$?
if [ "$rc" = 2 ] && ! grep -qx someone-else "${ST}.removed" 2>/dev/null && grep -qx someone-else "$ST" \
   && grep -q '^verify2129-claude-' "${ST}.removed" 2>/dev/null && ! grep -q '^verify2129-' "$ST"; then
  pass "a create answered with ANOTHER name -> cannot-tell (2), only its own agent removed"
else bad "create answered with another name: rc=$rc removed=[$(tr '\n' ' ' < "${ST}.removed" 2>/dev/null)] left=[$(tr '\n' ' ' < "$ST")]"; fi
rm -rf "$R" "$ST"*

# kosmos#10731: a signal case that fails says why. PIPE was lost once on CI (exit 1 after its full run, TERM and HUP
# fine the same minute) and nothing said where it went. A failing case prints what the helpers below read, with
# kill's own status and the end of the check's own output, which these cases now keep.
sigdiag() {   # sigdiag <pid> <signal name>: one line, read-only
  local pid="$1" sig="$2" num st ign blk cgt bit kids
  num="$(kill -l "$sig" 2>/dev/null)"
  if [ -r "/proc/$pid/status" ] && [ -n "$num" ]; then
    st="$(cat "/proc/$pid/status" 2>/dev/null)"
    ign="$(printf '%s\n' "$st" | sed -n 's/^SigIgn:[[:space:]]*//p')"; blk="$(printf '%s\n' "$st" | sed -n 's/^SigBlk:[[:space:]]*//p')"
    cgt="$(printf '%s\n' "$st" | sed -n 's/^SigCgt:[[:space:]]*//p')"
    bit=$((1 << (num - 1)))
    printf '%s(%s) ignored=%s blocked=%s caught=%s [SigIgn=%s SigBlk=%s SigCgt=%s]' "$sig" "$num" \
      "$(( (0x${ign:-0} & bit) != 0 ))" "$(( (0x${blk:-0} & bit) != 0 ))" "$(( (0x${cgt:-0} & bit) != 0 ))" "$ign" "$blk" "$cgt"
  else printf '%s: no /proc here, masks not read' "$sig"; fi
  kids="$(ps -o pid=,stat=,args= -p "$pid" 2>/dev/null | tr -s ' ' | head -1); children: $(pgrep -P "$pid" 2>/dev/null | while IFS= read -r c; do ps -o args= -p "$c" 2>/dev/null | cut -c1-80; done | tr '\n' ';')"
  printf ' | check: %s' "$kids"
}
# sigpend <pid> <signal name>: the check's state after the kill (exited, or running and whether the signal is pending).
sigpend() {
  local pid="$1" sig="$2" num st pnd shd bit state
  num="$(kill -l "$sig" 2>/dev/null)"
  state="$(ps -o stat= -p "$pid" 2>/dev/null | tr -d ' ')"
  case "$state" in ''|Z*) printf 'exited (state %s)' "${state:-gone}"; return ;; esac
  printf 'still running (state %s), children: %s' "$state" "$(pgrep -P "$pid" 2>/dev/null | while IFS= read -r c; do ps -o args= -p "$c" 2>/dev/null | cut -c1-80; done | tr '\n' ';')"
  if [ ! -r "/proc/$pid/status" ] || [ -z "$num" ]; then printf '; no /proc here'; return; fi
  st="$(cat "/proc/$pid/status" 2>/dev/null)"
  pnd="$(printf '%s\n' "$st" | sed -n 's/^SigPnd:[[:space:]]*//p')"; shd="$(printf '%s\n' "$st" | sed -n 's/^ShdPnd:[[:space:]]*//p')"
  bit=$((1 << (num - 1)))
  printf '; %s pending (thread)=%s (process)=%s [SigPnd=%s ShdPnd=%s]' "$sig" \
    "$(( (0x${pnd:-0} & bit) != 0 ))" "$(( (0x${shd:-0} & bit) != 0 ))" "$pnd" "$shd"
}
# sigafter <pid> <signal name>: polls up to 4 s for the check to end, then one reading; still running, another 3 s later.
sigafter() {
  local pid="$1" sig="$2" i=0 one
  while [ "$i" -lt 40 ]; do case "$(ps -o stat= -p "$pid" 2>/dev/null | tr -d ' ')" in ''|Z*) break ;; esac; sleep 0.1; i=$((i+1)); done
  one="$(sigpend "$pid" "$sig")"
  case "$one" in exited*) printf '%s' "$one" ;; *) sleep 3; printf '%s; 3 s later: %s' "$one" "$(sigpend "$pid" "$sig")" ;; esac
}
# sigsend <pid> <signal name>: sends it, and again (at most twice more) while it is lost. bash 5.2 (ubuntu-latest's)
# can drop a trapped signal that lands while it runs a command substitution, which the check does every poll: measured
# on a hosted ubuntu-24.04 runner (kosmos#10731), a tight $(...) loop lost 12 of 2000 HUPs and 9 of 2000 PIPEs; bash
# 5.3 lost none. Lost means, 4 s after the send: the check is still running, the signal is still CAUGHT (/proc), and
# the fake board has recorded no removal since the send. Removing its agents is the first thing the check's cleanup
# does, so a check whose trap ran and is only slow to finish is not sent another. (Whether cleanup's trap '' also
# clears the CAUGHT bit was not measured, so nothing here relies on it.) A trap put off behind a foreground child
# for over 4 s would read as lost; the check's longest one after its first agent is a sleep 1. Up to two resends: the
# CONTROL below swallows its first signal on purpose, so its verdict would otherwise rest on one. Without /proc (the
# Mac) nothing can tell, so nothing is sent again. The case still passes only on exit 2 with its agents removed, so a
# broken trap still fails. Sets krc, lost (the reading before each resend, or empty) and after.
sigsend() {
  local pid="$1" sig="$2" num cgt i r0 tries=0
  num="$(kill -l "$sig" 2>/dev/null)"
  r0=$(( $(cat "${ST}.removed" 2>/dev/null | wc -l) ))
  kill -"$sig" "$pid" 2>"$R/kill.err"; krc=$?; lost=""
  while :; do
    i=0
    while [ "$i" -lt 40 ]; do case "$(ps -o stat= -p "$pid" 2>/dev/null | tr -d ' ')" in ''|Z*) break ;; esac; sleep 0.1; i=$((i+1)); done
    [ "$i" -ge 40 ] && [ "$tries" -lt 2 ] && [ -n "$num" ] && [ -r "/proc/$pid/status" ] || break
    [ "$(( $(cat "${ST}.removed" 2>/dev/null | wc -l) ))" = "$r0" ] || break
    cgt="$(sed -n 's/^SigCgt:[[:space:]]*//p' "/proc/$pid/status" 2>/dev/null)"
    [ "$(( (0x${cgt:-0} & (1 << (num - 1))) != 0 ))" = 1 ] || break
    tries=$((tries + 1)); lost="${lost:+$lost; then }$(sigpend "$pid" "$sig")"
    kill -"$sig" "$pid" 2>>"$R/kill.err"
  done
  after="$(sigafter "$pid" "$sig")"
}
# signote <signal name>: the line a passing case prints when its first signal was lost, so a resend is never silent.
signote() {
  [ -z "${lost:-}" ] || printf '      note (kosmos#10731): %s was lost (bash %s) and sent again; each time it was lost: %s\n' "$1" "$BASH_VERSION" "$lost"
}
# sigreport: the lines a failing signal case prints, from the values its case recorded.
sigreport() {
  printf '      (kosmos#10731) first agent after %s x 0.1 s; kill rc=%s %s\n      before the kill: %s\n      lost and sent again: %s\n      after it: %s\n      the check said (its last 40 lines):\n' \
    "$n" "$krc" "$(cat "$R/kill.err" 2>/dev/null)" "$diag" "${lost:-no}" "$after"
  tail -n 40 "$R/check.out" 2>/dev/null | sed 's/^/        /'
}

# kosmos#6906: TERM part way through (polling a created agent): exit 2 and nothing left on the board.
R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
  MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
  KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=60 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=stopped-forever \
  bash "$CHECK" > "$R/check.out" 2>&1 &
pid=$!; n=0
while [ ! -s "$ST" ] && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n+1)); done   # until its first agent exists
sleep 1; diag="$(sigdiag "$pid" TERM)"; sigsend "$pid" TERM; wait "$pid"; rc=$?
if [ "$rc" = 2 ] && [ -s "${ST}.removed" ] && ! grep -q '^verify2129-' "$ST"; then
  pass "TERM part way through -> exit 2, its agent removed"; signote TERM
else bad "TERM part way: rc=$rc removed=[$(tr '\n' ' ' < "${ST}.removed" 2>/dev/null)] left=[$(tr '\n' ' ' < "$ST")]"
  sigreport; fi
rm -rf "$R" "$ST"*

# kosmos#6922: HUP (a dropped ssh) and PIPE part way: exit 2 like TERM, not 129 or 141, and nothing left on the board.
for sig in HUP PIPE; do
  R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
  env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
    MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
    KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=60 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=stopped-forever \
    bash "$CHECK" > "$R/check.out" 2>&1 &
  pid=$!; n=0
  while [ ! -s "$ST" ] && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n+1)); done   # until its first agent exists
  sleep 1; diag="$(sigdiag "$pid" "$sig")"; sigsend "$pid" "$sig"; wait "$pid"; rc=$?
  if [ "$rc" = 2 ] && [ -s "${ST}.removed" ] && ! grep -q '^verify2129-' "$ST"; then
    pass "$sig part way through -> exit 2, its agent removed"; signote "$sig"
  else bad "$sig part way: rc=$rc removed=[$(tr '\n' ' ' < "${ST}.removed" 2>/dev/null)] left=[$(tr '\n' ' ' < "$ST")]"
    sigreport; fi
  rm -rf "$R" "$ST"*
done

# kosmos#10731 CONTROL for sigsend: a copy of the check whose trap ignores the first signal, the way bash 5.2 can lose
# one, must still end with exit 2 and its agent removed, and say the signal was sent again. Needs /proc (Linux CI):
# without it nothing can tell a lost signal, so the case says it was skipped.
if [ -r /proc/self/status ]; then
  R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
  # The copy sits in a tools/ folder with engine/ linked beside it, as the real check does: it finds engine/store
  # from its own folder ($(dirname "$0")/..), so a copy anywhere else would take a different tidy path.
  mkdir -p "$R/tools" && ln -s "$HERE/../engine" "$R/engine"
  sed "s/^trap 'cleanup; exit 2' INT TERM HUP PIPE\$/trap 'if [ -n \"\${_aoc_once:-}\" ]; then cleanup; exit 2; fi; _aoc_once=1' INT TERM HUP PIPE/" "$CHECK" > "$R/tools/check-once.sh"
  if ! grep -q '_aoc_once=1' "$R/tools/check-once.sh"; then bad "kosmos#10731 control: could not make the check that loses its first signal (its trap line changed?)"
  else
    env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
      MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
      KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=60 MOCK_ACCOUNTS=both MOCK_AGENT_STATE=stopped-forever \
      bash "$R/tools/check-once.sh" > "$R/check.out" 2>&1 &
    pid=$!; n=0
    while [ ! -s "$ST" ] && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n+1)); done
    # It must end well inside the check's 60 s window, so a pass can only come from a signal, never from the timeout.
    sleep 1; diag="$(sigdiag "$pid" HUP)"; t0=$SECONDS; sigsend "$pid" HUP; wait "$pid"; rc=$?; took=$((SECONDS - t0))
    if [ "$rc" = 2 ] && [ -n "$lost" ] && [ "$took" -lt 30 ] && [ -s "${ST}.removed" ] && ! grep -q '^verify2129-' "$ST"; then
      pass "kosmos#10731 control: a first HUP the check loses is sent again -> exit 2, its agent removed"
    else bad "kosmos#10731 control: rc=$rc after ${took}s lost=[${lost:-not seen}] removed=[$(tr '\n' ' ' < "${ST}.removed" 2>/dev/null)] left=[$(tr '\n' ' ' < "$ST")]"
      sigreport; fi
  fi
  rm -rf "$R" "$ST"*
else printf 'SKIP  kosmos#10731 control: no /proc here, so a lost signal cannot be told apart and is never sent again\n'; fi

# kosmos#6922: after a clear, the gate re-enables the label removal disabled, by the BOARD's label (its leftover plan; the
# fake's carries a world suffix the gate could not derive), once per provider. Run
# UNsandboxed (no AGENT_WORKFORCE_LAUNCH) under a throwaway HOME, with a stub launchctl first on PATH that only records.
# The control is the same run sandboxed: no enable at all.
for arm in live sandboxed noroute noplan transient landed partial-tokens; do
  R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
  mkdir -p "$R/stub"; printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> "%s"\n' "$R/launchctl.log" > "$R/stub/launchctl"; chmod +x "$R/stub/launchctl"
  if [ "$arm" = live ]; then sb=(-u AGENT_WORKFORCE_LAUNCH -u AGENT_WORKFORCE_WORKERS -u AGENT_WORKFORCE_DATA)
  # noroute: a board without the leftover route; the gate deletes the files the fake wrote into the real layout under
  # this HOME, and re-enables the label from the job file it checked (no plan to give one).
  # noplan: the plan's GET fails, the DELETE clears: the label comes from this machine's engine for the name.
  # transient: the first plan refuses (no label) and the DELETE meets a closing pane; the label is the re-read plan's.
  elif [ "$arm" = transient ]; then sb=(-u AGENT_WORKFORCE_LAUNCH -u AGENT_WORKFORCE_WORKERS -u AGENT_WORKFORCE_DATA MOCK_LEFTOVER=transient)
  # landed and partial-tokens: the two other branches that re-enable the label (review 7).
  elif [ "$arm" = landed ] || [ "$arm" = partial-tokens ]; then sb=(-u AGENT_WORKFORCE_LAUNCH -u AGENT_WORKFORCE_WORKERS -u AGENT_WORKFORCE_DATA MOCK_LEFTOVER=$arm)
  elif [ "$arm" = noplan ]; then sb=(-u AGENT_WORKFORCE_LAUNCH -u AGENT_WORKFORCE_WORKERS -u AGENT_WORKFORCE_DATA MOCK_PLAN=fail)
  elif [ "$arm" = noroute ]; then sb=(-u AGENT_WORKFORCE_LAUNCH -u AGENT_WORKFORCE_WORKERS -u AGENT_WORKFORCE_DATA MOCK_LEFTOVER=noroute MOCK_WRITE_HOME=1)
  else sb=(AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data"); fi
  # AGENT_WORKFORCE_HOME too, not only HOME: the engine roots its paths there first, and a real cut exports it (its
  # cut-only home), so inside a cut the gate looked in the cut's home while the fake wrote under HOME (0.7.64, 10-23).
  out="$(env -u KOSMOS_HOME -u KOSMOS_WORLD "${sb[@]}" HOME="$R/home" AGENT_WORKFORCE_HOME="$R/home" PATH="$R/stub:$PATH" \
    MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
    KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=4 KOSMOS_AGENT_REPLY_TIMEOUT=3 MOCK_ACCOUNTS=both MOCK_LABEL_SUFFIX=+w1 \
    bash "$CHECK" 2>&1)"; rc=$?
  en="$(grep -cE "^enable gui/$(id -u)/com\.kosmos\.agent\.verify2129-(claude|openai)-[0-9-]+\+w1$" "$R/launchctl.log" 2>/dev/null)"
  other="$(grep -vc '^enable gui/' "$R/launchctl.log" 2>/dev/null)"
  if { [ "$arm" = live ] || [ "$arm" = transient ] || [ "$arm" = landed ] || [ "$arm" = partial-tokens ]; } && [ "$rc" = 0 ] && [ "${en:-0}" = 2 ] && [ "${other:-0}" = 0 ] \
       && { if [ "$arm" = partial-tokens ]; then has "$out" "Its files are gone"; else has "$out" "cleared 'verify2129-claude-"; fi; }; then
    pass "$arm: both agents' launchd labels are re-enabled, by the board's exact label"
  elif [ "$arm" = sandboxed ] && [ "$rc" = 0 ] && [ ! -s "$R/launchctl.log" ] && has "$out" "cleared 'verify2129-claude-"; then
    pass "control: a sandboxed run clears too and never calls launchctl"
  elif [ "$arm" = noroute ] && [ "$rc" = 0 ] && [ "$(grep -cE "^enable gui/$(id -u)/com\.kosmos\.agent\.verify2129-(claude|openai)-[0-9-]+$" "$R/launchctl.log" 2>/dev/null)" = 2 ] \
       && [ -z "$(ls "$R/home/Library/LaunchAgents" "$R/home/work/workers" 2>/dev/null | grep verify2129)" ] && has "$out" "were deleted here instead"; then
    pass "a board with no leftover route: the gate deletes the files and re-enables each label from its job file"
  elif [ "$arm" = noplan ] && [ "$rc" = 0 ] && [ "$(grep -cE "^enable gui/$(id -u)/com\.kosmos\.agent\.verify2129-(claude|openai)-[0-9-]+$" "$R/launchctl.log" 2>/dev/null)" = 2 ] && has "$out" "cleared 'verify2129-claude-"; then
    pass "no plan from the board, a clear that works: each label is re-enabled from this machine's engine"
  else bad "launchctl $arm: rc=$rc enable=${en:-0} log=[$(tr '\n' '~' < "$R/launchctl.log" 2>/dev/null)] out=$(printf '%s' "$out" | tail -3 | tr '\n' '~')"; fi
  rm -rf "$R" "$ST"*
done

# kosmos#6906: after a 200 removal the board's list cannot be read: the gate must KEEP that agent's files (an unreadable
# list does not confirm it is gone) and say so; the verdict stands. Asserted on the files themselves.
R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
out="$(env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
  MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 \
  KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=4 KOSMOS_AGENT_REPLY_TIMEOUT=3 MOCK_ACCOUNTS=both MOCK_STATUS_AFTER_RM=garbage \
  bash "$CHECK" 2>&1)"; rc=$?
kept="$(ls "$R/LaunchAgents" "$R/workers" 2>/dev/null | grep -c verify2129)"
if [ "$rc" = 0 ] && [ "$kept" -ge 2 ] && has "$out" "so its files were left"; then
  pass "status unreadable after removal -> its files KEPT and said, verdict 0"
else bad "status unreadable after removal: rc=$rc kept=$kept out=$(printf '%s' "$out" | tail -3 | tr '\n' '~')"; fi
rm -rf "$R" "$ST"*

# kosmos#6906: a create whose answer is lost and which the board NEVER lists: its files may sit under a live agent, so
# they are KEPT and the gate says where to check. Asserted on the files. (The fake makes the agent but hides its card.)
R="$(mktemp -d "${TMPDIR:-/tmp}/aoc-root.XXXXXX")"; printf 'tok\n' > "$R/board.token"; ST="$(mktemp "${TMPDIR:-/tmp}/aoc-state.XXXXXX")"; : > "$ST"
out="$(env -u KOSMOS_HOME -u KOSMOS_WORLD AGENT_WORKFORCE_LAUNCH="$R/LaunchAgents" AGENT_WORKFORCE_WORKERS="$R/workers" AGENT_WORKFORCE_DATA="$R/data" \
  MOCK_STATE="$ST" KOSMOS_AOC_CURL="$FIXDIR/fakeboard" KOSMOS_STORE_ROOT="$R" KOSMOS_PORT=19999 KOSMOS_AOC_LOST_TRIES=2 KOSMOS_AOC_LOST_GAP=0 \
  KOSMOS_AGENT_ONLINE_POLL_INT=1 KOSMOS_AGENT_ONLINE_TIMEOUT=4 KOSMOS_AGENT_REPLY_TIMEOUT=3 MOCK_ACCOUNTS=both MOCK_CREATE=lost MOCK_AGENT_STATE=noshow \
  bash "$CHECK" 2>&1)"; rc=$?
kept="$(ls "$R/LaunchAgents" "$R/workers" 2>/dev/null | grep -c verify2129)"
if [ "$rc" = 2 ] && [ "$kept" -ge 2 ] && has "$out" "never listed it"; then
  pass "a lost create the board never lists -> its files KEPT and said (2)"
else bad "lost create never listed: rc=$rc kept=$kept out=$(printf '%s' "$out" | tail -3 | tr '\n' '~')"; fi
rm -rf "$R" "$ST"*

# no board.token -> cannot-tell (fails before any transport call)
NOTOK="$(mktemp -d "${TMPDIR:-/tmp}/aoc-notok.XXXXXX")"
KOSMOS_STORE_ROOT="$NOTOK" bash "$CHECK" 16180 >/dev/null 2>&1; rc=$?; rm -rf "$NOTOK"
[ "$rc" = 2 ] && pass "no board.token -> cannot-tell (exit 2)" || bad "no board.token: expected 2, got $rc"

# kosmos#11050: the gate matches the board's own words for the imports question; they must stay the same sentence.
HERE11050="$(cd "$(dirname "$0")/.." && pwd)"
gate_words="$(sed -n "s/^IMPORTS_BECAUSE='\(.*\)'$/\1/p" "$HERE11050/tools/staging-agent-online-check.sh")"
board_words="$(sed -n "s/^const IMPORTS_BECAUSE = '\(.*\)';$/\1/p" "$HERE11050/engine/status.js")"
if [ -n "$gate_words" ] && [ "$gate_words" = "$board_words" ]; then pass "#11050: the gate's imports sentence is engine/status.js IMPORTS_BECAUSE"
else bad "#11050: gate imports sentence '$gate_words' != status.js '$board_words'"; fi
# kosmos#11061: and the code the gate matches is the one engine/status.js gives that question.
gate_code="$(sed -n "s/^IMPORTS_REASON='\\(.*\\)'$/\\1/p" "$HERE11050/tools/staging-agent-online-check.sh")"
board_codes="$(grep -c "because: IMPORTS_BECAUSE, reason: '$gate_code'" "$HERE11050/engine/status.js")"
if [ -n "$gate_code" ] && [ "$board_codes" = 1 ]; then pass "#11061: the gate's imports code '$gate_code' is the code status.js gives IMPORTS_BECAUSE"
else bad "#11061: gate imports code '$gate_code' is not status.js's code for IMPORTS_BECAUSE ($board_codes matches)"; fi

rm -rf "$FIXDIR"
if [ "$fail" = 0 ]; then echo "test-staging-agent-online-check: all arms passed"; exit 0; fi
echo "test-staging-agent-online-check: FAILURES above"; exit 1
