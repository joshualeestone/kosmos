# nodesigner-11865: step 1, accept a node signed by Kosmos's team as an update

Card: kosmos#11865 (April's follow-up to #2864 slice 1). Step 1 of 3.

## Why
Steps 2 and 3 ship a runtime/bin/node signed by Kosmos's own team, so macOS's same-team rule covers the board
and the app's NSUpdateSecurityPolicy key for Node's team can come out. update_signer_ok holds each updated part
to the installed part's signer, and its RECOVERY note says a genuine signer change must first ship a release
that relaxes the check for that part. This is that release.

## The change
- install/setup.sh: new node_ours_req. It builds the installed node's designated requirement with only its
  team clause swapped for the team that signed the installed Kosmos.app (read from that app's signature, so no
  Team ID is spelled in setup.sh and the cut-sign preflight's one-place team guard is untouched).
- update_signer_ok: when runtime/bin/node fails its own installed requirement, it is tried once more against
  that second requirement. Every other part is unchanged; the signed manifest's byte check is unchanged.
- install.update-signer-6468.test.js: arms for the helper and for the relaxed check.

## Decided
- Read our team from the installed Kosmos.app, not from a constant: keeps the team in one place (April's guard)
  and means an ad-hoc or unsigned installed app gives node no second requirement at all.
- Narrow: only identifier node, only a requirement ending in its one team clause, only when the two teams differ.
  Once the installed node is ours, both teams match, so node is held to ours alone: step 2's "hold it to our team
  again" comes for free, with no later release needed.
- Rejected: accepting any Developer ID node, or dropping node from the loop for one release. Both widen more.

## Weakest premise
No node signed by our team exists yet, so no test accepts one. The REAL INSTALL arms prove the swapped
requirement's form against kosmos-tunnel (a part we already sign, identifier changed to its own) and that
Node's own node and an ad-hoc node still fail it. Step 2 must sign node with identifier "node", or this
requirement will not match it.

## Finished means
A released build whose install accepts either team for runtime/bin/node, on prod; then steps 2 and 3.

## After the rebase onto a5d9ecd926 (#11871, NSUpdateSecurityPolicy)
- The policy now names node under our team too, in this release. macOS reads the key from the bundle being changed,
  so it must be installed one release before a node signed by our team arrives; step 1 is that release. The preflight
  allows exactly the app and node on that line, and install.updatepolicy-2864.test.js pins it.
- The release that first ships our node must not also switch teams: node_ours_req takes the installed app's team.
