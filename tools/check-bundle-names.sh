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
# the start of a cut. (Run on the commit that cut was made from, 7100db37d1, it is red for exactly that file.)
#
# The demanded set is release_bundle_expected_files (tools/lib/release-freeze.sh), the same function step 4b uses,
# so the two cannot drift. "Made by the build" is what tools/bundle-build-writes.js reads from the build script's
# COMMANDS (a copy's destination, a compiler's -o, a redirect, the web copy, the engine loop, the key set's staging
# call); that file says exactly what counts and why a pattern over the text was not enough.
#
# What this cannot see, so nobody reads it as the whole of 4b: a command that writes the file but never runs (a
# branch not taken), a file the build makes wrongly, and a file the demanded set leaves out on purpose: the
# connector and the native app, which 4b checks by checksum, and app/bin/kosmos-kc, which since the 0.8.53 cut's
# fix (pull request #10535, for card #10228) is demanded only once the build script names it. Step 4b still judges
# the real bundle.
# A command the reader does not recognise reads as "not made", which is the loud side: write the copy as a plain
# cp to "$STAGE/...", or teach tools/bundle-build-writes.js the new shape, with an arm in the test.
# Nothing is written in the tree (by this branch's tools/lib/release-freeze.sh; the tree's own copy is what is sourced).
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

command -v node >/dev/null 2>&1 || { echo "check-bundle-names: node is not on PATH, and the build script is read with it" >&2; exit 2; }
# The reader beside this script, not the tree's: it is part of the check, as this file is.
reader="$(dirname "${BASH_SOURCE[0]}")/bundle-build-writes.js"
[ -f "$reader" ] || { echo "check-bundle-names: tools/bundle-build-writes.js is not beside this script, and the build script is read with it" >&2; exit 2; }
made="$(node "$reader" "$build")" || { echo "check-bundle-names: the build script could not be read (see the line above)" >&2; exit 2; }
[ -n "$made" ] || { echo "check-bundle-names: no command of $build writes anything into the bundle, so it is not a build this can read" >&2; exit 2; }

# Is this exact line in what the build writes? A string match on whole lines, no pipeline.
makes() { case "
$made
" in *"
$1
"*) return 0 ;; esac; return 1; }

missing=0; n=0; kinds=""
while IFS= read -r rel; do
  [ -n "$rel" ] || continue
  n=$((n+1))
  case "$rel" in
    app/web/*)
      makes web && continue ;;
    app/engine/service-keys.json|app/engine/service-keys.json.sig)
      makes keys && continue ;;
    app/engine/*/*) ;;
    app/engine/*.js)
      case "$rel" in *.test.js) ;; *) makes engine && continue ;; esac ;;
  esac
  makes "file $rel" && continue
  case "$rel" in app/web/*) kinds="$kinds web" ;; app/engine/service-keys.json*) kinds="$kinds keys" ;; app/engine/*/*) ;; app/engine/*.js) kinds="$kinds engine" ;; esac
  missing=$((missing+1))
  if [ "$missing" -le 20 ]; then echo "   no build line makes it (the tree and the app need it): $rel"; fi
done <<EOF
$(printf '%s\n' "$expected" | sort -u)
EOF

if [ "$missing" -gt 0 ]; then
  [ "$missing" -gt 20 ] && echo "   ... and $((missing-20)) more"
  # The three whole-set shapes are read exactly; say which was not found, so a harmless rewrite of one is a short fix.
  case "$kinds" in *web*) ;; *) false ;; esac && echo '   the web folder counts as copied only by a command like:   cp -R "$REPO/web" "$STAGE/app/web"'
  case "$kinds" in *engine*) ;; *) false ;; esac && echo '   the engine counts as copied only by the loop as it stands on main (ENGINE_LOOP in tools/bundle-build-writes.js)'
  case "$kinds" in *keys*) ;; *) false ;; esac && echo '   a service key set counts as staged only by the command:   kosmos_stage_service_keys "$REPO" "$STAGE/app/engine"'
  echo "check-bundle-names: $missing of $n files the bundle must carry are written by no command this can read in tools/build-kosmos-bundle.sh."
  echo "A release cut from this tree would be refused at step 4b, after its whole suite, if the build really does not make them."
  echo "Either add the build line (a plain cp to \"\$STAGE/...\"), or stop the engine naming the file until the build makes it."
  echo "If the build does make it in a shape this does not read, tools/bundle-build-writes.js says which shapes count;"
  echo "to see what it read from the build script: node tools/bundle-build-writes.js tools/build-kosmos-bundle.sh"
  exit 1
fi
echo "check-bundle-names: all $n files the bundle must carry are written by a command of the build script"
exit 0
