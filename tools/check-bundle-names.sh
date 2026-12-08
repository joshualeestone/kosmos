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
# the start of a cut.
#
# The demanded set is release_bundle_expected_files (tools/lib/release-freeze.sh), the same function step 4b uses,
# so the two cannot drift. "Made by the build" is read from the non-comment lines of tools/build-kosmos-bundle.sh:
#   a file under app/web/            the line that copies the web folder whole
#   app/engine/<name>.js             the loop that copies every engine file that is not a test
#   the signed service key set       the call that stages it
#   anything else                    a line that names "$STAGE/<that path>" exactly, or a cp into "$STAGE/<its folder>/"
#                                    whose sources include a file of that name
#
# What this cannot see, so nobody reads it as the whole of 4b: a line that names the file but never runs (inside a
# branch that is not taken, or an echo), and a file the build makes wrongly. Step 4b still judges the real bundle.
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

# Does a build line make this one file? $1 is its path in the bundle.
names_file() {
  local rel="$1" dir base esc
  # Named exactly: "$STAGE/<path>" followed by something that cannot continue a file name.
  esc="$(printf '%s' "$rel" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  printf '%s\n' "$code" | grep -qE "\\\$STAGE/${esc}([^A-Za-z0-9._/-]|\$)" && return 0
  # Copied by name into its folder: cp ... "<anything>/<name>" ... "$STAGE/<folder>/"
  dir="$(dirname "$rel")"; base="$(basename "$rel")"
  printf '%s\n' "$code" | grep -F -e "\"\$STAGE/$dir/\"" | grep -E '(^|[;&|[:space:]])cp[[:space:]]' | grep -qF -e "/$base\"" && return 0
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
