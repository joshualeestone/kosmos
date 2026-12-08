#!/usr/bin/env bash
# kosmos#10534: the cheap half of the release's bundle check (step 4b), with no build.
#
# Usage: tools/check-bundle-names.sh [tree]     (default: the checkout this script is in)
# Exit 0: every file the tree and the engine say the bundle must carry is made by a line of the build script.
# Exit 1: at least one is not, each named on stdout.
# Exit 2: the question could not be asked (not a Kosmos tree, no build script, the list could not be derived).
#
# Why: on 2026-12-08 the 0.8.53 cut ran its suite and page layer for about two hours, built, and was then refused
# at step 4b: "missing from the bundle (the tree and the app need it): app/bin/kosmos-kc". engine/keychainwall.js
# named bin/kosmos-kc and no build line made it. That had been true on main since the pull request merged. This
# asks the same question from the two files alone, in about a second, so it can run on every pull request and at
# the start of a cut. (Run on main as it was that day, it was red for exactly that file.)
#
# The demanded set is release_bundle_expected_files (tools/lib/release-freeze.sh), the same function step 4b uses,
# so the two cannot drift. "Made by the build" is read from the non-comment lines of tools/build-kosmos-bundle.sh:
#   a file under app/web/            the line that copies the web folder whole
#   app/engine/<name>.js             the loop that copies every engine file that is not a test
#   the signed service key set       the call that stages it
#   anything else                    a line that WRITES "$STAGE/<that path>": a cp, mv or install to it or by name
#                                    into its folder, a compiler's -o, or a redirect (names_file below)
#
# What this cannot see, so nobody reads it as the whole of 4b: a line that writes the file but never runs (inside a
# branch that is not taken), a file the build makes wrongly, and a file the demanded set leaves out on purpose
# (the connector and the native app, which 4b checks by checksum; and app/bin/kosmos-kc, which since #10535 is
# demanded only once the build script names it). Step 4b still judges the real bundle.
# A line this does not recognise reads as "not made", which is the loud side: say how the file is made here.
set -u

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tree="${1:-$here}"
[ -d "$tree" ] || { echo "check-bundle-names: no tree at $tree" >&2; exit 2; }
tree="$(cd "$tree" && pwd)"
lib="$tree/tools/lib/release-freeze.sh"
build="$tree/tools/build-kosmos-bundle.sh"
[ -f "$lib" ] || { echo "check-bundle-names: $tree has no tools/lib/release-freeze.sh, so the demanded files cannot be derived" >&2; exit 2; }
[ -f "$build" ] || { echo "check-bundle-names: $tree has no tools/build-kosmos-bundle.sh, so there is no build to read" >&2; exit 2; }

# shellcheck source=/dev/null
. "$lib" || { echo "check-bundle-names: could not load $lib" >&2; exit 2; }
expected="$(release_bundle_expected_files "$tree")" || { echo "check-bundle-names: the demanded files could not be derived from $tree (see the line above)" >&2; exit 2; }
[ -n "$expected" ] || { echo "check-bundle-names: the demanded set came back empty for $tree" >&2; exit 2; }

# The build's lines with whole-line comments removed. A trailing comment stays: cutting at a # would also cut
# "${x#y}" and a # inside a string, and the names sought below are quoted paths a comment rarely spells exactly.
code="$(grep -v '^[[:space:]]*#' "$build")"
[ -n "$code" ] || { echo "check-bundle-names: $build has no lines that are not comments" >&2; exit 2; }

has_line() { printf '%s\n' "$code" | grep -qF -e "$1"; }

web_copied=0; has_line 'cp -R "$REPO/web" "$STAGE/app/web"' && web_copied=1
engine_looped=0
if has_line 'for f in "$REPO"/engine/*.js' && has_line 'cp "$f" "$STAGE/app/engine/"'; then engine_looped=1; fi
keys_staged=0; has_line 'kosmos_stage_service_keys "$REPO" "$STAGE/app/engine"' && keys_staged=1

# Does a build line make this one file? $1 is its path in the bundle. Naming the path is not making it: the build
# also runs chmod, codesign, shasum and tests on these paths, so the path must be where a command WRITES.
#   cp, mv or install whose LAST argument is "$STAGE/<path>"            (a copy to the exact path)
#   cp, mv or install whose LAST argument is "$STAGE/<folder>/" and     (a copy by name into its folder)
#     one of whose earlier arguments ends in /<name>"
#   -o "$STAGE/<path>"                                                   (a compiler's output)
#   > "$STAGE/<path>"                                                    (a file the build writes itself)
# "Last argument" means nothing follows it in that command but the end of the line or ; & | ). A command wrapped over
# two lines with a backslash is not read, and reads as not made.
names_file() {
  local rel="$1" dir base esc edir ebase cmd='(^|[;&|({[:space:]])(cp|mv|install)[[:space:]]' end='[[:space:]]*($|[;&|)])'
  esc="$(printf '%s' "$rel" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  printf '%s\n' "$code" | grep -qE "${cmd}([^;&|]*[[:space:]])?\"\\\$STAGE/${esc}\"${end}" && return 0
  printf '%s\n' "$code" | grep -qE "(^|[[:space:]])-o[[:space:]]+\"\\\$STAGE/${esc}\"([[:space:]]|\$)" && return 0
  printf '%s\n' "$code" | grep -qE "(^|[^>])>[[:space:]]*\"\\\$STAGE/${esc}\"([[:space:]]|\$)" && return 0
  dir="$(dirname "$rel")"; base="$(basename "$rel")"
  edir="$(printf '%s' "$dir" | sed 's/[][\.*^$+?(){}|]/\\&/g')"; ebase="$(printf '%s' "$base" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  printf '%s\n' "$code" | grep -qE "${cmd}([^;&|]*[[:space:]])?\"[^\"]*/${ebase}\"[[:space:]]([^;&|]*[[:space:]])?\"\\\$STAGE/${edir}/\"${end}" && return 0
  return 1
}

missing=0; n=0
while IFS= read -r rel; do
  [ -n "$rel" ] || continue
  n=$((n+1))
  case "$rel" in
    app/web/*)
      [ "$web_copied" = 1 ] && continue ;;
    app/engine/service-keys.json|app/engine/service-keys.json.sig)
      [ "$keys_staged" = 1 ] && continue ;;
    app/engine/*/*) ;;
    app/engine/*.js)
      case "$rel" in *.test.js) ;; *) [ "$engine_looped" = 1 ] && continue ;; esac ;;
  esac
  names_file "$rel" && continue
  missing=$((missing+1))
  if [ "$missing" -le 20 ]; then echo "   no build line makes it (the tree and the app need it): $rel"; fi
done <<EOF
$(printf '%s\n' "$expected" | sort -u)
EOF

if [ "$missing" -gt 0 ]; then
  [ "$missing" -gt 20 ] && echo "   ... and $((missing-20)) more"
  echo "check-bundle-names: $missing of $n files the bundle must carry are made by no line of tools/build-kosmos-bundle.sh."
  echo "A release cut from this tree would be refused at step 4b, after its whole suite. Either add the build line that"
  echo "makes the file, or stop the engine naming it until the build does (tools/lib/release-freeze.sh says which files are demanded)."
  exit 1
fi
echo "check-bundle-names: all $n files the bundle must carry are made by a line of the build script"
exit 0
