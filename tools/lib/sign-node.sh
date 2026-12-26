# tools/lib/sign-node.sh (kosmos#11865 step 2): sign the bundle's runtime/bin/node with Kosmos's own Developer ID,
# so macOS's same-team rule lets the board update the Kosmos app and #2864's NSUpdateSecurityPolicy key for Node's
# team can come out (step 3).
#
# 🛑 OFF unless the cut sets KOSMOS_SIGN_NODE_OURS=1. An install accepts a node signed by our team only once it runs a
# setup.sh carrying step 1 (update_signer_ok's node_ours_req, PR #11869). Before that, every install refuses the
# update ("not signed by the same developer"), the install line included. Turn it on only after a release carrying
# step 1 is SERVED on every channel.
#
# sign_node_ours <node> <identity> <entitlements>: signs in place with identifier node (the requirement step 1
# builds is for identifier node), hardened runtime, a secure timestamp, and native-app/node.entitlements: allow-jit
# only (measured: without it V8 cannot start under hardened runtime; Node's other keys were not needed). Then checks the result: the signature verifies, the
# identifier is node, hardened runtime is on, and the signed node runs JavaScript hot enough to be compiled. An
# identity of "-" (ad-hoc, for tests only) signs with no timestamp and has no team to check; any other identity must
# sign as KOSMOS_SIGN_TEAM_ID. Needs codesign_ts_retry (tools/lib/codesign-retry.sh).
sign_node_ours() {
  local node="$1" id="$2" ent="$3" ts="--timestamp" desc flags
  [ -f "$node" ] && [ ! -L "$node" ] || { echo "sign_node_ours: $node is not a file" >&2; return 1; }
  [ -f "$ent" ] || { echo "sign_node_ours: no entitlements at $ent" >&2; return 1; }
  [ "$id" != - ] || ts="--timestamp=none"
  codesign_ts_retry --force --options runtime "$ts" -i node --entitlements "$ent" -s "$id" "$node" || return 1
  # The checks use the real codesign, never the KOSMOS_CODESIGN_CMD test seam the signing goes through.
  /usr/bin/codesign -v --strict "$node" >/dev/null 2>&1 || { echo "sign_node_ours: the signed node does not verify" >&2; return 1; }
  desc="$(/usr/bin/codesign -dv "$node" 2>&1)" || :
  case "
$desc
" in *"
Identifier=node
"*) ;; *) echo "sign_node_ours: the signed node's identifier is not node" >&2; return 1 ;; esac
  # A real identity must be our team's, the one step 1's requirement names (KOSMOS_SIGN_TEAM_ID, signing-identity.sh).
  if [ "$id" != - ]; then
    case "
$desc
" in *"
TeamIdentifier=${KOSMOS_SIGN_TEAM_ID:?sign_node_ours: KOSMOS_SIGN_TEAM_ID is unset}
"*) ;; *) echo "sign_node_ours: the signed node's team is not $KOSMOS_SIGN_TEAM_ID" >&2; return 1 ;; esac
  fi
  flags="$(printf '%s\n' "$desc" | /usr/bin/sed -n 's/^CodeDirectory .* flags=0x[0-9a-f]*(\([a-z,-]*\)).*/\1/p')"
  case ",$flags," in *,runtime,*) ;; *) echo "sign_node_ours: the signed node has no hardened runtime" >&2; return 1 ;; esac
  "$node" -e 'let s = 0; for (let i = 0; i < 5e7; i++) s += i % 7; process.exit(s > 0 ? 0 : 1)' \
    || { echo "sign_node_ours: the signed node does not run" >&2; return 1; }
}
