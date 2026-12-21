#!/bin/bash
# Archive, export and (with --upload) upload the iOS app to App Store Connect (kosmos #4089, #718).
#
# Signs as the team, with the bundle id, in ios/Signing.xcconfig (Kosmos Agent Manager, Inc. and
# io.kosmos.app, #6262). It stops before archiving if the bundle id is malformed, or if the
# Team ID is empty or not 10 uppercase letters or digits.
#
#   ios/tools/archive.sh --build <N>            archive + export an .ipa, then check it
#   ios/tools/archive.sh --build <N> --upload   the same, then upload that build to App Store Connect
#   ios/tools/archive.sh --build <N> --from-archive <kosmos-ios-N.tar> [--upload]
#                                               compile nothing: sign and check (and upload) the unsigned archive that
#                                               .github/workflows/ios-archive.yml made on a hosted Mac (kosmos#11262)
#   ios/tools/archive.sh --check-config         only the signing-settings checks below, then stop
#
# It refuses io.kosmos.app under any team but Kosmos Agent Manager, Inc.'s (#6262, #4089).
# It refuses an archive built against an iOS SDK older than 27.1 (kosmos#11677): it will not compile here with such an
# Xcode, and it checks the archive's own SDK when a taken one is unpacked and again before the export.
#
# Run for real, it signs with -allowProvisioningUpdates: with an API key, that CREATES a distribution
# certificate and provisioning profile in the team's account if none fits. With KOSMOS_IOS_PROFILE (below) the profile
# and certificate are named, so none is needed or expected to be made (the flag stays, as in the first upload).
# --check-config never creates either.
#
# KOSMOS_IOS_PROFILE=<profile name> with KOSMOS_IOS_NOTICE_PROFILE=<profile name> (the notification extension's,
# kosmos#6487, for <bundle id>.notice) and KOSMOS_IOS_WIDGET_PROFILE=<profile name> (the Home Screen widget's, kosmos#11095,
# for <bundle id>.widget) signs by hand instead (#6262): the archive and the export both use an
# Apple Distribution certificate and those App Store profiles, made beforehand (by the API or in the portal). This Mac
# then needs the certificate with its private key in the login keychain (usable by codesign), and the profile installed
# where Xcode finds it. Automatic signing archives with a development profile first, which needs a registered device; a
# new team has none, and Xcode then stops with "Your team has no devices from which to generate a provisioning profile".
# The name is checked by --check-config too: no apostrophe, double quote or backslash and no leading space (PlistBuddy
# drops or strips those), no dollar sign (xcodebuild expands it in the archive, the export does not), not empty (unset the variable to sign automatically), and no control character, refused as
# well to be safe.
#
# --build is required: App Store Connect refuses a build number it has seen before, so the number is
# chosen on purpose for every upload rather than read from the project. With --upload, App Store Connect is asked first
# whether it would take this version and build number (asc-open.js), so a refusal comes before the archive, not after it.
#
# The Team ID comes from ios/Signing.xcconfig and nowhere else. Signing is automatic by default, so the Mac
# running this needs Xcode signed in to an Apple ID on that team (Xcode, Settings, Accounts), or an
# App Store Connect API key given as ASC_KEY_PATH, ASC_KEY_ID and ASC_ISSUER_ID. --upload needs the key.
# ASC_KEY_PATH may be the key as the secrets map keeps it (secrets-map.sh path kosmos-ios), whatever its file name:
# the upload tool finds a key only by the name AuthKey_<id>.p8, so this run links that name to it in a private
# temporary folder and removes the folder when it ends (kosmos#9693). The key itself is never copied.
#
# Nothing is uploaded unless the exported .ipa passes check-ipa-entitlements.sh (aps-environment
# production, this team, this bundle id), and the upload sends that same .ipa file. That makes the
# signing right for push; it does not make push work: that also needs the team's APNs key on the
# coordinator (docs/phone-push-go-live.md).
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
ios=$(cd "$here/.." && pwd)

build=""
from=""
upload=0
check_only=0
# The signing settings this run reads: the project's own file. ios/tools/test-archive-config.sh points the
# checks at a scratch copy with KOSMOS_IOS_XCCONFIG, which is refused below unless --check-config is given.
# The archive passes the checked team and bundle id to xcodebuild on its command line, which wins over a
# team set in Xcode's Signing pane (project.pbxproj) or XCODE_XCCONFIG_FILE, so what is checked is what is signed.
# The bundle id goes as KOSMOS_BUNDLE_ID, which each target builds its own from (kosmos#6487: the app is <id>, its
# notification extension <id>.notice, kosmos#11095: its widget <id>.widget); PRODUCT_BUNDLE_IDENTIFIER would give the
# extensions the app's id.
xcconfig="${KOSMOS_IOS_XCCONFIG:-$ios/Signing.xcconfig}"
while [ $# -gt 0 ]; do
  case "$1" in
    --build) [ $# -ge 2 ] || { echo "archive.sh: --build needs a number" >&2; exit 2; }; build="$2"; shift 2 ;;
    --from-archive) [ $# -ge 2 ] && [ -n "$2" ] || { echo "archive.sh: --from-archive needs the .tar the workflow made" >&2; exit 2; }; from="$2"; shift 2 ;;
    --upload) upload=1; shift ;;
    --check-config) check_only=1; shift ;;   # run the signing-settings checks below, then stop
    -h|--help) sed -n '2,/^[^#]/p' "$0" | sed '$d'; exit 0 ;;   # the whole header, however long
    *) echo "archive.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done
if [ "$check_only" -eq 0 ] && [ -n "${KOSMOS_IOS_XCCONFIG:-}" ]; then
  echo "archive.sh: KOSMOS_IOS_XCCONFIG is for --check-config only; unset it to archive (xcodebuild reads ios/Signing.xcconfig)." >&2; exit 2
fi
if [ "$check_only" -eq 0 ]; then
  case "$build" in
    ''|*[!0-9]*) echo "archive.sh: --build <N> is required, a whole number higher than any build already uploaded" >&2; exit 2 ;;
  esac
fi

# Each setting must be set exactly once, in plain form: a second line (xcconfig takes the last) or a
# conditional one (KEY[sdk=...]) would make the value read here differ from the one Xcode builds with.
for key in DEVELOPMENT_TEAM KOSMOS_BUNDLE_ID; do
  any=$(sed 's|//.*||' "$xcconfig" | grep -cE "^[[:space:]]*${key}([^A-Za-z0-9_]|\$)" || true)   # grep -c exits 1 on 0
  plain=$(sed 's|//.*||' "$xcconfig" | grep -cE "^[[:space:]]*${key}[[:space:]]*=" || true)
  if [ "$any" -ne 1 ] || [ "$plain" -ne 1 ]; then
    echo "archive.sh: $key must be set exactly once, as '$key = <value>', in $xcconfig (found $any)." >&2; exit 1
  fi
done
# The value Xcode reads: the DEVELOPMENT_TEAM line, less any trailing // comment and spaces.
team=$(sed -n 's|//.*||; s/^[[:space:]]*DEVELOPMENT_TEAM[[:space:]]*=[[:space:]]*//p' "$xcconfig" | tr -d '[:space:]')
# The bundle id the project builds with (KOSMOS_BUNDLE_ID in the same file), checked on the export.
bundle=$(sed -n 's|//.*||; s/^[[:space:]]*KOSMOS_BUNDLE_ID[[:space:]]*=[[:space:]]*//p' "$xcconfig" | tr -d '[:space:]')
if ! printf '%s' "$bundle" | LC_ALL=C grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'; then
  echo "archive.sh: KOSMOS_BUNDLE_ID in $xcconfig is '${bundle}', not a bundle id." >&2; exit 1
fi
if [ -z "$team" ]; then
  echo "archive.sh: DEVELOPMENT_TEAM is empty in $xcconfig. Set it to the Team ID that signs the app (see the comment in that file)." >&2
  exit 1
fi
if ! printf '%s' "$team" | LC_ALL=C grep -Eq '^[A-Z0-9]{10}$'; then
  echo "archive.sh: DEVELOPMENT_TEAM in $xcconfig is '$team', not a Team ID (10 uppercase letters or digits)." >&2
  exit 1
fi
# io.kosmos.app is built under Kosmos Agent Manager, Inc.'s team and no other (#6262, #4089). Why, and why the
# team id is written in two pieces: .claude/plans/iosfirst-6262.md.
kosmos_team="6563JLN""5HF"
bundle_lc=$(printf '%s' "$bundle" | tr '[:upper:]' '[:lower:]')   # Apple compares bundle ids without case
if [ "$bundle_lc" = "io.kosmos.app" ] && [ "$team" != "$kosmos_team" ]; then
  echo "archive.sh: io.kosmos.app is built only under Kosmos Agent Manager, Inc.'s team ($kosmos_team), not $team: the bundle id is registered there." >&2
  exit 1
fi
# #6262: the hand-signing profile name, checked before the dry run's exit so --check-config sees it. PlistBuddy
# drops a name with an apostrophe and strips quotes and backslashes, so the export would name another profile.
# A deny-list of what PlistBuddy mangles (plus control characters, to be safe), on the whole string: a grep is
# per line, so a newline slipped by.
# kosmos#6487: the notification extension (KosmosNotice, <bundle id>.notice) is signed with its own profile, named in
# KOSMOS_IOS_NOTICE_PROFILE, and (kosmos#11095) the Home Screen widget (KosmosWidget, <bundle id>.widget) with its own, in
# KOSMOS_IOS_WIDGET_PROFILE, each checked the same way; signing by hand needs all three.
profile_name_ok() {   # $1: the variable's name
  local value="${!1}" bad=0
  case "$value" in ''|' '*|*\'*|*\"*|*\\*|*\$*) bad=1 ;; esac   # $: xcodebuild expands it, the export does not
  [ "$(printf '%s' "$value" | LC_ALL=C tr -d '[:cntrl:]')" = "$value" ] || bad=1
  if [ "$bad" -eq 1 ]; then
    echo "archive.sh: $1 is '${value}': a profile name here has no apostrophe, double quote, backslash, dollar sign or control character, and does not start with a space. Rename the profile or unset it." >&2
    exit 1
  fi
}
if [ -n "${KOSMOS_IOS_PROFILE+x}" ]; then
  profile_name_ok KOSMOS_IOS_PROFILE
  if [ -z "${KOSMOS_IOS_NOTICE_PROFILE+x}" ]; then
    echo "archive.sh: KOSMOS_IOS_PROFILE signs the app by hand, so the notification extension ($bundle.notice) needs its own App Store profile too: set KOSMOS_IOS_NOTICE_PROFILE to its name." >&2
    exit 1
  fi
  profile_name_ok KOSMOS_IOS_NOTICE_PROFILE
  if [ -z "${KOSMOS_IOS_WIDGET_PROFILE+x}" ]; then
    echo "archive.sh: KOSMOS_IOS_PROFILE signs the app by hand, so the Home Screen widget ($bundle.widget) needs its own App Store profile too: set KOSMOS_IOS_WIDGET_PROFILE to its name." >&2
    exit 1
  fi
  profile_name_ok KOSMOS_IOS_WIDGET_PROFILE
elif [ -n "${KOSMOS_IOS_NOTICE_PROFILE+x}" ] || [ -n "${KOSMOS_IOS_WIDGET_PROFILE+x}" ]; then
  echo "archive.sh: KOSMOS_IOS_NOTICE_PROFILE or KOSMOS_IOS_WIDGET_PROFILE is set without KOSMOS_IOS_PROFILE: set all three to sign by hand, or none to sign automatically." >&2
  exit 1
fi
if [ "$check_only" -eq 1 ]; then
  echo "archive.sh: signing settings ok: $bundle under team $team"
  exit 0
fi

if [ -n "$from" ] && [ -z "${KOSMOS_IOS_PROFILE+x}" ]; then
  echo "archive.sh: --from-archive signs by hand: KOSMOS_IOS_PROFILE, KOSMOS_IOS_NOTICE_PROFILE and KOSMOS_IOS_WIDGET_PROFILE must name the three App Store profiles." >&2
  exit 2
fi
if [ -n "$from" ]; then
  [ -f "$from" ] || { echo "archive.sh: no archive at $from" >&2; exit 2; }
  # This run clears ios/build/archive-<N> before it reads the tar.
  case "$(CDPATH= cd -P "$(dirname "$from")" && pwd -P)/" in
    "$(CDPATH= cd -P "$ios" && pwd -P)/build/archive-$build/"*) echo "archive.sh: $from is inside ios/build/archive-$build, which this run clears: move it out first" >&2; exit 2 ;;
  esac
fi

auth=(-allowProvisioningUpdates)
if [ "$upload" -eq 1 ] && [ -z "${ASC_KEY_PATH:-}" ]; then
  echo "archive.sh: --upload needs an App Store Connect API key (ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID). Without one, run without --upload and send the checked .ipa with Apple's Transporter app." >&2
  exit 2
fi
if [ -n "${ASC_KEY_PATH:-}" ]; then
  : "${ASC_KEY_ID:?ASC_KEY_PATH is set, so ASC_KEY_ID must be too}"
  : "${ASC_ISSUER_ID:?ASC_KEY_PATH is set, so ASC_ISSUER_ID must be too}"
  [ -f "$ASC_KEY_PATH" ] || { echo "archive.sh: no key file at ASC_KEY_PATH=$ASC_KEY_PATH" >&2; exit 2; }
  # The id becomes part of a file name below: an App Store Connect key id is letters and digits only.
  case "$ASC_KEY_ID" in ''|*[!A-Za-z0-9]*) echo "archive.sh: ASC_KEY_ID must be letters and digits only (an App Store Connect key id)" >&2; exit 2 ;; esac
  # altool finds the key by name (AuthKey_<id>.p8) in API_PRIVATE_KEYS_DIR. A key under another name (the secrets
  # map's) gets a link with that name in a fresh private folder (mktemp -d makes it mode 700), removed on exit.
  if [ "$(basename -- "$ASC_KEY_PATH")" != "AuthKey_$ASC_KEY_ID.p8" ]; then
    # The link's target must be absolute (the link lives elsewhere). CDPATH cleared: with it set, cd may pick another
    # folder and print it into the target.
    keyabs="$(CDPATH='' cd -P -- "$(dirname -- "$ASC_KEY_PATH")" >/dev/null && pwd -P)/$(basename -- "$ASC_KEY_PATH")"
    trap 'rm -rf "${keydir:-}"' EXIT   # this script's only EXIT trap: extend it, never replace it. Set before mktemp.
    keydir=$(mktemp -d "${TMPDIR:-/tmp}/kosmos-asckey.XXXXXX")
    ln -s "$keyabs" "$keydir/AuthKey_$ASC_KEY_ID.p8"
    ASC_KEY_PATH="$keydir/AuthKey_$ASC_KEY_ID.p8"
    # Checked now, through the link, so a link to nothing fails here and not at the upload after a whole archive.
    # Premise: altool and xcodebuild follow a symlinked key (build 79 uploaded through a hand-made link of this shape).
    [ -f "$ASC_KEY_PATH" ] || { echo "archive.sh: could not link the key as AuthKey_$ASC_KEY_ID.p8 (from $keyabs)" >&2; exit 2; }
  fi
  auth+=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi

out="$ios/build/archive-$build"
rm -rf "$out"
mkdir -p "$out"
archive="$out/Kosmos.xcarchive"

# The export options are committed without a team; this copy gets the one from Signing.xcconfig. export-options.sh
# also sets hand signing when KOSMOS_IOS_PROFILE is given, and prints the archive's matching build settings (#6262).
options="$out/ExportOptions.plist"
"$here/export-options.sh" "$team" "$bundle" "$options" "${KOSMOS_IOS_PROFILE:-}" "${KOSMOS_IOS_NOTICE_PROFILE:-}" "${KOSMOS_IOS_WIDGET_PROFILE:-}" > "$out/build-settings"
manual=()
while IFS= read -r line; do manual+=("$line"); done < "$out/build-settings"
[ -z "${KOSMOS_IOS_PROFILE:-}" ] || echo "== signing by hand: Apple Distribution, profiles '$KOSMOS_IOS_PROFILE', '$KOSMOS_IOS_NOTICE_PROFILE' (extension) and '$KOSMOS_IOS_WIDGET_PROFILE' (widget)"

# kosmos#11677: the archive to be signed must be built against the iOS 27.1 SDK or later, or the iPhone Duo keeps the app
# in a narrower window. Run on a taken archive as soon as it is unpacked, and on every archive just before the export.
archive_sdk_or_stop() {
  local sdk
  sdk=$(plutil -extract DTSDKName raw "$archive/Products/Applications/Kosmos.app/Info.plist" 2>/dev/null) || sdk=""
  "$here/archive-sdk-ok.sh" "$sdk" || { echo "archive.sh: refused, the archive was built against '${sdk:-an SDK it does not name}'; build it with the ios-archive workflow (Xcode 27.2), or with Xcode 27.1 or later here" >&2; exit 1; }
}

# The version App Store Connect will see: the archive's own when it is already built, else the project's one value.
if [ -n "$from" ]; then
  echo "== take $from"
  version=$("$here/adopt-archive.sh" "$from" "$out" "$team" "$bundle" "$build")
  archive_sdk_or_stop
else
  version=$(sed -n 's/^[[:space:]]*MARKETING_VERSION = \(.*\);$/\1/p' "$ios/Kosmos.xcodeproj/project.pbxproj" | sort -u)
fi
# kosmos#11677: compiling here with an Xcode whose iOS SDK is older than 27.1 is refused before the compile and before
# App Store Connect is asked; the archive itself is checked again before the export (below), on both routes.
if [ -z "$from" ]; then
  here_v=$(xcrun --sdk iphoneos --show-sdk-version 2>/dev/null || true)
  here_sdk="iphoneos$here_v"
  shown="'$here_sdk'"; [ -n "$here_v" ] || shown="an iOS SDK it does not name"
  "$here/archive-sdk-ok.sh" "$here_sdk" || { echo "archive.sh: refused before compiling, this computer's Xcode builds against $shown; build it with the ios-archive workflow (Xcode 27.2) and pass --from-archive, or select Xcode 27.1 or later here" >&2; exit 1; }
fi
if [ "$upload" -eq 1 ]; then
  echo "== ask App Store Connect about $version ($build)"
  node "$here/asc-open.js" "$ASC_KEY_PATH" "$ASC_KEY_ID" "$ASC_ISSUER_ID" "$bundle" "$version" "$build"
fi

if [ -z "$from" ]; then
  echo "== archive: team $team, build $build"
  xcodebuild -project "$ios/Kosmos.xcodeproj" -scheme Kosmos -configuration Release \
    -destination 'generic/platform=iOS' -archivePath "$archive" \
    DEVELOPMENT_TEAM="$team" KOSMOS_BUNDLE_ID="$bundle" \
    CURRENT_PROJECT_VERSION="$build" ${manual[@]+"${manual[@]}"} "${auth[@]}" archive
fi

archive_sdk_or_stop   # whichever route made it (kosmos#11677)

echo "== export"
xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$options" \
  -exportPath "$out/export" "${auth[@]}"

ipa=$(find "$out/export" -maxdepth 1 -name '*.ipa' 2>/dev/null | head -1 || true)   # a missing export dir is "no .ipa" too
[ -n "$ipa" ] || { echo "archive.sh: the export wrote no .ipa into $out/export" >&2; exit 1; }

echo "== check $ipa"
"$here/check-ipa-entitlements.sh" "$ipa" "$team" "$bundle"

if [ "$upload" -eq 0 ]; then
  echo "Exported and checked: $ipa"
  echo "Not uploaded. Run again with --upload to send build $build to App Store Connect."
  exit 0
fi

echo "== upload build $build"
API_PRIVATE_KEYS_DIR=$(dirname "$ASC_KEY_PATH") xcrun altool --upload-app --type ios --file "$ipa" \
  --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID"
echo "Uploaded build $build. It shows in App Store Connect, TestFlight, once Apple has processed it."
