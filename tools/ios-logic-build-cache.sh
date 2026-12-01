# kosmos#9574: sourced by every ios/LogicTests/run*.sh. It defines `xcrun` as a function, so the runners' own build line
# (`xcrun swiftc -Onone -o "$out/<suite>" ...`, which ios/tools/check-logic-onone.sh reads) stays exactly as it is,
# and a build of the same inputs reuses the binary it made last time. The node suite (ios.board-parity-7084) and the
# iOS job rebuild these suites on every run, 7 to 22 s each, almost always from sources no PR touched.
#
# The key is everything the binary is made from, so a stale build cannot be reused:
#   - the compiler's own --version (an Xcode update rebuilds),
#   - every argument in order, except the -o path (where the binary goes is not what it is),
#   - the SDK it builds against (two Xcodes can share a compiler version),
#   - and for an argument that is a file, its absolute PATH (the logical one, as the runner names it and as swiftc
#     embeds it, so a symlink repointed at another checkout is another key) and its CONTENTS. The path is in the key because several
#     suites compile their own path in (#filePath) and read web/ and their fixtures from it when they run, so a binary
#     built in one checkout reads THAT checkout (review 1: worktree B reusing A's binary would test A's page). So a
#     changed source rebuilds, and so does the same source in another checkout.
# A hit copies the kept binary to -o. A miss builds as before and keeps the result, written aside and renamed into place,
# so two runs building the same key at once never leave half a binary. Entries unused for 14 days are removed.
#
# Only `xcrun swiftc` with an -o is cached; any other xcrun call goes straight through. KOSMOS_SWIFT_CACHE=off builds
# every time, exactly as before; KOSMOS_SWIFT_CACHE=<dir> keeps the cache there. It lives outside ios/LogicTests and
# ios/tools on purpose: check-logic-onone.sh reads every script there, and the build line it checks is the runners'.
# ios.logic-build-cache-9574.test.js drives it with a stand-in for xcrun.

xcrun() {
  if [ "${1:-}" != swiftc ] || [ "${KOSMOS_SWIFT_CACHE:-}" = off ]; then command xcrun "$@"; return; fi
  shift
  local cache="${KOSMOS_SWIFT_CACHE:-$HOME/Library/Caches/kosmos-ios-logic}"
  local out="" prev="" a key key_in kept tmp
  key_in="$(command xcrun swiftc --version 2>&1)"$'\n'"sdk $(command xcrun --show-sdk-path 2>/dev/null)"
  for a in "$@"; do
    if [ "$prev" = "-o" ]; then out="$a"; prev=""; key_in="$key_in"$'\n'"-o <out>"; continue; fi
    prev="$a"
    if [ -f "$a" ]; then key_in="$key_in"$'\n'"file $(cd "$(dirname "$a")" && pwd)/$(basename "$a") $(shasum -a 256 < "$a" | cut -c1-64)"
    else key_in="$key_in"$'\n'"arg $a"; fi
  done
  if [ -z "$out" ]; then command xcrun swiftc "$@"; return; fi
  key="$(printf '%s' "$key_in" | shasum -a 256 | cut -c1-64)"
  kept="$cache/$key"
  if [ -x "$kept" ]; then
    cp "$kept" "$out" || return
    touch "$kept" 2>/dev/null || true   # only the 14-day clock: a read-only cache still serves the hit
    return
  fi
  command xcrun swiftc "$@" || return
  mkdir -p "$cache" || return 0
  tmp="$cache/.$key.$$"
  { cp "$out" "$tmp" && mv -f "$tmp" "$kept"; } || rm -f "$tmp"
  find "$cache" -maxdepth 1 -type f -mtime +14 -delete 2>/dev/null || true
}
