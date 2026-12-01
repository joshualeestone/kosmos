#!/bin/bash
# kosmos#9362 (never merge): how many of N simultaneous creators of one name say they created it? One is right.
kind=$1; rounds=$2; bad=0; D="$(mktemp -d)"
for r in $(seq 1 "$rounds"); do
  for p in 1 2 3 4 5 6 7 8; do ( while [ ! -e "$D/go$r" ]; do :; done
    case $kind in
      mkdir) mkdir "$D/l$r" 2>/dev/null ;;
      noclobber) set -C; : > "$D/l$r" ;;
      ln) ln -s "$p" "$D/l$r" 2>/dev/null ;;
      perl) perl -e 'exit(mkdir($ARGV[0]) ? 0 : 1)' "$D/l$r" ;;
    esac && : > "$D/won$r.$p" ) 2>/dev/null & done
  sleep 0.02; : > "$D/go$r"; wait
  n=$(ls "$D" | grep -c "^won$r\.")
  [ "$n" = 1 ] || bad=$((bad+1))
done
echo "RACE $kind rounds=$rounds rounds-with-not-exactly-one-winner=$bad"; rm -rf "${D:?}"
