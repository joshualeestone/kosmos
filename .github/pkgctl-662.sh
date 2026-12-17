#!/bin/bash
# kosmos#662 control on macOS 26: does Safari here draw text at all, and is the installing page blank only with its scripts?
OUT="$RUNNER_TEMP/seen"; P="$RUNNER_TEMP/p"; mkdir -p "$OUT" "$P"
printf '<!doctype html><html><head><title>Plain</title></head><body style="font:40px -apple-system;background:#fff"><h1>CONTROL PAGE</h1><p>plain text</p></body></html>' > "$P/plain.html"
cp install/pkg-scripts/installing.html "$P/installing.html"
python3 -I -c 'import re,sys; s=open(sys.argv[1]).read(); open(sys.argv[2],"w").write(re.sub(r"<script>.*?</script>", "", s, flags=re.S))' "$P/installing.html" "$P/noscript.html"
echo "mac: $(sw_vers -productVersion) $(uname -m)"; grep -c "<script>" "$P/installing.html" "$P/noscript.html"
open -a Safari; sleep 10
for pg in plain noscript installing; do
  osascript -e "tell application \"Safari\" to set URL of front document to \"file://$P/$pg.html\"" 2>&1
  sleep 10; screencapture -x -t jpg "$OUT/$pg.jpg"
  osascript -e 'tell application "Safari" to get name of front document' 2>&1 | sed "s/^/$pg title: /"
done
