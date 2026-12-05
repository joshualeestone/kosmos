# winsign-3725: sign a staged Windows manifest with one command (kosmos#3725)

## Why
The Windows PC builds, stages and promotes a release but does not hold the manifest key, on purpose: the machine
that builds must not be able to sign what it built. The signature is made on the release Mac. Until now it was made
by one agent from memory, with commands kept in a working folder (26 releases). If that agent is asleep or restarted,
a Windows release waits.

## What
`node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]`

The command's header comment is the specification (six numbered checks); this plan does not repeat it. In one line:
it signs only a package that is exactly what the app commit's own build script makes, from a clean commit on the
remote's main that carries the version, under a manifest a Windows install would accept.

## Threat it is written against
The build machine, or whoever can change the staged files or push a branch, is hostile and wants a signature on a
package that is not the reviewed app on main. The operator on the Mac is honest and not careful.

## Decided
- The key stays on the Mac (reasoning on the card, 12-04). This takes a particular agent out of the step, not the Mac.
- The expected package is DERIVED from the commit: the command reads tools/build-kosmos-windows.sh at the app commit
  and follows its copy lines. A copy line of a shape it does not know is a refusal. Rejected: a list of file names
  in the command (the first version had one, and its second version a floor of 300 files); both let a file be left
  out or a repository script be swapped, and both go stale when the build changes.
- Eight files come only from the build machine and cannot be checked from the Mac (UNVERIFIED). The header says in
  plain words that a hostile build machine can still put its code there. Rejected: wording that calls the package
  "verified".
- main is asked for as refs/remotes/origin/main and fetched into that name first. The short name can be a tag.
- The command signs a private copy of the bytes it inspected, never the file in the output folder.
- One manifest per version: a signing log is consulted and written. The same manifest may be signed again (the
  signature is the same bytes); another manifest for a signed version is refused.
- The signer is the checkout's own tools/lib/manifest-sign.js, unchanged.

## Not covered
- The eight build-machine files, beyond their sha256 in the manifest. Nothing is run on Windows.
- The signing log is one file on this Mac. A log that is deleted allows a second manifest for a version; a log that
  cannot be read is a refusal.
- A request for a signature on an OLD version whose commit is on main is refused only if the log holds that version.
  At rollout the log is seeded from the 26 by-hand records.
- The command runs two of the commit's own programs (its notes command, and it loads its manifest-verify.js for the
  pinned keys). The commit is on main by then, so this is reviewed code, but it is code from the commit, not from
  this checkout.

## Proof
- Run on the real 0.8.46 staged files, this version printed the same signature the by-hand run made at 12:08 on
  12-04 (sha256 71c639acdfd5..., `cmp` equal): 507 files, none extra, none missing; 497 the commit's own; the notes
  and the inner manifest match; 8 build-machine files.
- tools.win-manifest-sign-3725.test.js: 96 tests. 65 refusals of `inspect`, each one change to a package that
  passes, with three controls; the command in a scratch repository with its own remote (a pushed branch commit, a
  tag and a branch named origin/main, a commit that reached main after the last fetch, an unreachable remote); the
  signing steps against a stand-in signer (order, no signature and no log line on each failure, the private copy);
  the real signer with a key the app does not pin. The package in the tests is written by hand, not computed by the
  command's own reading of the build script. One test follows this checkout's real build script.
- 40 mutants of the command, each turns the file red.
- Two blind reviews so far (3 blockers, then 2); every blocker reproduced by the reviewer and fixed.

## Weakest premise
That the build script keeps the few copy shapes the command can follow. It fails closed: the day the script gains
another shape, Windows releases cannot be signed with this command until it learns the shape. The test that follows
the real script makes that a red test on the pull request that changes the script, not a surprise at a release.

## Done when
Merged, the log seeded, and one Windows release signed with it by an agent other than Baron.
