#!/bin/zsh
set -u
cd "${REPO:-$(git -C "$(dirname "$0")" rev-parse --show-toplevel)}/android" || exit 1
unset KOSMOS_AGENT_TOKEN
echo "AT $(git rev-parse --short=10 HEAD) dirty=$(git status --porcelain | grep -v '^?? .kotlin' | wc -l | tr -d ' ')"
# The app is installed as built, not built here: its build time beside the head's commit time says whether it is the head's.
echo "APK built $(stat -f '%Sm' -t '%Y-%m-%d %H:%M:%S' app/build/outputs/apk/debug/app-debug.apk); head committed $(git log -1 --format=%cd --date=format:'%Y-%m-%d %H:%M:%S')"
SDK=/opt/homebrew/share/android-commandlinetools
OUT=${1:?usage: run.sh <output folder>}; mkdir -p "$OUT"; rm -f "$OUT/failed"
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
import html; x=html.unescape(open('$OUT/tap.xml').read())
m=[n for n in re.findall(r'<node [^>]*>',x) if 'content-desc=\"'+sys.argv[1]+'\"' in n]
if not m: print('NONE'); sys.exit()
a=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]+)\"',m[0]).group(1))))
print((a[0]+a[2])//2,(a[1]+a[3])//2)" "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && { echo "  STEP FAILED: $1"; echo "$1" >> $OUT/failed; return 1; }; "${ADB[@]}" shell input tap ${=b}; sleep 1; }
# The centre of the first node whose text (or content-desc) is exactly $2 in dump $1.
at() { python3 - "$OUT/$1.xml" "$2" <<'PY2'
import sys,re
import html; x=html.unescape(open(sys.argv[1]).read())
for n in re.findall(r'<node [^>]*>',x):
    t=re.search(r' text="([^"]*)"',n).group(1); d=re.search(r'content-desc="([^"]*)"',n).group(1)
    if sys.argv[2] in (t,d):
        a=list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n).group(1)))); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
else: print('NONE')
PY2
}
has() { python3 - "$OUT/$1.xml" "$2" <<'PY2'
import sys,re
import html; x=html.unescape(open(sys.argv[1]).read())  # the dump writes emoji past U+FFFF as &#NNN;
hits=[n for n in re.findall(r'<node [^>]*>',x) if sys.argv[2] in (re.search(r' text="([^"]*)"',n).group(1)+'|'+re.search(r'content-desc="([^"]*)"',n).group(1)+'|'+(re.search(r'state-description="([^"]*)"',n).group(1) if 'state-description' in n else ''))]
print("  %-50s %s" % (sys.argv[2][:50], "YES" if hits else "no"))
PY2
}
tapText() { dump tap; b=$(at tap "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && { echo "  STEP FAILED: $1"; echo "$1" >> $OUT/failed; return 1; }; "${ADB[@]}" shell input tap ${=b}; sleep 1.5; }
longText() { dump tap; b=$(at tap "$1"); echo "long press '$1' at $b"; [ "$b" = NONE ] && { echo "  STEP FAILED: $1"; echo "$1" >> $OUT/failed; return 1; }; "${ADB[@]}" shell input swipe ${=b} ${=b} 900; sleep 1.5; }
launch --es show reactions; sw() { for i in 1 2 3; do "${ADB[@]}" shell input swipe 360 500 360 1300 200; sleep 1; done; }
sw; longText "Dana: Here are the two drafts for the December newsletter."; snap menu
echo "menu (expect YES, YES):"; has menu "More reactions"; has menu "React with ❤️"
tapDesc "More reactions"; sleep 1.5; snap more
echo "more sheet (expect YES each):"; for w in "Reactions" "Done" "React with 😀" "Remove your 👍" "React with 🤗"; do has more "$w"; done
tapText "Done"; sleep 1; snap after-done; echo "after Done (expect no, YES):"; has after-done "Reactions"; has after-done "Dana"
longText "Dana: Here are the two drafts for the December newsletter."; tapDesc "More reactions"; sleep 1.5
"${ADB[@]}" logcat -c
tapDesc "React with 😀"; sleep 1.5; snap after-pick; echo "after a pick (expect no, YES):"; has after-pick "Reactions"; has after-pick "Dana"
echo "  reactions sent by the pick: $("${ADB[@]}" logcat -d -s KosmosFixture | grep -c 'react emoji=😀') (expect 1)"
# Two quick taps on one emoji: one reaction, not a toggle on and off. Animations run 10 times slower here, so both taps
# land while the sheet is still sliding away (at normal speed the second could land after it has gone, and pass anyway).
"${ADB[@]}" shell settings put global animator_duration_scale 10
longText "Dana: Here are the two drafts for the December newsletter."; tapDesc "More reactions"; sleep 1.5; dump tap
b=$(at tap "React with 🤗"); "${ADB[@]}" logcat -c; "${ADB[@]}" shell "input tap ${b% *} ${b#* }; input tap ${b% *} ${b#* }"; sleep 8
# Every reaction sent counts: a second tap landing on another emoji as the sheet moves would show here too.
echo "  reactions sent by a double tap: $("${ADB[@]}" logcat -d -s KosmosFixture | grep -c 'react emoji=') (expect 1)"
echo "  after a double tap (expect no, YES):"; snap after-double-tap; has after-double-tap "Reactions"; has after-double-tap "Dana"
# A pick then Back at once: the pick still goes, and the sheet closes.
longText "Dana: Here are the two drafts for the December newsletter."; tapDesc "More reactions"; sleep 1.5; dump tap
b=$(at tap "React with 😎"); "${ADB[@]}" logcat -c; "${ADB[@]}" shell "input tap ${b% *} ${b#* }; input keyevent 4"; sleep 1.5
echo "  reactions sent by a pick then Back: $("${ADB[@]}" logcat -d -s KosmosFixture | grep -c 'react emoji=') (expect 1)"; sleep 8
echo "  after a pick then Back (expect no, YES):"; snap after-pick-back; has after-pick-back "Reactions"; has after-pick-back "Dana"
"${ADB[@]}" shell settings put global animator_duration_scale 1
# More with the keyboard up: it lowers the keyboard first (the iPhone's MessageActionsHost).
tapDesc "Message Dana"; sleep 1.5; echo "keyboard before More: $("${ADB[@]}" shell dumpsys input_method | grep -o 'mInputShown=[a-z]*' | head -1) (expect true)"
longText "Dana: Here are the two drafts for the December newsletter."; tapDesc "More reactions"; sleep 1.5; snap keyboard-more
echo "keyboard with More open: $("${ADB[@]}" shell dumpsys input_method | grep -o 'mInputShown=[a-z]*' | head -1) (expect false)"; has keyboard-more "Done"
tapText "Done"; sleep 1
"${ADB[@]}" shell cmd uimode night yes; sleep 2
launch --es show reactions; sw; longText "Dana: Here are the two drafts for the December newsletter."; tapDesc "More reactions"; sleep 1.5; snap dark-more
"${ADB[@]}" shell input keyevent 4; sleep 1; "${ADB[@]}" shell cmd uimode night no
"${ADB[@]}" shell settings put system font_scale 1.5; sleep 2
launch --es show reactions; sw; longText "Dana: Here are the two drafts for the December newsletter."; snap large-menu
echo "large menu (expect YES):"; has large-menu "More reactions"
tapDesc "More reactions"; sleep 1.5; snap large-more; echo "large sheet (expect YES, YES):"; has large-more "Done"; has large-more "React with 😀"
"${ADB[@]}" shell input keyevent 4; sleep 1
"${ADB[@]}" shell settings put system font_scale 1.0
echo "FATAL=$("${ADB[@]}" logcat -d | grep -c 'FATAL EXCEPTION')"
"${ADB[@]}" emu kill; sleep 3; kill $EPID 2>/dev/null
echo "STEPS_FAILED=$(cat $OUT/failed 2>/dev/null | wc -l | tr -d ' ')"
echo DONE
