#!/bin/zsh
set -u
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/android" || exit 1   # this checkout, wherever it is
unset KOSMOS_AGENT_TOKEN
echo "AT $(git rev-parse --short=10 HEAD) dirty=$(git status --porcelain | grep -v '^?? .kotlin' | wc -l | tr -d ' ')"
SDK=/opt/homebrew/share/android-commandlinetools
OUT=${1:?usage: run.sh <output folder for the shots and dumps>}
mkdir -p "$OUT"; rm -f "$OUT/wrong"
APK=app/build/outputs/apk/debug/app-debug.apk
ADB=($SDK/platform-tools/adb -s emulator-5590)
FIX=io.kosmos.app/io.kosmos.app.chat.ChatFixtureActivity
# Port 5590 may already be another agent's emulator: never install into, drive or kill one this script did not start.
if $SDK/platform-tools/adb -s emulator-5590 get-state >/dev/null 2>&1 || lsof -nP -iTCP:5590 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "emulator-5590 is already in use: not starting (it is not this script's to drive or kill)"; exit 1
fi
$SDK/emulator/emulator -avd moto-g-play-2024-api35 -port 5590 -read-only -no-window -no-audio -no-snapshot-save > $OUT/emu.log 2>&1 &
EPID=$!
echo "emulator pid $EPID"
for i in {1..80}; do [ "$("${ADB[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 4; done
"${ADB[@]}" install -r $APK | tail -1
"${ADB[@]}" logcat -c
dump() { "${ADB[@]}" shell uiautomator dump /sdcard/ui.xml >/dev/null; "${ADB[@]}" pull /sdcard/ui.xml $OUT/$1.xml >/dev/null; }
snap() { "${ADB[@]}" exec-out screencap -p > $OUT/$1.png; dump $1; }
launch() { "${ADB[@]}" shell am force-stop io.kosmos.app; "${ADB[@]}" shell am start -W -n $FIX "$@" | grep -E 'Status'; sleep 4; }
tapDesc() { dump tap; b=$(python3 -c "
import re,sys
x=open('$OUT/tap.xml').read()
m=[n for n in re.findall(r'<node [^>]*>',x) if 'content-desc=\"'+sys.argv[1]+'\"' in n]
if not m: print('NONE'); sys.exit()
a=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]+)\"',m[0]).group(1))))
print((a[0]+a[2])//2,(a[1]+a[3])//2)" "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input tap ${=b}; sleep 1; }
# The centre of the first node whose text (or content-desc) is exactly $2 in dump $1.
at() { python3 - "$OUT/$1.xml" "$2" <<'PY2'
import sys,re
x=open(sys.argv[1]).read()
for n in re.findall(r'<node [^>]*>',x):
    t=re.search(r' text="([^"]*)"',n).group(1); d=re.search(r'content-desc="([^"]*)"',n).group(1)
    if sys.argv[2] in (t,d):
        a=list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n).group(1)))); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
else: print('NONE')
PY2
}
# has <dump> <words> <YES|no>: whether the words are on screen, against the expected answer; a wrong one is counted in
# $OUT/wrong and the run ends with CHECKS_WRONG=<n>, so the evidence checks itself.
has() { python3 - "$OUT/$1.xml" "$2" "$3" "$OUT/wrong" <<'PY2'
import sys,re
x=open(sys.argv[1]).read()
hits=[n for n in re.findall(r'<node [^>]*>',x) if sys.argv[2] in (re.search(r' text="([^"]*)"',n).group(1)+'|'+re.search(r'content-desc="([^"]*)"',n).group(1)+'|'+(re.search(r'state-description="([^"]*)"',n).group(1) if 'state-description' in n else ''))]
got="YES" if hits else "no"
print("  %-50s %-3s (expect %s)%s" % (sys.argv[2][:50], got, sys.argv[3], "" if got==sys.argv[3] else "  WRONG"))
if got!=sys.argv[3]: open(sys.argv[4],'a').write(sys.argv[1]+": "+sys.argv[2]+"\n")
PY2
}
tapText() { dump tap; b=$(at tap "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input tap ${=b}; sleep 1.5; }
longText() { dump tap; b=$(at tap "$1"); echo "long press '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input swipe ${=b} ${=b} 900; sleep 1.5; }
launch --es show replying; snap replying-end
echo "pending:"; for w in "Answers Dana: Sent to the printer." "Original message is further back." "That message is no longer in this conversation." "Send as a new message"; do has replying-end "$w" YES; done; has replying-end "Press" no
longText "Sent to the printer."; snap menu-agent
echo "menu on Dana's message:"; has menu-agent "Reply" YES; has menu-agent "Copy text" YES
tapText "Reply"; sleep 1; snap strip
echo "strip:"; has strip "Replying to Dana: Sent to the printer." YES; has strip "Stop replying" YES
"${ADB[@]}" shell dumpsys input_method | grep -m1 -o 'mInputShown=[a-z]*'
"${ADB[@]}" shell input keyevent 111; sleep 1   # the keyboard away, for the rotation shot
# Since kosmos#11678 a rotation no longer makes the activity again, so on a later build this step no longer reaches the
# saved-state path it was written for, and nor does a light/dark switch; a system text-size change does
# (settings put system font_scale 1.3, then 1.0).
"${ADB[@]}" shell settings put system accelerometer_rotation 0; "${ADB[@]}" shell settings put system user_rotation 1; sleep 3
snap strip-rotated; echo "rotated:"; has strip-rotated "Replying to Dana: Sent to the printer." YES
"${ADB[@]}" shell settings put system user_rotation 0; sleep 3
snap strip-back; echo "back upright:"; has strip-back "Replying to Dana: Sent to the printer." YES
tapText "Stop replying"; snap stopped; echo "after x:"; has stopped "Replying to Dana: Sent to the printer." no
"${ADB[@]}" shell input keyevent 111; sleep 1
longText "Thank you!"; snap menu-mine; echo "menu on the person's message:"; has menu-mine "Reply" no; has menu-mine "Copy text" YES
"${ADB[@]}" shell input keyevent 4; sleep 1
"${ADB[@]}" shell cmd uimode night yes; sleep 2
launch --es show replying; longText "Sent to the printer."; tapText "Reply"; "${ADB[@]}" shell input keyevent 111; sleep 1; snap dark-strip
"${ADB[@]}" shell cmd uimode night no
"${ADB[@]}" shell settings put system font_scale 1.5; sleep 2
launch --es show replying; snap large-replying-end
longText "Sent to the printer."; tapText "Reply"; "${ADB[@]}" shell input keyevent 111; sleep 1; snap large-strip
echo "large:"; has large-strip "Replying to Dana: Sent to the printer." YES; has large-replying-end "Send as a new message" YES
"${ADB[@]}" shell settings put system font_scale 1.0
"${ADB[@]}" logcat -d > $OUT/logcat.txt   # kept, to read a check that went wrong
echo "FATAL=$("${ADB[@]}" logcat -d | grep -c 'FATAL EXCEPTION')"
"${ADB[@]}" emu kill; sleep 3; kill $EPID 2>/dev/null
echo "CHECKS_WRONG=$(cat $OUT/wrong 2>/dev/null | wc -l | tr -d ' ')"
echo DONE
