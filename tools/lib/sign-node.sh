# tools/lib/sign-node.sh (kosmos#11865 step 2): sign the bundle's runtime/bin/node with Kosmos's own Developer ID,
# so macOS's same-team rule lets the board update the Kosmos app and #2864's NSUpdateSecurityPolicy key for Node's
# team can come out (in a later release than step 3, kosmos#11865).
#
# ON by default for a build signed with our own Developer ID since step 3 (0.8.78 served step 1 on every channel,
# measured 12-27); an ad-hoc build keeps Node's signature, any other identity stops the build (node_sign_auto), and
# KOSMOS_SIGN_NODE_OURS=0 keeps Node's signature for one cut. An install accepts a node signed by our team only once it runs a setup.sh carrying step 1
# (update_signer_ok's node_ours_req, PR #11869).
#
# sign_node_ours <node> <identity> <entitlements>: signs in place with identifier node (the requirement step 1
# builds is for identifier node), hardened runtime, a secure timestamp, and native-app/node.entitlements: allow-jit
# (without it V8 cannot start under hardened runtime) and disable-library-validation (step 3 review 8: without it the
# node refuses every native module not signed by our team, and an agent's npx tools run on this node). Then checks the result: the signature verifies,
# node_desc_ok accepts its description, and the signed node runs JavaScript hot enough to be compiled. An identity of
# "-" (ad-hoc, for tests only) signs with no timestamp. Needs codesign_ts_retry (tools/lib/codesign-retry.sh).
sign_node_ours() {
  local node="$1" id="$2" ent="$3" ts="--timestamp" team="" ents
  [ -f "$node" ] && [ ! -L "$node" ] || { echo "sign_node_ours: $node is not a file" >&2; return 1; }
  [ -f "$ent" ] || { echo "sign_node_ours: no entitlements at $ent" >&2; return 1; }
  if [ "$id" = - ]; then ts="--timestamp=none"; else
    team="${KOSMOS_SIGN_TEAM_ID:-}"
    [ -n "$team" ] || { echo "sign_node_ours: KOSMOS_SIGN_TEAM_ID is unset" >&2; return 1; }
  fi
  codesign_ts_retry --force --options runtime "$ts" -i node --entitlements "$ent" -s "$id" "$node" || return 1
  # The checks use the real codesign, never the KOSMOS_CODESIGN_CMD test seam the signing goes through.
  /usr/bin/codesign -v --strict "$node" >/dev/null 2>&1 || { echo "sign_node_ours: the signed node does not verify" >&2; return 1; }
  node_desc_ok "$(/usr/bin/codesign -dvv "$node" 2>&1)" "$team" || return 1
  # Exactly allow-jit and disable-library-validation embedded, nothing more.
  ents="$(/usr/bin/codesign -d --entitlements - --xml "$node" 2>/dev/null)" || ents=""
  case "$ents" in *'<key>com.apple.security.cs.allow-jit</key>'*) ;; *) echo "sign_node_ours: the signed node does not carry allow-jit" >&2; return 1 ;; esac
  case "$ents" in *'<key>com.apple.security.cs.disable-library-validation</key>'*) ;; *) echo "sign_node_ours: the signed node does not carry disable-library-validation" >&2; return 1 ;; esac
  ents="${ents/<key>com.apple.security.cs.allow-jit<\/key>/}"
  ents="${ents/<key>com.apple.security.cs.disable-library-validation<\/key>/}"
  case "$ents" in *'<key>'*) echo "sign_node_ours: the signed node carries more than allow-jit and disable-library-validation" >&2; return 1 ;; esac
  "$node" -e 'let s = 0; for (let i = 0; i < 5e7; i++) s += i % 7; process.exit(s > 0 ? 0 : 1)' \
    || { echo "sign_node_ours: the signed node does not run" >&2; return 1; }
}

# node_desc_ok <codesign -dvv output> <team>: identifier node, hardened runtime, and, when a team is given, that team
# (the one step 1's requirement names) on a Developer ID Application certificate with a secure timestamp. An empty
# team is the ad-hoc case, which has none of the three.
node_desc_ok() {
  local desc="$1" team="$2" flags
  case "
$desc
" in *"
Identifier=node
"*) ;; *) echo "sign_node_ours: the signed node's identifier is not node" >&2; return 1 ;; esac
  if [ -n "$team" ]; then
    case "
$desc
" in *"
TeamIdentifier=$team
"*) ;; *) echo "sign_node_ours: the signed node's team is not $team" >&2; return 1 ;; esac
    printf '%s\n' "$desc" | /usr/bin/awk -v t="($team)" 'index($0, "Authority=Developer ID Application: ") == 1 && substr($0, length($0) - length(t) + 1) == t { f = 1 } END { exit !f }' \
      || { echo "sign_node_ours: the signed node's certificate is not a Developer ID Application" >&2; return 1; }
    case "
$desc
" in *"
Timestamp="*) ;; *) echo "sign_node_ours: the signed node has no secure timestamp" >&2; return 1 ;; esac
  fi
  flags="$(printf '%s\n' "$desc" | /usr/bin/sed -n 's/^CodeDirectory .* flags=0x[0-9a-f]*(\([a-z,-]*\)).*/\1/p')"
  case ",$flags," in *,runtime,*) ;; *) echo "sign_node_ours: the signed node has no hardened runtime" >&2; return 1 ;; esac
}
# kosmos#11865 step 3: with KOSMOS_SIGN_NODE_OURS unset, does a build signed as $1 sign the runtime node? Prints 1 for
# our own Developer ID (KOSMOS_SIGN_APP_DEFAULT, or a Developer ID Application identity of KOSMOS_SIGN_TEAM_ID) and 0
# for ad-hoc. Any other identity fails, saying why on stderr: it may be ours in another spelling (a SHA-1 hash), and a
# wrong guess of 0 would move every install's node back to Node's team. The build and cut-sign-preflight both ask this.
node_sign_auto() {
  case "$1" in
    -) echo 0; return 0 ;;
    '') ;;
    "${KOSMOS_SIGN_APP_DEFAULT:-}"|"Developer ID Application: "*"(${KOSMOS_SIGN_TEAM_ID:-})") echo 1; return 0 ;;
  esac
  echo "KOSMOS_SIGN_NODE_OURS is unset or empty and \"$1\" is not recognisably Kosmos's Developer ID (${KOSMOS_SIGN_TEAM_ID:-}): set KOSMOS_SIGN_NODE_OURS=1 if it is ours, or 0 to keep Node's signature on the runtime node." >&2
  return 1
}
# kosmos#11865 step 3: does the setup.sh at $1 offer Node's team back to an install already on our node? Its
# update_signer_ok must ask node_ours_req, node_ours_req must take its team from node_swap_team, and node_swap_team
# must print HX7739G8FX. A release signed
# with a Developer ID needs this whichever way it signs node: shipping our node without it leaves no way back, and
# shipping Node's node without it is refused by every install already on ours.
node_swap_back_ok() {
  local us req swap
  us="$(/usr/bin/awk '/^update_signer_ok\(\) \{$/,/^\}$/' "$1")"
  req="$(/usr/bin/awk '/^node_ours_req\(\) \{$/,/^\}$/' "$1")"
  swap="$(/usr/bin/awk '/^node_swap_team\(\) \{$/,/^\}$/' "$1")"
  case "$us" in *'alt="$(node_ours_req '*) ;; *) return 1 ;; esac
  case "$req" in *'to="$(node_swap_team "$ours" "$theirs")"'*) ;; *) return 1 ;; esac
  case "$swap" in *"printf '%s\n' HX7739G8FX"*) ;; *) return 1 ;; esac
}
