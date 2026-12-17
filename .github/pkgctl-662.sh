#!/bin/bash
# kosmos#662 control: does Safari on this hosted Mac draw a page at all? A plain page, then main's installing.html, no install.
OUT="$RUNNER_TEMP/seen"; P="$RUNNER_TEMP/p"; mkdir -p "$OUT" "$P"
printf '<!doctype html><html><body style="font:40px -apple-system;background:#fff"><h1>CONTROL PAGE</h1><p>plain text</p></body></html>' > "$P/plain.html"
cp install/pkg-scripts/installing.html "$P/installing.html"
echo "mac: $(sw_vers -productVersion) $(uname -m)"
open -a Safari "$P/plain.html"; sleep 8; screencapture -x -t jpg "$OUT/plain.jpg"
osascript -e 'tell application "Safari" to quit' 2>&1; sleep 3
open -a Safari "$P/installing.html"
for i in 1 2 3 4 5 6 7 8 9 10; do sleep 2; screencapture -x -t jpg "$OUT/inst-$i.jpg"; done
osascript -e 'tell application "System Events" to tell process "Safari" to get entire contents of front window' 2>&1 | tr ',' '\n' | grep -iE "static text|Installing|control" | head -12 | tee "$OUT/seen.txt"
