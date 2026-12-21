#!/bin/sh
# kosmos#11627: install/setup.sh carries KOSMOS_IRREVERSIBLE_HOLD_DEFAULT into the board's launchd job only as the
# fixed word off, and adds nothing for any other value or when it is unset. Extracts the block from setup.sh and runs it.
set -u
cd "$(dirname "$0")/.." || exit 1
SRC=install/setup.sh
FAILS=0; ok(){ echo "PASS  $1"; }; bad(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
T="$(mktemp -d "${TMPDIR:-/tmp}/hold-default-11627.XXXXXX")" || exit 1; trap 'rm -rf "$T"' EXIT

grep -E '^_xmlq\(\) ' "$SRC" > "$T/lib.sh"
sed -n '/^_env_kv() {/,/^}/p' "$SRC" >> "$T/lib.sh"
sed -n '/^case "\${KOSMOS_IRREVERSIBLE_HOLD_DEFAULT:-}" in$/,/^esac$/p' "$SRC" > "$T/block.sh"
[ -s "$T/block.sh" ] && grep -q '^_env_kv()' "$T/lib.sh" \
  && ok "the block and its helpers were found in setup.sh" || { bad "extraction found nothing; setup.sh moved"; echo "hold-default-plist-11627: $FAILS failures"; exit 1; }

l_init=$(grep -n '^_extra_env_kv=""' "$SRC" | head -1 | cut -d: -f1)
l_case=$(grep -n '^case "\${KOSMOS_IRREVERSIBLE_HOLD_DEFAULT:-}" in$' "$SRC" | head -1 | cut -d: -f1)
l_plist=$(grep -n 'cat > "\$_board_plist.new" <<PLIST' "$SRC" | head -1 | cut -d: -f1)
[ -n "$l_init" ] && [ -n "$l_case" ] && [ -n "$l_plist" ] && [ "$l_init" -lt "$l_case" ] && [ "$l_case" -lt "$l_plist" ] \
  && ok "the block runs after _extra_env_kv is set and before the board plist uses it" || bad "the block is out of order ($l_init, $l_case, $l_plist)"

run() { # $1 = the value, or the word UNSET -> prints what the block adds
  /bin/sh -c '. "$1"; _extra_env_kv="";
    if [ "$2" = UNSET ]; then unset KOSMOS_IRREVERSIBLE_HOLD_DEFAULT; else KOSMOS_IRREVERSIBLE_HOLD_DEFAULT="$2"; fi
    . "$3"; printf "%s" "$_extra_env_kv"' sh "$T/lib.sh" "$1" "$T/block.sh"
}
want='    <key>KOSMOS_IRREVERSIBLE_HOLD_DEFAULT</key><string>off</string>'
for v in off OFF Off; do
  got="$(run "$v"; printf X)"
  [ "$got" = "$want
X" ] && ok "$v is carried as the fixed word off, one entry ending in its newline" || bad "$v carried wrong: [$got]"
done
[ -z "$(run UNSET)" ] && ok "unset (every real install): zero bytes added" || bad "unset added: $(run UNSET)"
for v in on '' 'off; rm -rf /' 'off</string>' 'offf'; do
  [ -z "$(run "$v")" ] || bad "carried a value that is not off: [$v] -> [$(run "$v")]"
done
ok "CONTROL: other values (on, empty, injection-shaped, near misses) add nothing"

echo "hold-default-plist-11627: $FAILS failures"; [ "$FAILS" -eq 0 ]
