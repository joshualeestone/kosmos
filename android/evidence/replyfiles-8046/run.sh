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
echo "APK built $(date -r $APK '+%F %T'); head committed $(git log -1 --format=%cd --date=format:'%F %T')"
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
import html; x=html.unescape(open(sys.argv[1]).read())  # the dump writes emoji past U+FFFF as &#NNN;
hits=[n for n in re.findall(r'<node [^>]*>',x) if sys.argv[2] in (re.search(r' text="([^"]*)"',n).group(1)+'|'+re.search(r'content-desc="([^"]*)"',n).group(1)+'|'+(re.search(r'state-description="([^"]*)"',n).group(1) if 'state-description' in n else ''))]
got="YES" if hits else "no"
print("  %-50s %-3s (expect %s)%s" % (sys.argv[2][:50], got, sys.argv[3], "" if got==sys.argv[3] else "  WRONG"))
if got!=sys.argv[3]: open(sys.argv[4],'a').write(sys.argv[1]+": "+sys.argv[2]+"\n")
PY2
}
tapText() { dump tap; b=$(at tap "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input tap ${=b}; sleep 1.5; }
longText() { dump tap; b=$(at tap "$1"); echo "long press '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input swipe ${=b} ${=b} 900; sleep 1.5; }
# Dana's message with files answering the person's first message: the line above its words and cards.
launch --es show replyfiles; snap replyfiles
echo "reply line over files:"; has replyfiles "Answers You: Please draft the December newsletter." YES; has replyfiles "Newsletter December.pdf" YES
# The same message answering nothing (show files): no line.
launch --es show files; snap files-plain
echo "no reply (control):"; has files-plain "Answers You: Please draft the December newsletter." no; has files-plain "Newsletter December.pdf" YES
# Right under its original (the person's "Send it to the printer too."): the line is left out on screen, a 1 dp node that
# only speaks, as for any reply there.
launch --es show replyfilesunder; snap under
echo "right under its original:"; has under "Answers You: Send it to the printer too." YES
python3 - "$OUT/under.xml" "$OUT/wrong" <<'PY2'
import sys,re,html
x=open(sys.argv[1]).read()
hs=[int(b[3])-int(b[1]) for n in re.findall(r'<node [^>]*>',x) if 'Answers You: Send it to the printer too.' in html.unescape(re.search(r'content-desc="([^"]*)"',n).group(1)) for b in [re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n).group(1))]]
ok = bool(hs) and max(hs) <= 3
print("  the line's height in px: %s (expect at most 3: spoken, not drawn)%s" % (hs, "" if ok else "  WRONG"))
if not ok: open(sys.argv[2],'a').write("under: line drawn\n")
PY2
"${ADB[@]}" shell cmd uimode night yes; sleep 2
launch --es show replyfiles; snap dark-replyfiles
"${ADB[@]}" shell cmd uimode night no
"${ADB[@]}" shell settings put system font_scale 1.5; sleep 2
launch --es show replyfiles; snap large-replyfiles
echo "large:"; has large-replyfiles "Answers You: Please draft the December newsletter." YES
"${ADB[@]}" shell settings put system font_scale 1.0
"${ADB[@]}" logcat -d > $OUT/logcat.txt   # kept, to read a check that went wrong
echo "FATAL=$("${ADB[@]}" logcat -d | grep -c 'FATAL EXCEPTION')"
"${ADB[@]}" emu kill; sleep 3; kill $EPID 2>/dev/null
echo "CHECKS_WRONG=$(cat $OUT/wrong 2>/dev/null | wc -l | tr -d ' ')"
echo DONE
