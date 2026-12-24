#!/bin/bash
# Shows archive.sh's signing-settings checks can refuse as well as pass (kosmos #4089), on scratch copies of
# ios/Signing.xcconfig: run with --check-config, so nothing is archived or uploaded.
set -u
unset KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE KOSMOS_IOS_WIDGET_PROFILE   # #6262: an inherited value would run every default case in hand-signing mode
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work" "$here/../build/archive-999999"' EXIT   # the wiring cases below build into archive-999999
stone="864QZ""69GF2"   # in pieces, as in archive.sh, so the cut-sign sweep does not count this file
kosmos="6563JLN""5HF"   # Kosmos Agent Manager, Inc. (#6262), in pieces for the same reason as $stone
fail=0
# expect NAME WANT(0|1) TEAM BUNDLE
expect() {
  printf 'DEVELOPMENT_TEAM = %s\nKOSMOS_BUNDLE_ID = %s\n' "$3" "$4" > "$work/$1.xcconfig"
  out=$(KOSMOS_IOS_XCCONFIG="$work/$1.xcconfig" "$here/archive.sh" --check-config 2>&1); rc=$?
  if { [ "$2" -eq 0 ] && [ "$rc" -eq 0 ]; } || { [ "$2" -ne 0 ] && [ "$rc" -ne 0 ]; }; then
    echo "PASS  $1 (rc=$rc)"
  else
    echo "FAIL  $1: wanted rc=$2, got rc=$rc: $out"; fail=1
  fi
}
expect real-under-kosmos        0 "$kosmos"    io.kosmos.app
expect real-under-kosmos-case   0 "$kosmos"    IO.Kosmos.App
expect real-under-other-team    1 ABCDE12345   io.kosmos.app
expect real-under-stone         1 "$stone"     io.kosmos.app
expect real-under-stone-case    1 "$stone"     IO.Kosmos.App
expect other-id-under-other     0 ABCDE12345   io.kosmos.app.preview
for t in "$stone" ABCDE12345; do
  printf 'DEVELOPMENT_TEAM = %s\nKOSMOS_BUNDLE_ID = io.kosmos.app\n' "$t" > "$work/pin.xcconfig"
  if KOSMOS_IOS_XCCONFIG="$work/pin.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'is built only under Kosmos Agent Manager'; then
    echo "PASS  io.kosmos.app under $t is refused by the pairing check itself"
  else echo "FAIL  io.kosmos.app under $t was not refused by the pairing check"; fail=1; fi
done
expect empty-team               1 ""           io.kosmos.app.preview
expect short-team               1 ABC          io.kosmos.app.preview
expect bad-bundle-dots          1 "$stone"     io..kosmos
expect bad-bundle-empty         1 "$stone"     ""
# A missing setting is refused WITH its sentence (a silent rc=1 told nobody why).
printf 'DEVELOPMENT_TEAM = ABCDE12345\n' > "$work/nobundle.xcconfig"
if KOSMOS_IOS_XCCONFIG="$work/nobundle.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'KOSMOS_BUNDLE_ID must be set exactly once.*found 0'; then echo "PASS  a missing KOSMOS_BUNDLE_ID is refused and named"; else echo "FAIL  a missing KOSMOS_BUNDLE_ID was not refused with its sentence"; fail=1; fi
# A second KOSMOS_BUNDLE_ID line (xcconfig takes the last) must not slip io.kosmos.app past the pairing check.
printf 'DEVELOPMENT_TEAM = %s\nKOSMOS_BUNDLE_ID = io.kosmos.app.preview\nKOSMOS_BUNDLE_ID = io.kosmos.app\n' "$stone" > "$work/dup.xcconfig"
if KOSMOS_IOS_XCCONFIG="$work/dup.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'must be set exactly once'; then echo "PASS  a second KOSMOS_BUNDLE_ID line is refused"; else echo "FAIL  a second KOSMOS_BUNDLE_ID line was not refused"; fail=1; fi
printf 'DEVELOPMENT_TEAM = %s\nKOSMOS_BUNDLE_ID = io.kosmos.app.preview\nKOSMOS_BUNDLE_ID[sdk=iphoneos*] = io.kosmos.app\n' "$stone" > "$work/cond.xcconfig"
if KOSMOS_IOS_XCCONFIG="$work/cond.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'must be set exactly once'; then echo "PASS  a conditional KOSMOS_BUNDLE_ID line is refused"; else echo "FAIL  a conditional KOSMOS_BUNDLE_ID line was not refused"; fail=1; fi
# The project file takes its bundle id from the xcconfig, in every configuration. An id typed into Xcode's
# General pane is written there and would win over Signing.xcconfig, out of sight of every check above.
pbx="$here/../Kosmos.xcodeproj/project.pbxproj"
# kosmos#6487: the notification extension's is the app's with .notice, in both of its configurations.
# kosmos#11095: the Home Screen widget's is the app's with .widget, in both of its configurations.
# kosmos#7559: the UI test bundle's is the app's with .uitests, in both of its configurations (never archived).
lit=$(grep -E 'PRODUCT_BUNDLE_IDENTIFIER = ' "$pbx" | grep -vF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID)";' | grep -vF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).notice";' | grep -vF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).widget";' | grep -vcF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).uitests";')
uref=$(grep -cF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).uitests";' "$pbx")
ref=$(grep -cF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID)";' "$pbx")
nref=$(grep -cF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).notice";' "$pbx")
wref=$(grep -cF 'PRODUCT_BUNDLE_IDENTIFIER = "$(KOSMOS_BUNDLE_ID).widget";' "$pbx")
if [ "$lit" -eq 0 ] && [ "$ref" -ge 2 ] && [ "$nref" -eq 2 ] && [ "$wref" -eq 2 ] && [ "$uref" -eq 2 ]; then echo "PASS  project.pbxproj takes its bundle ids from Signing.xcconfig ($ref app, $nref extension, $wref widget configurations)"; else echo "FAIL  project.pbxproj sets a bundle id of its own ($lit literal, $ref app, $nref extension, $wref widget and $uref UI test from the xcconfig)"; fail=1; fi
# kosmos#6487: App Store validation flags an extension whose version differs from its app's (kosmos#11095: the widget's too).
versions=$(grep -E '^[[:space:]]*MARKETING_VERSION = ' "$pbx" | sort -u | wc -l | tr -d ' ')
if [ "$versions" -eq 1 ] && [ "$(grep -cE '^[[:space:]]*MARKETING_VERSION = ' "$pbx")" -eq 6 ]; then echo "PASS  the app, the extension and the widget carry one version"
else echo "FAIL  the app, the extension and the widget do not carry one version and build ($versions distinct)"; fail=1; fi
# Each target signs by hand with its own profile setting, never one profile for two.
if [ "$(grep -cF 'PROVISIONING_PROFILE_SPECIFIER = "$(KOSMOS_APP_PROFILE)";' "$pbx")" -eq 2 ] && [ "$(grep -cF 'PROVISIONING_PROFILE_SPECIFIER = "$(KOSMOS_NOTICE_PROFILE)";' "$pbx")" -eq 2 ] \
  && [ "$(grep -cF 'PROVISIONING_PROFILE_SPECIFIER = "$(KOSMOS_WIDGET_PROFILE)";' "$pbx")" -eq 2 ] \
  && [ "$(grep -c 'PROVISIONING_PROFILE_SPECIFIER = ' "$pbx")" -eq 6 ]; then echo "PASS  the app, the extension and the widget each take their own profile setting"
else echo "FAIL  project.pbxproj's profile settings are not one per target"; fail=1; fi

# The real file passes as it stands (an inherited override must not redirect it).
unset KOSMOS_IOS_XCCONFIG
# #6262: a hand-signing profile name PlistBuddy would mangle is refused by --check-config; a plain one with spaces passes.
printf 'DEVELOPMENT_TEAM = %s\nKOSMOS_BUNDLE_ID = %s\n' "$kosmos" io.kosmos.app > "$work/prof.xcconfig"
for name in "Josh's App Store" 'a "quoted" one' ' leading' 'back\slash' 'cost $5' 'Store $HOME' '' "$(printf 'Good\nbad')" "$(printf 'tab\there')"; do
  if KOSMOS_IOS_PROFILE="$name" KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'KOSMOS_IOS_PROFILE is'; then echo "PASS  the profile name '$name' is refused"; else echo "FAIL  the profile name '$name' was not refused"; fail=1; fi
  if KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_NOTICE_PROFILE="$name" KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'KOSMOS_IOS_NOTICE_PROFILE is'; then echo "PASS  the extension's profile name '$name' is refused"; else echo "FAIL  the extension's profile name '$name' was not refused"; fail=1; fi
  if KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_WIDGET_PROFILE="$name" KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'KOSMOS_IOS_WIDGET_PROFILE is'; then echo "PASS  the widget's profile name '$name' is refused"; else echo "FAIL  the widget's profile name '$name' was not refused"; fail=1; fi
done
for name in 'Kosmos App Store' 'Kosmos, Inc. App Store + Push' 'Store/Dist & Co #2'; do
  if KOSMOS_IOS_PROFILE="$name" KOSMOS_IOS_NOTICE_PROFILE="$name Notice" KOSMOS_IOS_WIDGET_PROFILE="$name Widget" KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config >/dev/null 2>&1; then echo "PASS  the profile name '$name' passes"; else echo "FAIL  the profile name '$name' was refused"; fail=1; fi
done
# kosmos#6487, kosmos#11095: signing by hand names all three profiles, or none.
if KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -qF 'notification extension (io.kosmos.app.notice) needs its own App Store profile too'; then echo "PASS  the app's profile without the extension's is refused"; else echo "FAIL  the app's profile without the extension's was not refused"; fail=1; fi
if KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'without KOSMOS_IOS_PROFILE'; then echo "PASS  the extension's profile without the app's is refused"; else echo "FAIL  the extension's profile without the app's was not refused"; fail=1; fi
if KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -qF 'Home Screen widget (io.kosmos.app.widget) needs its own App Store profile too'; then echo "PASS  the app's and the extension's profiles without the widget's are refused"; else echo "FAIL  the app's and the extension's profiles without the widget's were not refused"; fail=1; fi
if KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' KOSMOS_IOS_XCCONFIG="$work/prof.xcconfig" "$here/archive.sh" --check-config 2>&1 | grep -q 'without KOSMOS_IOS_PROFILE'; then echo "PASS  the widget's profile without the app's is refused"; else echo "FAIL  the widget's profile without the app's was not refused"; fail=1; fi
# #6262: what hand signing does to the export options and the archive's settings, via export-options.sh (the
# helper archive.sh runs), and that without a profile nothing changes.
pb=/usr/libexec/PlistBuddy
settings=$("$here/export-options.sh" "$kosmos" io.kosmos.app "$work/auto.plist")
if [ -z "$settings" ] && [ "$($pb -c 'Print :signingStyle' "$work/auto.plist")" = automatic ] && ! $pb -c 'Print :provisioningProfiles' "$work/auto.plist" >/dev/null 2>&1 \
  && [ "$($pb -c 'Print :teamID' "$work/auto.plist")" = "$kosmos" ]; then echo "PASS  without a profile: automatic signing, the team, no profiles, no build settings"
else echo "FAIL  without a profile the export options or build settings changed: [$settings]"; fail=1; fi
for name in 'Kosmos App Store' 'Kosmos App Store ' 'Kosmos, Inc. App Store + Push'; do
  settings=$("$here/export-options.sh" "$kosmos" io.kosmos.app "$work/man.plist" "$name" "$name Notice" "$name Widget"); rc=$?
  want=$(printf '%s\n' CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Apple Distribution" "KOSMOS_APP_PROFILE=$name" "KOSMOS_NOTICE_PROFILE=$name Notice" "KOSMOS_WIDGET_PROFILE=$name Widget")
  if [ "$rc" -eq 0 ] && [ "$settings" = "$want" ] && [ "$($pb -c 'Print :signingStyle' "$work/man.plist")" = manual ] \
    && [ "$($pb -c 'Print :signingCertificate' "$work/man.plist")" = 'Apple Distribution' ] \
    && [ "$($pb -c 'Print :provisioningProfiles:io.kosmos.app' "$work/man.plist")" = "$name" ] \
    && [ "$($pb -c 'Print :provisioningProfiles:io.kosmos.app.notice' "$work/man.plist")" = "$name Notice" ] \
    && [ "$($pb -c 'Print :provisioningProfiles:io.kosmos.app.widget' "$work/man.plist")" = "$name Widget" ]; then echo "PASS  the profiles '$name', '$name Notice' and '$name Widget' sign the export and the archive by hand"
  else echo "FAIL  the profile '$name' did not set hand signing: rc=$rc [$settings]"; fail=1; fi
done
if "$here/export-options.sh" "$kosmos" io.kosmos.app "$work/half.plist" 'Kosmos App Store' >/dev/null 2>&1; then echo "FAIL  export-options.sh signed by hand with no extension profile"; fail=1
else echo "PASS  export-options.sh refuses hand signing with no extension profile"; fi
if "$here/export-options.sh" "$kosmos" io.kosmos.app "$work/halfw.plist" 'Kosmos App Store' 'Kosmos Notice App Store' >/dev/null 2>&1; then echo "FAIL  export-options.sh signed by hand with no widget profile"; fail=1
else echo "PASS  export-options.sh refuses hand signing with no widget profile"; fi
if "$here/export-options.sh" "$kosmos" io.kosmos.app "$work/badw.plist" 'Kosmos App Store' 'Kosmos Notice App Store' "Josh's" >/dev/null 2>&1; then echo "FAIL  a widget profile name PlistBuddy drops was not refused by the read-back"; fail=1
else echo "PASS  a widget profile name PlistBuddy drops is refused by the read-back"; fi
if "$here/export-options.sh" "$kosmos" io.kosmos.app "$work/badn.plist" 'Kosmos App Store' "Josh's" 'Kosmos Widget' >/dev/null 2>&1; then echo "FAIL  an extension profile name PlistBuddy drops was not refused by the read-back"; fail=1
else echo "PASS  an extension profile name PlistBuddy drops is refused by the read-back"; fi
if "$here/export-options.sh" "$kosmos" io.kosmos.app "$work/bad.plist" "Josh's" 'Kosmos Notice' 'Kosmos Widget' >/dev/null 2>&1; then echo "FAIL  a name PlistBuddy drops was not refused by the read-back"; fail=1
else echo "PASS  a name PlistBuddy drops is refused by the read-back"; fi
if "$here/archive.sh" --check-config >/dev/null 2>&1; then echo "PASS  the project's own Signing.xcconfig"; else echo "FAIL  the project's own Signing.xcconfig is refused"; fail=1; fi
# The override is refused on a real (non --check-config) run, before anything is built.
out=$(KOSMOS_IOS_XCCONFIG="$work/real-under-kosmos.xcconfig" "$here/archive.sh" --build 1 2>&1); rc=$?
if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q 'for --check-config only'; then echo "PASS  the override is refused on a real archive (rc=$rc)"; else echo "FAIL  the override was not refused on a real archive (rc=$rc): $out"; fail=1; fi
# #6262: archive.sh's own wiring, with a stand-in xcodebuild that records its arguments and builds nothing (so the run
# stops after the export call, with no .ipa). Build 999999 under ios/build, removed by the trap.
mkdir -p "$work/bin"
printf '#!/bin/bash\n{ printf "%%s\\n" "$@"; echo ---; } >> "%s/xcodebuild.args"\n' "$work" > "$work/bin/xcodebuild"; chmod +x "$work/bin/xcodebuild"
# kosmos#11677: the stand-in archive names the SDK it was "built" against (STANDIN_SDK, default iphoneos27.2), and a
# stand-in xcrun reports this computer's SDK as STANDIN_HERE_SDK (default 27.2), so the wiring below does not depend on
# which Xcode is selected here. Anything else xcrun is asked goes to the real one.
cat >> "$work/bin/xcodebuild" <<'SHEOF'
a=""; build=0; prev=""
for x in "$@"; do [ "$prev" = -archivePath ] && a="$x"; [ "$x" = archive ] && build=1; prev="$x"; done
if [ "$build" -eq 1 ] && [ -n "$a" ]; then
  mkdir -p "$a/Products/Applications/Kosmos.app"
  /usr/libexec/PlistBuddy -c "Add :DTSDKName string ${STANDIN_SDK:-iphoneos27.2}" "$a/Products/Applications/Kosmos.app/Info.plist" >/dev/null
fi
SHEOF
printf '#!/bin/bash\nif [ "$*" = "--sdk iphoneos --show-sdk-version" ]; then echo "${STANDIN_HERE_SDK-27.2}"; exit 0; fi\nexec /usr/bin/xcrun "$@"\n' > "$work/bin/xcrun"; chmod +x "$work/bin/xcrun"
wired() {   # $1 $2 $3: the app's, the extension's and the widget's profiles; prints the recorded arguments
  rm -f "$work/xcodebuild.args"
  ( unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID; PATH="$work/bin:$PATH" KOSMOS_IOS_PROFILE="$1" KOSMOS_IOS_NOTICE_PROFILE="$2" KOSMOS_IOS_WIDGET_PROFILE="$3" "$here/archive.sh" --build 999999 ) >/dev/null 2>&1
  cat "$work/xcodebuild.args" 2>/dev/null
}
args=$(unset KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE KOSMOS_IOS_WIDGET_PROFILE; rm -f "$work/xcodebuild.args"; ( unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID; PATH="$work/bin:$PATH" "$here/archive.sh" --build 999999 ) >/dev/null 2>&1; cat "$work/xcodebuild.args" 2>/dev/null)
plist=$(printf '%s\n' "$args" | grep -A1 -x -- -exportOptionsPlist | tail -1)
if printf '%s\n' "$args" | grep -qx archive && ! printf '%s\n' "$args" | grep -q '^CODE_SIGN_STYLE=\|^PROVISIONING_PROFILE_SPECIFIER=\|^KOSMOS_APP_PROFILE=\|^KOSMOS_NOTICE_PROFILE=\|^KOSMOS_WIDGET_PROFILE=\|^PRODUCT_BUNDLE_IDENTIFIER=' \
  && printf '%s\n' "$args" | grep -qx 'KOSMOS_BUNDLE_ID=io.kosmos.app' \
  && [ "$(/usr/libexec/PlistBuddy -c 'Print :signingStyle' "$plist" 2>/dev/null)" = automatic ] && ! /usr/libexec/PlistBuddy -c 'Print :provisioningProfiles' "$plist" >/dev/null 2>&1; then echo "PASS  archive.sh without a profile archives and exports with no hand-signing settings"
else echo "FAIL  archive.sh without a profile: $args"; fail=1; fi
args=$(wired 'Kosmos App Store' 'Kosmos Notice App Store' 'Kosmos Widget App Store')
plist=$(printf '%s\n' "$args" | grep -A1 -x -- -exportOptionsPlist | tail -1)
if printf '%s\n' "$args" | grep -qx 'CODE_SIGN_STYLE=Manual' && printf '%s\n' "$args" | grep -qx 'CODE_SIGN_IDENTITY=Apple Distribution' \
  && printf '%s\n' "$args" | grep -qx 'KOSMOS_APP_PROFILE=Kosmos App Store' && printf '%s\n' "$args" | grep -qx 'KOSMOS_NOTICE_PROFILE=Kosmos Notice App Store' \
  && printf '%s\n' "$args" | grep -qx 'KOSMOS_WIDGET_PROFILE=Kosmos Widget App Store' \
  && ! printf '%s\n' "$args" | grep -q '^PROVISIONING_PROFILE_SPECIFIER=' && printf '%s\n' "$args" | grep -qx "DEVELOPMENT_TEAM=$kosmos" \
  && [ "$(/usr/libexec/PlistBuddy -c 'Print :provisioningProfiles:io.kosmos.app' "$plist" 2>/dev/null)" = 'Kosmos App Store' ] \
  && [ "$(/usr/libexec/PlistBuddy -c 'Print :provisioningProfiles:io.kosmos.app.notice' "$plist" 2>/dev/null)" = 'Kosmos Notice App Store' ] \
  && [ "$(/usr/libexec/PlistBuddy -c 'Print :provisioningProfiles:io.kosmos.app.widget' "$plist" 2>/dev/null)" = 'Kosmos Widget App Store' ]; then echo "PASS  archive.sh with a profile hands xcodebuild the hand-signing settings and the export options"
else echo "FAIL  archive.sh with a profile: $args"; fail=1; fi
# kosmos#9693: a key under the secrets map's name is linked as AuthKey_<id>.p8 in a private folder that the run removes;
# a key already under that name is used where it is. A stand-in xcodebuild records the key path it was given, what that
# path links to, and its folder's mode, while the run is going.
mkdir -p "$work/kbin" "$work/secrets dir" "$work/k tmp" "$work/decoy/secrets dir"   # CDPATH's decoy matches the name
printf '#!/bin/bash\nwhile [ $# -gt 0 ]; do if [ "$1" = -authenticationKeyPath ]; then k="$2"; { echo "path=$k"; echo "link=$(readlink "$k")"; echo "mode=$(stat -f %%Lp "$(dirname "$k")")"; echo "files=$(ls -A "$(dirname "$k")" | wc -l | tr -d " ")"; } > "%s/key.seen"; fi; shift; done\n' "$work" > "$work/kbin/xcodebuild"; chmod +x "$work/kbin/xcodebuild"; cp "$work/bin/xcrun" "$work/kbin/"
# The same stand-in archive, read from the arguments as given (this stand-in's loop shifts them all away first).
{ head -1 "$work/kbin/xcodebuild"; echo 'orig=("$@")'; tail -n +2 "$work/kbin/xcodebuild"; sed -n '/^a=""; build=0/,$p' "$work/bin/xcodebuild" | sed 's/"\$@"/"${orig[@]}"/'; } > "$work/kbin/xcodebuild.new"
mv "$work/kbin/xcodebuild.new" "$work/kbin/xcodebuild"; chmod +x "$work/kbin/xcodebuild"
printf 'not a real key\n' > "$work/secrets dir/app-store-connect-kosmos-AuthKey_TESTKEY123.p8"
keyrun() {   # $1: key path (relative to $work when relative), $2: key id. Its temp folders go under "$work/k tmp".
  rm -f "$work/key.seen"
  ( cd "$work" && PATH="$work/kbin:$PATH" TMPDIR="$work/k tmp" CDPATH="$work/decoy" ASC_KEY_PATH="$1" ASC_KEY_ID="$2" ASC_ISSUER_ID=issuer "$here/archive.sh" --build 999999 ) >/dev/null 2>&1
  cat "$work/key.seen" 2>/dev/null
}
# A relative path with a space, with CDPATH set: the link must still name the key's absolute path.
seen=$(keyrun "secrets dir/app-store-connect-kosmos-AuthKey_TESTKEY123.p8" TESTKEY123)
real=$(cd -P "$work/secrets dir" && pwd -P)
kpath=$(printf '%s\n' "$seen" | sed -n 's/^path=//p')
if [ "$(basename "$kpath")" = AuthKey_TESTKEY123.p8 ] && printf '%s\n' "$seen" | grep -qxF "link=$real/app-store-connect-kosmos-AuthKey_TESTKEY123.p8" \
  && ! printf '%s\n' "$seen" | grep -q decoy && printf '%s\n' "$seen" | grep -qx mode=700 && printf '%s\n' "$seen" | grep -qx files=1 && [ ! -e "$(dirname "$kpath")" ] \
  && [ "$(ls -A "$work/secrets dir" | wc -l | tr -d ' ')" -eq 1 ] && [ -z "$(ls -A "$work/k tmp")" ]; then echo "PASS  a key under the secrets map's name is linked as AuthKey_<id>.p8 in a private folder, removed after the run"
else echo "FAIL  a key under the secrets map's name: [$seen]"; fail=1; fi
cp "$work/secrets dir/app-store-connect-kosmos-AuthKey_TESTKEY123.p8" "$work/AuthKey_TESTKEY123.p8"
seen=$(keyrun "$work/AuthKey_TESTKEY123.p8" TESTKEY123)
if printf '%s\n' "$seen" | grep -qx "path=$work/AuthKey_TESTKEY123.p8" && printf '%s\n' "$seen" | grep -qx link=; then echo "PASS  a key already named AuthKey_<id>.p8 is used where it is (control)"
else echo "FAIL  a key already named AuthKey_<id>.p8 was not used where it is: [$seen]"; fail=1; fi
for bad in "../x" "$(printf 'ABC\nX')" "ABC
"; do
  if ( PATH="$work/kbin:$PATH" ASC_KEY_PATH="$work/AuthKey_TESTKEY123.p8" ASC_KEY_ID="$bad" ASC_ISSUER_ID=issuer "$here/archive.sh" --build 999999 ) 2>&1 | grep -q 'ASC_KEY_ID must be letters and digits'; then echo "PASS  a key id that is not letters and digits is refused"
  else echo "FAIL  a key id that is not letters and digits ($(printf '%s' "$bad" | od -c | head -1)) was not refused"; fail=1; fi
done
# The upload reaches altool through API_PRIVATE_KEYS_DIR, which must be the linked key's folder: ASC_KEY_PATH is
# assigned once, to the link, before the upload line reads it. (A pin: the run above stops before the upload.)
arch="$here/archive.sh"
assigns=$(grep -c '^[[:space:]]*ASC_KEY_PATH=' "$arch"); linkline=$(grep -n '^[[:space:]]*ASC_KEY_PATH="$keydir/AuthKey_$ASC_KEY_ID.p8"$' "$arch" | cut -d: -f1)
upline=$(grep -n '^API_PRIVATE_KEYS_DIR=$(dirname "$ASC_KEY_PATH") xcrun altool --upload-app' "$arch" | cut -d: -f1)
if [ "$assigns" -eq 1 ] && [ -n "$linkline" ] && [ -n "$upline" ] && [ "$linkline" -lt "$upline" ]; then echo "PASS  the upload finds the key in the linked key's folder"
else echo "FAIL  the upload does not read the linked key's folder (assigns=$assigns link=$linkline upload=$upline)"; fail=1; fi
# kosmos#11262: an archive compiled elsewhere is adopted only when its hash, ids, build number and version are right,
# and leaves carrying the repo's entitlements. Fake bundles around a copy of /usr/bin/true, signed ad hoc.
adopt="$here/adopt-archive.sh"
fakearchive() {   # <folder> <app version> <extension version> [commit]: prints the tar's path
  local app="$1/src/Kosmos.xcarchive/Products/Applications/Kosmos.app" code id v exe
  mkdir -p "$app/PlugIns/KosmosNotice.appex" "$app/PlugIns/KosmosWidget.appex" "$1/out"
  # kosmos-relay#1131: the app names both groups, the extension the shared one, the widget its own, as a build does.
  for code in "$app|io.kosmos.app|$2|Kosmos|SW" "$app/PlugIns/KosmosNotice.appex|io.kosmos.app.notice|$3|KosmosNotice|S" "$app/PlugIns/KosmosWidget.appex|io.kosmos.app.widget|$2|KosmosWidget|W"; do
    IFS='|' read -r code id v exe groups <<< "$code"
    cp /usr/bin/true "$code/$exe"
    "$pb" -c "Add :CFBundleIdentifier string $id" -c 'Add :CFBundleVersion string 7' -c "Add :CFBundleShortVersionString string $v" \
      -c "Add :CFBundleExecutable string $exe" "$code/Info.plist" >/dev/null
    case "$groups" in *S*) "$pb" -c 'Add :KosmosSharedKeychainGroup string io.kosmos.app.shared' "$code/Info.plist" >/dev/null ;; esac
    case "$groups" in *W*) "$pb" -c 'Add :KosmosWidgetKeychainGroup string io.kosmos.app.widget' "$code/Info.plist" >/dev/null ;; esac
  done
  "$pb" -c "Add :DTSDKName string ${FAKE_SDK:-iphoneos27.2}" "$app/Info.plist" >/dev/null   # kosmos#11677
  "$pb" -c 'Add :ApplicationProperties:Team string ""' "$1/src/Kosmos.xcarchive/Info.plist" >/dev/null
  echo "${4:-$(git -C "$here" rev-parse HEAD)}" > "$1/src/commit"
  COPYFILE_DISABLE=1 tar -cf "$1/k.tar" -C "$1/src" commit Kosmos.xcarchive
  shasum -a 256 "$1/k.tar" > "$1/k.tar.sha256"
  echo "$1/k.tar"
}
good=$(fakearchive "$work/adopt" 1.1 1.1)
got=$("$adopt" "$good" "$work/adopt/out" "$kosmos" io.kosmos.app 7 2>&1); rc=$?
app="$work/adopt/out/Kosmos.xcarchive/Products/Applications/Kosmos.app"
codesign -d --entitlements - --xml "$app" > "$work/adopt/app.plist" 2>/dev/null
codesign -d --entitlements - --xml "$app/PlugIns/KosmosNotice.appex" > "$work/adopt/ext.plist" 2>/dev/null
codesign -d --entitlements - --xml "$app/PlugIns/KosmosWidget.appex" > "$work/adopt/wid.plist" 2>/dev/null
if [ "$rc" -eq 0 ] && [ "$got" = 1.1 ] && codesign --verify --deep --strict "$app" 2>/dev/null \
  && [ "$("$pb" -c 'Print :application-identifier' "$work/adopt/app.plist")" = "$kosmos.io.kosmos.app" ] \
  && "$pb" -c 'Print :aps-environment' "$work/adopt/app.plist" >/dev/null 2>&1 \
  && [ "$("$pb" -c 'Print :keychain-access-groups:0' "$work/adopt/ext.plist")" = "$kosmos.io.kosmos.app.shared" ] \
  && [ "$("$pb" -c 'Print :KosmosSharedKeychainGroup' "$app/Info.plist")" = "$kosmos.io.kosmos.app.shared" ] \
  && [ "$("$pb" -c 'Print :KosmosSharedKeychainGroup' "$app/PlugIns/KosmosNotice.appex/Info.plist")" = "$kosmos.io.kosmos.app.shared" ] \
  && [ "$("$pb" -c 'Print :application-identifier' "$work/adopt/wid.plist")" = "$kosmos.io.kosmos.app.widget" ] \
  && [ "$("$pb" -c 'Print :keychain-access-groups' "$work/adopt/wid.plist" | grep -c "$kosmos")" = 1 ] \
  && [ "$("$pb" -c 'Print :keychain-access-groups:0' "$work/adopt/wid.plist")" = "$kosmos.io.kosmos.app.widget" ] \
  && [ "$("$pb" -c 'Print :keychain-access-groups:1' "$work/adopt/app.plist")" = "$kosmos.io.kosmos.app.widget" ] \
  && [ "$("$pb" -c 'Print :KosmosWidgetKeychainGroup' "$app/Info.plist")" = "$kosmos.io.kosmos.app.widget" ] \
  && [ "$("$pb" -c 'Print :KosmosWidgetKeychainGroup' "$app/PlugIns/KosmosWidget.appex/Info.plist")" = "$kosmos.io.kosmos.app.widget" ] \
  && [ "$("$pb" -c 'Print :ApplicationProperties:Team' "$work/adopt/out/Kosmos.xcarchive/Info.plist")" = "$kosmos" ]; then echo "PASS  an unsigned archive is adopted with the app's, the extension's and the widget's entitlements"
else echo "FAIL  adopting a right archive: rc=$rc [$got]"; fail=1; fi
refuses() {   # <name> <words the refusal must hold> <tar> <build>
  mkdir -p "$work/ref"; rm -rf "${work:?}/ref/Kosmos.xcarchive" "${work:?}/ref/commit"
  got=$("$adopt" "$3" "$work/ref" "$kosmos" io.kosmos.app "$4" 2>&1); rc=$?
  if [ "$rc" -ne 0 ] && printf '%s' "$got" | grep -qF -- "$2"; then echo "PASS  adopt-archive.sh refuses $1"; else echo "FAIL  adopt-archive.sh on $1: rc=$rc [$got]"; fail=1; fi
}
refuses 'another build number' 'is build 7, not 8' "$good" 8
refuses 'an extension at another version' 'and its KosmosNotice.appex 1.0' "$(fakearchive "$work/split" 1.1 1.0)" 7
refuses 'an archive that names no commit' 'does not say which commit' "$(fakearchive "$work/nocommit" 1.1 1.1 unknown)" 7
refuses 'a commit this checkout does not have' 'does not have: fetch first' "$(fakearchive "$work/gone" 1.1 1.1 "$(printf '0%.0s' {1..40})")" 7
# kosmos#11095: the widget is checked like the extension. badwidget builds a good archive, breaks only its widget
# (rm: removed; else a PlistBuddy command on its Info.plist), and packs it again with its hash.
badwidget() {   # <folder> <rm | PlistBuddy command> [a second command]: prints the tar's path
  local t w
  t=$(fakearchive "$1" 1.1 1.1); w="$1/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/PlugIns/KosmosWidget.appex"
  if [ "$2" = rm ]; then rm -r "${w:?}"; else "$pb" -c "$2" ${3:+-c "$3"} "$w/Info.plist"; fi
  COPYFILE_DISABLE=1 tar -cf "$t" -C "$1/src" commit Kosmos.xcarchive; shasum -a 256 "$t" > "$t.sha256"
  echo "$t"
}
refuses 'an archive with no widget' 'the archive has no KosmosWidget.appex' "$(badwidget "$work/wid-none" rm)" 7
refuses 'a widget at another version' 'and its KosmosWidget.appex 1.0' "$(badwidget "$work/wid-ver" 'Set :CFBundleShortVersionString 1.0')" 7
refuses 'a widget with another bundle id' 'is io.kosmos.app.other, not io.kosmos.app.widget' "$(badwidget "$work/wid-id" 'Set :CFBundleIdentifier io.kosmos.app.other')" 7
refuses 'a widget naming another keychain group' "KosmosWidget.appex's KosmosWidgetKeychainGroup is io.kosmos.app.other" "$(badwidget "$work/wid-grp" 'Set :KosmosWidgetKeychainGroup io.kosmos.app.other')" 7
refuses 'a widget naming the shared group, as before kosmos-relay#1131' "KosmosWidget.appex names no KosmosWidgetKeychainGroup" \
  "$(badwidget "$work/wid-old" 'Delete :KosmosWidgetKeychainGroup' 'Add :KosmosSharedKeychainGroup string io.kosmos.app.shared')" 7
# A commit whose signing files differ: this checkout's own tree with one entitlements file emptied, made without touching it.
blob=$(git -C "$here" hash-object -w --stdin </dev/null)
other=$(export GIT_INDEX_FILE="$work/index" GIT_AUTHOR_DATE='2026-01-01T00:00:00Z' GIT_COMMITTER_DATE='2026-01-01T00:00:00Z'; git -C "$here/../.." read-tree HEAD && git -C "$here/../.." update-index --cacheinfo "100644,$blob,ios/Kosmos.entitlements" \
  && git -C "$here/../.." -c user.name=t -c user.email=t@t commit-tree "$(git -C "$here/../.." write-tree)" -m t </dev/null)
refuses 'an archive built from other entitlements' 'differ from' "$(fakearchive "$work/other" 1.1 1.1 "$other")" 7
printf 'x' >> "$good"; refuses 'a tar that does not match its hash' 'does not match its .sha256' "$good" 7
rm "$good.sha256"; refuses 'a tar with no hash beside it' 'download both files' "$good" 7
# archive.sh --from-archive signs by hand only, compiles nothing, and exports the adopted archive.
from=$(fakearchive "$work/from" 1.1 1.1)
out=$(unset KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE KOSMOS_IOS_WIDGET_PROFILE; PATH="$work/bin:$PATH" "$here/archive.sh" --build 7 --from-archive "$from" 2>&1); rc=$?
if [ "$rc" -eq 2 ] && printf '%s' "$out" | grep -q 'signs by hand'; then echo "PASS  --from-archive without the three profiles is refused"; else echo "FAIL  --from-archive without profiles: rc=$rc [$out]"; fail=1; fi
"$pb" -c "Set :CFBundleVersion 999999" "$work/from/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/Info.plist"
"$pb" -c "Set :CFBundleVersion 999999" "$work/from/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/PlugIns/KosmosNotice.appex/Info.plist"
"$pb" -c "Set :CFBundleVersion 999999" "$work/from/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/PlugIns/KosmosWidget.appex/Info.plist"
COPYFILE_DISABLE=1 tar -cf "$from" -C "$work/from/src" commit Kosmos.xcarchive; shasum -a 256 "$from" > "$from.sha256"
rm -f "$work/xcodebuild.args"
( unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID; PATH="$work/bin:$PATH" KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' "$here/archive.sh" --build 999999 --from-archive "$from" ) >/dev/null 2>&1
args=$(cat "$work/xcodebuild.args" 2>/dev/null)
if printf '%s\n' "$args" | grep -qx -- -exportArchive && ! printf '%s\n' "$args" | grep -qx archive; then echo "PASS  --from-archive exports and never compiles"
else echo "FAIL  --from-archive ran: [$args]"; fail=1; fi
# A tar downloaded into the folder the run clears is refused, and still there.
mkdir -p "$here/../build/archive-999999/dl"; cp "$from" "$from.sha256" "$here/../build/archive-999999/dl/"
out=$(PATH="$work/bin:$PATH" KOSMOS_IOS_PROFILE=A KOSMOS_IOS_NOTICE_PROFILE=B KOSMOS_IOS_WIDGET_PROFILE=C "$here/archive.sh" --build 999999 --from-archive "$here/../build/archive-999999/dl/k.tar" 2>&1); rc=$?
if [ "$rc" -eq 2 ] && printf '%s' "$out" | grep -q 'move it out first' && [ -f "$here/../build/archive-999999/dl/k.tar" ]; then echo "PASS  --from-archive refuses a tar inside the folder it clears"
else echo "FAIL  --from-archive with the tar in its own folder: rc=$rc [$out]"; fail=1; fi
# --upload asks App Store Connect before xcodebuild runs: with a stand-in node that refuses, nothing is compiled.
mkdir -p "$work/nbin"; cp "$work/bin/xcodebuild" "$work/bin/xcrun" "$work/nbin/"
printf '#!/bin/bash\nprintf "%%s\\n" "$@" > "%s/node.args"\nexit 1\n' "$work" > "$work/nbin/node"; chmod +x "$work/nbin/node"
rm -f "$work/xcodebuild.args" "$work/node.args"
( unset KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE KOSMOS_IOS_WIDGET_PROFILE; PATH="$work/nbin:$PATH" ASC_KEY_PATH="$work/AuthKey_TESTKEY123.p8" ASC_KEY_ID=TESTKEY123 ASC_ISSUER_ID=issuer "$here/archive.sh" --build 999999 --upload ) >/dev/null 2>&1; rc=$?
mv=$(sed -n 's/^[[:space:]]*MARKETING_VERSION = \(.*\);$/\1/p' "$pbx" | sort -u)
if [ "$rc" -ne 0 ] && [ "$(tail -3 "$work/node.args" 2>/dev/null | tr '\n' ' ')" = "io.kosmos.app $mv 999999 " ] && [ ! -e "$work/xcodebuild.args" ]; then echo "PASS  --upload asks App Store Connect about $mv (999999) first, and a refusal stops it before the archive"
else echo "FAIL  --upload did not stop on a refusal: rc=$rc node=[$(cat "$work/node.args" 2>/dev/null)] xcodebuild=[$(cat "$work/xcodebuild.args" 2>/dev/null)]"; fail=1; fi
# kosmos#11677: an archive built against an SDK older than iOS 27.1 is never exported, by either route, and compiling
# here with such an Xcode is refused before xcodebuild runs.
rm -f "$work/xcodebuild.args"
out=$(unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE; PATH="$work/bin:$PATH" STANDIN_HERE_SDK=27.0 "$here/archive.sh" --build 999999 2>&1); rc=$?
if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "refused before compiling, this computer's Xcode builds against 'iphoneos27.0'; " && [ ! -e "$work/xcodebuild.args" ]; then echo "PASS  compiling here with an Xcode older than the iOS 27.1 SDK is refused before xcodebuild runs"
else echo "FAIL  compiling here with an older Xcode: rc=$rc [$out] xcodebuild=[$(cat "$work/xcodebuild.args" 2>/dev/null)]"; fail=1; fi
rm -f "$work/xcodebuild.args"
out=$(unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE; PATH="$work/bin:$PATH" STANDIN_SDK=iphoneos27.0 "$here/archive.sh" --build 999999 2>&1); rc=$?
if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "built against 'iphoneos27.0'" && grep -qx archive "$work/xcodebuild.args" && ! grep -qx -- -exportArchive "$work/xcodebuild.args"; then echo "PASS  an archive compiled against the iOS 27.0 SDK is not exported"
else echo "FAIL  an archive compiled against 27.0: rc=$rc [$out] xcodebuild=[$(cat "$work/xcodebuild.args" 2>/dev/null)]"; fail=1; fi
rm -f "$work/xcodebuild.args"
out=$(unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID KOSMOS_IOS_PROFILE KOSMOS_IOS_NOTICE_PROFILE; PATH="$work/bin:$PATH" STANDIN_HERE_SDK= "$here/archive.sh" --build 999999 2>&1); rc=$?
if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "builds against an iOS SDK it does not name;" && [ ! -e "$work/xcodebuild.args" ]; then echo "PASS  an Xcode that names no iOS SDK is refused before xcodebuild runs"
else echo "FAIL  an Xcode that names no iOS SDK: rc=$rc [$out]"; fail=1; fi
old=$(FAKE_SDK=iphoneos27.0 fakearchive "$work/old" 1.1 1.1)
"$pb" -c "Set :CFBundleVersion 999999" "$work/old/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/Info.plist"
"$pb" -c "Set :CFBundleVersion 999999" "$work/old/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/PlugIns/KosmosNotice.appex/Info.plist"
"$pb" -c "Set :CFBundleVersion 999999" "$work/old/src/Kosmos.xcarchive/Products/Applications/Kosmos.app/PlugIns/KosmosWidget.appex/Info.plist"
COPYFILE_DISABLE=1 tar -cf "$old" -C "$work/old/src" commit Kosmos.xcarchive; shasum -a 256 "$old" > "$old.sha256"
rm -f "$work/xcodebuild.args"
out=$(unset ASC_KEY_PATH ASC_KEY_ID ASC_ISSUER_ID; PATH="$work/bin:$PATH" KOSMOS_IOS_PROFILE='Kosmos App Store' KOSMOS_IOS_NOTICE_PROFILE='Kosmos Notice App Store' KOSMOS_IOS_WIDGET_PROFILE='Kosmos Widget App Store' "$here/archive.sh" --build 999999 --from-archive "$old" 2>&1); rc=$?
if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "built against 'iphoneos27.0'" && [ ! -e "$work/xcodebuild.args" ]; then echo "PASS  --from-archive refuses an archive built against the iOS 27.0 SDK before xcodebuild runs"
else echo "FAIL  --from-archive with a 27.0 archive: rc=$rc [$out] xcodebuild=[$(cat "$work/xcodebuild.args" 2>/dev/null)]"; fail=1; fi
[ "$fail" -eq 0 ] && echo "VERDICT: PASS" || echo "VERDICT: FAIL"
exit "$fail"
