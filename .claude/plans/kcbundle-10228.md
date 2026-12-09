# kcbundle-10228 (kosmos#10228 slice 2c, Fleet Builders task 31)

## Finished looks like
A cut's Mac bundle carries app/bin/kosmos-kc, compiled from native-kc/main.swift, signed with the Developer ID like
kosmos-se, notarised with the other binaries, and checked by step 4b by its signature (identifier kosmos-kc), its
executable bit and the checksum this release built, never against the tree. The freeze prints its checksum line, and
the served check names it. Step 4b's demanded set then includes it (Baron's re-arm: the build script names native-kc),
so a bundle without it is refused. Tests: a red arm for a missing or unsigned kosmos-kc, controls that pass a signed
one, and the #10534 arm that pinned "not demanded" changed on purpose. The PR carries a dry run of step 4's signing
for both helpers and the freeze checksum lines; no keychain-touching signing step is run by me.

## Call made
Mirror kosmos-se at every point it is handled (build, notarise, release_bundle_matches_tree, release.sh checksum, the
step 8 rerun, the served line), as a separate helper with its own identifier, so neither helper's check can pass on
the other's binary.

## Rejected
- One loop over a list of helpers: a smaller diff later, but it rewrites the kosmos-se checks the 0.8.54 cut is
  using tonight; a mirror is reviewable line by line against the proven one.

## Weakest premises
1. kosmos-kc needs no entitlements or keychain access group: it only reads a keychain FILE's lock state
   (SecKeychainGetStatus) with interaction off. Measured unsigned on 12-08; signed with hardened runtime is unmeasured.
2. The probe run: kosmos-kc with no arguments prints usage and exits 1, unlike kosmos-se; the build must expect that.

## Split (decided)
Task 31 also names "agy behind the wall, agent-homes behind every walled agent's wall". That is an engine sandbox
change (engine/keychainwall.js PROFILE and launchPrefix, bin/agent-supervisor.sh's antigravity arm), not the release
pipeline. It ships as its own PR after this one, so Baron reviews a release-only diff while the 0.8.54 cut uses these
scripts. Weakest premise: the card may expect one PR; reversible, the second PR is next.

## Touchpoints changed (from a read-only survey of every kosmos-se site)
- tools/build-kosmos-bundle.sh: compile, Developer ID sign, verify, probe (usage exit 1), checksum; notarise with the
  others; the post-notarise checksum recheck.
- tools/lib/release-freeze.sh: arg 8 (kc sha); the bundle walk skips app/bin/kosmos-kc; a post-walk check by signature
  (identifier kosmos-kc plus the cut's team requirement), mode and checksum. Presence stays with the demanded set (the
  build line re-arms it), so there is no tree-has-source elif as kosmos-se has.
- tools/release.sh: KC_SHA from the built tarball; passed at 4b and 9b; the served line names it.
- tools/release-step8-rerun.sh: KC_SHA from the kept tarball, may be empty, passed, named.
- tools/lib/sbom.js: app/bin/kosmos-kc first-party; checkKcHelper (Apple modules only, no conditional).
- install/setup.sh update_signer_ok: kosmos-kc held to the installed signer where installed.
- Tests: tools/test-kosmos-kc-bundle-10228.sh (new, mac list + test:shell), tools.sbom-kosmoskc-10228.test.js (new),
  install.update-signer-6468.test.js (kc arm); pinned counts changed on purpose: codesign_ts_retry 4 to 5, the notarise
  line, the 7116 comparator-call grep, and test-release-detached's "kosmos-kc refused as not in the tree" arm flipped to
  "refused by its signature when unsigned, accepted when signed".

## Measurements
- Dry run of step 4's signing, ad-hoc (no keychain): both helpers compile to the floor, sign with hardened runtime,
  verify --strict; probes exit se 2, kc 1; `kosmos-kc status /nonexistent` exits 1. kc compiles with 6 deprecation
  warnings (expected). sha256 se b9c3ba15fda6, kc 8ebe627214b4.
- Identifier: an ad-hoc re-sign keeps the linker's `kosmos-kc-<hash>`; the Developer ID sign takes the file name. The
  installed, Developer ID signed kosmos-se reads `Identifier=kosmos-se`, TeamIdentifier set, from the same command, so
  kosmos-kc will read `kosmos-kc`. Not measured with our Developer ID for kc itself (that is the keychain step I do not
  run); the cut's 4b check refuses it if wrong, before anything is published.
- Review 2: the usage probe exits before any Security call. Added a second build probe: `kosmos-kc status <a
  non-keychain temp file>` must be answered by macOS ("could not read the state of ... (status -25295)", measured on
  the real ad-hoc runtime-signed helper; "could not open" also accepted). That shows the signed binary reaches the
  Security framework with no keychain made or touched. A real keychain's state under the Developer ID signature is
  still unasked at build time; if it failed, keychainwall.js refuses to start the agent with its reason (the safe
  direction), and the first install with a listed agy agent shows it.
- Review 3: the probe strings are tied to native-kc/main.swift by a test arm. Follow-up, not this PR: the check does
  not refuse a link named app/bin/kosmos-se in an unsealed bundle or a tree without native-se (pre-existing; the
  kosmos-kc check now refuses a link by its name).
- Review 5 (deferred, by design): with kosmos-kc shipped, a LISTED agy agent starts (today it is stopped for want of
  the helper), with its own home and keychain but not behind the wall, and its keychain is openable by path by any
  program running as the person. Both are stated as "WHAT IT DOES NOT STOP" in engine/keychainwall.js (slice 2, merged
  and reviewed); this PR completes slice 2 as reviewed. The list is empty by default, and an agent is on it only when
  the person puts it there. The wall follow-up closes both; the PR asks Baron to land it in the same cut as this one.
  Weakest premise: that a person who lists agy reads the per-agent note; if the follow-up slips a cut, a listed agy
  runs as slice 2 describes.
