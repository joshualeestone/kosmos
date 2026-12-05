# winsign-3725: sign a staged Windows manifest with one command (kosmos#3725)

## Why
The Windows PC builds, stages and promotes a release but does not hold the manifest key, on purpose: the machine
that builds must not be able to sign what it built. The signature is made on the release Mac. Until now it was made
by one agent from memory, with commands kept in a working folder (26 releases). If that agent is asleep or restarted,
a Windows release waits.

## What
`node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>] [--replaces <sha256>]`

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
- Two files are not checked from the Mac (UNVERIFIED): the connector, which is built from the relay repository, and
  the read-me. The header says in plain words that a hostile build machine can still put its code in the connector.
  The launcher and the command-line program are in the commit and are compared. node.exe, the WebView2 loader and
  their licences are compared with the two downloads the commit's build script pins, made again on the Mac (round
  4 measured that a swapped node.exe was signed; the Mac can fetch the same archive). Rejected: wording that calls
  the package "verified"; leaving node.exe to the build machine's word.
- "On main" is not "reviewed": main is rebase-merged, so a pull request's middle commits are on it. The app commit
  must be the one the Mac release of the same version names, in a manifest whose signature verifies under this
  checkout's pinned keys. The Mac cut is made on the release Mac. Nothing from the commit is run before that holds.
  Rejected: the cut's git tag (nothing protects a tag); "main's tip at the fetch" (main moves on during a cut).
- One key signs every family, so a field a Mac install reads (setup_sha256) must never be in a Windows manifest
  this command signs: any field outside a fixed list is a refusal.
- main is asked for as refs/remotes/origin/main and fetched into that name first. The short name can be a tag.
- The command signs a private copy of the bytes it inspected, never the file in the output folder.
- One manifest per version: a signing log is consulted and written under a lock, the line before the signature. The
  same manifest may be signed again. A rebuild (the runbook allows one) is signed only with `--replaces <sha256 of
  the manifest last signed>`, and the log line says so.
- What the build machine says about itself (Authenticode states, the connector's commit, build time and host) is
  carried, not checked; the fields are held to a fixed shape and the record says "the build machine says".
- The signer is the checkout's own tools/lib/manifest-sign.js, unchanged.

## Not covered
- The connector, beyond its sha256 in the manifest. Nothing is run on Windows.
- The signing log is one file on this Mac. A log that is deleted allows a second manifest for a version; a log that
  cannot be read is a refusal. At rollout the log is seeded from the by-hand records.
- The command runs two of the commit's own programs (its notes command, and it loads its manifest-verify.js for the
  pinned keys), only after the commit is shown to be the one the Mac release was cut from.
- A Windows release cannot be signed before the Mac release of that version is published with its signature, nor
  without the network (nodejs.org, nuget.org).
- The lock on the signing log is a folder; a run that is killed leaves it, and the next run refuses and names it.
- A Windows-only version, with no Mac release of that number, cannot be signed: the Mac release is the only record
  of which commit a version was cut from. The runbook used to describe such builds (a version commit of the
  Windows PC's own); the last 12 Windows releases all name the Mac's commit. If one is ever needed it is signed by
  hand, with a second agent reading the commit, and this limit is revisited.
- A Mac cut whose version commit never reached main (release.sh goes on when that push fails, as a pinned cut behind
  a moved main does): its manifest names a commit that is not on main, and the usual repair gives the commit a new
  sha, so that version's Windows build can never be signed by the command. All 27 Mac releases from 0.8.20 to
  0.8.46 were on main. If it happens, cut the next version.
- For 0.8.23 the Mac was frozen 80 commits after the version commit and Windows was built from the version commit:
  two different apps under one number. The command refuses that, on purpose; the runbook now says to read the
  commit from the Mac's manifest. It was 1 of 19 paired releases since 0.8.20.
- The signing log is per Mac. The key is on one Mac today.
- The checks on the two pinned downloads are tested with a stand-in downloader; curl itself, and the key lookup
  through secrets-map.sh, are exercised only by a real run (0.8.46 for the downloads).

## Proof
- Run on the real 0.8.46 staged files, checked against the real Mac manifest of 0.8.46 and the real node and
  WebView2 downloads, this version printed the same signature the by-hand run made at 12:08 on 12-04 (sha256
  71c639acdfd5..., `cmp` equal): 507 files, none extra, none missing; 499 the commit's own; 4 from the pinned
  downloads; the notes its own; 2 checked against the manifest only.
- tools.win-manifest-sign-3725.test.js: 134 tests. 91 refusals of `inspect`, each one change to a package that
  passes, with three controls; the command in a scratch repository with its own remote (a pushed branch commit, a
  middle commit of a pull request on main, a tag and a branch named origin/main, a commit that reached main after
  the last fetch, an unreachable remote); nine ways the Mac release's manifest can be wrong; the signing steps
  against a stand-in signer; the log, its lock and the rebuild path; the real signer with a key the app does not
  pin. The package in the tests is written by hand. One test follows this checkout's real build script.
- 98 mutants of the command; each leaves the file loading and turns one or more tests red. (My first runner
  emptied the file on every mutant, which read as 40 of 40 caught; the runner now counts passes as well.)
- Six blind reviews (3 blockers, 2, 2, 0, 0, 0); the last ran the command on the real 0.8.46 files itself; every blocker reproduced by the reviewer and fixed.

## Weakest premise
That the build script keeps the few shapes the command can follow. A `cp` line of another shape is a red test on
the pull request that changes the script (one test follows the real script). A file staged by another means (a
redirect, `install`, a guarded copy) is NOT seen by that test: it is refused at signing time as a file the build
does not make, with nothing red beforehand. Both fail closed; the second is a release-day surprise, and whoever
changes how the Windows build stages files must run this command's test against a real package.

## Done when
Merged, the log seeded, and one Windows release signed with it by an agent other than Baron.
