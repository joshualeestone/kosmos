# tools/lib/sign-node.sh (kosmos#11865 step 2): sign the bundle's runtime/bin/node with Kosmos's own Developer ID,
# so macOS's same-team rule lets the board update the Kosmos app and #2864's NSUpdateSecurityPolicy key for Node's
# team can come out (in a later release than step 3, kosmos#11865).
#
# ON by default for a build signed with our own Developer ID since step 3 (0.8.78 served step 1 on every channel,
# measured 12-27); an ad-hoc build or any other identity keeps Node's signature, KOSMOS_SIGN_NODE_OURS=0 keeps it for
# one cut. An install accepts a node signed by our team only once it runs a setup.sh carrying step 1
# (update_signer_ok's node_ours_req, PR #11869).
#
# sign_node_ours <node> <identity> <entitlements>: signs in place with identifier node (the requirement step 1
# builds is for identifier node), hardened runtime, a secure timestamp, and native-app/node.entitlements (allow-jit
# alone: without it V8 cannot start under hardened runtime). Then checks the result: the signature verifies,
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
  # Exactly allow-jit embedded, nothing more (a wider set would let a dylib into a node with rights over the app).
  ents="$(/usr/bin/codesign -d --entitlements - --xml "$node" 2>/dev/null)" || ents=""
  case "$ents" in *'<key>com.apple.security.cs.allow-jit</key>'*) ;; *) echo "sign_node_ours: the signed node does not carry allow-jit" >&2; return 1 ;; esac
  case "${ents#*<key>}" in *'<key>'*) echo "sign_node_ours: the signed node carries more than allow-jit" >&2; return 1 ;; esac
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
