# nodesign4-11903: small checks left from the #11865 step 3 review

Stacked on nodesign3-11865 (PR #11904). Merges after it.

## Finished looks like
- `sign_node_ours` refuses a node whose allow-jit or disable-library-validation entitlement is `<false/>` (item 1).
- `node_swap_back_ok` refuses a setup.sh whose `node_ours_req` does not print `$to` (item 3).
- Each change has a test arm that fails without it (measured by removing the change).

## Items
1. DONE. Whitespace is stripped from codesign's entitlements XML, then each key is matched together with `<true/>`.
   Measured: codesign prints the plist on one line (`<key>...</key><true/>`), so the strip only guards a future layout.
   Control: with the old check, a `<false/>` allow-jit passed the key check and the node then failed as "out of memory".
2. Done in #11904 (2028a4b1c6).
3. DONE. One more `case` in `node_swap_back_ok` for `certificate leaf[subject.OU] = \"$to\""`. The switch test's
   step1 and swapuncalled fixtures gain that printf line. New arm: the real setup.sh with `$to` swapped for `$ours` is refused.
4. Already done by #11904's reshape: the header now says "OFF unless KOSMOS_SIGN_NODE_OURS=1"; the phrase "unset or empty" is gone from sign-node.sh.
5. Not code. A note for whoever schedules the first `=1` cut, posted on #11865: that cut's bytes carry our node, and promoting them moves every install on that channel to it.

## Decided
- Item 5 as a card note, not a preflight warning: the people who schedule that cut read #11865, and a warning in every `=1` preflight adds output to a path with no caller yet.
- Not done (round 1 and 2 nit): node_swap_back_ok matches its three lines as substrings of each function, so a commented-out good line next to a bad one passes. Same strength as its two sibling checks; install.update-signer-6468.test.js runs the real functions, so this is a tripwire, not the guard.
- Weakest premise: that codesign's `--xml` output is what an install sees. It is the same embedded blob either way.

## Checks run
tools.sign-node-11865 15/15; install.update-signer-6468 + install.updatepolicy-2864 35/0; test-cut-sign-preflight 54/0; test-notarize-binaries-5137 85/0.
