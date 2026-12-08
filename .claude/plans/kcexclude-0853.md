# kcexclude-0853: let the 0.8.53 cut pass step 4b without kosmos-kc (#10228)

## Why
The 0.8.53 cut aborted at 4b, 2026-12-08 15:36: "missing from the bundle (the tree and the app need it): app/bin/kosmos-kc".
engine/keychainwall.js names bin/kosmos-kc; release_bundle_expected_files demands every bin/ file an engine file names;
no build compiles native-kc yet (slice 2c, Fleet Builders task 31). The engine fails closed without it.

## Change (Splinter 15:38/15:39: smallest change, 4b no weaker than one named line)
- tools/lib/release-freeze.sh: kosmos-kc excluded from the engine-path derivation beside kosmos-tunnel and kosmos-app,
  and demanded again when the tree's tools/build-kosmos-bundle.sh mentions native-kc/main.swift.
- tools/test-release-detached.sh: five arms including two controls; two mutants red.

## Not here
Slice 2c (build, sign, notarise kosmos-kc) is Angel's. A card for running the cheap half of 4b at cut start and in CI.

## Weakest premise
The re-demand keys on a string in the build script; a 2c that compiles kosmos-kc by another path name would not re-arm it.
