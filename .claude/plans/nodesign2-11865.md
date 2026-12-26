# nodesign2-11865: step 2, the cut can sign runtime/bin/node with Kosmos's Developer ID (switch, off)

Card: kosmos#11865, step 2 of 3. Step 1 is PR #11869 (update_signer_ok accepts our team for node).

## The change
- tools/lib/sign-node.sh: sign_node_ours signs node in place with identifier node, hardened runtime, a secure
  timestamp and native-app/node.entitlements, then checks: verifies, identifier node, runtime flag, and runs hot JS.
- native-app/node.entitlements: Node's own entitlements (read from its signature) less get-task-allow, which
  notarisation refuses.
- tools/build-kosmos-bundle.sh: calls it right after the runtime is staged, before it is first proven to run, only
  when KOSMOS_SIGN_NODE_OURS=1; fails loud when on; adds node to the notarisation submission only then.
- tools.sign-node-11865.test.js (macOS list entry added).

## Decided
- Behind a switch, off. A node signed by our team is refused by every install that does not yet run step 1's
  setup.sh, the install line included. The switch makes this branch safe to merge at any time; the cut turns it on
  only once a release carrying step 1 is served on every channel. Rejected: holding the branch unmerged until then
  (it rots, and an accidental merge would break every update).
- Entitlements copied from Node's own signature, less get-task-allow. Measured: hardened runtime with no
  entitlements and node dies at start (V8 cannot reserve its code range), so they are required.
- Tests sign ad-hoc, never with the release key, so no keychain dialog can reach anyone.

## Weakest premise
A Developer ID signature behaves like the ad-hoc one the tests use. The flags, identifier and entitlements are the
same; the team and timestamp are not exercised. The first cut with the switch on proves it (the build runs the signed
node, and notarisation checks it).

## Finished means
Merged with the switch off; then a cut with KOSMOS_SIGN_NODE_OURS=1 after step 1 is served; then step 3.
