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
The workflow cannot be started by hand until it is on main, so its first real run is after the merge. Its compile step is
build 90's; a throwaway branch with a push trigger is how the rest gets tried first.

## Measured 2026-12-16
- Adopting build 90's real archive: entitlements right, signature verifies, a second run and a wrong build refused.
- App Store Connect, read only: 1.0 (91) refused, 1.1 (90) refused, 1.1 (91) open, an unknown app "could not ask".
- Build 90 itself, read from the uploaded file after review round 2: `KosmosSharedKeychainGroup` had no team prefix in the
  app or the extension, because an unsigned compile leaves `$(AppIdentifierPrefix)` empty. The entitlements were right, so
  every check passed. The sign-only step now sets it, and `check-ipa-entitlements.sh` fails build 90 for that reason.
