#!/bin/bash
# Unpacks an UNSIGNED archive compiled elsewhere and readies it for archive.sh's export (kosmos#11262).
# .github/workflows/ios-archive.yml makes the archive on a hosted Mac, with no key or certificate there.
#
#   ios/tools/adopt-archive.sh <kosmos-ios-N.tar> <folder> <team> <bundle-id> <build>
#
# Checks the tar against the .sha256 file beside it, unpacks <folder>/Kosmos.xcarchive, and checks that the app and its
# notification extension carry the bundle ids and the build number asked for, and one version. Then it signs both ad hoc
# with the repo's entitlements: an export takes the entitlements from the archive's signature, and an unsigned archive
# has none. The export replaces the ad hoc signature with the real one.
# Prints the version, alone, on stdout.
set -euo pipefail
ios=$(cd "$(dirname "$0")/.." && pwd)
tar=$1; out=$2; team=$3; bundle=$4; build=$5
pb=/usr/libexec/PlistBuddy
die() { echo "adopt-archive.sh: $1" >&2; exit 1; }

[ -f "$tar" ] || die "no archive at $tar"
[ -f "$tar.sha256" ] || die "no $tar.sha256 beside it: download both files the workflow made"
want=$(awk 'NR==1 {print $1}' "$tar.sha256")
printf '%s' "$want" | LC_ALL=C grep -Eq '^[0-9a-f]{64}$' || die "$tar.sha256 holds no sha256"
got=$(shasum -a 256 "$tar" | awk '{print $1}')
[ "$got" = "$want" ] || die "$tar does not match its .sha256: download it again"

archive="$out/Kosmos.xcarchive"
[ ! -e "$archive" ] || die "$archive is already there"
tar -xf "$tar" -C "$out"
app="$archive/Products/Applications/Kosmos.app"
ext="$app/PlugIns/KosmosNotice.appex"
version=""
for pair in "$app|$bundle" "$ext|$bundle.notice"; do
  code="${pair%|*}"; id="${pair##*|}"; plist="$code/Info.plist"
  [ -f "$plist" ] || die "the archive has no $(basename "$code")"
  is=$("$pb" -c 'Print :CFBundleIdentifier' "$plist"); [ "$is" = "$id" ] || die "the archive's bundle id is $is, not $id"
  is=$("$pb" -c 'Print :CFBundleVersion' "$plist"); [ "$is" = "$build" ] || die "the archive is build $is, not $build"
  is=$("$pb" -c 'Print :CFBundleShortVersionString' "$plist")
  [ -z "$version" ] || [ "$is" = "$version" ] || die "the app is version $version and its extension $is"
  version=$is
done

sign() {   # <entitlements file> <bundle id> <code>
  local ents="$out/$2.entitlements"
  sed -e "s/\$(AppIdentifierPrefix)/$team./g" -e "s/\$(KOSMOS_BUNDLE_ID)/$bundle/g" "$1" > "$ents"
  if grep -qF '$(' "$ents"; then die "$(basename "$1") uses a build setting this script does not fill in"; fi
  "$pb" -c "Add :application-identifier string $team.$2" -c "Add :com.apple.developer.team-identifier string $team" "$ents"
  codesign --force --sign - --entitlements "$ents" --generate-entitlement-der "$3" 2>/dev/null || die "could not sign $(basename "$3") ad hoc"
}
# Inside out: signing the app seals the extension as it then is.
sign "$ios/KosmosNotice.entitlements" "$bundle.notice" "$ext"
sign "$ios/Kosmos.entitlements" "$bundle" "$app"

# An unsigned archive leaves these two empty.
for kv in "Team $team" "SigningIdentity Apple Distribution"; do
  "$pb" -c "Delete :ApplicationProperties:${kv%% *}" "$archive/Info.plist" 2>/dev/null || true
  "$pb" -c "Add :ApplicationProperties:${kv%% *} string ${kv#* }" "$archive/Info.plist"
done
echo "$version"
