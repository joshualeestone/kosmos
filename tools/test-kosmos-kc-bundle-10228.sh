#!/usr/bin/env bash
# kosmos#10228 slice 2c: release_bundle_matches_tree (tools/lib/release-freeze.sh) checks app/bin/kosmos-kc, the keychain
# lock check, by its signature (identifier kosmos-kc), its executable bit and, given, this release's checksum ($8),
# never against the tree; and demands it (as missing) once the tree's build script compiles native-kc. Also: release.sh
# and the step 8 rerun pass $KC_SHA, and the build script's swiftc and probe lines behave as written.
#
# Only the kosmos-kc lines are asserted: these fixtures are not whole bundles.
#
#   bash tools/test-kosmos-kc-bundle-10228.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
. "$REPO/tools/lib/release-freeze.sh"
command -v codesign >/dev/null 2>&1 || { echo "SKIP: needs codesign (macOS)"; exit 0; }
T="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-kc-bundle.XXXXXX")"
trap 'rm -rf "$T"' EXIT
fails=0
ok() { echo "ok   $1"; }
no() { echo "FAIL $1"; fails=$((fails + 1)); }

# A minimal Kosmos tree with the helper's source and a build script that compiles it (or not).
mk_tree() {
  local d="$1"; mkdir -p "$d/web" "$d/engine" "$d/native-kc" "$d/tools"
  printf '{ "version": "0.0.1" }\n' > "$d/package.json"
  printf '<html></html>\n' > "$d/web/index.html"
  printf 'module.exports = 1;\n' > "$d/engine/a.js"
  printf '// kosmos-kc\n' > "$d/native-kc/main.swift"
  if [ "${2:-builds-kc}" = builds-kc ]; then
    printf 'swiftc -O "$REPO/native-kc/main.swift" -o "$STAGE/app/bin/kosmos-kc"\n' > "$d/tools/build-kosmos-bundle.sh"
  else
    printf 'echo build\n' > "$d/tools/build-kosmos-bundle.sh"
  fi
}
mk_tar() { ( cd "$1" && tar -czf "$2" app bin ); }
mk_stage() {
  local d="$1"; mkdir -p "$d/app/web" "$d/app/engine" "$d/app/bin" "$d/bin"
  cp "$TREE/web/index.html" "$d/app/web/index.html"; cp "$TREE/engine/a.js" "$d/app/engine/a.js"
  printf '#!/bin/sh\n' > "$d/bin/kosmos"; chmod +x "$d/bin/kosmos"
}
make_helper() { cp /usr/bin/true "$1"; chmod 755 "$1"; codesign --force -s - -i "${2:-kosmos-kc}" "$1" >/dev/null 2>&1; }
MISSING='missing from the bundle.*app/bin/kosmos-kc'
SIG="keychain lock check's signature does not verify"
run() { release_bundle_matches_tree "$1" "$2" "" "" sealed "" "" "${3:-}" 2>&1 || true; }

TREE="$T/tree"; mk_tree "$TREE"

# 1. RED: a bundle without kosmos-kc, from a tree whose build compiles it, is refused for it, by name.
mk_stage "$T/s1"; mk_tar "$T/s1" "$T/b1.tgz"
out="$(run "$T/b1.tgz" "$TREE")"
grep -q "$MISSING" <<<"$out" && ok "a bundle missing kosmos-kc is refused, by name" || no "a bundle missing kosmos-kc passed: $out"

# 2. CONTROL: the same bundle WITH a signed, executable kosmos-kc has no kosmos-kc complaint.
mk_stage "$T/s2"; make_helper "$T/s2/app/bin/kosmos-kc"; mk_tar "$T/s2" "$T/b2.tgz"
out="$(run "$T/b2.tgz" "$TREE")"
case "$out" in *kosmos-kc*) no "a signed kosmos-kc was complained about: $out" ;; *) ok "a signed, executable kosmos-kc passes its check" ;; esac

# 3. An unsigned kosmos-kc is refused by its signature (and never compared with the tree).
mk_stage "$T/s3"; printf 'not a binary\n' > "$T/s3/app/bin/kosmos-kc"; chmod 755 "$T/s3/app/bin/kosmos-kc"; mk_tar "$T/s3" "$T/b3.tgz"
out="$(run "$T/b3.tgz" "$TREE")"
case "$out" in *"not in the tree: app/bin/kosmos-kc"*) no "kosmos-kc was compared with the tree: $out" ;; *"$SIG"*) ok "an unsigned kosmos-kc is refused by its signature" ;; *) no "an unsigned kosmos-kc passed: $out" ;; esac

# 4. A signed but non-executable kosmos-kc is refused for its mode.
mk_stage "$T/s4"; make_helper "$T/s4/app/bin/kosmos-kc"; chmod 644 "$T/s4/app/bin/kosmos-kc"; mk_tar "$T/s4" "$T/b4.tgz"
out="$(run "$T/b4.tgz" "$TREE")"
case "$out" in *"keychain lock check is not executable"*) ok "a non-executable kosmos-kc is refused" ;; *) no "a non-executable kosmos-kc passed: $out" ;; esac

# 5. A binary signed as kosmos-se, shipped as kosmos-kc, is refused: each helper's check names its own identifier.
mk_stage "$T/s5"; make_helper "$T/s5/app/bin/kosmos-kc" kosmos-se; mk_tar "$T/s5" "$T/b5.tgz"
out="$(run "$T/b5.tgz" "$TREE")"
case "$out" in *"$SIG"*) ok "a kosmos-se binary in kosmos-kc's place is refused" ;; *) no "a kosmos-se binary passed as kosmos-kc: $out" ;; esac

# 6. Its signature must meet the cut's identity requirement too, when one is given.
out="$(release_bundle_matches_tree "$T/b2.tgz" "$TREE" "" "" sealed 'certificate leaf[subject.OU] = "NOSUCHTEAM0"' "" "" 2>&1 || true)"
case "$out" in *"$SIG"*) ok "an ad-hoc kosmos-kc fails a team requirement" ;; *) no "an ad-hoc kosmos-kc met a team requirement: $out" ;; esac

# 7. With this release's checksum given ($8), its own build passes and another build's is refused.
_sha2="$(tar -xzOf "$T/b2.tgz" app/bin/kosmos-kc | shasum -a 256 | awk '{print $1}')"
out="$(run "$T/b2.tgz" "$TREE" "$_sha2")"
case "$out" in *"not the one this release built"*) no "its own build was refused: $out" ;; *) ok "kosmos-kc from this release's build passes the checksum" ;; esac
out="$(run "$T/b2.tgz" "$TREE" "$(printf 'x' | shasum -a 256 | awk '{print $1}')")"
case "$out" in *"keychain lock check is not the one this release built"*) ok "a kosmos-kc from another build is refused" ;; *) no "another build's kosmos-kc passed: $out" ;; esac

# 7b. A link by that name (here to a signed kosmos-se) is refused, not passed unchecked.
mk_stage "$T/s7b"; make_helper "$T/s7b/app/bin/kosmos-se" kosmos-se; ln -s kosmos-se "$T/s7b/app/bin/kosmos-kc"; mk_tar "$T/s7b" "$T/b7b.tgz"
out="$(run "$T/b7b.tgz" "$TREE")"
case "$out" in *"keychain lock check is not a regular file"*) ok "a link named kosmos-kc is refused" ;; *) no "a link named kosmos-kc passed: $out" ;; esac

# 8. A tree whose build does not compile it (an older tree) does not demand it, and a sealed bundle without it has no complaint.
OLD="$T/old"; mk_tree "$OLD" no-kc
out="$(run "$T/b1.tgz" "$OLD")"
case "$out" in *kosmos-kc*) no "a tree whose build does not compile native-kc demanded kosmos-kc: $out" ;; *) ok "a tree whose build does not compile native-kc does not demand it" ;; esac

# 9. release.sh passes $KC_SHA at both comparator calls (4b and 9b), and the step 8 rerun at its one.
_calls="$(grep -c 'release_bundle_matches_tree .*sourced}\\"" "\$SE_SHA" "\$KC_SHA" ||' "$REPO/tools/release.sh")"
[ "$_calls" -eq 2 ] && ok "release.sh passes \$KC_SHA at both comparator calls" || no "release.sh passes \$KC_SHA at $_calls of the 2 comparator calls"
_calls="$(grep -c 'release_bundle_matches_tree .*sourced}\\"" "\$SE_SHA" "\$KC_SHA" ||' "$REPO/tools/release-step8-rerun.sh")"
[ "$_calls" -eq 1 ] && ok "release-step8-rerun.sh passes \$KC_SHA at its comparator call" || no "release-step8-rerun.sh passes \$KC_SHA at $_calls of its 1 comparator call"

# 10. The build script's swiftc line, run as the build runs it with a swiftc that fails, says so and stops (#8772's shape).
_build="$REPO/tools/build-kosmos-bundle.sh"
_cmd="$(awk '/^swiftc .*native-kc\/main.swift/ { print; if ($0 ~ /\\$/) { getline; print } exit }' "$_build")"
if [ -z "$_cmd" ]; then no "the swiftc line for kosmos-kc was not found in build-kosmos-bundle.sh"; else
  mkdir -p "$T/fakebin" "$T/stage/app/bin" "$T/repo/tools"
  printf '#!/bin/sh\necho "error: boom" >&2\nexit 1\n' > "$T/fakebin/swiftc"; chmod +x "$T/fakebin/swiftc"
  printf '13.0\n' > "$T/repo/tools/macos-floor"
  printf '%s\necho REACHED\n' "$_cmd" > "$T/swiftc-line.sh"
  _out="$(PATH="$T/fakebin:$PATH" REPO="$T/repo" STAGE="$T/stage" bash -euo pipefail "$T/swiftc-line.sh" 2>&1)"
  case "$_out" in *"keychain lock check failed to compile"*) ok "a swiftc failure says the lock check failed to compile, under set -e and pipefail" ;; *) no "a swiftc failure did not say so (got: $(printf '%s' "$_out" | tr '\n' ' '))" ;; esac
  case "$_out" in *REACHED*) no "the build went on after swiftc failed" ;; *) ok "the build stops when swiftc fails" ;; esac
fi

# 11. The probe expects kosmos-kc's usage exit, 1 (kosmos-se's is 2): a helper exiting 1 passes it, one exiting 2 or
#     crashing does not, and nor does one that exits 1 without its usage line. The two probe lines are run from the
#     script's own text against stand-in helpers.
_probe="$(grep -E '^(_kc_err="\$\(perl -e .alarm 15; exec @ARGV; exit 127. "\$STAGE/app/bin/kosmos-kc" 2>&1|\{ \[ "\$_kc_rc" -eq 1 \] && case "\$_kc_err" in \*"usage: kosmos-kc")' "$_build")"
if [ "$(printf '%s\n' "$_probe" | wc -l | tr -d ' ')" != 2 ]; then no "the two kosmos-kc probe lines were not found in build-kosmos-bundle.sh"; else
  printf '%s\necho PROBED\n' "$_probe" > "$T/probe.sh"
  for want in 1u:pass 1n:pass 1:fail 2u:fail 139:fail; do
    tag="${want%%:*}"; code="${tag%[un]}"; mkdir -p "$T/p$tag/app/bin"
    if [ "$tag" = "${code}n" ]; then
      printf '#!/bin/sh\necho "dyld: a note first" >&2\necho "usage: kosmos-kc status <keychain file>" >&2\nexit %s\n' "$code" > "$T/p$tag/app/bin/kosmos-kc"
    elif [ "$tag" != "$code" ]; then
      printf '#!/bin/sh\necho "usage: kosmos-kc status <keychain file>" >&2\nexit %s\n' "$code" > "$T/p$tag/app/bin/kosmos-kc"
    else
      printf '#!/bin/sh\necho "no keychain at x" >&2\nexit %s\n' "$code" > "$T/p$tag/app/bin/kosmos-kc"
    fi
    chmod 755 "$T/p$tag/app/bin/kosmos-kc"
    _out="$(STAGE="$T/p$tag" bash -euo pipefail "$T/probe.sh" 2>&1)"
    case "${want#*:}:$_out" in
      pass:*PROBED*) ok "the probe accepts a kosmos-kc that prints its usage line and exits 1" ;;
      fail:*PROBED*) no "the probe passed a kosmos-kc that exits $code (usage line: $([ "$tag" != "$code" ] && echo yes || echo no))" ;;
      fail:*"does not run (exit $code"*) ok "the probe refuses a kosmos-kc that exits $code (usage line: $([ "$tag" != "$code" ] && echo yes || echo no))" ;;
      *) no "the probe on $tag: $_out" ;;
    esac
  done
fi

# 12. The second probe (a non-keychain file, so the signed binary reaches the Security calls): run from the script's own
#     text, from its mktemp line to its check, against stand-ins. Any answer from macOS passes (an error, or exit 0 with
#     locked or unlocked); the pre-Security "no keychain at", exit 0 with anything else, and a crash do not.
_probe2="$(awk '/^_kc_probe_file="\$\(mktemp/ { on = 1 } on { print } on && /^case "\$_kc_rc:\$_kc_err" in "1:"\*"could not read/ { exit }' "$_build")"
if [ "$(printf '%s\n' "$_probe2" | wc -l | tr -d ' ')" != 5 ]; then no "the five lines of the second kosmos-kc probe were not found in build-kosmos-bundle.sh"; else
  printf '%s\necho PROBED\n' "$_probe2" > "$T/probe2.sh"
  for want in read:pass open:pass unlocked:pass locked:pass noisy:pass noisyok:pass nofile:fail zero:fail crash:fail; do
    tag="${want%%:*}"; mkdir -p "$T/q$tag/app/bin"
    case "$tag" in
      read) body='echo "could not read the state of $2 (status -25295)" >&2; exit 1' ;;
      open) body='echo "could not open $2 (status -25294)" >&2; exit 1' ;;
      nofile) body='echo "no keychain at $2" >&2; exit 1' ;;
      unlocked) body='echo unlocked; exit 0' ;;
      locked) body='echo locked; exit 0' ;;
      zero) body='echo something; exit 0' ;;
      noisy) body='echo "dyld: a note first" >&2; echo "could not read the state of $2 (status -25295)" >&2; exit 1' ;;
      noisyok) body='echo "a note first" >&2; echo unlocked; exit 0' ;;
      crash) body='kill -SEGV $$' ;;
    esac
    printf '#!/bin/sh\n[ "$1" = status ] && [ -f "$2" ] || { echo "called wrongly: $*" >&2; exit 9; }\n%s\n' "$body" > "$T/q$tag/app/bin/kosmos-kc"; chmod 755 "$T/q$tag/app/bin/kosmos-kc"
    _out="$(STAGE="$T/q$tag" bash -euo pipefail "$T/probe2.sh" 2>&1)"
    case "${want#*:}:$_out" in
      pass:*PROBED*) ok "the second probe accepts macOS answering ($tag)" ;;
      fail:*PROBED*) no "the second probe passed a kosmos-kc that answered $tag" ;;
      fail:*"did not get an answer from macOS"*) ok "the second probe refuses $tag" ;;
      *) no "the second probe on $tag: $_out" ;;
    esac
  done
fi

# 13. The messages the two probes accept are the ones native-kc/main.swift prints, so a rewording there fails here, at
#     the commit, not at step 4 of a cut.
_kcsrc="$REPO/native-kc/main.swift"
for msg in 'fail("usage: kosmos-kc ' 'fail("could not open \(' 'fail("could not read the state of \('; do
  grep -qF "$msg" "$_kcsrc" && ok "native-kc/main.swift still prints the probe's message: $msg" || no "native-kc/main.swift no longer prints $msg, which the build's kosmos-kc probe expects"
done

[ "$fails" -eq 0 ] && echo "test-kosmos-kc-bundle-10228: all passed" || { echo "test-kosmos-kc-bundle-10228: $fails failed"; exit 1; }
