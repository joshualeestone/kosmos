# winsign-3725: sign a staged Windows manifest with one command (kosmos#3725)

## Why
The Windows PC builds, stages and promotes a release but does not hold the manifest key, on purpose: the machine
that builds must not be able to sign what it built. The signature is made on the release Mac. Until now it was made
by one agent from memory, with commands kept in a working folder (26 releases, baron-jobs/win-signing.log). If that
agent is asleep or restarted, a Windows release waits.

## What
`node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]`

It fetches the two staged files itself and signs only when all of this holds; any refusal exits 3 before the key is
read and leaves no signature:
1. the fetched manifest and zip have the two sha256 given; the manifest names that version and that zip;
2. the manifest says the app was built from a clean commit;
3. every listed file is in the zip with the listed sha256, and the zip holds no other file;
4. every app file that exists at the app commit is byte-identical to it, except app/web/index.html, which may differ
   in exactly one line that carries the version; a listed file with no file at the commit must be a named build
   product (the BUILT list);
5. the key loads and is pinned, the signature verifies, and the manifest plus one space does not verify.

The checks 1 to 4 are one function, `inspect`, with no network, key or writes, so the test drives it directly.

## Decided
- The key stays on the Mac (reasoning on the card, 12-04). This takes a particular agent out of the step, not the Mac.
- A new build product is a refusal until its name is added to BUILT. Rejected: listing unknown files and leaving the
  judgement to the reader, which is what the by-hand version did; a tool anyone runs cannot rest on one reader's eye.
- The runtime folder is a pattern (runtime/<one name>), not four names: the bundled runtime's files change with its
  version, and nothing at the commit can vouch for them either way.
- The signer is the checkout's own tools/lib/manifest-sign.js, unchanged.

## Not checked by the command (it prints this in its record line)
The build products themselves (14 in 0.8.46: the .exe files, the bundled runtime, the bin wrappers, the notes) are
checked against the manifest only. Nothing is run on Windows.

## Proof
- Run on the real 0.8.46 staged files it printed the same signature the by-hand run made at 12:08 on 12-04
  (sha256 71c639acdfd5..., `cmp` equal), with 507/507 files, 492 equal to the commit, 14 build products.
- Its first run on those files refused, on six build-product names the first BUILT list did not have.
- tools.win-manifest-sign-3725.test.js: 27 tests. 18 refusals, each one change to a package that passes, with the
  unchanged package as the control; the command's own arms (usage, refused before the key, an unpinned key signs
  nothing, an existing signature is never overwritten). Ten mutants of the command each turn the file red.
- `yarn test:pre-pr`: 514 tests, 513 pass, 0 fail, 1 skipped, rc 0.

## Weakest premise
That "equal to the app commit" is the right bar for app files. It holds for the 26 releases so far; a future build
step that rewrites a second app file (as it stamps index.html today) will be refused until the rule is widened.

## Done when
Merged, and one Windows release has been signed with it by an agent other than Baron.
