# signnodewin-11892: skip the two /bin/bash arms of tools.sign-node-11865.test.js on Windows

Card: kosmos#11892 (nightly Windows run of the unselected test files is red on main 464370be50).

## Finding
The red file is tools.sign-node-11865.test.js. Its signing arms use `it()`, which skips off the Mac ("macOS codesign"). Four arms use plain `test()`; two of them spawn `/bin/bash`:
"the switch: ..." (runs build-kosmos-bundle.sh's KOSMOS_SIGN_NODE_OURS block) and "node_desc_ok: ..." (sources tools/lib/sign-node.sh).
Both spawn `/bin/bash`, which Windows does not have, so `spawnSync` gives status null and the first `assert.equal(code, 0, out)`
throws (the log shows actual null, expected 0, and an ERR_INVALID_ARG_TYPE message of NaN from `r.stdout + r.stderr` on nulls).

## Call
Skip those two arms on win32 only, through test-support/skip-on-win32.js's `skipOnWin32` (kosmos#8378, as
tools.pinned-keys-read.test.js does for another line of the same build script). CI runs this file on the Mac
(tools/node-macos-only.txt lists it), and the two arms keep running there. Rejected: spawning `bash` from PATH on
Windows (Git Bash): the build and its signing only run on a Mac, so passing there would prove nothing about the product.

## Where it runs after this
`skipOnWin32(` is a Windows branch to tools/windows-tests.js (HOST_BRANCH), so the per-PR Windows job now selects this
file (checked with selectTree: selected after the change, not before), and the nightly windows-rest run, which takes
only the files that job does not select, no longer runs it. In the Windows job the file is 2 pass and 9 skip, so it
needs no ALL_SKIP_OK entry.

## Proof
- Mac: node --test tools.sign-node-11865.test.js, 11 pass, 0 skip, rc 0.
- As win32 (a preload sets process.platform, TEMP set for os.tmpdir): 2 pass, 9 skip (the two arms show the new reason), rc 0.
- The real proof is this PR's own Windows job: the file should show 2 pass and 9 skip there. A green nightly
  windows-rest run proves nothing about this file, because the file is no longer in that run.
- Limit: the stand-in cannot show the original red, since /bin/bash exists on this computer.
