#!/bin/zsh
set -u
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/android" || exit 1   # this checkout, wherever it is
unset KOSMOS_AGENT_TOKEN
echo "AT $(git rev-parse --short=10 HEAD) dirty=$(git status --porcelain | grep -v '^?? .kotlin' | wc -l | tr -d ' ')"
SDK=/opt/homebrew/share/android-commandlinetools
OUT=${1:?usage: run.sh <output folder for the shots and dumps>}
mkdir -p "$OUT"
# Never read an earlier run's dump. find, not a zsh (N) glob, so the pre-PR check that parses every script with bash
# can read this one too.
find "$OUT" -maxdepth 1 -type f \( -name wrong -o -name '*.xml' -o -name '*.png' -o -name '*.raw' \) -delete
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
import html  # the dump writes emoji past U+FFFF as &#NNN;
try: x=html.unescape(open(sys.argv[1]).read())
except OSError: x=''
if '<node' not in x:  # a missing or empty dump is a wrong answer, never a quiet "no"
    print("  %-50s DUMP MISSING  WRONG" % sys.argv[2][:50]); open(sys.argv[4],'a').write(sys.argv[1]+": no dump\n"); sys.exit()
hits=[n for n in re.findall(r'<node [^>]*>',x) if sys.argv[2] in (re.search(r' text="([^"]*)"',n).group(1)+'|'+re.search(r'content-desc="([^"]*)"',n).group(1)+'|'+(re.search(r'state-description="([^"]*)"',n).group(1) if 'state-description' in n else ''))]
got="YES" if hits else "no"
print("  %-50s %-3s (expect %s)%s" % (sys.argv[2][:50], got, sys.argv[3], "" if got==sys.argv[3] else "  WRONG"))
if got!=sys.argv[3]: open(sys.argv[4],'a').write(sys.argv[1]+": "+sys.argv[2]+"\n")
PY2
}
tapText() { dump tap; b=$(at tap "$1"); echo "tap '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input tap ${=b}; sleep 1.5; }
longText() { dump tap; b=$(at tap "$1"); echo "long press '$1' at $b"; [ "$b" = NONE ] && return 1; "${ADB[@]}" shell input swipe ${=b} ${=b} 900; sleep 1.5; }
# Bounds of the first node whose content-desc holds $2 in dump $1: "x1 y1 x2 y2", or NONE.
box() { python3 - "$OUT/$1.xml" "$2" <<'PY2'
import sys,re,html
try: x=open(sys.argv[1]).read()
except OSError: x=''
for n in re.findall(r'<node [^>]*>',x):
    d=html.unescape(re.search(r'content-desc="([^"]*)"',n).group(1))
    if sys.argv[2] in d: print(*re.findall(r'\d+',re.search(r'bounds="([^"]+)"',n).group(1))); break
else: print("NONE")
PY2
}
# A raw capture of the screen, to compare one region's pixels (a whole-screen compare would see the clock tick).
raw() { "${ADB[@]}" exec-out screencap > "$OUT/$1.raw"; }
# same <a> <b> <x1 y1 x2 y2>: whether two raw captures hold the same pixels inside the box.
same() { python3 - "$OUT/$1.raw" "$OUT/$2.raw" $3 $4 $5 $6 <<'PY2'
import sys,struct
def rows(p,x1,y1,x2,y2):
    b=open(p,'rb').read(); w,h=struct.unpack('<II',b[:8]); off=len(b)-w*h*4
    return [b[off+(y*w+x1)*4:off+(y*w+x2)*4] for y in range(y1,y2)]
x1,y1,x2,y2=map(int,sys.argv[3:7])
print("same" if rows(sys.argv[1],x1,y1,x2,y2)==rows(sys.argv[2],x1,y1,x2,y2) else "changed")
PY2
}
# expect <what> <got> <want>: one more counted check.
expect() { if [ "$2" = "$3" ]; then echo "  $1: $2 (expect $3)"; else echo "  $1: $2 (expect $3)  WRONG"; echo "$1" >> $OUT/wrong; fi; }
WIDTH=$("${ADB[@]}" shell wm size | grep -o '[0-9]*x' | head -1 | tr -d x)
launch --es show tables; snap tables
echo "tables:"
has tables "Table: Draft, Pages, Ready. Draft: Short, Pages: 2, Ready: yes. Draft: Long, Pages: 4, Ready: not yet" YES
has tables "The two drafts, side by side:" YES
has tables "Table: Section, What changes, Who, When, Status. Section: Intro" YES
has tables "| Draft |" no
has tables "*side by side*" no
# One TalkBack stop for the table bubble, with who wrote it and when first (Chat.bubbleSpoken), never a second one.
python3 - "$OUT/tables.xml" "$OUT/wrong" <<'PY2'
import sys,re,html
try: x=open(sys.argv[1]).read()
except OSError: x=''
ds=[html.unescape(re.search(r'content-desc="([^"]*)"',n).group(1)) for n in re.findall(r'<node [^>]*>',x)]
hits=[d for d in ds if 'Table: Draft' in d]
ok = len(hits)==1 and hits[0].startswith('Dana, ')
print("  nodes saying the narrow table: %d, first words %r (expect 1, starting 'Dana, ')%s" % (len(hits), hits[0][:24] if hits else None, "" if ok else "  WRONG"))
if not ok: open(sys.argv[2],'a').write("tables: one stop with who and when\n")
PY2
# The wide table's bubble stays within the bubble's widest (78% of the screen); it scrolls instead of widening.
B=$(box tables "Table: Section"); echo "  wide bubble bounds: $B (screen $WIDTH)"
if [ "$B" != NONE ]; then
  set -- ${=B}
  expect "wide bubble within 78% of the screen" $(( ($3 - $1) * 100 <= WIDTH * 79 )) 1
  raw wide-before; Y=$(( ($2 + $4) / 2 )); "${ADB[@]}" shell input swipe $(( $3 - 30 )) $Y $(( $1 + 30 )) $Y 400; sleep 1.5
  raw wide-after; snap tables-scrolled
  expect "a sideways swipe on the wide table moves it" $(same wide-before wide-after $1 $2 $3 $4) changed
else echo "wide" >> $OUT/wrong; fi
# Control: the same swipe on the narrow table (it fits, so nothing moves).
launch --es show tables; snap tables-again
N=$(box tables-again "Table: Draft"); if [ "$N" != NONE ]; then set -- ${=N}; Y=$(( ($2 + $4) / 2 ))
  raw narrow-before; "${ADB[@]}" shell input swipe $(( $3 - 30 )) $Y $(( $1 + 30 )) $Y 400; sleep 1.5
  raw narrow-after; snap narrow-swiped
  expect "the same swipe on the narrow table moves nothing" $(same narrow-before narrow-after $1 $2 $3 $4) same
else echo "narrow" >> $OUT/wrong; fi
# A table message still sending: one TalkBack stop, the row's long-pressable Box, carrying the table's words (round 5).
launch --es show tablesending; snap tablesending
echo "sending:"
python3 - "$OUT/tablesending.xml" "$OUT/wrong" <<'PY2'
import sys,re,html
try: x=open(sys.argv[1]).read()
except OSError: x=''
# Compose puts a merging node's description on a stand-in child with the same bounds (SemanticsNode.emitFakeNodes), which
# TalkBack reads as the parent's: so the words are on the long-pressable Box itself or on a child exactly its size.
nodes=re.findall(r'<node [^>]*>',x)
bounds=lambda n: re.search(r'bounds="([^"]+)"',n).group(1)
ns=[n for n in nodes if 'Table: Day' in html.unescape(re.search(r'content-desc="([^"]*)"',n).group(1))]
press=[bounds(n) for n in nodes if 'long-clickable="true"' in n]
on_box = len(ns)==1 and ('long-clickable="true"' in ns[0] or bounds(ns[0]) in press)
# And it says who first, as its kept row will (Chat.pendingSpoken, #10578): "You: The rooms: ...".
said = html.unescape(re.search(r'content-desc="([^"]*)"',ns[0]).group(1)) if ns else ''
ok = on_box and said.startswith('You')
print("  nodes saying the sending table: %d, on the long-pressable Box %s, first words %r (expect 1, True, 'You')%s" % (len(ns), on_box, said[:20], "" if ok else "  WRONG"))
if not ok: open(sys.argv[2],'a').write("tablesending: one long-pressable stop\n")
PY2
# Six maximum-size tables (10,000 characters each): the launch time to first draw against the same launch of the two
# small tables (the control, three launches each, the fastest kept), then frame times while scrolling through them and
# back. Judged: the big ones may add at most 500 ms to the first draw (the iPhone's own bad case was 260 ms to draw one
# table and 470 ms to speak it, before it kept its readings, and the first draw reads both).
total() { "${ADB[@]}" shell am force-stop io.kosmos.app; sleep 1
  "${ADB[@]}" shell am start -W -n $FIX --es show $1 | grep -o 'TotalTime: [0-9]*' | grep -o '[0-9]*'; }
best() { local m=999999 t; for k in 1 2 3; do t=$(total $1); [ -n "$t" ] && [ "$t" -lt "$m" ] && m=$t; sleep 2; done; echo $m; }
SMALL=$(best tables); BIG=$(best bigtable)
echo "  first draw: small tables ${SMALL} ms, six maximum-size tables ${BIG} ms (fastest of three each)"
expect "maximum-size tables add at most 500 ms to the first draw" $(( BIG - SMALL <= 500 && BIG < 999999 )) 1
sleep 3
snap bigtable; has bigtable "Table: Item, Owner, Due, State, Notes" YES
"${ADB[@]}" shell dumpsys gfxinfo io.kosmos.app reset >/dev/null
H=$("${ADB[@]}" shell wm size | grep -o 'x[0-9]*' | head -1 | tr -d x)
for k in 1 2 3 4 5 6; do "${ADB[@]}" shell input swipe $(( WIDTH / 2 )) $(( H / 3 )) $(( WIDTH / 2 )) $(( H * 3 / 4 )) 300; sleep 0.7; done
for k in 1 2 3 4 5 6; do "${ADB[@]}" shell input swipe $(( WIDTH / 2 )) $(( H * 3 / 4 )) $(( WIDTH / 2 )) $(( H / 3 )) 300; sleep 0.7; done
"${ADB[@]}" shell dumpsys gfxinfo io.kosmos.app | grep -E 'Total frames rendered|Janky frames|50th percentile|90th percentile|99th percentile' | head -5 | sed 's/^/  /'
# tablelinks-8046: the last big table's links in their sheet (each its own stop, named by its site), closed by Done.
launch --es show linkssheet; sleep 2; snap linkssheet
echo "links sheet:"; has linkssheet "Open link 1 to x.example: a link" YES; has linkssheet "Open link 2 to x.example: a link" YES
tapText Done; dump linkssheet-done; has linkssheet-done "Open link 1 to x.example: a link" no
"${ADB[@]}" shell cmd uimode night yes; sleep 2
launch --es show tables; snap dark-tables
"${ADB[@]}" shell cmd uimode night no
"${ADB[@]}" shell settings put system font_scale 1.5; sleep 2
launch --es show tables; snap large-tables
echo "large:"; has large-tables "Table: Draft, Pages, Ready" YES
"${ADB[@]}" shell settings put system font_scale 1.0
"${ADB[@]}" logcat -d > $OUT/logcat.txt   # kept, to read a check that went wrong
echo "FATAL=$("${ADB[@]}" logcat -d | grep -c 'FATAL EXCEPTION')"
"${ADB[@]}" emu kill; sleep 3; kill $EPID 2>/dev/null
echo "CHECKS_WRONG=$(cat $OUT/wrong 2>/dev/null | wc -l | tr -d ' ')"
echo DONE
