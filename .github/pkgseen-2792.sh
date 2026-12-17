#!/bin/bash
# kosmos#2792 and kosmos#662, one time, on GitHub's throwaway Macs: open the PUBLISHED Kosmos.pkg in Apple's Installer
# as a person does, press its buttons, and photograph the screen every 2 seconds.
OUT="$RUNNER_TEMP/seen"; mkdir -p "$OUT"
PKG="$RUNNER_TEMP/Kosmos.pkg"
T0=$(date +%s)
say() { echo "[$(( $(date +%s) - T0 ))s] $*" | tee -a "$OUT/log.txt"; }

say "mac: $(sw_vers -productVersion) $(uname -m), account has had Kosmos: $([ -e "$HOME/.local/share/kosmos" ] && echo yes || echo no)"
curl -sSfL -o "$PKG" https://installkosmos.com/dist/Kosmos.pkg || exit 1
say "package $(shasum -a 256 "$PKG" | cut -d' ' -f1)"
curl -sSf https://installkosmos.com/dist/latest.json | sed -n 's/.*"version":"\([^"]*\)".*/release \1/p' | tee -a "$OUT/log.txt"

( while [ ! -e "$OUT/stop" ]; do
    n=$(printf '%04d' $(( $(date +%s) - T0 )))
    /usr/sbin/screencapture -x -t jpg "$OUT/s$n.jpg" 2>>"$OUT/shot.err"
    sleep 2
  done ) &
SHOTS=$!

# What the Installer's front window holds. Errors are printed, never swallowed.
words() {
  /usr/bin/osascript 2>&1 <<'OSA'
tell application "System Events" to tell process "Installer"
  set out to "windows: " & (count of windows)
  try
    set out to out & linefeed & "buttons: " & (name of every button of window 1 as text)
  on error m
    set out to out & linefeed & "buttons error: " & m
  end try
  try
    set out to out & linefeed & "sheet: " & (value of every static text of sheet 1 of window 1 as text) & " / " & (name of every button of sheet 1 of window 1 as text)
  end try
  return out
end tell
OSA
}
press() {   # 1 = by name, 2 = Return key, 3 = click the place where Continue / Install is (bottom right)
  case "$1" in
    1) /usr/bin/osascript -e 'tell application "System Events" to tell process "Installer"' -e 'set frontmost to true' -e "click button \"$2\" of window 1" -e 'end tell' 2>&1 ;;
    2) /usr/bin/osascript -e 'tell application "System Events"' -e 'tell process "Installer" to set frontmost to true' -e 'key code 36' -e 'end tell' 2>&1 ;;
    3) /usr/bin/osascript -e 'tell application "System Events"' -e 'tell process "Installer"' -e 'set frontmost to true' -e 'set {x, y} to position of window 1' -e 'set {w, h} to size of window 1' -e 'end tell' -e 'click at {x + w - 58, y + h - 26}' -e 'end tell' 2>&1 ;;
  esac
}
started() { sudo grep -aE "resolve_install_user|Kosmos: install page" /var/log/install.log 2>/dev/null | grep -q .; }
ended() { sudo grep -aE 'Installed "Kosmos"|Install failed|PackageKit: Install Failed' /var/log/install.log 2>/dev/null | grep -q .; }

open "$PKG"; sleep 10
say "$(words)"
for round in 1 2 3 4 5 6 7 8 9 10 11 12; do
  started && break
  case $(( (round - 1) % 4 )) in
    0) say "Continue by name: $(press 1 Continue)" ;;
    1) say "Install by name: $(press 1 Install)" ;;
    2) say "Return key: $(press 2)" ;;
    3) say "click in place: $(press 3)" ;;
  esac
  sleep 5
  say "$(words)"
done
started && say "THE INSTALL STEP IS RUNNING" || say "the install step never started"
while started && ! ended && [ $(( $(date +%s) - T0 )) -lt "${LIMIT:-600}" ]; do sleep 1; done
ended && say "THE INSTALL STEP ENDED"
sleep 45   # what the screen does after the ending
say "$(words)"
touch "$OUT/stop"; wait "$SHOTS"
say "installed: $(sed -n 1p "$HOME/.local/share/kosmos/VERSION" 2>/dev/null || echo none)"
sudo grep -aE "Kosmos|kosmos|resolve_install_user" /var/log/install.log | grep -av " Env: " | tail -80 > "$OUT/install-log.txt"
say "board job keeps the dead count address: $(grep -c 'http://127.0.0.1:9/api/created' "$HOME"/Library/LaunchAgents/*kosmos*.plist 2>/dev/null | tr '\n' ' ')"
echo "shots: $(ls "$OUT" | grep -c '\.jpg$')"
exit 0
