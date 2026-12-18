#!/bin/bash
# kosmos#2792, one time, on a hosted Intel Mac with macOS 26: the served Kosmos.pkg opened a blank Installer window there
# (no text, no sheet, no window that System Events can see), and its log stops before the installation check. Is the
# check the cause? Open four builds of the same served package, one after another, and record what each one shows:
#   A  the served package, signed, as downloaded
#   B  the same package expanded and flattened again, unsigned, nothing changed (separates signing from content)
#   C  B with the check's function made to return true at once (the check runs, refuses nothing)
#   D  B with the installation-check element removed (no check at all)
# If D shows the Welcome page and A to C stay blank, the check is the cause.
OUT="$RUNNER_TEMP/seen"; mkdir -p "$OUT"; W="$RUNNER_TEMP/ctl"; mkdir -p "$W"
say() { echo "$*" | tee -a "$OUT/log.txt"; }
say "mac: $(sw_vers -productVersion) $(uname -m); hw.machine=$(sysctl -n hw.machine) hw.optional.arm64=$(sysctl -n hw.optional.arm64 2>/dev/null || echo none)"
curl -sSfL -o "$W/A.pkg" https://installkosmos.com/dist/Kosmos.pkg || exit 1
say "A package $(shasum -a 256 "$W/A.pkg" | cut -d' ' -f1)"
pkgutil --expand "$W/A.pkg" "$W/x" || exit 1
D="$W/x/Distribution"; cp "$D" "$W/Distribution.orig"
grep -c 'installation-check' "$D" | sed 's/^/installation-check elements: /' | tee -a "$OUT/log.txt"
pkgutil --flatten "$W/x" "$W/B.pkg" || exit 1
perl -0pi -e 's/function needsAppleSilicon\(\) \{/function needsAppleSilicon() { return true;/' "$D"
grep -q 'function needsAppleSilicon() { return true;' "$D" || { say "C: the function was not rewritten"; exit 1; }
pkgutil --flatten "$W/x" "$W/C.pkg" || exit 1
cp "$W/Distribution.orig" "$D"
perl -0pi -e 's/\s*<installation-check script="needsAppleSilicon\(\)"\/>//' "$D"
[ "$(grep -c 'installation-check' "$D")" = 0 ] || { say "D: the element was not removed"; exit 1; }
pkgutil --flatten "$W/x" "$W/D.pkg" || exit 1

look() {
  /usr/bin/osascript 2>&1 <<'OSA'
tell application "System Events" to tell process "Installer"
  set out to "windows: " & (count of windows)
  try
    set out to out & " | texts: " & (value of every static text of window 1 as text)
  end try
  try
    set out to out & " | sheet: " & (value of every static text of sheet 1 of window 1 as text)
  end try
  return out
end tell
OSA
}
for v in D C B A; do
  sudo killall Installer 2>/dev/null; sleep 3
  m=$(sudo wc -l < /var/log/install.log)
  open "$W/$v.pkg"
  for t in 5 15 30; do
    sleep $(( t == 5 ? 5 : t == 15 ? 10 : 15 ))
    screencapture -x -t jpg "$OUT/$v-${t}s.jpg"
  done
  say "$v at 30s: $(look | tr '\n' ' ' | cut -c1-300)"
  sudo tail -n +"$((m + 1))" /var/log/install.log | grep -a "Installer\[" | grep -av " Env: " | cut -d: -f4- | cut -c1-200 | tail -6 | sed "s/^/  $v log:/" | tee -a "$OUT/log.txt"
done
sudo killall Installer 2>/dev/null
exit 0
