#!/bin/bash
# Unpacks an UNSIGNED archive compiled elsewhere and readies it for archive.sh's export (kosmos#11262).
# .github/workflows/ios-archive.yml makes the archive on a hosted Mac, with no key or certificate there.
#
#   ios/tools/adopt-archive.sh <kosmos-ios-N.tar> <folder> <team> <bundle-id> <build>
#
# Checks the tar against the .sha256 file beside it, unpacks <folder>/Kosmos.xcarchive, and checks that the app, its
# notification extension and its Home Screen widget (kosmos#11095) carry the bundle ids and the build number asked
# for, and one version, and that the files this run signs with are the same here as at the commit the archive was
# built from. It puts the team back into the keychain groups each Info.plist names (KosmosSharedKeychainGroup in the
# app and the extension, KosmosWidgetKeychainGroup in the app and the widget, kosmos-relay#1131), which a compile without
# signing writes with no team prefix: the app and the extension then cannot share the kept session, and notices lose
# the agent's words (build 90); the widget cannot read the kept team and always says to open Kosmos. Then it signs all
# three ad hoc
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
printf '%s' "$want" | LC_ALL=C grep -Ec '^[0-9a-f]{64}$' >/dev/null || die "$tar.sha256 holds no sha256"
got=$(shasum -a 256 "$tar" | awk '{print $1}')
[ "$got" = "$want" ] || die "$tar does not match its .sha256: download it again"

archive="$out/Kosmos.xcarchive"
[ ! -e "$archive" ] || die "$archive is already there"
tar -xf "$tar" -C "$out"
commit=$(cat "$out/commit" 2>/dev/null || true)
printf '%s' "$commit" | LC_ALL=C grep -Ec '^[0-9a-f]{40}$' >/dev/null || die "the archive does not say which commit it was built from"
git -C "$ios" cat-file -e "$commit^{commit}" 2>/dev/null || die "the archive was built from $commit, which this checkout does not have: fetch first"
git -C "$ios" diff --quiet "$commit" -- Kosmos.entitlements KosmosNotice.entitlements KosmosWidget.entitlements Signing.xcconfig \
  || die "the entitlements or Signing.xcconfig here differ from $commit, which the archive was built from: use a checkout of that commit"
app="$archive/Products/Applications/Kosmos.app"
ext="$app/PlugIns/KosmosNotice.appex"
wid="$app/PlugIns/KosmosWidget.appex"
version=""
# Each: the code, its bundle id, and the keychain groups its Info.plist names (the plist key and the group's last part).
for pair in "$app|$bundle|KosmosSharedKeychainGroup=shared KosmosWidgetKeychainGroup=widget" \
  "$ext|$bundle.notice|KosmosSharedKeychainGroup=shared" "$wid|$bundle.widget|KosmosWidgetKeychainGroup=widget"; do
  code="${pair%%|*}"; rest="${pair#*|}"; id="${rest%%|*}"; groups="${rest#*|}"; plist="$code/Info.plist"
  [ -f "$plist" ] || die "the archive has no $(basename "$code")"
  is=$("$pb" -c 'Print :CFBundleIdentifier' "$plist"); [ "$is" = "$id" ] || die "the archive's bundle id is $is, not $id"
  is=$("$pb" -c 'Print :CFBundleVersion' "$plist"); [ "$is" = "$build" ] || die "the archive is build $is, not $build"
  is=$("$pb" -c 'Print :CFBundleShortVersionString' "$plist")
  [ -z "$version" ] || [ "$is" = "$version" ] || die "the app is version $version and its $(basename "$code") $is"
  version=$is
  for kg in $groups; do
    key="${kg%%=*}"; g="$bundle.${kg#*=}"
    is=$("$pb" -c "Print :$key" "$plist" 2>/dev/null) || die "$(basename "$code") names no $key"
    case "$is" in "$g"|"$team.$g") ;; *) die "$(basename "$code")'s $key is $is, not $g" ;; esac
    "$pb" -c "Set :$key $team.$g" "$plist"
  done
done

sign() {   # <entitlements file> <bundle id> <code>
  local ents="$out/$2.entitlements"
  sed -e "s/\$(AppIdentifierPrefix)/$team./g" -e "s/\$(KOSMOS_BUNDLE_ID)/$bundle/g" "$1" > "$ents"
  if grep -qF '$(' "$ents"; then die "$(basename "$1") uses a build setting this script does not fill in"; fi
  "$pb" -c "Add :application-identifier string $team.$2" -c "Add :com.apple.developer.team-identifier string $team" "$ents"
  local said
  said=$(codesign --force --sign - --entitlements "$ents" --generate-entitlement-der "$3" 2>&1) || die "could not sign $(basename "$3") ad hoc: $said"
}
# Inside out: signing the app seals the extension as it then is.
sign "$ios/KosmosNotice.entitlements" "$bundle.notice" "$ext"
sign "$ios/KosmosWidget.entitlements" "$bundle.widget" "$wid"
sign "$ios/Kosmos.entitlements" "$bundle" "$app"

# An unsigned archive leaves these two empty.
for kv in "Team $team" "SigningIdentity Apple Distribution"; do
  "$pb" -c "Delete :ApplicationProperties:${kv%% *}" "$archive/Info.plist" 2>/dev/null || true
  "$pb" -c "Add :ApplicationProperties:${kv%% *} string ${kv#* }" "$archive/Info.plist"
done
echo "$version"
