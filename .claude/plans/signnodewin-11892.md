# signnodewin-11892: skip the two /bin/bash arms of tools.sign-node-11865.test.js on Windows

Card: kosmos#11892 (nightly Windows run of the unselected test files is red on main 464370be50).

## Finding
The red file is tools.sign-node-11865.test.js. Its signing arms use `it()`, which skips off the Mac ("macOS codesign"). Two arms use plain `test()`:
"the switch: ..." (runs build-kosmos-bundle.sh's KOSMOS_SIGN_NODE_OURS block) and "node_desc_ok: ..." (sources tools/lib/sign-node.sh).
Both spawn `/bin/bash`, which Windows does not have, so `spawnSync` gives status null and the first `assert.equal(code, 0, out)`
throws (the log shows actual null, expected 0, and an ERR_INVALID_ARG_TYPE message of NaN from `r.stdout + r.stderr` on nulls).

## Call
Skip those two arms on win32 only, with the reason, as kosmos#8378 asks for a Mac-only arm. They still run on Linux
(/bin/bash exists there and the arms are pure shell), and on the Mac. Rejected: spawning `bash` from PATH on Windows
(Git Bash): the build and its signing only ever run on a Mac, so passing there would prove nothing about the product.

## Proof
- Mac: node --test tools.sign-node-11865.test.js, 11 pass, 0 skip, rc 0.
- As win32 (a preload sets process.platform, TEMP set for os.tmpdir): 2 pass, 9 skip (the two arms with the new reason), rc 0.
- Limit: the stand-in cannot show the original red, since /bin/bash exists on this computer. The first green nightly
  Windows rest run closes the card.
