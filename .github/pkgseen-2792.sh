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

# Every word in the Installer's windows and sheets, and its buttons with whether they can be pressed.
words() {
  /usr/bin/osascript 2>&1 <<'OSA'
tell application "System Events"
  if not (exists process "Installer") then return "NO INSTALLER PROCESS"
  set out to ""
  tell process "Installer"
    repeat with w in windows
      set out to out & "WINDOW " & (name of w as text) & linefeed
      repeat with e in (entire contents of w)
        try
          set r to role of e as text
          if r is "AXButton" then
            set out to out & "  BUTTON " & (title of e as text) & " enabled=" & (enabled of e as text) & linefeed
          else if r is "AXStaticText" or r is "AXTextArea" then
            set out to out & "  TEXT " & (value of e as text) & linefeed
          end if
        end try
      end repeat
    end repeat
  end tell
  return out
end tell
OSA
}
# Press the first enabled button with one of these names, wherever it is in the Installer.
press() {
  /usr/bin/osascript - "$@" 2>&1 <<'OSA'
on run names
  tell application "System Events" to tell process "Installer"
    set frontmost to true
    repeat with w in windows
      repeat with e in (entire contents of w)
        try
          if (role of e as text) is "AXButton" and (enabled of e) then
            if names contains (title of e as text) then
              set t to title of e as text
              click e
              return "pressed " & t
            end if
          end if
        end try
      end repeat
    end repeat
  end tell
  return "nothing to press"
end run
OSA
}

open "$PKG"
last=""; pressed_install=0; LIMIT=${LIMIT:-600}
while [ $(( $(date +%s) - T0 )) -lt "$LIMIT" ]; do
  sleep 4
  w=$(words)
  if [ "$w" != "$last" ]; then say "the Installer says:"; printf '%s\n' "$w" | tee -a "$OUT/log.txt"; last=$w; fi
  case "$w" in
    *"was successful"*|*"installation failed"*|*"can’t be installed"*|*"can't be installed"*|*"cannot be installed"*)
      say "that is an ending"; break ;;
  esac
  if [ "$pressed_install" = 0 ]; then
    p=$(press Continue Install Agree); say "$p"
    case "$p" in "pressed Install") pressed_install=1; say "INSTALL PRESSED" ;; esac
  fi
done
sleep 45   # what the screen does after the ending
say "Installer at the end:"; words | tee -a "$OUT/log.txt"
touch "$OUT/stop"; wait "$SHOTS"
say "installed: $(sed -n 1p "$HOME/.local/share/kosmos/VERSION" 2>/dev/null || echo none)"
sudo grep -E "Kosmos|kosmos|resolve_install_user|arch" /var/log/install.log | tail -60 > "$OUT/install-log.txt"
echo "shots: $(ls "$OUT" | grep -c '\.jpg$')"; head -3 "$OUT/shot.err"
exit 0
