#!/bin/bash
# kosmos#2792, one time: build the package of branch pkgintel-2792 (unsigned), open it, photograph the first screen.
OUT="$RUNNER_TEMP/seen"; mkdir -p "$OUT" "$RUNNER_TEMP/b/scripts"; B="$RUNNER_TEMP/b"; R="$RUNNER_TEMP/src"
git clone -q --depth 1 -b pkgintel-2792 https://github.com/joshualeestone/kosmos.git "$R" || exit 1
printf '#!/bin/sh\nexit 0\n' > "$B/scripts/postinstall"; chmod 755 "$B/scripts/postinstall"
{ echo 'IDENTIFIER=com.stonesyndicate.kosmos.installer; VERSION=0.0.1'
  sed -n '/^cat > "\$BUILD\/distribution.xml"/,/^XML$/p' "$R/tools/build-installer-pkg.sh" | sed '1s/.*/cat <<XML/'; } > "$B/emit.sh"
bash "$B/emit.sh" > "$B/distribution.xml"
pkgbuild --nopayload --identifier com.stonesyndicate.kosmos.installer --version 0.0.1 --scripts "$B/scripts" "$B/component.pkg" > /dev/null || exit 1
productbuild --distribution "$B/distribution.xml" --package-path "$B" --resources "$R/install/pkg-resources" "$B/Kosmos.pkg" > /dev/null || exit 1
echo "mac: $(sw_vers -productVersion) $(uname -m); hw.machine=$(sysctl -n hw.machine) hw.optional.arm64=$(sysctl -n hw.optional.arm64 2>/dev/null || echo none)"
open "$B/Kosmos.pkg"; for i in 1 2 3 4 5 6 7 8; do sleep 2; screencapture -x -t jpg "$OUT/first-$i.jpg"; done
osascript -e 'tell application "System Events" to tell process "Installer" to get {name, entire contents} of every window' 2>&1 | tr ',' '\n' | grep -iE "program|determine|welcome|apple silicon|can.t be installed|continue" | head -20 | tee "$OUT/seen.txt"
osascript -e 'tell application "System Events" to tell process "Installer"' -e 'set frontmost to true' -e 'key code 36' -e 'end tell' 2>&1
sleep 5; screencapture -x -t jpg "$OUT/after-return.jpg"
sudo grep -a "Installer\[" /var/log/install.log | grep -av " Env: " | tail -12 | cut -d: -f4- | tee "$OUT/log.txt"
