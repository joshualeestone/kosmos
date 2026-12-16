# ioshosted-11262: compile an iPhone build on a hosted Mac, sign and upload it here (kosmos#11262)

Build 90 (#11260) was made this way with one-off scripts, because nothing may compile with Xcode on the fleet Mac while
the person uses Kosmos. This makes that route the repo's own.

## What changes
- `.github/workflows/ios-archive.yml`: started by hand with a commit on main and a build number; makes the unsigned
  device archive on the `xcode-27` runner and uploads a tar with its sha256.
- `ios/tools/adopt-archive.sh`: checks that tar (hash, bundle ids, build, one version) and signs it ad hoc with the
  repo's entitlements, so the export has them to carry over.
- `ios/tools/archive.sh --from-archive <tar>`: adopts instead of compiling; the export, the entitlement check and the
  upload are the same lines as before. Hand signing only.
- `ios/tools/asc-open.js`: `--upload` asks App Store Connect first whether it takes this version and build number.
- `ios/README.md`: the order of the steps.

## Decisions
- No key or certificate in GitHub. Rejected: signing in CI, which would put the App Store key in repository secrets.
- The version comes from the project, not from an input, so a build cannot disagree with main. Build 90 overrode it by
  hand only because main still said 1.0.
- An App Store state the script does not know counts as approved: a wrong refusal costs a look, a wrong go costs a
  whole archive.
- `--upload` stops when App Store Connect cannot be asked (exit 2): the upload needs it a few minutes later anyway.

## Weakest premise
The workflow cannot be started by hand until it is on main. A throwaway branch ran it on a push instead, with the commit and
number written in: that made build 91. The trigger and its inputs are the part not yet run.

## Measured 2026-12-16
- Adopting build 90's real archive: entitlements right, signature verifies, a second run and a wrong build refused.
- App Store Connect, read only: 1.0 (91) refused, 1.1 (90) refused, 1.1 (91) open, an unknown app "could not ask".
- Build 90 itself, read from the uploaded file after review round 2: `KosmosSharedKeychainGroup` had no team prefix in the
  app or the extension, because an unsigned compile leaves `$(AppIdentifierPrefix)` empty. The entitlements were right, so
  every check passed. The sign-only step now sets it, and `check-ipa-entitlements.sh` fails build 90 for that reason.
- Build 91 went to TestFlight through these scripts: the archive from the hosted run, then `archive.sh --build 91 --from-archive
  <tar>` without and with `--upload`. Its settings differ from build 90's only in the build number and the shared group.
- Checkout with the whole history took 3 min 21 s, shallow 21 s, so "is it on main" is asked of GitHub's compare API instead.
