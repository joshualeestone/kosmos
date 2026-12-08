# kcexclude-0853: let the 0.8.53 cut pass step 4b without kosmos-kc (#10228)

## Why
The 0.8.53 cut aborted at 4b, 2026-12-08 15:36: "missing from the bundle (the tree and the app need it): app/bin/kosmos-kc".
engine/keychainwall.js names bin/kosmos-kc; release_bundle_expected_files demands every bin/ file an engine file names;
no build compiles native-kc yet (slice 2c, Fleet Builders task 31). The engine fails closed without it.

## Change (Splinter 15:38/15:39: smallest change, 4b no weaker than one named line)
- tools/lib/release-freeze.sh: kosmos-kc excluded from the engine-path derivation beside kosmos-tunnel and kosmos-app;
  demanded again once any non-comment line of the tree's tools/build-kosmos-bundle.sh names native-kc or kosmos-kc;
  a tree with native-kc/main.swift but no build script is refused (return 2), never silently undemanded.
- Slice 2c must also teach release_bundle_matches_tree's bundle walk about app/bin/kosmos-kc as kosmos-se (signature
  and checksum); until then a bundle carrying it is refused "not in the tree", pinned by a test arm.
- tools/test-release-detached.sh: nine arms, two of them controls. Mutants red: no exclusion, no re-demand, comment-blind,
  one-line swiftc regex, folder-in-a-variable miss, no missing-script refusal. Main's tree: rc 0, kosmos-kc not demanded.

## Not here
Slice 2c (build, sign, notarise kosmos-kc) is Angel's. A card for running the cheap half of 4b at cut start and in CI.

## Weakest premise
The re-demand reads the build script's text: a 2c build naming neither native-kc nor kosmos-kc on a non-comment line
(say, both built from variables with no literal) would ship it unchecked by the tree check. Rare, and 2c's own tests
are where it is caught.
