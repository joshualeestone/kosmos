#!/bin/zsh
# kosmos#12088: a touch deep in a long chat message must reach it: a plain tap on a link there opens it, and with TalkBack
# on, one touch gives the message focus.
# Starts its own read-only emulator and builds nothing (run ./gradlew :app:assembleDebug first; it refuses an APK older
# than any of the app's main or debug sources or build files, or uncommitted changes to them). The taps run first, with TalkBack off (`adb shell input tap`). Then it roots its adbd and switches
# TalkBack on: a TalkBack touch is written to the emulator's touch device, because `adb shell input tap` goes around
# TalkBack and presses what it lands on. Each TalkBack case launches the fixture fresh, touches Back (the control: focus
# must go there), then touches the message once; focus is read from TalkBack's green box in a screenshot and counts only if
# that box holds the touched point, is at least 1,000 px tall and narrower than the screen (a bubble is at most 78% of
# its width; the list is all of it). Ends with CHECKS_RUN=<n> CHECKS_WRONG=<n>, and exits 1 unless all 7 ran and none
# was wrong.
set -u
HERE=${0:A:h}
OUT=${1:?usage: run.sh <new or empty output folder for the shots>}
OUT=${OUT:A}
cd "$(git -C "$HERE" rev-parse --show-toplevel)/android" || exit 1
unset KOSMOS_AGENT_TOKEN
echo "AT $(git rev-parse --short=10 HEAD) dirty=$(git status --porcelain | grep -v '^?? .kotlin' | wc -l | tr -d ' ')"
SDK=${ANDROID_SDK:-$HOME/Library/Android/sdk}
PORT=${PORT:-5594}
# Never delete anything the caller keeps there: the folder must be new or empty.
if [ -d "$OUT" ] && [ -n "$(ls -A "$OUT")" ]; then echo "$OUT is not empty: give a new or empty folder"; exit 1; fi
mkdir -p "$OUT" || exit 1
APK=app/build/outputs/apk/debug/app-debug.apk
[ -f $APK ] || { echo "no $APK: build it first"; exit 1; }
# Built from something else: a source or build file newer than the APK (a checkout rewrites file times), or app
# changes not committed (the run would be credited to HEAD).
SRC=(app/src/main app/src/debug app/build.gradle build.gradle settings.gradle gradle.properties gradle)
if [ -n "$(find $SRC -newer $APK -print -quit)" ]; then echo "a source is newer than $APK: build it again (with --rerun-tasks if Gradle says UP-TO-DATE)"; exit 1; fi
if [ -n "$(git status --porcelain -- $SRC)" ]; then echo "the app has uncommitted changes: commit them, then build"; exit 1; fi
ADB=($SDK/platform-tools/adb -s emulator-$PORT)
# The port may be another agent's emulator: never install into, drive or kill one this script did not start.
if "${ADB[@]}" get-state >/dev/null 2>&1 || lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "emulator-$PORT is already in use: not starting (it is not this script's to drive or kill)"; exit 1
fi
$SDK/emulator/emulator -avd ${AVD:-kosmos-8046} -port $PORT -read-only -no-window -no-audio -no-snapshot-save > $OUT/emu.log 2>&1 &
EPID=$!
echo "emulator pid $EPID"
# Only ever the emulator this script started: emu kill goes to the port only while that process is alive.
trap 'if kill -0 $EPID 2>/dev/null; then "${ADB[@]}" emu kill >/dev/null 2>&1; sleep 3; kill $EPID 2>/dev/null; fi' EXIT
trap 'exit 130' INT TERM HUP
booted=no
for i in {1..80}; do
  kill -0 $EPID 2>/dev/null || { echo "the emulator exited while booting (see $OUT/emu.log)"; exit 1; }
  [ "$("${ADB[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { booted=yes; break; }; sleep 4
done
[ $booted = yes ] || { echo "the emulator did not finish booting in 320 s"; exit 1; }
inst=$("${ADB[@]}" install -r $APK 2>&1 | tail -1); echo "$inst"
[[ "$inst" == Success* ]] || { echo "install failed: not testing whatever app the emulator already holds"; exit 1; }
FIX=io.kosmos.app/io.kosmos.app.chat.ChatFixtureActivity
wrong() { echo "$1" >> $OUT/wrong; }
# mine: stop before driving the port if the emulator this script started has gone (another could now hold the port).
mine() { kill -0 $EPID 2>/dev/null || { echo "the emulator this script started has exited"; exit 1; }; }
verdict() { echo "$1" >> $OUT/ran; printf '  %-30s %-8s (expect %s)%s\n' $1 $2 $3 "$([[ $2 == $3 ]] || echo '  WRONG')"; [[ $2 == $3 ]] || wrong $1; }
# tap <name> <rows> <expect OPENS|STAYS>: a plain tap on the last row's link, at the foot of a <rows>-row table.
tap1() { mine; "${ADB[@]}" shell am force-stop io.kosmos.app; "${ADB[@]}" shell am force-stop com.android.chrome
  "${ADB[@]}" shell am start -W -n $FIX --es show sizedtable --ei rows $2 --ez links true >/dev/null; sleep 4
  "${ADB[@]}" exec-out screencap -p > $OUT/$1.png
  "${ADB[@]}" shell input tap 318 1960; sleep 3
  local top=$("${ADB[@]}" shell dumpsys activity activities | grep -m1 topResumedActivity)
  verdict $1 "$([[ $top == *com.android.chrome* ]] && echo OPENS || echo STAYS)" $3; }
tap1 tap-link-table20 20 OPENS
tap1 tap-link-table83 83 OPENS
mine; "${ADB[@]}" root >/dev/null; sleep 3
for i in {1..30}; do mine; [ "$("${ADB[@]}" get-state 2>/dev/null)" = device ] && break; sleep 2; done
[ "$("${ADB[@]}" get-state 2>/dev/null)" = device ] || { echo "the emulator did not come back after adb root"; exit 1; }
"${ADB[@]}" shell pm grant com.google.android.marvin.talkback android.permission.POST_NOTIFICATIONS 2>/dev/null
"${ADB[@]}" shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService
"${ADB[@]}" shell settings put secure accessibility_enabled 1
sleep 8
# The emulator's touch device takes 0..32767 on each axis.
W=$("${ADB[@]}" shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); SW=${W%x*}; SH=${W#*x}
DEV=$("${ADB[@]}" shell getevent -lp 2>/dev/null | awk '/add device/ {d=$4} /virtio_input_multi_touch_1/ {print d; exit}' | tr -d '\r')
[ -n "$W" ] && [ -n "$DEV" ] || { echo "could not read the screen size ($W) or the touch device ($DEV)"; exit 1; }
touch1() { local x=$(( $1 * 32767 / SW )) y=$(( $2 * 32767 / SH ))
  "${ADB[@]}" shell "sendevent $DEV 3 57 7; sendevent $DEV 3 53 $x; sendevent $DEV 3 54 $y; sendevent $DEV 3 58 50; sendevent $DEV 1 330 1; sendevent $DEV 0 0 0; sleep 0.2; sendevent $DEV 3 53 $((x+30)); sendevent $DEV 0 0 0; sleep 0.4; sendevent $DEV 3 57 -1; sendevent $DEV 1 330 0; sendevent $DEV 0 0 0"; }
# box <png>: TalkBack's focus box as "x1 y1 x2 y2", or NONE.
box() { local o; o=$(python3 -I $HERE/focusbox.py $1) || o=NO-READ; print -r -- ${o%% n=*}; }
# talk1 <name> <y> <expect FOCUS|MISS> <fixture extras...>
talk1() { local name=$1 y=$2 want=$3; shift 3; mine
  "${ADB[@]}" shell am force-stop io.kosmos.app; "${ADB[@]}" shell am start -W -n $FIX "$@" >/dev/null; sleep 4
  touch1 70 135; sleep 2; "${ADB[@]}" exec-out screencap -p > $OUT/$name-back.png
  touch1 400 $y; sleep 2.5; "${ADB[@]}" exec-out screencap -p > $OUT/$name.png
  local back=$(box $OUT/$name-back.png) got=$(box $OUT/$name.png) r=MISS
  # Back's box on the kosmos-8046 screen (1080x2400 at 420 dpi); another screen size reads NO-CONTROL.
  if [[ "$back" == NO-READ || "$got" == NO-READ ]]; then r=NO-READ
  elif [[ "$back" != "6 70 130 194" ]]; then r=NO-CONTROL
  elif [[ "$got" != NONE ]]; then
    local b=(${=got}); (( b[1] <= 400 && 400 <= b[3] && b[2] <= y && y <= b[4] && b[4] - b[2] >= 1000 && b[3] - b[1] < SW - 20 )) && r=FOCUS
  fi
  verdict "$name y=$y" $r $want; }
talk1 plain60 1000 FOCUS --es show tallplain --ei lines 60
talk1 plain176 1000 FOCUS --es show tallplain --ei lines 176
talk1 plain200 1500 FOCUS --es show tallplain --ei lines 200
talk1 table83 1000 FOCUS --es show sizedtable --ei rows 83 --ez links true
talk1 table83nolinks 500 FOCUS --es show sizedtable --ei rows 83 --ez links false
RAN=$( [ -f $OUT/ran ] && wc -l < $OUT/ran | tr -d ' ' || echo 0); WRONG=$( [ -f $OUT/wrong ] && wc -l < $OUT/wrong | tr -d ' ' || echo 0)
echo "CHECKS_RUN=$RAN CHECKS_WRONG=$WRONG"
[ "$RAN" = 7 ] && [ "$WRONG" = 0 ]
