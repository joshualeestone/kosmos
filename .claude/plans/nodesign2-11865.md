# nodesign2-11865: step 2, the cut can sign runtime/bin/node with Kosmos's Developer ID (switch, off)

Card: kosmos#11865, step 2 of 3. Step 1 is PR #11869 (update_signer_ok accepts our team for node).

## The change
- tools/lib/sign-node.sh: sign_node_ours signs node in place with identifier node, hardened runtime, a secure
  timestamp and native-app/node.entitlements, then checks: verifies, identifier node, runtime flag, and runs hot JS.
- native-app/node.entitlements: allow-jit only.
- tools/build-kosmos-bundle.sh: calls it right after the runtime is staged, before it is first proven to run, only
  when KOSMOS_SIGN_NODE_OURS=1; fails loud when on; adds node to the notarisation submission only then.
- tools.sign-node-11865.test.js (macOS list entry added).

## Decided
- Behind a switch, off. A node signed by our team is refused by every install that does not yet run step 1's
  setup.sh, the install line included. The switch makes this branch safe to merge at any time; the cut turns it on
  only once a release carrying step 1 is served on every channel. Rejected: holding the branch unmerged until then
  (it rots, and an accidental merge would break every update).
- Entitlements: allow-jit only. Measured: with none, node dies at start under hardened runtime (V8 cannot reserve
  its code range); with allow-jit alone, hot JS, WebAssembly, crypto, zlib, worker threads, child processes and two
  repo test files run. Node's other keys (dyld environment variables, library validation off, page protection off,
  unsigned executable memory, get-task-allow) are dropped: under our team this node has rights over the Kosmos app,
  so it should not accept injected dylibs. No native addon ships: none in the installed app or in the
  playwright-mcp runner or the pinned Gemini CLI (0.61.0 from npm), and both run under an allow-jit-only node:
  playwright-mcp's cli.js and gemini.js --version (Chromium is its own process).
- For step 3's release notes: when node's signer changes, macOS privacy grants tied to it (Files and Folders,
  Automation, Accessibility) may each ask once more, as signing-identity.sh says for a team switch.
- The build refuses the switch on unless install/setup.sh in the same tree carries step 1 (node_ours_req), and refuses
  any value but 0 or 1. Served-on-every-channel stays the cut operator's check, written on the card: no check can
  see installs that have not updated, so a mechanical one would read the channels and still not be the fact.
- With the switch on, the build refuses KOSMOS_CODESIGN_ID=- (ad-hoc is a test-only argument to sign_node_ours).
- Kept allow-jit alone for an x64 cut too: sign_node_ours runs the signed node on the build machine and stops the
  build if it does not run, so a missing entitlement fails the cut, not a user. Nothing in Kosmos sets DYLD_* for node.
  The first cut with the switch on also needs one start on a clean Mac (say so on the card).
- The switch also refuses unless update_signer_ok calls node_ours_req, and unless setup.sh's NSUpdateSecurityPolicy
  (kosmos#2864, on main from #11871) names node under our team. Main names only com.chaoskosmos.kosmos there today,
  so step 3 adds node before the switch can turn on: under that key a marked Mac may refuse our team's node.
- With a team given, the signature must be a Developer ID Application certificate with a secure timestamp.
- For step 3's notes: native addons that are unsigned or another team's do not load under this node (library
  validation stays on). None ships today; one an agent installs later would fail at runtime.
- Kept, as before: Intel cuts rely on the build host running the signed node; served-on-every-channel stays the
  operator's check, named on the card.
- Deferred: release.sh does not refuse or announce KOSMOS_SIGN_NODE_OURS. With the switch on and step 1 missing
  from the tree, the build refuses. With step 1 present but not yet served everywhere, the worst case is that
  installs refuse that update and stay on the version they have, which a fixed release repairs. The turn-on is
  step 3's, and the card names the checks it needs.
- Not here: a signed_sha256 for node in the manifest. It belongs with step 3, when the switch is turned on.
- Tests sign ad-hoc, never with the release key, so no keychain dialog can reach anyone.
- sign_node_ours refuses a real identity whose signature does not carry KOSMOS_SIGN_TEAM_ID, so a wrong
  KOSMOS_CODESIGN_ID cannot ship a node step 1 refuses.
- Kept: the step-1 check greps setup.sh for the exact line `node_ours_req() {`. If step 1 is reformatted the build
  refuses the switch, loudly, which is the safe side.

## Weakest premise
A Developer ID signature behaves like the ad-hoc one the tests use. The flags, identifier and entitlements are the
same; the team and timestamp are not exercised. And allow-jit alone was measured on this Mac's workloads, not on
every path the board runs; the build's own smoke run starts the staged server on the signed node. The first cut
with the switch on proves it (the build runs the signed node, and notarisation checks it).

## Finished means
Merged with the switch off; then a cut with KOSMOS_SIGN_NODE_OURS=1 after step 1 is served; then step 3.
