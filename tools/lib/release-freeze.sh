#!/bin/bash
# The tree a release tests is the tree it builds, by construction (#597).
#
# ⚠️ WHY THIS EXISTS. release.sh used to run every step in the shared main
# checkout, and that checkout is pulled by every agent on the Mac (auto-sync).
# On 2026-08-24 two cuts in a row were fast-forwarded mid-run: the suite and
# the page gate ran on one sha and the bundle that shipped was another, and
# only a byte diff of the SERVED bundle showed it. "Clean and on main" at
# step 1 is a fact about one instant.
#
# So the release freezes: a detached worktree at the bump sha, made by the
# release and removed by it, in which steps 3 through 6 run. A pull into the
# shared checkout from then on changes nothing the release tests or builds.
# And the served bundle is compared against that tree, so the log's "built
# <sha>" is measured rather than remembered.
#
# Usage: source this file.
#   build="$(release_freeze <repo> <sha> <root>)"   prints the worktree path
#   release_thaw <repo> <build>                     removes it
#   release_bundle_matches_tree <tarball> <tree> [<connector-sha> [<native-app-sha> [sealed [<requirement> [<se-sha> [<kc-sha>]]]]]]
#       0 if every tree-derived file in the tarball (app/** and the top-level
#       bin/kosmos command) equals the tree's, web/index.html after the
#       version bake; the connector (app/bin/kosmos-tunnel, not a tree file) is
#       matched against <connector-sha> when given and must be PRESENT if it is;
#       app/release-notes.json (built, not a tree file) must equal the notes the
#       tree's own tools/whats-new-pool.js makes for that version (kosmos#7411);
#       and the other direction (#609): every file the tree and the app need
#       is in the tarball; prints each difference and each missing file;
#       2 when the expected set could not be derived
#   release_bundle_expected_files <tree>           prints that set, one per line

# 🔑 WHAT THE FREEZE MEANS, SAID FOR THE FLEET RATHER THAN FOR THE CUTTER
# (kosmos#1369). The cutter's own tree is safe from here, but the people this
# line reaches are colleagues deciding whether to merge, so it speaks to them.
#
# 🛑 #6130: IT USED TO SAY "MERGING TO MAIN IS SAFE FROM NOW ON", AND THAT IS
# TRUE ONLY FOR A CUT THAT FINISHES FIRST TIME. A cut that aborts and is redone
# freezes CURRENT main, so anything merged in between rides the re-cut untested:
# 0.7.19 took a third cut when #5063 rode one. The team therefore holds merges
# until the cut's version serves on its channel (docs/releasing.md, "call a merge
# freeze for its duration"). On 2026-10-13 an agent read this banner, told the
# PM no hold was needed, and had to be corrected: a prose rule loses to a tool
# that prints the opposite, so the tool now prints the rule.
#
# ⚠️ #1369's lesson still stands, and it is why the hold has an END: a hold with
# no stated end silently became "never merge" on 2026-08-28. This names the
# version, and the hold lifts when that version serves, or when the cutter calls
# the cut off, so an abandoned cut does not leave a hold nothing can end.
#
# It is a function rather than an echo so it can be asserted on: the message IS
# the deliverable here, and an inline echo is not something a test can hold.
release_freeze_notice() {
  local sha="$1" build="$2" version="$3" channel="$4"
  [ -n "$sha" ] && [ -n "$build" ] && [ -n "$version" ] && [ -n "$channel" ] || { echo "release_freeze_notice: sha, build, version and channel are required" >&2; return 1; }
  printf '   frozen at %s, building in %s\n' "${sha:0:12}" "$build"
  printf '   Merges after this line are NOT in this attempt at %s. HOLD MERGES TO MAIN until\n' "$version"
  printf '   %s serves on %s, or the cutter calls this cut off: if it is redone, the re-cut\n' "$version" "$channel"
  printf '   freezes CURRENT main, and anything merged in between rides along untested (#6130).\n'
}

release_freeze() {
  local repo="$1" sha="$2" root="$3" build
  [ -n "$repo" ] && [ -n "$sha" ] && [ -n "$root" ] || { echo "release_freeze: repo, sha and root are required" >&2; return 1; }
  build="$root/kosmos-$sha"
  # git's chatter to stderr, never into the stdout this function returns.
  git -C "$repo" worktree add --detach -q "$build" "$sha" >&2 || return 1
  # ⚠️ Checked, not assumed: the worktree is AT the sha and carries nothing
  # else. A worktree that resolved the sha to something else, or picked up
  # untracked files, would put the whole class back with a reassuring path.
  # ⚠️ THE ADD SUCCEEDED, so a failed check below must remove the worktree it
  # made -- otherwise the shared checkout keeps a phantom registration in
  # .git/worktrees until git gc, and the caller's EXIT trap is not installed
  # until it has this function's return value.
  if [ "$(git -C "$build" rev-parse HEAD)" != "$sha" ]; then
    echo "release_freeze: $build is not at $sha" >&2; release_thaw "$repo" "$build"; return 1
  fi
  if [ -n "$(git -C "$build" status --porcelain)" ]; then
    echo "release_freeze: $build is not clean" >&2; release_thaw "$repo" "$build"; return 1
  fi
  printf '%s' "$build"
}

release_thaw() {
  local repo="$1" build="$2"
  [ -n "$build" ] && [ -d "$build" ] || return 0
  git -C "$repo" worktree remove --force "$build" 2>/dev/null || rm -rf "$build"
  git -C "$repo" worktree prune 2>/dev/null
}

# Where a bundle path comes from in the tree, when it is not the same path.
# ⚠️ ONE RELOCATION, AND IT IS STATED IN TWO PLACES: here and the `cp` in
# tools/build-kosmos-bundle.sh that performs it. Add a relocation there and
# not here and the next release refuses at step 9b with "not in the tree",
# which is the loud direction; the reverse (here and not there) cannot make
# a mismatch pass, because the file would then be missing from the bundle.
# Map a path AS IT SITS IN THE TARBALL to the tree file it was copied from.
# ⚠️ EACH RELOCATION IS STATED HERE AND AT THE `cp` IN build-kosmos-bundle.sh
# THAT PERFORMS IT. app/* mirrors the repo root; two files are relocated
# (bin/kosmos <- install/kosmos, app/bin/kosmos-report-hook.sh <-
# install/kosmos-report-hook.sh); everything else under app/ keeps its path
# with the app/ prefix stripped. Add a relocation there and not here and the
# next release refuses at step 9b with "not in the tree", the loud direction.
release_bundle_source_path() {
  case "$1" in
    bin/kosmos)                    printf '%s' "install/kosmos" ;;
    app/bin/kosmos-report-hook.sh) printf '%s' "install/kosmos-report-hook.sh" ;;
    app/*)                         printf '%s' "${1#app/}" ;;
    *)                             printf '%s' "$1" ;;
  esac
}

# The files the served bundle MUST carry, derived from the tree and from the
# app itself, never from the build script's hand-maintained list (#609): a
# list that duplicated the build's would drift with it, and the failure this
# closes is exactly a cp line dropped from that list. Five sources, each the
# thing that would break without the file:
#   the server's local require graph   a missing module crashes the board
#   every engine/*.js (not *.test.js)  the build copies the glob; a dropped
#                                      glob line drops them all
#   the files the engine resolves      path.join(__dirname, '..', 'bin', X):
#   under bin/ by path                 copied at every agent creation (#731:
#                                      a day of installs could not make one)
#                                      (kosmos-kc only once the build script names native-kc or kosmos-kc, #10228)
#   everything under web/              the build copies the tree; a dropped
#                                      cp -R drops the page
#   the pinned relocations             bin/kosmos (the command) and
#                                      app/bin/kosmos-report-hook.sh, whose
#                                      tree paths differ from their bundle
#                                      paths; app/assets/Kosmos.icns when the
#                                      tree has it
# Prints bundle-relative paths, one per line. Needs node for the require walk
# (the release machine has it; a tree with no server.js prints the rest).
release_bundle_expected_files() {
  local tree="$1" walk rc werr
  [ -d "$tree" ] || { echo "release_bundle_expected_files: no tree at $tree" >&2; return 2; }
  # A Kosmos tree has both; a tree without them would derive a set that is
  # nearly empty and pass a nearly empty bundle, so it is refused, not passed.
  [ -d "$tree/web" ] && [ -d "$tree/engine" ] || { echo "release_bundle_expected_files: $tree has no web/ or no engine/, so it is not a Kosmos tree and the expected set cannot be derived from it" >&2; return 2; }
  printf 'app/server.js\napp/package.json\nbin/kosmos\napp/bin/kosmos-report-hook.sh\n'
  [ -f "$tree/assets/Kosmos.icns" ] && printf 'app/assets/Kosmos.icns\n'
  ( cd "$tree" && [ -d web ] && find web -type f ! -name '.*' | sed 's|^|app/|' )
  ( cd "$tree" && [ -d engine ] && find engine -maxdepth 1 -name '*.js' ! -name '*.test.js' | sed 's|^|app/|' )
  # kosmos#6587: the signed service key set, when the tree carries one (tools/lib/stage-service-keys.sh stages it).
  ( cd "$tree" && find engine -maxdepth 1 \( -name 'service-keys.json' -o -name 'service-keys.json.sig' \) | sed 's|^|app/|' )
  # join( and resolve( both (reporthook.js resolves the hook with path.resolve).
  # The connector is resolved by path too (engine/remote.js) but is not a tree
  # file: the comparator's checksum argument owns it, so it is left out here.
  # app/bin/kosmos-app (#677) is excluded the same way, defensively: nothing
  # under engine/ resolves it today (install/setup.sh places it, not the
  # Node engine), so this exclusion is not load-bearing yet -- but if an
  # engine file ever did reference it this way, demanding it from the TREE
  # as well as verifying it by checksum would be an unresolvable
  # contradiction, the same one this line already prevents for the tunnel.
  ( cd "$tree" && find engine -maxdepth 1 -name '*.js' ! -name '*.test.js' -exec grep -hoE "(join|resolve)\(__dirname, *'\.\.', *'bin', *'[^']*'\)" {} + 2>/dev/null | sed "s/.*'bin', *'\([^']*\)').*/app\/bin\/\1/" | grep -vx -e 'app/bin/kosmos-tunnel' -e 'app/bin/kosmos-app' -e 'app/bin/kosmos-kc' || true )
  # kosmos#10228: app/bin/kosmos-kc, the keychain lock check engine/keychainwall.js names, is compiled from
  # native-kc/main.swift by the BUILD, so it is demanded once any non-comment line of the tree's build script names
  # native-kc or kosmos-kc (slice 2c, Fleet Builders task 31): its source folder or its output, so a wrapped swiftc
  # line, a folder in a variable or a glob all count, and a 2c build
  # cannot ship it unchecked; a stray mention demands it early, which is the loud side. Without it the engine stops a
  # listed agent (keychainwall.js decideHome), and 0.8.53's cut was refused here for a helper no build made.
  # release_bundle_matches_tree checks it by its signature and checksum, never the tree (slice 2c).
  if [ -f "$tree/native-kc/main.swift" ] && [ ! -f "$tree/tools/build-kosmos-bundle.sh" ]; then
    echo "release_bundle_expected_files: $tree has native-kc/main.swift but no tools/build-kosmos-bundle.sh to say whether kosmos-kc is built" >&2; return 2
  fi
  if grep -qE '^[^#]*(native-kc|kosmos-kc)' "$tree/tools/build-kosmos-bundle.sh" 2>/dev/null; then printf 'app/bin/kosmos-kc\n'; fi
  # The require walk needs node; without it the modules outside engine/ would
  # go unlisted and a bundle lacking one would pass, so no node is a refusal,
  # and a walk that throws is one too, with node's own words.
  if [ -f "$tree/server.js" ]; then
    command -v node >/dev/null 2>&1 || { echo "release_bundle_expected_files: node is not on PATH, and the server's require graph (the modules the board cannot start without) needs it" >&2; return 2; }
    # kosmos#10534: node's own words go to a scratch file OUTSIDE the tree. It used to be written in the tree, and
    # this now also runs on the release checkout at a cut's start: a cut killed at that moment would have left the
    # checkout dirty for the next cut's step 1.
    werr="$(mktemp "${TMPDIR:-/tmp}/kosmos-walk-err.XXXXXX")" || { echo "release_bundle_expected_files: could not make a scratch file for the require walk" >&2; return 2; }
    walk="$( cd "$tree" && node -e '
      const path = require("path"), fs = require("fs");
      const seen = new Set(); const q = [path.resolve("server.js")];
      while (q.length) {
        const f = q.pop(); if (seen.has(f)) continue; seen.add(f);
        let s = ""; try { s = fs.readFileSync(f, "utf8"); } catch { continue; }
        for (const m of s.matchAll(/require\(\s*["\x27](\.[^"\x27]+)["\x27]\s*\)/g)) {
          let r = path.resolve(path.dirname(f), m[1]);
          if (!fs.existsSync(r) && fs.existsSync(r + ".js")) r += ".js";
          if (fs.existsSync(r) && fs.statSync(r).isFile()) q.push(r);
        }
      }
      for (const f of seen) console.log("app/" + path.relative(process.cwd(), f));
    ' 2>"$werr" )"; rc=$?
    [ "$rc" -eq 0 ] || { echo "release_bundle_expected_files: the require walk failed (node exit $rc): $(cat "$werr" 2>/dev/null || true)" >&2; rm -f "$werr"; return 2; }
    rm -f "$werr"
    printf '%s\n' "$walk"
  fi
  return 0
}

# Compare every TREE-DERIVED file the served bundle ships against the tree it
# was built from: app/** and the top-level bin/kosmos (the command every user
# runs). runtime/** (a downloaded Node) and VERSION (a build stamp) are not
# tree files and are deliberately not extracted, so they cannot be compared.
# app/web/index.html is compared after the one substitution the build makes.
# $3 (optional): the expected sha256 of app/bin/kosmos-tunnel. The connector
# is NOT a tree file (kosmos-relay builds it), so it is verified against this
# checksum -- the sha of the tunnel THIS release built -- rather than skipped.
# Passing it empty means no bundle is expected to carry a tunnel, and a tunnel
# appearing anyway is a failure (a file the comparison has no source for).
# The expected set below (#609) leaves the tunnel out for that reason: its
# presence and bytes are this checksum's to judge, never the tree's.
# $4 (optional, #677): the expected sha256 of app/bin/kosmos-app, the native
# launcher. Same shape and same reason as $3 -- it IS compiled from a tree
# file (native-app/main.swift), but codesigning changes its bytes, so the
# tree comparison that works for a plain .js file cannot apply to it either;
# this checksum (computed by the caller from the bundle it just built) is its
# source of truth instead. Unlike the tunnel it is not derived-set-excluded
# by name (:154's grep -vx), because nothing under engine/ ever resolves it
# the way engine/remote.js resolves the tunnel, so it never appears as a
# derivation candidate in the first place.
# $5 (optional, #5896 slice 2): "sealed" when the build shipped the sealed app bundle (app/Kosmos.app). Its files are
# assembled and signed by the build, so like the two binaries they are never sought in the tree: the bundle's own
# signature (codesign --verify --deep --strict) is their source of truth, checked once. With "sealed", a tarball
# without the bundle fails; without it, a bundle that is present is still verified.
# $6 (optional, #5896): the code requirement the sealed app must satisfy beyond its identifier (a real cut passes our
# Developer ID team from tools/lib/signing-identity.sh, so an ad-hoc or foreign-signed app fails here).
# $7 (optional, kosmos#7116): the expected sha256 of app/bin/kosmos-se, the Secure Enclave admin signer this release
# built (release.sh takes it from the built tarball). Given, the bundle's must equal it; its signature (identifier
# kosmos-se, plus $6) and executable bit are checked either way, and a sealed bundle from a tree with
# native-se/main.swift must carry it.
# $8 (optional, kosmos#10228): the expected sha256 of app/bin/kosmos-kc, the keychain lock check, checked the same way
# (identifier kosmos-kc); it is required by the demanded set below, not by this argument.
# Then THE OTHER DIRECTION (#609): every file the tree and the app say the
# bundle must carry is in it; a missing one is named. 2 when the set could not
# be derived (not a Kosmos tree, no node for the require walk).
release_bundle_matches_tree() {
  local tar="$1" tree="$2" want_tunnel_sha="${3:-}" want_native_app_sha="${4:-}" want_sealed="${5:-}" want_sealed_req="${6:-}" want_se_sha="${7:-}" want_kc_sha="${8:-}" _sealed_ver tmp ver rel src cmpfile got_tunnel_sha saw_tunnel=0 got_native_app_sha saw_native_app=0 saw_sealed=0 saw_se=0 saw_kc=0 bad=0 expected
  [ -f "$tar" ] && [ -d "$tree" ] || { echo "release_bundle_matches_tree: need a tarball and a tree" >&2; return 2; }
  ver="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$tree/package.json" | head -1)"
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-bundle-cmp.XXXXXX")" || return 2
  # `app bin`: the two tree-derived trees. A tarball missing either is a
  # failure, not a skip -- tar exits non-zero when a named member is absent.
  tar -xzf "$tar" -C "$tmp" app bin || { rm -rf "$tmp"; echo "release_bundle_matches_tree: could not read app/ and bin/ from $tar" >&2; return 2; }
  local n=0
  while IFS= read -r rel; do
    n=$((n+1))
    if [ "$rel" = app/bin/kosmos-tunnel ]; then
      # The connector: verified against the built tunnel's checksum, not the tree.
      if [ -z "$want_tunnel_sha" ]; then echo "   the bundle carries a connector but no expected checksum was given: $rel"; bad=1; continue; fi
      saw_tunnel=1
      got_tunnel_sha="$(shasum -a 256 "$tmp/$rel" | awk '{print $1}')"
      [ "$got_tunnel_sha" = "$want_tunnel_sha" ] || { echo "   the served connector is not the one this release built ($got_tunnel_sha != $want_tunnel_sha): $rel"; bad=1; }
      continue
    fi
    if [ "$rel" = app/bin/kosmos-app ]; then
      # The native launcher: verified against the built app's checksum, not
      # the tree, for the same codesigning reason as the connector.
      if [ -z "$want_native_app_sha" ]; then echo "   the bundle carries a native app but no expected checksum was given: $rel"; bad=1; continue; fi
      saw_native_app=1
      got_native_app_sha="$(shasum -a 256 "$tmp/$rel" | awk '{print $1}')"
      [ "$got_native_app_sha" = "$want_native_app_sha" ] || { echo "   the served native app is not the one this release built ($got_native_app_sha != $want_native_app_sha): $rel"; bad=1; }
      continue
    fi
    case "$rel" in
      app/Kosmos.app/*) saw_sealed=1; continue ;;   # #5896: verified by its signature after this loop
      app/bin/kosmos-se) saw_se=1; continue ;;   # kosmos#7116: compiled and signed by the build; verified after this loop
      app/bin/kosmos-kc) saw_kc=1; continue ;;   # kosmos#10228: the same, for the keychain lock check
    esac
    if [ "$rel" = app/release-notes.json ]; then
      # kosmos#7411: generated by tools/build-kosmos-bundle.sh (whats-new-pool.js notes <version> --platform=mac), so
      # it has no tree file to compare with. It is made again here from the frozen tree, by the same command, and must
      # be identical: a stale or hand-edited notes file is caught, and a tree without the tool cannot vouch for one.
      if [ ! -f "$tree/tools/whats-new-pool.js" ]; then
        echo "   the bundle carries release notes the tree cannot make (no tools/whats-new-pool.js): $rel"; bad=1; continue
      fi
      if ! node "$tree/tools/whats-new-pool.js" notes "$ver" --platform=mac --pool="$tree/release/whats-new-pool.json" --out="$tmp/.release-notes.expected" >/dev/null 2>"$tmp/.release-notes.err"; then
        echo "   the tree could not make the release notes for $ver to compare: $rel: $(head -c 300 "$tmp/.release-notes.err" 2>/dev/null)"; bad=1
      elif ! cmp -s "$tmp/.release-notes.expected" "$tmp/$rel"; then
        echo "   differs from the release notes the tree makes for $ver: $rel"; bad=1
      fi
      continue
    fi
    src="$(release_bundle_source_path "$rel")"
    cmpfile="$tmp/$rel"
    if [ ! -f "$tree/$src" ]; then echo "   not in the tree: $rel"; bad=1
    elif [ "$rel" = app/web/index.html ]; then
      sed "s/__KOSMOS_VERSION__/$ver/" "$tree/$src" | cmp -s - "$cmpfile" || { echo "   differs from the tree beyond the baked version: $rel"; bad=1; }
    else
      cmp -s "$tree/$src" "$cmpfile" || { echo "   differs from the tree: $rel"; bad=1; }
    fi
    # #610 nit 3: content (cmp) is not the whole story. A file that matches
    # byte-for-byte but lost its EXECUTABLE bit is a broken bundle - bin/kosmos
    # served non-executable will not run. The header's goal is content drift; this
    # adds the one mode difference that actually breaks a served file. It fires for
    # EVERY tree-compared member, so it also guards app/bin/kosmos-report-hook.sh
    # (tracked 100755) and any future git-executable file, not just bin/kosmos.
    # (The two checksum-verified binaries above -- kosmos-tunnel, kosmos-app -- are
    # NOT reached here: they `continue` on their sha, and the tree has no copy to
    # read a mode from; asserting THEY are executable is a separate guard, #610 left
    # it out of scope.) `-x` is portable (bash test), and it is a no-op for the
    # non-executable files (the page, engine sources) since both sides are then
    # non-exec. Only when the tree file exists (the not-in-tree case flagged bad above).
    if [ -f "$tree/$src" ] && { { [ -x "$tree/$src" ] && [ ! -x "$cmpfile" ]; } || { [ ! -x "$tree/$src" ] && [ -x "$cmpfile" ]; }; }; then
      echo "   the executable bit differs from the tree: $rel"; bad=1
    fi
  done < <(cd "$tmp" && find app bin -type f 2>/dev/null | sed 's|^\./||')
  if [ "$saw_sealed" -eq 1 ]; then
    codesign --verify --deep --strict "-R=identifier \"com.chaoskosmos.kosmos\"${want_sealed_req:+ and $want_sealed_req}" "$tmp/app/Kosmos.app" >/dev/null 2>&1 \
      || { echo "   the sealed app's signature does not verify (--deep --strict, identifier com.chaoskosmos.kosmos): app/Kosmos.app"; bad=1; }
    # And it is THIS release's: its version is the tree's (the signature alone would pass any earlier team build).
    _sealed_ver="$(plutil -extract CFBundleShortVersionString raw -o - "$tmp/app/Kosmos.app/Contents/Info.plist" 2>/dev/null)" || _sealed_ver=""
    [ "$_sealed_ver" = "$ver" ] || { echo "   the sealed app says version '$_sealed_ver', not this release's $ver: app/Kosmos.app"; bad=1; }
  elif [ "$want_sealed" = sealed ]; then
    echo "   the bundle carries no sealed app (app/Kosmos.app) but one was expected"; bad=1
  fi
  # kosmos#7116 step 2: kosmos-se, the Secure Enclave admin signer, is compiled from native-se/main.swift and signed by
  # the build, so like the sealed app its source of truth is its own signature (the same identity requirement), and
  # it must be executable. PRESENCE: a sealed bundle (every cut, and the served check) from a tree that has
  # native-se/main.swift must carry it; without that the cut's checks would pass a bundle whose admins cannot sign.
  if [ "$saw_se" -eq 1 ]; then
    codesign --verify --strict "-R=identifier \"kosmos-se\"${want_sealed_req:+ and $want_sealed_req}" "$tmp/app/bin/kosmos-se" >/dev/null 2>&1 \
      || { echo "   the Secure Enclave admin signer's signature does not verify (--strict, identifier kosmos-se): app/bin/kosmos-se"; bad=1; }
    [ -x "$tmp/app/bin/kosmos-se" ] || { echo "   the Secure Enclave admin signer is not executable: app/bin/kosmos-se"; bad=1; }
    # $7 (optional): the checksum of the kosmos-se THIS release built (release.sh takes it from the built tarball). Given,
    # the bundle's must be it: a signature alone would pass any earlier team build (review 3, as the sealed app's version).
    if [ -n "$want_se_sha" ]; then
      [ "$(shasum -a 256 "$tmp/app/bin/kosmos-se" | awk '{print $1}')" = "$want_se_sha" ] \
        || { echo "   the Secure Enclave admin signer is not the one this release built: app/bin/kosmos-se"; bad=1; }
    fi
  elif [ "$want_sealed" = sealed ] && [ -f "$tree/native-se/main.swift" ]; then
    echo "   the bundle carries no Secure Enclave admin signer (app/bin/kosmos-se), but the tree has native-se/main.swift"; bad=1
  fi
  # kosmos#10228 slice 2c: kosmos-kc, the keychain lock check, the same way (its own identifier, so neither helper's
  # check passes on the other's binary). PRESENCE is not decided here: release_bundle_expected_files demands it once the
  # tree's build script names native-kc or kosmos-kc, and the walk below names it missing.
  if [ "$saw_kc" -eq 1 ]; then
    codesign --verify --strict "-R=identifier \"kosmos-kc\"${want_sealed_req:+ and $want_sealed_req}" "$tmp/app/bin/kosmos-kc" >/dev/null 2>&1 \
      || { echo "   the keychain lock check's signature does not verify (--strict, identifier kosmos-kc): app/bin/kosmos-kc"; bad=1; }
    [ -x "$tmp/app/bin/kosmos-kc" ] || { echo "   the keychain lock check is not executable: app/bin/kosmos-kc"; bad=1; }
    if [ -n "$want_kc_sha" ]; then
      [ "$(shasum -a 256 "$tmp/app/bin/kosmos-kc" | awk '{print $1}')" = "$want_kc_sha" ] \
        || { echo "   the keychain lock check is not the one this release built: app/bin/kosmos-kc"; bad=1; }
    fi
  elif [ -L "$tmp/app/bin/kosmos-kc" ] || [ -e "$tmp/app/bin/kosmos-kc" ]; then
    # The walk above visits regular files only, so a link (or anything else) by that name never reaches the checks.
    echo "   the keychain lock check is not a regular file: app/bin/kosmos-kc"; bad=1
  fi
  # THE OTHER DIRECTION (#609): every file the tree and the app say the bundle
  # must carry is in it. The loop above walks what IS in the bundle, so a file
  # the build forgot was invisible to it; this walks what SHOULD be.
  # Not through a pipe: sort would eat the derivation's 2. And the set must
  # hold a web/ file and an engine/ file, the two derived sources, or the
  # derivation is broken and would pass a bundle missing the page or the engine.
  if ! expected="$(release_bundle_expected_files "$tree" 2>"$tmp/.derive-err")"; then
    echo "   could not derive the files the bundle must carry from $tree: $(cat "$tmp/.derive-err" 2>/dev/null || true)"; rm -rf "$tmp"; return 2
  fi
  expected="$(printf '%s\n' "$expected" | sort -u)"
  # kosmos#8195: grep -c, not -q: under pipefail an early -q match SIGPIPEs printf once the list outgrows the pipe
  # buffer (measured: 0/200 false at today's 11 KB, 50/50 at 128 times that), and this would refuse a good freeze.
  printf '%s\n' "$expected" | grep -c '^app/web/' >/dev/null && printf '%s\n' "$expected" | grep -c '^app/engine/' >/dev/null || { rm -rf "$tmp"; echo "   the derived set names no web/ file or no engine/ file, so the derivation is broken (it would pass a bundle missing the page or the engine)"; return 2; }
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    [ -f "$tmp/$rel" ] || { echo "   missing from the bundle (the tree and the app need it): $rel"; bad=1; }
  done <<EOS
$expected
EOS
  rm -rf "$tmp"
  # ⚠️ An empty bundle compares equal to everything; zero files is a failure.
  [ "$n" -gt 0 ] || { echo "   the bundle holds no tree-derived files" ; return 1; }
  # ⚠️ PRESENCE, not just checksum-if-present: when a connector sha is
  # expected (a real cut), a bundle that shipped WITHOUT the connector must
  # fail -- a Kosmos with no Plus connector is the exact thing #583 prevents,
  # and its tree files would otherwise all match and pass here.
  if [ -n "$want_tunnel_sha" ] && [ "$saw_tunnel" -eq 0 ]; then
    echo "   the bundle carries no Plus connector (app/bin/kosmos-tunnel) but one was expected"; bad=1
  fi
  # Same presence requirement, same reason, for the native launcher (#677):
  # a bundle that shipped WITHOUT it would otherwise pass on tree files alone.
  if [ -n "$want_native_app_sha" ] && [ "$saw_native_app" -eq 0 ]; then
    echo "   the bundle carries no native app (app/bin/kosmos-app) but one was expected"; bad=1
  fi
  return $bad
}

# kosmos#9685: a versioned artifact this cut built and never served leaves the site checkout, as before, but is MOVED
# into <dest>, a folder beside the site, instead of being deleted. Out of dist/ it is in no deploy and no commit;
# kept, a cut that failed only at step 8 still has the build its suite tested. A failed move falls back to the delete.
#   release_site_keep_aside <dest> <file> <path in the site> <why>
release_site_keep_aside() {
  local dest="$1" f="$2" rel="$3" why="$4"
  if mkdir -p "$dest" 2>/dev/null && mv -f -- "$f" "$dest/" 2>/dev/null; then
    echo "   moved aside: $rel to $dest ($why; kept, not deleted, kosmos#9685)"
  else
    rm -f "$dest/$(basename "$f")" 2>/dev/null   # a move that failed part way must not leave a short copy under the real name
    rmdir "$dest" 2>/dev/null || true
    rm -f "$f" && echo "   removed: $rel ($why; it could not be moved aside to $dest)"
  fi
  return 0   # it runs from the EXIT trap under set -e: one file that can neither move nor go must not end the restore
}

# A cut that fails after it began writing into the site checkout leaves that
# checkout claiming a version it never served: dist/latest.json naming the new
# version, setup.sha256 for an installer nobody can download, and the versioned
# tarball pair whose name is cache-immutable (cut 5 of 0.5.24 refused to
# republish over the pair cut 4 left behind). A stray site deploy in that state
# would publish a latest.json pointing at a version that does not exist.
#   release_site_restore <site> <version> <pair-existed: 0|1> [ptr-existed: 0|1] [backup-root]
# puts the two tracked files back to their committed bytes and takes the
# versioned pair out of the site when this cut created it (kosmos#9685: moved
# aside to <site>.aborted-<version>-<UTC stamp>, not deleted). versions.html is NOT touched.
# ⚠️ #1455 MADE THAT SENTENCE'S OLD REASON HALF-FALSE, so it is restated rather than
# left to mislead. It used to read "its entry is hand-written and the re-cut needs it".
# Under the hand-stamped flow that is still exactly right. Under the pending-file flow
# the entry is MACHINE-inserted at step 7a, and a re-cut is BLOCKED by it rather than
# needing it: the stamp ages, and the next attempt refuses on the past bound.
# 🔑 STILL NOT TOUCHED, DELIBERATELY. This runs from a trap and cannot tell which flow
# the operator used, and versions.html can also carry edits that are nobody's business
# of this cut's. Removing an entry it did not certainly insert is the destructive
# direction. docs/releasing.md's failed-cut checklist names the leftover and the one
# line that clears it, and the step 1 gate now says so too when it sees both.
# Prints what it did. 0 always
# (it runs from a trap; a failure here must not mask the cut's own reason).
release_site_restore() {
  # had_ptr defaults to 1 and bak_root to empty, so a 3-arg caller (before #1548) is a
  # no-op on the pointer: an empty bak_root skips the restore arm, and had_ptr=1 skips
  # the remove arm, leaving the served pointer exactly as it was. Only a caller passing
  # had_ptr=0 (a fresh clone) reaches the remove arm, and only one passing a bak_root
  # holding precut/<file> reaches the restore arm.
  # staging_ptr_had defaults to 1 so a 5-arg caller (before #2036) is a no-op on the
  # staging pointer: had=1 skips its untracked-remove arm below, matching had_ptr's contract.
  # kosmos#7281: linux_had (7th) is the Linux pair's own record; it defaults to 1, so a caller that does not pass it
  # never removes a Linux file.
  local site="$1" v="$2" had="$3" had_ptr="${4:-1}" bak_root="${5:-}" staging_ptr_had="${6:-1}" linux_had="${7:-1}" f rel _u
  [ -n "$site" ] && [ -n "$v" ] && [ -d "$site" ] || { echo "release_site_restore: site and version are required" >&2; return 0; }
  local keep="${site%/}.aborted-$v-$(date -u +%Y%m%dT%H%M%SZ)"   # kosmos#9685: made only if something moves into it
  # #2036: dist/latest-staging.json is restored here too. When it is TRACKED (a prior staging
  # cut committed it), a changed one is checked out back to its committed value like latest.json.
  # The UNTRACKED case -- a first staging cut that created it and then aborted -- is handled by
  # the remove arm just below, because `git checkout` cannot restore a file with no committed copy.
  # #5032: and the staging installer pair, which a staging cut writes in place of the /setup pair (the script
  # too: promote-channel.sh refuses a modified one).
  # setup itself too (it used to put back only the sidecar): with #5032's setup_sha256 a committed setup and its
  # sidecar that disagree make every deploy refuse.
  # kosmos#7281: and the Linux family's two pointers.
  for f in dist/latest.json dist/latest-staging.json dist/latest-linux.json dist/latest-linux-staging.json setup setup.sha256 setup-staging setup-staging.sha256; do
    if git -C "$site" ls-files --error-unmatch "$f" >/dev/null 2>&1; then
      if ! git -C "$site" diff --quiet -- "$f"; then
        git -C "$site" checkout -q -- "$f" && echo "   put back: $f (the cut had changed it; the site checkout no longer claims $v)"
      fi
    fi
  done
  # #5032: an UNTRACKED /setup-staging pair is an aborted cut's leftover, unless origin/main already holds it
  # WITH THESE BYTES (the release commit is pushed from a fresh origin/main at 7b, so a cut that died after that push
  # and before its deploy committed it there without this checkout): then it is left, and the refresh catches up.
  # Other bytes (an older copy on origin/main) are removed, or the next pull would refuse to overwrite them. Removed so a later promote, which copies the
  # pair onto /setup, can never pick up an installer staging never served (promote-channel.sh also
  # refuses an untracked or modified one).
  # kosmos#7281: an untracked Linux pointer is the same leftover (a first Linux cut that aborted), by the same rule.
  for f in setup-staging setup-staging.sha256 dist/latest-linux.json dist/latest-linux-staging.json; do
    if ! git -C "$site" ls-files --error-unmatch "$f" >/dev/null 2>&1 && [ -f "$site/$f" ] \
       && [ "$(git -C "$site" hash-object "$site/$f")" != "$(git -C "$site" rev-parse -q --verify "origin/main:$f" 2>/dev/null)" ]; then
      rm -f "$site/$f" && echo "   removed: $f (committed nowhere, so never served)"
    fi
  done
  # #2036: an UNTRACKED staging pointer this cut created (staging_ptr_had=0) and never served
  # must not linger. It cannot be checked out (no committed copy), so remove it, mirroring the
  # had_ptr=0 fresh-clone remove arm. A prod-channel cut passes staging_ptr_had=1 (default),
  # so this never fires there; a staging cut that inherited a pre-existing pointer also skips it.
  if [ "$staging_ptr_had" != 1 ] \
     && ! git -C "$site" ls-files --error-unmatch dist/latest-staging.json >/dev/null 2>&1 \
     && [ -f "$site/dist/latest-staging.json" ]; then
    rm -f "$site/dist/latest-staging.json" && echo "   removed: dist/latest-staging.json (this cut created the staging pointer and never served it)"
  fi
  if [ "$had" != 1 ]; then
    # 🔑 DERIVED FROM THE NAME, NOT ENUMERATED (#1250). This loop listed the
    # tarball and its .sha256 and missed `dist/kosmos-$v-arm64.manifest.json`,
    # which the cut publishes by the same reasoning and `release.sh` lists in
    # `_site_paths` beside `dist/latest.json`. Baron found the leftover after
    # the 0.5.91 cut died at step 7. A hand-kept list going one short IS the
    # defect, so matching on the shape that makes a file cache-immutable -- the
    # version in its own name -- is what stops a fourth artifact repeating it.
    # An unmatched glob stays literal in bash and the -f test drops it.
    for f in "$site"/dist/kosmos-"$v"-arm64.*; do
      [ -f "$f" ] || continue
      rel="dist/$(basename "$f")"
      # 🛑 TRACKED FILES ARE NOT OURS TO DELETE, AND THIS IS WHY THE THIRD NAME
      # COULD NOT SIMPLY BE APPENDED. `had` is read from the TARBALL alone, and
      # the tarball is gitignored in the site while the manifest is committed.
      # So a fresh site clone re-cutting an already-served version sees no
      # tarball, sets had=0, and a plain `rm` of everything version-named would
      # delete that served release's committed manifest. Skipping tracked paths
      # keeps this loop to what it has always meant: artifacts THIS cut created
      # and never served. `latest.json` above is the tracked case, and it is
      # restored rather than removed for the same reason.
      git -C "$site" ls-files --error-unmatch "$rel" >/dev/null 2>&1 && continue
      release_site_keep_aside "$keep" "$f" "$rel" "this cut created it and never served it; the name is cache-immutable, so it must not linger in the site"
    done
  fi
  # kosmos#7281 review 1 (W3): the Linux family's versioned files, gated on the Linux pair's OWN record: a served Linux
  # tarball on a checkout with no local Mac tarball of the same version is never taken for this cut's leftover.
  if [ "$linux_had" != 1 ]; then
    for f in "$site"/dist/kosmos-"$v"-linux-x64.*; do
      [ -f "$f" ] || continue
      rel="dist/$(basename "$f")"
      git -C "$site" ls-files --error-unmatch "$rel" >/dev/null 2>&1 && continue
      release_site_keep_aside "$keep" "$f" "$rel" "this cut created it and never served it"
    done
  fi
  # #1548: the UNVERSIONED pointer (kosmos-arm64.tar.gz + .sha256) is not a versioned
  # artifact but a pointer that must keep pointing at the SERVED version. release.sh
  # overwrites it before the deploy and backs the pre-cut copy up under bak_root
  # (BUILD_ROOT), NOT beside the served file, so it never sits untracked in the shared
  # site checkout where a stray `git add -A` could stage it into a deploy. Restore that
  # copy here; if none was backed up AND the pointer did not pre-exist (had_ptr!=1, a
  # fresh site clone), remove the one this cut created, so no later deploy publishes an
  # abandoned build against the stale committed latest.json. A missing backup with
  # had_ptr=1 means the overwrite never happened (aborted before it) OR the backup
  # failed -- either way leaving the served pointer in place is the safe answer.
  for _u in kosmos-arm64.tar.gz kosmos-arm64.tar.gz.sha256; do
    if [ -n "$bak_root" ] && [ -f "$bak_root/precut/$_u" ]; then
      mv -f "$bak_root/precut/$_u" "$site/dist/$_u" \
        && echo "   put back: dist/$_u (the served pointer; the site no longer offers the aborted build)"
    elif [ "$had_ptr" != 1 ] && [ -f "$site/dist/$_u" ]; then
      rm -f "$site/dist/$_u" \
        && echo "   removed: dist/$_u (this cut created the pointer on a fresh clone and never served it)"
    fi
  done
  return 0
}
