#!/bin/bash
# kosmos#9362 (never merge): the twenty-writer arm in a loop, with the log kept on a miss.
set -u; . tools/lib/cut-guard.sh; N=$1; miss=0
for r in $(seq 1 "$N"); do
  MB="$(mktemp -d)"; export TRACE="$MB/trace"; for _i in $(seq 1 490); do echo "E pad$_i 1"; done > "$MB/beside-runs.log"
  bwp=""; for _w in $(seq 1 20); do ( for _j in $(seq 1 15); do KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end "w${_w}x${_j}"; done ) 2>>"$MB/err" & bwp="$bwp $!"; done
  dead=""; for p in $bwp; do wait "$p" || dead="$dead $p"; done
  KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end fold-before-count
  nw="$(awk '$1=="E" && $2 ~ /^w[0-9]+x[0-9]+$/ {s[$2]=1} END {n=0; for (k in s) n++; print n}' "$MB/beside-runs.log")"
  un="$(grep -cE '^E unnamed' "$MB/beside-runs.log")"; odd="$(grep -vE '^E (pad[0-9]+|w[0-9]+x[0-9]+|fold-before-count|unnamed) [0-9]+$' "$MB/beside-runs.log" | head -3)"
  if [ "$nw" != 300 ] || [ -n "$odd" ]; then miss=$((miss+1)); m=""; for _w in $(seq 1 20); do for _j in $(seq 1 15); do grep -q "^E w${_w}x${_j} " "$MB/beside-runs.log" || m="$m w${_w}x${_j}"; done; done
    echo "MISS run=$r nw=$nw unnamed=$un lines=$(wc -l < "$MB/beside-runs.log") missing:$m dead:${dead:-none} odd=[$odd] left=[$(ls "$MB" | tr '\n' ' ')] err=[$(sort "$MB/err" | uniq -c | head -5 | tr '\n' ';')]"; fi
  if [ "$nw" != 300 ] && [ "$miss" -le 3 ]; then for x in $m; do echo "TR-ID $x"; grep -E " $x " "$MB/trace" | head -8 | sed "s/^/TR /"; done; grep -E "BREAK|FOLD60|WRITE-NOT-SEEN" "$MB/trace" | head -10 | sed "s/^/TRX /"; grep -E "trim-" "$MB/trace" | sed "s/^/TRT /" | head -14; echo "TRN pending-writes=$(grep -c "wrote pending" "$MB/trace") log-writes=$(grep -c "wrote log" "$MB/trace") folds=$(grep -c folded "$MB/trace")"; fi
  [ "$miss" -ge 3 ] && { echo "LOOP enough after $r runs"; exit 0; }
  rm -rf "${MB:?}"
done
echo "LOOP done runs=$N misses=$miss nproc=$(nproc 2>/dev/null || sysctl -n hw.ncpu)"
