# nodesign3-11865: kosmos#11865 step 3, sign the runtime node with Kosmos's Developer ID by default

Card: kosmos#11865. Step 1 (#11869) and step 2 (#11872) are merged and served in 0.8.78. Check 1 was measured from
the served bytes on 12-27 (card comment 8125502848).

Finished looks like: a cut with no environment override signs runtime/bin/node with our Developer ID (allow-jit only),
and every guard step 2 runs when the switch is on now runs by default. KOSMOS_SIGN_NODE_OURS=0 remains as the way back
for one cut. Review 2 found that was false: an install already on our node refused Node's node (node_ours_req
swapped only from Node's team to ours). setup.sh now swaps both ways, so =0 works for as long as that setup.sh is
served.
Review 3: that covers a NEW cut built with =0, never a pointer ROLLBACK. Each pointer names the setup.sh it was cut
with (setup_sha256, tools/release.sh:1979), so rolling a channel back to 0.8.78 or older serves the old one-way
node_ours_req, and every install already on our node refuses it. After the first release with our node, the only
way back is a new =0 cut. Review 5 corrected that: the board only offers a strictly NEWER version (engine/update.js
newer()), so a rollback never reaches an install already on our node, the same as any rollback never reaches an
install already past it. Moving those installs is always a forward cut, here one built with =0. The rollback text
added in review 4 to release.sh, release-step8-rerun.sh and docs/staging-channel.md described a hazard that is not
there and was removed. Review 5 also reversed review 2's call on an unrecognised identity: with the switch unset,
any identity that is not ad-hoc and not recognisably ours now STOPS the build and asks for 0 or 1, since after step
3 a wrong guess of off moves every install's node back to Node's team (and its privacy prompts with it).
Review 6: the same recognition (node_sign_auto in tools/lib/sign-node.sh) now runs in cut-sign-preflight, so a hash
stops the cut before step 4 rather than after the app is signed. A Developer ID build, on or off, also requires
setup.sh to offer Node's team back (node_swap_back_ok), so a =0 cut cannot ship a setup.sh that strands installs on
our node, and no release ships our node without a way back. Accepted edge, not fixed: someone already on our node who
re-runs an install line served by a pointer rolled back to 0.8.78 or older is refused by that old setup.sh (nothing on
the computer changes). A rollback is not a way back in any case (see review 5).
Review 8 (BLOCKER, past the 8-round cap for it): step 2 signed node with allow-jit alone, so library validation
refused every native module not of our team. Kosmos ships none (0 .node files in an install), but codex, gemini and
grok panes put this node's bin (npm, npx) on PATH, so an agent's npx tool with a native module would break on a
computer whose only node is Kosmos's. Measured with a compiled module and ad-hoc copies: allow-jit alone is refused by
code signature; allow-jit plus disable-library-validation loads it, the same as Node's own signature (which carries
that and four more). Call: add disable-library-validation only. Rejected: Node's full set (allow-dyld-environment-
variables, allow-unsigned-executable-memory, disable-executable-page-protection, get-task-allow); loading a module
needs none of them. Step 2's reason for the narrow set ("a dylib into a node with rights over the app") does not hold:
JavaScript in the same node already has those rights, and Node's own node, named in the policy, has always had
disable-library-validation. Weakest premise: a module that also needs unsigned executable memory (some FFI or JIT
libraries) still fails; nobody has measured one. A test compiles a module and checks both arms where a C compiler
exists. node_swap_team holds Node's team as a literal;
install.update-signer-6468.test.js fails when it and the NSUpdateSecurityPolicy key for HX7739G8FX disagree, so the
slice that drops Node's team must drop both.

Decision: step 3 turns the switch ON by default and does NOT yet drop Node's team (HX7739G8FX) from
NSUpdateSecurityPolicy or from update_signer_ok. Rejected: dropping it in the same release. That release's own
rollback target (0.8.78 and older) carries a node signed by Node's team, and an install that falls back, or an
update interrupted and redone from an older build, would be refused. Node's team is dropped in a LATER release, once
the first ours-signed release is served on every channel (a step 4 slice on the card).
Weakest premise: that nothing else reads Node's team as the expected signer (to check: grep HX7739G8FX and
node_ours_req across install/, engine/, tools/ before the change).

Merge gate: this PR stays OFF main until checks 2 and 4 on the card (a real Mac: policy honoured on an update swap;
one clean-Mac start) have an owner and a date. Check 3 (no team switch in the same cut) and check 5 (release-note
lines about node privacy grants asking once more) go in the PR body.

Where the switch is: tools/build-kosmos-bundle.sh around line 1091 (`case "${KOSMOS_SIGN_NODE_OURS:-0}"`). The
test is tools.sign-node-11865.test.js (with its Windows skips from #11894).

## Found while mapping (12-27 11:12)
- Line 1100 refuses KOSMOS_SIGN_NODE_OURS=1 with KOSMOS_CODESIGN_ID=- (ad-hoc). Ad-hoc builds would all break under an unconditional
  default of 1. (Correction, review round 1: not every test build is ad-hoc. No workflow runs the bundle build, and
  tools/test-install.sh's local build uses the default Developer ID, so on a Mac holding it node is now signed.) Decision: an unset switch means "auto": on when the cut
  signs with our own Developer ID (review 1: not any Developer ID), off (Node's signature kept, as today) when ad-hoc. 1 still forces on (and still
  refuses ad-hoc); 0 forces off for one cut. Tests: unset plus ad-hoc builds and leaves node alone; unset plus a
  real-looking identity takes the on path (stub codesign, never a real identity: keychain rule).
- Non-test readers to update in the same PR: build-kosmos-bundle.sh 1091-1117 (the case and its comment),
  tools/lib/sign-node.sh:5 (header says OFF unless =1), tools/lib/signing-identity.sh:8, and
  tools/test-notarize-binaries-5137.sh:348 (notarizes node "only when the cut signed it": check that it follows the
  same auto rule). setup.sh 5640/5701 stay (Node's team kept this release).
