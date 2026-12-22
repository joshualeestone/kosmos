#!/bin/zsh
set -u
cd "${REPO:-$(git -C "$(dirname "$0")" rev-parse --show-toplevel)}/android" || exit 1   # the checkout this script is in, or REPO
unset KOSMOS_AGENT_TOKEN
echo "AT $(git rev-parse --short=10 HEAD) dirty=$(git status --porcelain | grep -v '^?? .kotlin' | wc -l | tr -d ' ')"
# The app is installed as built, not built here: its build time beside the head's commit time says whether it is the head's.
echo "APK built $(stat -f '%Sm' -t '%Y-%m-%d %H:%M:%S' app/build/outputs/apk/debug/app-debug.apk); head committed $(git log -1 --format=%cd --date=format:'%Y-%m-%d %H:%M:%S')"
SDK=/opt/homebrew/share/android-commandlinetools
OUT=${1:?usage: run.sh <output folder>}
mkdir -p "$OUT"; rm -f "$OUT/failed"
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
import html; x=html.unescape(open(sys.argv[1]).read())  # the dump writes emoji past U+FFFF as &#NNN;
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
# The box's words now: the EditText's text in a fresh dump.
box() { dump box; python3 - "$OUT/box.xml" <<'PY2'
import sys,re,html
x=html.unescape(open(sys.argv[1]).read())
n=[n for n in re.findall(r'<node [^>]*>',x) if 'android.widget.EditText' in n]
print(re.search(r' text="([^"]*)"',n[0]).group(1) if n else 'NO-BOX')
PY2
}
ime() { "${ADB[@]}" shell dumpsys input_method | grep -o 'mInputShown=[a-z]*' | head -1; }
launch; snap closed
echo "closed:"; has closed "Add an emoji"
tapDesc "Add an emoji"; sleep 1; snap open
echo "open:"; has open "Back to the keyboard"; for w in "😀" "😄" "🤗"; do has open "$w"; done; echo "  $(ime) (expect false)"
tapDesc "😀"; tapDesc "😄"; echo "box after two picks: [$(box)] (expect Thanks, that looks right😀😄)"
snap picked
tapDesc "Back to the keyboard"; sleep 1.5; snap typing
echo "back to typing:"; has typing "Add an emoji"; echo "  $(ime) (expect true)"
"${ADB[@]}" shell input text "ok"; sleep 1; echo "box after typing: [$(box)] (expect Thanks, that looks right😀😄ok)"
"${ADB[@]}" shell input keyevent 21; "${ADB[@]}" shell input keyevent 21; sleep 0.5
tapDesc "Add an emoji"; sleep 1; tapDesc "🤗"; echo "box after a pick with the cursor moved: [$(box)] (expect Thanks, that looks right😀😄🤗ok)"
# A selection is replaced: back to typing, select the last two characters ("ok"), then pick.
tapDesc "Back to the keyboard"; sleep 1.5; "${ADB[@]}" shell input keyevent 123; sleep 0.5
"${ADB[@]}" shell input keycombination 59 21; "${ADB[@]}" shell input keycombination 59 21; sleep 0.5
tapDesc "Add an emoji"; sleep 1; tapDesc "😎"; echo "box after a pick over a selection: [$(box)] (expect Thanks, that looks right😀😄🤗😎)"
# A tap in the box closes the panel and brings the keyboard back; then the panel is opened again for Back.
dump tapbox; b=$(python3 - "$OUT/tapbox.xml" <<'PY2'
import sys,re
x=open(sys.argv[1]).read()
n=[n for n in re.findall(r'<node [^>]*>',x) if 'android.widget.EditText' in n]
a=list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n[0]).group(1)))) if n else None
print((a[0]+a[2])//2,(a[1]+a[3])//2) if a else print('NONE')
PY2
); echo "tap the box at $b"; [ "$b" != NONE ] && "${ADB[@]}" shell input tap ${=b}; sleep 1.5; snap tapped-box
echo "a tap in the box (expect YES, no):"; has tapped-box "Add an emoji"; has tapped-box "Back to the keyboard"; echo "  $(ime) (expect true)"
# Search taking the keyboard closes the panel; Back puts the search away; then the panel is opened again for Back.
tapDesc "Add an emoji"; sleep 1; tapDesc "Search this conversation"; sleep 1.5; snap search-open
echo "search opened over the panel (expect YES, no):"; has search-open "Add an emoji"; has search-open "Back to the keyboard"; echo "  $(ime) (expect true)"
# Back until the search row is gone (the first may only lower the keyboard), never past the chat itself.
# (the search row is a second EditText above the box's own)
edits() { dump sr; grep -o 'class="android.widget.EditText"' $OUT/sr.xml | wc -l | tr -d ' '; }
for i in 1 2; do [ "$(edits)" = 1 ] && break; "${ADB[@]}" shell input keyevent 4; sleep 1; done
echo "  text fields once search is put away: $(edits) (expect 1)"
tapDesc "Add an emoji"; sleep 1
"${ADB[@]}" shell input keyevent 4; sleep 1; snap back
# The keyboard symbol is the panel's own (the box's words hold emoji too, so an emoji says nothing here).
echo "Back closes the panel, not the chat (expect YES, YES, no):"; has back "Add an emoji"; has back "Dana"; has back "Back to the keyboard"
"${ADB[@]}" shell input keyevent 4; sleep 1
"${ADB[@]}" shell cmd uimode night yes; sleep 2
launch; tapDesc "Add an emoji"; sleep 1; snap dark-open
"${ADB[@]}" shell cmd uimode night no
"${ADB[@]}" shell settings put system font_scale 1.5; sleep 2
launch; tapDesc "Add an emoji"; sleep 1; snap large-open
echo "large:"; has large-open "😀"; has large-open "Back to the keyboard"
"${ADB[@]}" shell settings put system font_scale 1.0
# Since kosmos#11678 a rotation no longer makes the activity again, so on a later build this step no longer reaches the
# saved-state path it was written for, and nor does a light/dark switch; a system text-size change does
# (settings put system font_scale 1.3, then 1.0).
"${ADB[@]}" shell settings put system user_rotation 1; "${ADB[@]}" shell settings put system accelerometer_rotation 0; sleep 3
snap rotated; echo "rotated:"; has rotated "Back to the keyboard"
# A 3-button bar in landscape sits at the side: the box and the panel keep clear of it.
"${ADB[@]}" shell cmd overlay enable com.android.internal.systemui.navbar.threebutton; sleep 4
snap rotated-3button; echo "rotated, 3-button bar:"; has rotated-3button "Back to the keyboard"
python3 - "$OUT/rotated-3button.xml" <<'PY2'
import re,sys,html
x=html.unescape(open(sys.argv[1]).read())
def b(desc):
    n=[n for n in re.findall(r'<node [^>]*>',x) if 'content-desc="'+desc+'"' in n]
    return list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n[0]).group(1)))) if n else None
k=b("Back to the keyboard"); nav=[list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n).group(1)))) for n in re.findall(r'<node [^>]*>',x) if 'com.android.systemui' in n and 'navigation_bar' in n]
print("  keyboard symbol bounds", k, "nav bar nodes", nav[:1])
PY2
"${ADB[@]}" shell cmd overlay enable com.android.internal.systemui.navbar.gestural; sleep 2
"${ADB[@]}" shell settings put system user_rotation 0; sleep 2
echo "FATAL=$("${ADB[@]}" logcat -d | grep -c 'FATAL EXCEPTION')"
"${ADB[@]}" emu kill; sleep 3; kill $EPID 2>/dev/null
echo "STEPS_FAILED=$(cat $OUT/failed 2>/dev/null | wc -l | tr -d ' ')"
echo DONE
