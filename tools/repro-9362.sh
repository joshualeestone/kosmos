#!/bin/bash
# kosmos#9362 repro: the #9139 twenty-writer arm of tools/test-cut-guard.sh, run N times. Prints one line per run.
# Usage: repro.sh <cut-guard.sh path> <runs> <work dir>
LIB="$1"; RUNS="${2:-20}"; WD="$3"
. "$LIB"
lost=0
for r in $(seq 1 "$RUNS"); do
  MB="$WD/run$r"; rm -rf "$MB"; mkdir -p "$MB"
  : > "$MB/beside-runs.log"; for _i in $(seq 1 490); do echo "E pad$_i 1" >> "$MB/beside-runs.log"; done
  bwp=""; for _w in $(seq 1 20); do ( for _j in $(seq 1 15); do KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end "w${_w}x${_j}"; done ) & bwp="$bwp $!"; done
  for _p in $bwp; do wait "$_p"; done
  KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end fold-before-count
  nl="$(wc -l < "$MB/beside-runs.log" | tr -d ' ')"; nw="$(grep -c '^E w' "$MB/beside-runs.log")"
  missing=""
  if [ "$nw" != 300 ]; then
    lost=$((lost + 1))
    for _w in $(seq 1 20); do for _j in $(seq 1 15); do grep -q "^E w${_w}x${_j} " "$MB/beside-runs.log" || missing="$missing w${_w}x${_j}"; done; done
  fi
  left="$(ls "$MB" | grep -v '^beside-runs.log$' | tr '\n' ' ')"
  echo "run $r: lines=$nl writers=$nw missing=[${missing# }] left=[$left]"
done
echo "LOST in $lost of $RUNS runs"
