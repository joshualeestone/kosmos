#!/bin/bash
# kosmos#10534: tools/check-bundle-names.sh, the cheap half of the release's bundle check (step 4b), with no build.
# The arms build a small Kosmos tree in a temp folder, with this checkout's own tools/lib/release-freeze.sh (so the
# demanded set is the real function's) and a short build script written in the real one's own line shapes.
# The last arms run the check on this checkout itself and read its wiring in tools/release.sh.
# No pipefail: the arms read the check's output with a plain string match, and a pipeline that ends in a reader which
# can stop early fails on success under it (kosmos#8195).
set -u
cd "$(dirname "$0")/.." || exit 1
REPO="$PWD"
FAILS=0; ok(){ echo "PASS  $1"; }; bad(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
T="$(mktemp -d "${TMPDIR:-/tmp}/bundle-names-10534.XXXXXX")"; trap 'rm -rf "$T"' EXIT

# A fresh tree at $T/$1: one engine file, one web file, the command, the hook, and a build that makes all of them.
tree() {
  local d="$T/$1"; rm -rf "$d"; mkdir -p "$d/engine" "$d/web" "$d/install" "$d/bin" "$d/tools/lib"
  cp "$REPO/tools/lib/release-freeze.sh" "$d/tools/lib/"
  printf '{"version":"9.9.9"}\n' > "$d/package.json"
  printf 'require("./engine/a.js");\n' > "$d/server.js"
  printf 'module.exports = 1;\n' > "$d/engine/a.js"
  printf 'test\n' > "$d/engine/a.test.js"
  printf '<html></html>\n' > "$d/web/index.html"
  printf '#!/bin/sh\n' > "$d/install/kosmos"; printf '#!/bin/sh\n' > "$d/install/kosmos-report-hook.sh"
  cat > "$d/tools/build-kosmos-bundle.sh" <<'BUILD_END'
#!/usr/bin/env bash
STAGE="$OUT/kosmos-bundle"
cp "$REPO/server.js" "$REPO/package.json" "$STAGE/app/"
mkdir -p "$STAGE/app/engine" "$STAGE/app/bin"
for f in "$REPO"/engine/*.js; do
  case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac
done
cp -R "$REPO/web" "$STAGE/app/web"
cp "$REPO/install/kosmos" "$STAGE/bin/kosmos"
cp "$REPO/install/kosmos-report-hook.sh" "$STAGE/app/bin/kosmos-report-hook.sh"
BUILD_END
  printf '%s' "$d"
}
# Run the check on a tree; leaves its exit status in RC and its output in OUT.
# Does the check's output hold this text? A string match, no pipeline.
has() { case "$OUT" in *"$1"*) return 0 ;; esac; return 1; }
run() { OUT="$(bash "$REPO/tools/check-bundle-names.sh" "$1" 2>&1)"; RC=$?; }
# The engine names a file under bin/ by path, as engine/keychainwall.js named kosmos-kc.
engine_names() { printf "const p = require('path').join(__dirname, '..', 'bin', '%s');\n" "$2" > "$1/engine/names-$2.js"; }
# Take every line holding a fixed string out of the tree's build script.
drop_line() { grep -vF -e "$2" "$1/tools/build-kosmos-bundle.sh" > "$1/tools/b.tmp"; mv "$1/tools/b.tmp" "$1/tools/build-kosmos-bundle.sh"; }

d="$(tree whole)"; run "$d"
[ "$RC" = 0 ] && ok "a tree whose build makes every demanded file passes" || bad "a whole tree was refused (rc=$RC): $OUT"

# The card's own case, and its control.
d="$(tree named)"; engine_names "$d" newtool; run "$d"
{ [ "$RC" = 1 ] && has 'app/bin/newtool'; } && ok "an engine file names bin/newtool and no build line makes it: refused, and it is named" || bad "a bin file no build makes was not refused by name (rc=$RC): $OUT"
has 'step 4b' && ok "the refusal says what it would have cost: a cut refused at step 4b" || bad "the refusal does not mention step 4b: $OUT"
echo 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "control: the same engine line plus a cp of that name into app/bin passes" || bad "a named and copied bin file was refused (rc=$RC): $OUT"

d="$(tree compiled)"; engine_names "$d" newtool
echo 'swiftc -O "$REPO/native-x/main.swift" -o "$STAGE/app/bin/newtool" 2>&1 | sed "s/^/    /"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "a file the build compiles to its exact path passes" || bad "a compiled bin file was refused (rc=$RC): $OUT"

d="$(tree commented)"; engine_names "$d" newtool
echo '  # cp "$REPO/bin/newtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 1 ] && ok "a build line that is only a comment does not count" || bad "a commented-out build line passed (rc=$RC): $OUT"

d="$(tree prefix)"; engine_names "$d" newtool
echo 'cp "$REPO/bin/newtool-helper" "$STAGE/app/bin/newtool-helper"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 1 ] && ok "a longer name that starts the same does not count (newtool-helper is not newtool)" || bad "a name prefix passed (rc=$RC): $OUT"
echo 'cp "$REPO/bin/xnewtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 1 ] && ok "a name that only ends the same does not count (xnewtool is not newtool)" || bad "a name suffix passed (rc=$RC): $OUT"

# Naming the path is not making it (review round 1): the real build runs chmod, codesign and tests on these paths.
# Round 2 added the lines whose WORDS look like a copy, an output or a redirect and are not one.
NOT_MADE=(
  'chmod +x "$STAGE/app/bin/newtool"'
  'rm -f "$STAGE/app/bin/newtool"'
  '[ -x "$STAGE/app/bin/newtool" ] || exit 1'
  'codesign -v "$STAGE/app/bin/newtool" 2>&1'
  'cp "$STAGE/app/bin/newtool" "$OUT/elsewhere"'
  'cp "$REPO/bin/other.sh" "$STAGE/app/bin/" ; echo "/newtool"'
  'cp "$REPO/bin/other.sh" "$STAGE/app/bin/" && echo "$REPO/bin/newtool"'
  'echo "cp to $STAGE/app/bin/newtool"'
  'echo "could not install the helper" "$STAGE/app/bin/newtool"'
  'echo cp "$REPO/bin/newtool" "$STAGE/app/bin/"'
  'npm install --prefix "$STAGE/app/bin/newtool"'
  'xcrun stapler staple -q install "$STAGE/app/bin/newtool"'
  'strip "$X" 2>"$STAGE/app/bin/newtool"'
  'codesign -v "$X" 2> "$STAGE/app/bin/newtool"'
  'printf x &> "$STAGE/app/bin/newtool"'
  'test "$a" \> "$STAGE/app/bin/newtool"'
  '[ -n "$x" -o "$STAGE/app/bin/newtool" ] || exit 1'
  'chmod +x "$STAGE/app/bin/other"   # cp "$REPO/bin/newtool" "$STAGE/app/bin/"'
  'mv "$STAGE/app/bin/newtool" "$STAGE/app/bin/"'
  'cp "$REPO/a/newtool" "$Y" "$(dirname "$STAGE/app/bin/")"'
  "echo 'cp \"\$REPO/bin/newtool\" \"\$STAGE/app/bin/\"'"
  'cp "$REPO/bin/$b" "$STAGE/app/bin/"'
  'grep -o "$STAGE/app/bin/newtool" "$LOG"'
  'ls -o "$STAGE/app/bin/newtool"'
  '[[ a > "$STAGE/app/bin/newtool" ]]'
  'cp -t "$STAGE/app/bin/newtool" "$REPO/x"'
  'install -m 755 "$REPO/x/newtool" "$STAGE/app/bin/"'
  'install -m 755 "$REPO/x/built" "$STAGE/app/bin/newtool"'
  'CMD=(cp "$REPO/bin/newtool" "$STAGE/app/bin/")'
  '[[ -z "$x" || "$v" > "$STAGE/app/bin/newtool" ]]'
  '[[ ( a > "$STAGE/app/bin/newtool" ) ]]'
  'if [[ -z "$x" || "$v" > "$STAGE/app/bin/newtool" ]]; then :; fi'
  'while [[ -n "$x" && "$v" > "$STAGE/app/bin/newtool" ]]; do break; done'
  '! [[ -z "$x" || "$v" > "$STAGE/app/bin/newtool" ]] || exit 1'
  'if [[ ( "$v" > "$STAGE/app/bin/newtool" ) ]]; then :; fi'
  'x="${Y:-"; cp "$REPO/bin/newtool" "$STAGE/app/bin/" ;"}"'
  'cp --backup -S "$REPO/bin/newtool" "$X" "$STAGE/app/bin/"'
  'cp "$REPO/bin/newtool" >& "$STAGE/app/bin/"'
)
for line in "${NOT_MADE[@]}"; do
  d="$(tree notmade)"; engine_names "$d" newtool; printf '%s\n' "$line" >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
  [ "$RC" = 1 ] && ok "a line that names the file without writing it does not count: $line" || bad "a line that does not write the file passed (rc=$RC): $line"
done
# And the shapes that do write it.
MADE=(
  'cp "$REPO/bin/newtool" "$STAGE/app/bin/newtool"'
  '  cp -p "$REPO/bin/a" "$REPO/bin/newtool" "$STAGE/app/bin/" || exit 1'
  'if [ -f x ]; then cp -p "$REPO/x/newtool" "$STAGE/app/bin/"; fi'
  'xcrun swiftc -O "$REPO/x/main.swift" -o "$STAGE/app/bin/newtool"'
  'mv "$TMP/built" "$STAGE/app/bin/newtool"'
  'node make.js > "$STAGE/app/bin/newtool"'
  'node make.js >> "$STAGE/app/bin/newtool"'
  'cc -O2 main.c -o "$STAGE/app/bin/newtool"'
  '} > "$STAGE/app/bin/newtool"'
  'if [ -f "$x" ] && [[ "$y" == a* ]]; then cp "$REPO/bin/newtool" "$STAGE/app/bin/"; fi'
  '[[ -d "$STAGE/app/bin" ]]; cp "$REPO/bin/newtool" "$STAGE/app/bin/"'
  'cp "$REPO/bin/newtool" "$STAGE/app/bin/" 2>/dev/null'
  'cp "$REPO/bin/newtool" "$STAGE/app/bin/" >/dev/null 2>&1 || exit 1'
  'cp "$REPO/bin/newtool" "$STAGE/app/bin/" # the helper'
  '( cd "$REPO/bin" && cp newtool "$STAGE/app/bin/" )'
  'swiftc -O "$REPO/x/main.swift" -o "$STAGE/app/bin/newtool" 2>&1 | sed "s/^/    /"'
)
for line in "${MADE[@]}"; do
  d="$(tree made)"; engine_names "$d" newtool; printf '%s\n' "$line" >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
  [ "$RC" = 0 ] && ok "a line that writes the file counts: $line" || bad "a line that writes the file was refused (rc=$RC): $line"
done

# A here-document's body is text the build prints, not commands it runs.
d="$(tree heredoc)"; engine_names "$d" newtool
printf '%s\n' 'cat <<EOT' 'cp x "$STAGE/app/bin/newtool"' 'EOT' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 1 ] && ok "a copy written inside a here-document does not count" || bad "a here-document's body was read as a command (rc=$RC): $OUT"
printf '%s\n' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "control: a real copy after the here-document ends counts" || bad "a copy after a here-document was not read (rc=$RC): $OUT"

# Text that spans lines is still text (review round 4). Each fixture's lines are appended as they are; the engine
# names bin/newtool and nothing really writes it, so each must be refused.
multi() {   # multi <label> <line>...
  local label="$1"; shift
  d="$(tree multi)"; engine_names "$d" newtool; printf '%s\n' "$@" >> "$d/tools/build-kosmos-bundle.sh"
  bash -n "$d/tools/build-kosmos-bundle.sh" 2>/dev/null || bad "the fixture for '$label' is not valid shell"
  run "$d"
  [ "$RC" = 1 ] && ok "$label: not counted" || bad "$label: counted as written (rc=$RC): $OUT"
}
multi "a here-document opened inside \$( )" '_howto=$(cat <<EOF' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' 'EOF' ')'
multi "a here-document opened inside \"\$( )\"" '_howto="$(cat <<EOF' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' 'EOF' ')"'
multi "a here-document with a backslashed closing word" 'cat > "$OUT/README" <<\EOF' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' 'EOF'
multi "a here-document whose quoted closing word has a dash" "cat > \"\$OUT/README\" <<'END-README'" 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' 'END-README'
multi "a here-document whose closing word is indented in the body" 'cat <<EOF' '  EOF' 'cp x "$STAGE/app/bin/newtool"' 'EOF'
multi "a tab-stripped here-document" 'cat <<-EOF' "$(printf '\tcp x "$STAGE/app/bin/newtool"')" "$(printf '\tEOF')"
multi "a single-quoted string over three lines" "echo 'not built yet; by hand:" '  cp "$REPO/bin/newtool" "$STAGE/app/bin/"' "' >&2"
multi "a double-quoted string over three lines" 'echo "not built yet; by hand:' '  cp x \"\$STAGE/app/bin/newtool\"' '" >&2'
multi "a node program in quotes over three lines" "node -e '" '  if (a > "$STAGE/app/bin/newtool") process.exit(1)' "'"
# And what follows such text is still read: a here-string and a shift are not here-documents.
for line in 'read -r _y <<<hello' 'tr a b <<< hello' '(( n = 1 << 3 ))' 'if (( 1 << n )); then echo; fi' 'echo ${x:-"}"}' 'echo ${x:-"{"}' 'arr=( "a)" b )' 'FLAGS=(' 'cat <<"E F"' 'cat <<EOF' ; do
  d="$(tree after)"; engine_names "$d" newtool
  case "$line" in
    'cat <<EOF') printf '%s\n' "$line" 'some text' 'EOF' >> "$d/tools/build-kosmos-bundle.sh" ;;
    'cat <<"E F"') printf '%s\n' "$line" 'some text' 'E F' >> "$d/tools/build-kosmos-bundle.sh" ;;
    'FLAGS=(') printf '%s\n' "$line" "  -O   # don't strip" ')' >> "$d/tools/build-kosmos-bundle.sh" ;;   # an apostrophe in an array's comment
    *) printf '%s\n' "$line" >> "$d/tools/build-kosmos-bundle.sh" ;;
  esac
  bash -n "$d/tools/build-kosmos-bundle.sh" 2>/dev/null || bad "the fixture for '$line' is not valid shell"
  printf '%s\n' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
  [ "$RC" = 0 ] && ok "the copy after '$line' is read" || bad "the lines after '$line' were not read (rc=$RC): $OUT"
done
d="$(tree subst)"; engine_names "$d" newtool; printf '%s\n' '_out="$(cp "$REPO/bin/newtool" "$STAGE/app/bin/" 2>&1)" || exit 1' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "a copy run inside \"\$( )\" is a command and counts" || bad "a copy inside a substitution was not read (rc=$RC): $OUT"
# The engine loop quoted in a here-document is not the build copying the engine.
d="$(tree looptext)"; drop_line "$d" 'for f in "$REPO"/engine/*.js'; drop_line "$d" 'cp "$f" "$STAGE/app/engine/"'; drop_line "$d" 'done'
printf '%s\n' 'cat > "$OUT/old-loop.txt" <<EOF' 'for f in "$REPO"/engine/*.js; do' '  case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac' 'done' 'EOF' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
{ [ "$RC" = 1 ] && has 'app/engine/a.js'; } && ok "the engine loop only inside a here-document: refused" || bad "an engine loop quoted in a here-document passed (rc=$RC): $OUT"

# The real build has "<<PLIST" inside a quoted awk program: that starts no here-document, and the lines after it count.
d="$(tree quotedhd)"; engine_names "$d" newtool
printf '%s\n' '_p="$(awk '"'"'/cat > x <<PLIST/ { f = 1 }'"'"' "$REPO/install/setup.sh")"' 'cp "$REPO/bin/newtool" "$STAGE/app/bin/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "a << inside quotes starts no here-document: the copy after it counts" || bad "a quoted << hid the lines after it (rc=$RC): $OUT"

d="$(tree otherdir)"; engine_names "$d" newtool
echo 'cp "$REPO/bin/newtool" "$STAGE/app/"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 1 ] && ok "a copy of that name into another folder does not count" || bad "a copy into the wrong folder passed (rc=$RC): $OUT"

# The other sources of the demanded set: each dropped build line is a refusal.
d="$(tree noweb)"; drop_line "$d" 'cp -R "$REPO/web"'; run "$d"
{ [ "$RC" = 1 ] && has 'app/web/index.html'; } && ok "the web copy line dropped: refused, naming a web file" || bad "a build with no web copy passed (rc=$RC): $OUT"
# The whole-set rules read commands too: text that only quotes them is not the build doing them.
d="$(tree quoted)"; drop_line "$d" 'cp -R "$REPO/web"'; echo ': disabled  # cp -R "$REPO/web" "$STAGE/app/web"' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
{ [ "$RC" = 1 ] && has 'app/web/index.html'; } && ok "the web copy only in a trailing comment: refused" || bad "a web copy in a comment passed (rc=$RC): $OUT"
d="$(tree widened)"; sed 's/\*\.test\.js) ;;/*.test.js|*\/a.js) ;;/' "$d/tools/build-kosmos-bundle.sh" > "$d/tools/b.tmp"; mv "$d/tools/b.tmp" "$d/tools/build-kosmos-bundle.sh"; run "$d"
{ [ "$RC" = 1 ] && has 'app/engine/a.js'; } && ok "the engine loop's filter widened to skip a file: refused" || bad "a widened engine loop passed (rc=$RC): $OUT"
has 'ENGINE_LOOP in tools/bundle-build-writes.js' && ok "the refusal names the loop it looked for" || bad "the refusal does not say which loop it looked for: $OUT"
has 'cp -R "$REPO/web"' && bad "the refusal named the web copy, which was not missing: $OUT" || ok "and does not name the shapes that were found"
d="$(tree noloop)"; drop_line "$d" 'cp "$f" "$STAGE/app/engine/"'; run "$d"
{ [ "$RC" = 1 ] && has 'app/engine/a.js'; } && ok "the engine copy loop dropped: refused, naming an engine file" || bad "a build with no engine loop passed (rc=$RC): $OUT"
d="$(tree noserver)"; drop_line "$d" '"$REPO/server.js"'; run "$d"
{ [ "$RC" = 1 ] && has 'app/server.js' && has 'app/package.json'; } && ok "the server.js and package.json copy dropped: refused, naming both" || bad "a build that copies no server.js passed (rc=$RC): $OUT"
d="$(tree nocmd)"; drop_line "$d" '"$STAGE/bin/kosmos"'; run "$d"
{ [ "$RC" = 1 ] && has '   no build line makes it (the tree and the app need it): bin/kosmos'; } && ok "the command's copy dropped: refused, naming bin/kosmos" || bad "a build that makes no bin/kosmos passed (rc=$RC): $OUT"
d="$(tree keys)"; printf '{}\n' > "$d/engine/service-keys.json"; run "$d"
{ [ "$RC" = 1 ] && has 'app/engine/service-keys.json'; } && ok "a tree with a service key set and no staging call: refused" || bad "an unstaged service key set passed (rc=$RC): $OUT"
echo 'kosmos_stage_service_keys "$REPO" "$STAGE/app/engine" || exit 1' >> "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 0 ] && ok "control: with the staging call it passes" || bad "a staged service key set was refused (rc=$RC): $OUT"

# The question that cannot be asked is a 2, never a pass.
mkdir -p "$T/empty"; run "$T/empty"
[ "$RC" = 2 ] && ok "a folder that is not a Kosmos tree: exit 2" || bad "a non-tree did not exit 2 (rc=$RC): $OUT"
d="$(tree nobuild)"; rm -f "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 2 ] && ok "a tree with no build script: exit 2" || bad "a tree with no build script did not exit 2 (rc=$RC): $OUT"
d="$(tree allcomment)"; printf '# nothing\n' > "$d/tools/build-kosmos-bundle.sh"; run "$d"
[ "$RC" = 2 ] && ok "a build script of comments only: exit 2" || bad "a comment-only build script did not exit 2 (rc=$RC): $OUT"
run "$T/does-not-exist"
[ "$RC" = 2 ] && ok "a tree that does not exist: exit 2" || bad "a missing tree did not exit 2 (rc=$RC): $OUT"

# This checkout. Its count must be the real tree's, not a handful: a check that read an empty set would pass too.
run "$REPO"
# The require walk's scratch file is made outside the tree (a cut killed at step 1g-ii must leave the checkout clean).
# Read from the function's text: the old spelling removed its file on both paths, so no run can show the difference.
case "$(cat tools/lib/release-freeze.sh)" in *'"$tree/.kosmos-walk-err"'*) bad "release_bundle_expected_files writes its scratch file in the tree again" ;; *'2>"$werr"'*) ok "the require walk's scratch file is made outside the tree" ;; *) bad "the require walk no longer sends node's words to \$werr: read this arm again" ;; esac
[ "$RC" = 0 ] && ok "this checkout: every demanded file is made by a build line" || bad "this checkout would be refused at step 4b (rc=$RC): $OUT"
# The reader on the real build script: it must still see the last things the script stages, far past the first.
real="$(node tools/bundle-build-writes.js tools/build-kosmos-bundle.sh)"
case "$real" in *'file VERSION'*) ok "the reader reaches the end of the real build script (it sees the version stamp, the last file staged)" ;; *) bad "the reader stops before the end of the real build script: $real" ;; esac
n="$(printf '%s' "$OUT" | sed -n 's/^check-bundle-names: all \([0-9][0-9]*\) files.*/\1/p')"
{ [ -n "$n" ] && [ "$n" -gt 100 ]; } && ok "this checkout: the check judged $n files" || bad "this checkout: the check judged '${n:-none}' files, expected hundreds: $OUT"

# The cut asks at its start, before anything is bumped or built, and refuses on any answer but 0.
s1="$(grep -n 'tools/check-bundle-names.sh' tools/release.sh | grep -v '^[0-9]*:[[:space:]]*#' | head -1 | cut -d: -f1)"
s2="$(grep -n '^step "== 2\. the version' tools/release.sh | head -1 | cut -d: -f1)"
# Between the check and step 2 the step must end the cut on any answer but 0 (the cut itself, refusing, is an arm of
# tools.release-gate.test.js).
sN="$(awk -v a="${s1:-0}" 'NR>a && /^step "/ {print NR; exit}' tools/release.sh)"   # the step ends where the next begins
body="$(sed -n "${s1:-1},${sN:-1}p" tools/release.sh)"
case "$body" in *'if [ "$_bn_rc" -ne 0 ]; then'*'exit 1'*) ok "release.sh: any answer but 0 ends the cut" ;; *) bad "release.sh: the step does not end the cut on a non-zero answer" ;; esac
{ [ -n "$s1" ] && [ -n "$s2" ] && [ "$s1" -lt "$s2" ]; } && ok "release.sh runs the check before step 2 (line ${s1:-none} before ${s2:-none})" || bad "release.sh does not run the check before step 2 (check at '${s1:-none}', step 2 at '${s2:-none}')"

echo
if [ "$FAILS" -eq 0 ]; then echo "all bundle-names checks passed"; else echo "$FAILS bundle-names check(s) FAILED"; exit 1; fi
