# winsign-3725: sign a staged Windows manifest with one command (kosmos#3725)

## Why
The Windows PC builds, stages and promotes a release but does not hold the manifest key, on purpose: the machine
that builds must not be able to sign what it built. The signature is made on the release Mac. Until now it was made
by one agent from memory, with commands kept in a working folder (26 releases). If that agent is asleep or restarted,
a Windows release waits.

## What
`node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]`

The command's header comment is the specification (six numbered checks); this plan does not repeat it. In one line:
it signs only a package that is exactly what the app commit's own build script makes, from the clean commit the
version was cut from (the one the Mac release's signed manifest names), under a manifest a Windows install would
accept and that holds no field the command does not know.

## Threat it is written against
The build machine, or whoever can change the staged files or push a branch, is hostile and wants a signature on a
package that is not the reviewed app on main. The operator on the Mac is honest and not careful.

## Decided
- The key stays on the Mac (reasoning on the card, 12-04). This takes a particular agent out of the step, not the Mac.
- The expected package is DERIVED from the commit: the command reads tools/build-kosmos-windows.sh at the app commit
  and follows its copy lines. A copy line of a shape it does not know is a refusal. Rejected: a list of file names
  in the command (the first version had one, and its second version a floor of 300 files); both let a file be left
  out or a repository script be swapped, and both go stale when the build changes.
- Six files are not in the commit and are not checked from the Mac (UNVERIFIED): the connector, node.exe and its
  licence, the WebView2 loader and its licence, the read-me. The header says in plain words that a hostile build
  machine can still put its code in three of them. The launcher and the command-line program ARE in the commit and
  are compared. Rejected: wording that calls the package "verified".
- "On main" is not "reviewed": main is rebase-merged, so a pull request's middle commits are on it. The app commit
  must be the one the Mac release of the same version names, in a manifest whose signature verifies under this
  checkout's pinned keys. The Mac cut is made on the release Mac. Nothing from the commit is run before that holds.
  Rejected: the cut's git tag (nothing protects a tag); "main's tip at the fetch" (main moves on during a cut).
- One key signs every family, so a field a Mac install reads (setup_sha256) must never be in a Windows manifest
  this command signs: any field outside a fixed list is a refusal.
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
  pinned keys), only after the commit is shown to be the one the Mac release was cut from.
- A Windows release cannot be signed before the Mac release of that version is published with its signature.
- The lock on the signing log is a folder; a run that is killed leaves it, and the next run refuses and names it.

## Proof
- Run on the real 0.8.46 staged files, this version printed the same signature the by-hand run made at 12:08 on
  12-04 (sha256 71c639acdfd5..., `cmp` equal), checked against the real Mac manifest of 0.8.46: 507 files, none
  extra, none missing; 499 the commit's own; the notes and the inner manifest match; 6 build-machine files.
- tools.win-manifest-sign-3725.test.js: 114 tests. 77 refusals of `inspect`, each one change to a package that
  passes, with three controls; the command in a scratch repository with its own remote (a pushed branch commit, a
  tag and a branch named origin/main, a commit that reached main after the last fetch, an unreachable remote); the
  signing steps against a stand-in signer (order, no signature and no log line on each failure, the private copy);
  the real signer with a key the app does not pin. The package in the tests is written by hand, not computed by the
  command's own reading of the build script. One test follows this checkout's real build script.
- 61 mutants of the command; each leaves the file loading and turns one or more tests red. (My first runner
  emptied the file on every mutant, which read as 40 of 40 caught; the runner now counts passes as well.)
- Three blind reviews so far (3 blockers, 2, 2); every blocker reproduced by the reviewer and fixed.

## Weakest premise
That the build script keeps the few copy shapes the command can follow. It fails closed: the day the script gains
another shape, Windows releases cannot be signed with this command until it learns the shape. The test that follows
the real script makes that a red test on the pull request that changes the script, not a surprise at a release.

## Done when
Merged, the log seeded, and one Windows release signed with it by an agent other than Baron.
