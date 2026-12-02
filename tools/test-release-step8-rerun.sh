#!/bin/bash
# kosmos#9686: tools/release-step8-rerun.sh deploys a failed cut's kept build only when it is the tested one
# and the site still names it, never changes the kept folder, and runs release.sh's own steps 9-11.
#
# Hermetic: a fake site (a git repo with a bare origin), a fake host (a `curl` on PATH that serves files from
# a folder), a fake `vercel` on PATH that "deploys" by copying the export into that folder, and a throwaway
# kosmos repo holding this tree's tools/ for the frozen tree. Nothing reaches the network, the real site or
# a running cut. Each refusal arm runs on a fresh fixture whose untouched copy is the happy arm, so every
# refusal has a passing control.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
SRC="$PWD"
FAILS=0; ok(){ echo "PASS  $1"; }; bad(){ echo "FAIL  $1"; FAILS=$((FAILS+1)); }
T="$(mktemp -d "${TMPDIR:-/tmp}/step8-rerun-9686.XXXXXX")"
trap 'rm -rf "$T"' EXIT
V=9.9.9

# ---- parity: the steps 9-11 block is release.sh's, byte for byte ---------------------------------------
block_of_release() {   # <release.sh>
  awk '/^step "== 9\. verify what is SERVED/{p=1} /^# kosmos#6831: the cut reached its end/{p=0} p' "$1"
}
block_of_rerun() {   # <release-step8-rerun.sh>
  awk '/^# ---- END release\.sh steps 9-11/{p=0} p; /^# ---- BEGIN release\.sh steps 9-11/{p=1}' "$1"
}
block_of_release tools/release.sh > "$T/b.release"; block_of_rerun tools/release-step8-rerun.sh > "$T/b.rerun"
if [ -s "$T/b.release" ] && [ "$(wc -l < "$T/b.release")" -gt 250 ] && cmp -s "$T/b.release" "$T/b.rerun"; then
  ok "parity: the rerun's steps 9-11 are release.sh's, byte for byte ($(wc -l < "$T/b.release" | tr -d ' ') lines)"
else
  bad "parity: the rerun's steps 9-11 differ from release.sh's (diff the BEGIN/END block against release.sh's step 9 to its _REL_FINISHED line)"
fi
# Control: the comparison can fail. One changed character in a copy of release.sh is seen.
sed 's/SIX READS"$/SIX READS!"/' tools/release.sh > "$T/release.mut"
block_of_release "$T/release.mut" > "$T/b.mut"
if ! cmp -s "$T/b.mut" "$T/b.rerun" && ! cmp -s tools/release.sh "$T/release.mut"; then ok "parity control: a one-character change to release.sh's block is seen"
else bad "parity control: the mutation did not apply or was not seen"; fi
# And release.sh's block must still start and end where the extraction expects (a moved marker would empty it).
grep -q '^# kosmos#6831: the cut reached its end' tools/release.sh && grep -q '^step "== 9\. verify what is SERVED' tools/release.sh \
  && ok "parity: release.sh still has both markers the block is cut at" || bad "parity: a marker the block is cut at is gone from release.sh"

# ---- the names steps 9-11 read and do not set are all checked before the block runs ----------------------
# Derived from the block, so a release.sh change that makes the block read a new name reds here until the
# rerun sets it and lists it in RERUN_BLOCK_NEEDS (or RERUN_BLOCK_MAY_BE_EMPTY).
# A NAME="$NAME" prefix (SITE="$SITE" bash ...) passes a value on, so it counts as a read, not a set. Known
# limit: any other NAME=... text (a prefix with another value, or one inside an echo string) still counts as a
# set, so such a name relies on being listed by hand.
# A name read only with a default (${HOST:-...}) needs nothing set; a bare read anywhere makes it needed.
reads_not_sets() {   # <block file>: the names it reads without a default and never assigns
  local used set
  used="$(grep -oE '\$\{?[A-Za-z_][A-Za-z0-9_]*(:[-+])?' "$1" | grep -vE ':[-+]$' | sed 's/^\$[{]*//' | sort -u)"
  set="$( { grep -oE '(^|[ ;(])(local )?[A-Za-z_][A-Za-z0-9_]*=' "$1" | sed -E 's/^[ ;(]//; s/^local //; s/=$//'
            grep -oE 'local [a-z_ ]+' "$1" | tr ' ' '\n' | grep -v '^local$'
            grep -oE 'for [A-Za-z_]+ in' "$1" | awk '{print $2}'; } | sort -u \
          | grep -vxF -f <(grep -oE '([A-Za-z_][A-Za-z0-9_]*)="\$\{?[A-Za-z_][A-Za-z0-9_]*' "$1" | awk -F'="' '{n=$2; gsub(/[${]/,"",n); if (n==$1) print $1}' | sort -u; echo __none__))"
  comm -23 <(printf '%s\n' "$used") <(printf '%s\n' "$set")
}
listed="$(sed -n 's/^RERUN_BLOCK_NEEDS="\(.*\)"$/\1/p; s/^RERUN_BLOCK_MAY_BE_EMPTY="\(.*\)"$/\1/p' tools/release-step8-rerun.sh | tr ' ' '\n')"
missing="$(reads_not_sets "$T/b.rerun" | grep -vxF -f <(printf '%s\n' "$listed") || true)"
[ -n "$listed" ] && [ -z "$missing" ] && ok "every name steps 9-11 read and do not set is checked before them ($(reads_not_sets "$T/b.rerun" | wc -l | tr -d ' ') names)" \
  || bad "steps 9-11 read names the rerun does not check first: $(printf '%s' "$missing" | tr '\n' ' ')"
{ cat "$T/b.rerun"; echo 'echo "$SOME_NEW_INPUT"'; } > "$T/b.more"
reads_not_sets "$T/b.more" | grep -vxF -f <(printf '%s\n' "$listed") | grep -cx SOME_NEW_INPUT >/dev/null \
  && ok "needs control: a new name the block reads is seen as unchecked" || bad "needs control: a new name was not seen"

# ---- every function steps 9-11 call is defined in a lib the rerun sources, or by the rerun itself ---------
# A release.sh change could make the block call a helper defined in release.sh itself; parity would pass once
# the copy follows, and the rerun would die at that line, after the deploy. Candidates are every name in the
# block that is a function somewhere in release.sh or tools/lib.
calls_unmet() {   # <block file>
  local fns cand own n
  fns="$(grep -hoE '^[A-Za-z_][A-Za-z0-9_]*\(\)' tools/release.sh tools/lib/*.sh | tr -d '()' | sort -u)"
  cand="$(grep -oE '[A-Za-z_][A-Za-z0-9_]*' "$1" | sort -u | comm -12 - <(printf '%s\n' "$fns"))"
  own="$( { grep -oE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*\(\)' "$1"; grep -oE '^[A-Za-z_][A-Za-z0-9_]*\(\)' tools/release-step8-rerun.sh; } | tr -d '() \t' | sort -u)"
  for n in $(comm -23 <(printf '%s\n' "$cand") <(printf '%s\n' "$own")); do
    ( REPO="$PWD"; while IFS= read -r l; do eval "$l"; done < <(grep -E '^\. "\$REPO/tools/lib/[a-z0-9-]+\.sh"$' tools/release-step8-rerun.sh)
      [ "$(type -t "$n")" = function ] ) >/dev/null 2>&1 || echo "$n"
  done
}
unmet="$(calls_unmet "$T/b.rerun")"
[ -z "$unmet" ] && ok "every function steps 9-11 call is defined once the rerun's libs are sourced" || bad "steps 9-11 call functions the rerun never defines: $(printf '%s' "$unmet" | tr '\n' ' ')"
{ cat "$T/b.rerun"; echo 'cut_record_done 0'; } > "$T/b.call"
calls_unmet "$T/b.call" | grep -cx cut_record_done >/dev/null && ok "calls control: a helper defined only in release.sh is seen as undefined" || bad "calls control: cut_record_done was not seen"

# ---- shared pieces ----------------------------------------------------------------------------------------
mkdir -p "$T/bin"
cat > "$T/bin/curl" <<'EOS'
#!/bin/bash
# A fake host: serves $FAKE_SERVED/<path> for any http(s) URL; -f, -o, -w '%{http_code}' as curl does.
fail=0; out=""; fmt=""; url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2; continue ;;
    -w) fmt="$2"; shift 2; continue ;;
    -m|-H) shift 2; continue ;;
    http://*|https://*) url="$1" ;;
    --*) ;;
    -*f*) fail=1 ;;
  esac
  shift
done
[ -z "${CURL_CALLS:-}" ] || echo "$url" >> "$CURL_CALLS"
upath="${url#*://}"; upath="/${upath#*/}"; upath="${upath%%\?*}"
f="$FAKE_SERVED$upath"
if [ -f "$f" ]; then code=200; else code=404; fi
if [ "$code" = 200 ]; then
  if [ -n "$out" ]; then cp "$f" "$out"; else cat "$f"; fi
elif [ -n "$out" ]; then : > "$out"
else [ "$fail" = 1 ] || printf 'Not Found'
fi
[ -n "$fmt" ] && printf "${fmt//%\{http_code\}/$code}"
[ "$fail" = 1 ] && [ "$code" != 200 ] && exit 22
exit 0
EOS
cat > "$T/bin/vercel" <<'EOS'
#!/bin/bash
# A fake vercel: `deploy` replaces the served folder with the current folder, unless VERCEL_MODE says otherwise.
echo "$*" >> "$VERCEL_CALLS"
case "$1" in
  whoami) exit 0 ;;
  deploy)
    case "${VERCEL_MODE:-ok}" in
      fail) echo "Error: fetch failed"; exit 1 ;;
      fail-promote) printf '%s  Kosmos.pkg\n' "$(printf '3%.0s' $(seq 64))" > "$FAKE_SERVED/dist/Kosmos.pkg.sha256"; echo "Error: fetch failed"; exit 1 ;;
      ok) rm -rf "$FAKE_SERVED" && cp -R "$PWD" "$FAKE_SERVED" && echo "https://fake.vercel.app"; exit 0 ;;
      nothing) echo "https://fake.vercel.app"; exit 0 ;;   # kosmos#8494: exit 0, no deployment made
      fail-sitemove) git -C "$FAKE_SITE" -c user.name=t -c user.email=t@t commit --allow-empty -qm "a later deploy" && git -C "$FAKE_SITE" push -q origin main
                     echo "Error: fetch failed"; exit 1 ;;   # someone else's site push lands during the retry wait
      fail-once) if [ "$(grep -c '^deploy' "$VERCEL_CALLS")" -le 1 ]; then echo "Error: fetch failed"; exit 1; fi
                 rm -rf "$FAKE_SERVED" && cp -R "$PWD" "$FAKE_SERVED" && echo "https://fake.vercel.app"; exit 0 ;;   # 0.8.42's network error, then a clean try
      fail-land) rm -rf "$FAKE_SERVED" && cp -R "$PWD" "$FAKE_SERVED"; echo "Error: fetch failed"; exit 1 ;;   # failed, landed anyway
    esac ;;
esac
exit 1
EOS
cat > "$T/bin/no-cut" <<'EOS'
#!/bin/bash
exit 1
EOS
chmod +x "$T/bin/curl" "$T/bin/vercel" "$T/bin/no-cut"

# A throwaway kosmos repo with this tree's tools/ and the pkg inputs, for the frozen tree.
K="$T/kosmos"; mkdir -p "$K/install"
cp -R tools "$K/tools"
for d in pkg-scripts pkg-resources pkg-verify; do cp -R "install/$d" "$K/install/$d"; done
git -C "$K" init -q -b main && git -C "$K" add -A && git -C "$K" -c user.name=t -c user.email=t@t commit -qm app
APP="$(git -C "$K" rev-parse HEAD)"
PKG_WANT="$(. tools/lib/signing-identity.sh; . tools/lib/pkg-inputs.sh; pkg_input_sha "$K")" || { bad "could not compute the fixture's pkg input sha"; exit 1; }

sha_of() { shasum -a 256 "$1" | awk '{print $1}'; }
pkg_triple() {   # <dir> <name> <bytes> <inputs sha>
  printf '%s' "$3" > "$1/$2"; local s; s="$(sha_of "$1/$2")"
  printf '%s  %s\n' "$s" "$2" > "$1/$2.sha256"; printf '%s\npkg:%s\n' "$4" "$s" > "$1/$2.inputs"
}

# fixture <name>: a site at $T/<name>/chaoskosmos-site whose pushed origin/main names $V on staging as the
# kept build, the build kept beside it, a cut log naming it, and a host serving 9.9.8 and the Download pkg.
fixture() {
  F="$T/$1"; mkdir -p "$F/build/app/bin" "$F/served/dist"
  SITE="$F/chaoskosmos-site"; KEPT="$SITE.aborted-$V-20261202T081500Z"; LOG="$F/cut.log"
  export FAKE_SITE="$SITE" FAKE_SERVED="$F/served" VERCEL_CALLS="$F/vercel.calls" CURL_CALLS="$F/curl.calls"; : > "$VERCEL_CALLS"; : > "$CURL_CALLS"
  printf 'tunnel' > "$F/build/app/bin/kosmos-tunnel"; printf 'app' > "$F/build/app/bin/kosmos-app"
  mkdir -p "$KEPT"; tar -czf "$KEPT/kosmos-$V-arm64.tar.gz" -C "$F/build" app
  SHA_K="$(sha_of "$KEPT/kosmos-$V-arm64.tar.gz")"
  printf '%s  kosmos-%s-arm64.tar.gz\n' "$SHA_K" "$V" > "$KEPT/kosmos-$V-arm64.tar.gz.sha256"
  SHA_L=""
  if [ "${WITH_LINUX:-0}" = 1 ]; then
    printf 'linux build' > "$F/build/linux"; tar -czf "$KEPT/kosmos-$V-linux-x64.tar.gz" -C "$F/build" linux
    SHA_L="$(sha_of "$KEPT/kosmos-$V-linux-x64.tar.gz")"
    printf '%s  kosmos-%s-linux-x64.tar.gz\n' "$SHA_L" "$V" > "$KEPT/kosmos-$V-linux-x64.tar.gz.sha256"
  fi
  git init -q --bare -b main "$F/origin.git"
  git init -q -b main "$SITE"; git -C "$SITE" remote add origin "$F/origin.git"
  mkdir -p "$SITE/dist" "$SITE/.vercel"
  printf 'node_modules\n.git\n' > "$SITE/.vercelignore"
  printf '*.tar.gz\n*.tar.gz.sha256\n*.pkg\n*.pkg.sha256\n*.pkg.inputs\n.vercel\n' > "$SITE/.gitignore"
  printf '{"projectId":"p","orgId":"o"}\n' > "$SITE/.vercel/project.json"
  printf '{"version":"9.9.8","sha256":"%s","artifact":"kosmos-9.9.8-arm64.tar.gz"}\n' "$(printf 'a%.0s' $(seq 64))" > "$SITE/dist/latest.json"
  printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-arm64.tar.gz"}\n' "$V" "$SHA_K" "$V" > "$SITE/dist/latest-staging.json"
  printf '{"manifest":1,"version":"%s","sha256":"%s","app":{"commit":"%s","dirty":false}}\n' "$V" "$SHA_K" "$APP" > "$SITE/dist/kosmos-$V-arm64.manifest.json"
  printf '<html></html>\n' > "$SITE/index.html"
  [ -z "$SHA_L" ] || printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-linux-x64.tar.gz"}\n' "$V" "$SHA_L" "$V" > "$SITE/dist/latest-linux-staging.json"
  pkg_triple "$SITE/dist" Kosmos.pkg "the download button's pkg" "$(printf 'b%.0s' $(seq 64))"
  pkg_triple "$SITE/dist" Kosmos-staging.pkg "the staging pkg" "$PKG_WANT"
  git -C "$SITE" add -A && git -C "$SITE" -c user.name=t -c user.email=t@t commit -qm "release $V" && git -C "$SITE" push -q origin main
  cp "$SITE/dist/Kosmos.pkg" "$SITE/dist/Kosmos.pkg.sha256" "$SITE/dist/Kosmos.pkg.inputs" "$F/served/dist/"
  # A served older build in the site's dist/, as a real checkout holds: every deploy carries it again.
  printf 'old build' > "$SITE/dist/kosmos-9.9.8-arm64.tar.gz"
  printf '%s  kosmos-9.9.8-arm64.tar.gz\n' "$(sha_of "$SITE/dist/kosmos-9.9.8-arm64.tar.gz")" > "$SITE/dist/kosmos-9.9.8-arm64.tar.gz.sha256"
  cp "$SITE/dist/kosmos-9.9.8-arm64.tar.gz" "$SITE/dist/kosmos-9.9.8-arm64.tar.gz.sha256" "$F/served/dist/"
  printf "== 8. deploy\n   (#5471 record) THIS cut's build is sha256 %s; once deployed it is served as https://h/dist/kosmos-%s-arm64.tar.gz.sha256 (equal: this cut landed)\n" "$SHA_K" "$V" > "$LOG"
}
# The kept folder's names and bytes, to show a run left it as it was.
kept_state() { ( cd "$KEPT" && for f in *; do printf '%s %s\n' "$f" "$(sha_of "$f")"; done ) 2>/dev/null; }
run() {   # runs the tool on the current fixture; prints its output to $F/out, returns its exit status
  PATH="$T/bin:$PATH" HOST=https://h KOSMOS_SITE="$SITE" KOSMOS_CUT_PROBE="$T/bin/no-cut" KOSMOS_HARNESS_PROBE="${HARNESS_PROBE:-$T/bin/no-cut}" KOSMOS_RUN_MARKER_DIR="$F/markers" \
    KOSMOS_DEPLOY_LANDED_TRIES=2 KOSMOS_DEPLOY_LANDED_WAIT_S=0 KOSMOS_VERCEL_TRIES="${KOSMOS_VERCEL_TRIES:-1}" KOSMOS_VERCEL_RETRY_S="${KOSMOS_VERCEL_RETRY_S:-0}" KOSMOS_LEFTOVERS_TRIES=1 KOSMOS_RERUN_PKG_READ_WAIT_S=0 \
    KOSMOS_STEP8_RERUN_TEST=1 KOSMOS_STEP8_RERUN_TEST_STOP=after-deploy TMPDIR="$F" \
    bash "$K/tools/release-step8-rerun.sh" "$V" "${RUN_KEPT:-$KEPT}" --log "$LOG" > "$F/out" 2>&1
}
deployed() { [ -s "$VERCEL_CALLS" ] && grep -q '^deploy' "$VERCEL_CALLS"; }

# ---- the happy path, and the control for every refusal below ---------------------------------------------
fixture happy; before="$(kept_state)"; run; rc=$?
if [ "$rc" = 3 ] && grep -q 'TEST SEAM: stopped after step 8' "$F/out" && grep -q 'steps 9-11 have every value they read' "$F/out" && deployed \
   && cmp -s "$F/served/dist/kosmos-$V-arm64.tar.gz" "$KEPT/kosmos-$V-arm64.tar.gz" \
   && cmp -s "$F/served/dist/Kosmos.pkg" "$SITE/dist/Kosmos.pkg"; then
  ok "happy: the kept build deploys, is seen served, and the Download pkg is the one served before"
else bad "happy: rc=$rc; $(tail -5 "$F/out" | tr '\n' '|')"; fi
grep -q 'nothing else ships with this build' "$F/out" && ok "happy: no later site commit, and it says so" \
  || bad "happy: no 'nothing else ships' line"
[ "$(kept_state)" = "$before" ] && [ -n "$before" ] && ok "happy: the kept folder is as it was" || bad "happy: the kept folder changed"
cmp -s "$SITE/dist/kosmos-$V-arm64.tar.gz" "$KEPT/kosmos-$V-arm64.tar.gz" && ok "happy: the served pair is copied into the site checkout's dist/" || bad "happy: the site checkout did not get the served pair"
[ -z "$(git -C "$SITE" status --porcelain)" ] && ok "happy: the site checkout has no tracked change and nothing new to commit" || bad "happy: the site checkout is dirty: $(git -C "$SITE" status --porcelain | head -3 | tr '\n' '|')"

fixture laterpage; printf '<p>later</p>\n' > "$SITE/later.html"; git -C "$SITE" add later.html
git -C "$SITE" -c user.name=t -c user.email=t@t commit -qm "a later page" && git -C "$SITE" push -q origin main
run; rc=$?
if [ "$rc" = 3 ] && deployed && grep -q 'these ship with this build too' "$F/out" && grep -q ' a later page$' "$F/out"; then
  ok "a site commit after the cut's pointer commit is listed before the deploy"
else bad "later page: rc=$rc; $(grep -n 'ship' "$F/out" | tr '\n' '|')"; fi

# ---- a deploy that never lands leaves the kept folder whole and can be run again ------------------------
fixture fails; before="$(kept_state)"; VERCEL_MODE=fail run; rc=$?
if [ "$rc" = 1 ] && grep -q 'was not seen served' "$F/out" && [ "$(kept_state)" = "$before" ] && [ ! -e "$SITE/dist/kosmos-$V-arm64.tar.gz" ]; then
  ok "vercel fails: exit 1, the kept folder as it was, nothing copied into the site"
else bad "vercel fails: rc=$rc; $(tail -3 "$F/out" | tr '\n' '|')"; fi
VERCEL_MODE=ok run; rc=$?
[ "$rc" = 3 ] && cmp -s "$F/served/dist/kosmos-$V-arm64.tar.gz" "$KEPT/kosmos-$V-arm64.tar.gz" && ok "vercel fails, then a second run deploys the same kept folder" || bad "second run after a failure: rc=$rc"

# ---- refusals: each must stop before vercel is called ----------------------------------------------------
refuses() {   # <label> <expected text>
  local rc=0; run || rc=$?
  if [ "$rc" != 0 ] && [ "$rc" != 3 ] && ! deployed && grep -qF -- "$2" "$F/out" && [ "$(kept_state)" = "$before" ]; then ok "refuses: $1"
  else bad "refuses: $1 (rc=$rc, deployed=$(deployed && echo yes || echo no)); $(grep -v '^ ' "$F/out" | tail -3 | tr '\n' '|')"; fi
}
fixture logother; before="$(kept_state)"
printf "   (#5471 record) THIS cut's build is sha256 %s; once deployed it is served as https://h/dist/kosmos-%s-arm64.tar.gz.sha256\n" "$(printf 'c%.0s' $(seq 64))" "$V" > "$LOG"; refuses "the cut log names another build" "refusing to deploy a build no suite ran"
fixture lognone; before="$(kept_state)"; printf 'nothing\n' > "$LOG"; refuses "the log has no step 8 record for this version" "has no step 8 record line"
fixture tamper; printf 'x' >> "$KEPT/kosmos-$V-arm64.tar.gz"; before="$(kept_state)"; refuses "the kept tarball is not its .sha256's bytes" "is not the build its .sha256 names"
fixture name; RUN_KEPT="$F/elsewhere.aborted-$V-20261202T081500Z"; mkdir -p "$RUN_KEPT"; cp "$KEPT"/* "$RUN_KEPT/"; before="$(kept_state)"
refuses "a folder not named for this site" "is not a folder a failed cut of $V kept for this site"; unset RUN_KEPT
fixture notbeside; RUN_KEPT="$F/elsewhere/$(basename "$KEPT")"; mkdir -p "$RUN_KEPT"; cp "$KEPT"/* "$RUN_KEPT/"; before="$(kept_state)"
refuses "a rightly named folder that is not beside the site" "is not beside"; unset RUN_KEPT
fixture stagingbytes; before="$(kept_state)"
printf '{"version":"%s","sha256":"%s","artifact":"kosmos-%s-arm64.tar.gz","pkg_sha256":"%s"}\n' "$V" "$SHA_K" "$V" "$(printf '6%.0s' $(seq 64))" > "$SITE/dist/latest-staging.json"
git -C "$SITE" -c user.name=t -c user.email=t@t commit -qam p && git -C "$SITE" push -q origin main
refuses "a staging pkg that is not the one the staging pointer names" "is not the one the site's staging pointer names"
fixture moved; before="$(kept_state)"
printf '{"version":"9.9.10","sha256":"%s"}\n' "$SHA_K" > "$SITE/dist/latest-staging.json"; git -C "$SITE" -c user.name=t -c user.email=t@t commit -qam next && git -C "$SITE" push -q origin main
refuses "origin/main's staging pointer names another version" "names 9.9.10, not $V"
fixture prod; before="$(kept_state)"
printf '{"version":"%s","sha256":"%s"}\n' "$V" "$SHA_K" > "$SITE/dist/latest.json"; git -C "$SITE" -c user.name=t -c user.email=t@t commit -qam prod && git -C "$SITE" push -q origin main
refuses "a prod cut" "reruns staging cuts only"
fixture frozen; before="$(kept_state)"
: > "$SITE/dist/POINTER_FROZEN"; git -C "$SITE" add dist/POINTER_FROZEN && git -C "$SITE" -c user.name=t -c user.email=t@t commit -qm freeze && git -C "$SITE" push -q origin main
refuses "a frozen site" "FROZEN"
fixture manifest; before="$(kept_state)"
printf '{"version":"%s","sha256":"%s","app":{"commit":"%s"}}\n' "$V" "$(printf 'd%.0s' $(seq 64))" "$APP" > "$SITE/dist/kosmos-$V-arm64.manifest.json"
git -C "$SITE" -c user.name=t -c user.email=t@t commit -qam m && git -C "$SITE" push -q origin main
refuses "the committed manifest names another build" "manifest.json names build"
fixture linux; before="$(kept_state)"
printf '{"version":"%s","sha256":"%s"}\n' "$V" "$(printf 'e%.0s' $(seq 64))" > "$SITE/dist/latest-linux-staging.json"
git -C "$SITE" add -A && git -C "$SITE" -c user.name=t -c user.email=t@t commit -qm l && git -C "$SITE" push -q origin main
refuses "a Linux pointer for this version with no Linux pair kept" "no Linux pair was kept"
fixture other; before="$(kept_state)"; printf '%s  kosmos-%s-arm64.tar.gz\n' "$(printf 'f%.0s' $(seq 64))" "$V" > "$F/served/dist/kosmos-$V-arm64.tar.gz.sha256"
refuses "another build of this version is served" "another build of $V is served"
fixture stray; before="$(kept_state)"; printf 'stray' > "$SITE/dist/kosmos-9.9.10-arm64.tar.gz"
printf '%s  kosmos-9.9.10-arm64.tar.gz\n' "$(sha_of "$SITE/dist/kosmos-9.9.10-arm64.tar.gz")" > "$SITE/dist/kosmos-9.9.10-arm64.tar.gz.sha256"
refuses "a leftover tarball of another version in the site's dist/" "which the host does not serve"
fixture oldother; before="$(kept_state)"; printf '%s  kosmos-9.9.8-arm64.tar.gz\n' "$(printf '5%.0s' $(seq 64))" > "$F/served/dist/kosmos-9.9.8-arm64.tar.gz.sha256"
refuses "an older tarball the host serves other bytes for" "the host serves another build under that name"
fixture strayv; before="$(kept_state)"; printf 'linux' > "$SITE/dist/kosmos-$V-linux-x64.tar.gz"
printf '%s  kosmos-%s-linux-x64.tar.gz\n' "$(sha_of "$SITE/dist/kosmos-$V-linux-x64.tar.gz")" "$V" > "$SITE/dist/kosmos-$V-linux-x64.tar.gz.sha256"
refuses "a Linux tarball of this version the kept folder does not hold" "the kept folder holds no Linux pair"
fixture pkgmoved; before="$(kept_state)"; printf '%s  Kosmos.pkg\n' "$(printf '1%.0s' $(seq 64))" > "$F/served/dist/Kosmos.pkg.sha256"
refuses "the served Download pkg is not the export's" "is not the one served now"
fixture stagingpkg; before="$(kept_state)"; pkg_triple "$SITE/dist" Kosmos-staging.pkg "another staging pkg" "$(printf '2%.0s' $(seq 64))"
refuses "the staging pkg was not built from this build's tree" "was not built from this build's tree"
fixture cutlive; before="$(kept_state)"; printf '#!/bin/bash\necho "4242 bash tools/release.sh 9.9.9"\nexit 0\n' > "$F/cut"; chmod +x "$F/cut"
rc=0; PATH="$T/bin:$PATH" HOST=https://h KOSMOS_SITE="$SITE" KOSMOS_CUT_PROBE="$F/cut" KOSMOS_RUN_MARKER_DIR="$F/markers" \
  KOSMOS_STEP8_RERUN_TEST=1 KOSMOS_STEP8_RERUN_TEST_STOP=after-deploy TMPDIR="$F" bash "$K/tools/release-step8-rerun.sh" "$V" "$KEPT" --log "$LOG" > "$F/out" 2>&1 || rc=$?
[ "$rc" != 0 ] && ! deployed && grep -q 'a cut is running on this Mac' "$F/out" && [ "$(kept_state)" = "$before" ] && ok "refuses: a cut is running on this machine" || bad "refuses: a running cut (rc=$rc); $(tail -2 "$F/out" | tr '\n' '|')"

# ---- a Linux pair kept beside the Mac one ----------------------------------------------------------------
WITH_LINUX=1 fixture linuxok; before="$(kept_state)"; run; rc=$?
[ "$rc" = 3 ] && deployed && cmp -s "$F/served/dist/kosmos-$V-linux-x64.tar.gz" "$KEPT/kosmos-$V-linux-x64.tar.gz" \
  && cmp -s "$SITE/dist/kosmos-$V-linux-x64.tar.gz" "$KEPT/kosmos-$V-linux-x64.tar.gz" && [ "$(kept_state)" = "$before" ] \
  && ok "a Linux pair deploys with the Mac one, passes the Linux export check, and is copied into the site" || bad "Linux pair: rc=$rc; $(tail -3 "$F/out" | tr '\n' '|')"
WITH_LINUX=1 fixture linuxhalf; rm "$KEPT/kosmos-$V-linux-x64.tar.gz.sha256"; before="$(kept_state)"
refuses "half a Linux pair" "has kosmos-$V-linux-x64.tar.gz but not"
WITH_LINUX=1 fixture linuxother; before="$(kept_state)"
printf '{"version":"%s","sha256":"%s"}\n' "$V" "$(printf '4%.0s' $(seq 64))" > "$SITE/dist/latest-linux-staging.json"
git -C "$SITE" -c user.name=t -c user.email=t@t commit -qam l && git -C "$SITE" push -q origin main
refuses "the Linux pointer names another Linux build" "not the kept Linux one"
# ---- a promote lands during a retry wait: the second try does not deploy ---------------------------------
fixture promote; before="$(kept_state)"; rc=0
VERCEL_MODE=fail-promote KOSMOS_VERCEL_TRIES=2 KOSMOS_VERCEL_RETRY_S=0 run || rc=$?
[ "$rc" = 1 ] && [ "$(grep -c '^deploy' "$VERCEL_CALLS")" = 1 ] && grep -q 'Kosmos.pkg is now' "$F/out" && grep -q 'The cause: a check before the retry refused' "$F/out" && [ "$(kept_state)" = "$before" ] \
  && ok "refuses: a promote moved the Download pkg between tries (one deploy attempt, no second)" || bad "promote between tries: rc=$rc tries=$(grep -c '^deploy' "$VERCEL_CALLS"); $(grep -v '^ ' "$F/out" | tail -2 | tr '\n' '|')"

# ---- 0.8.42's case: the upload fails with a network error, the retry deploys (KOSMOS_VERCEL_RETRY_FETCH_FAILED) --
fixture fetchfail; rc=0
VERCEL_MODE=fail-once KOSMOS_VERCEL_TRIES=2 KOSMOS_VERCEL_RETRY_S=0 run || rc=$?
[ "$rc" = 3 ] && [ "$(grep -c '^deploy' "$VERCEL_CALLS")" = 2 ] && cmp -s "$F/served/dist/kosmos-$V-arm64.tar.gz" "$KEPT/kosmos-$V-arm64.tar.gz" \
  && ok "a fetch-failed upload is retried and the retry deploys the kept build" || bad "fetch failed then ok: rc=$rc tries=$(grep -c '^deploy' "$VERCEL_CALLS"); $(grep -v '^ ' "$F/out" | tail -2 | tr '\n' '|')"

# ---- a failed try that landed anyway is not deployed again (kosmos#9685's KOSMOS_VERCEL_LANDED_IF) --------
fixture failland; rc=0
VERCEL_MODE=fail-land KOSMOS_VERCEL_TRIES=2 KOSMOS_VERCEL_RETRY_S=0 run || rc=$?
[ "$rc" = 3 ] && [ "$(grep -c '^deploy' "$VERCEL_CALLS")" = 1 ] && grep -q 'served after all' "$F/out" \
  && ok "a failed try that landed is seen served and not deployed again" || bad "fail-land: rc=$rc tries=$(grep -c '^deploy' "$VERCEL_CALLS"); $(grep -v '^ ' "$F/out" | tail -2 | tr '\n' '|')"

# ---- someone else's site deploy lands during the retry wait: no retry over it ---------------------------
fixture sitemove; before="$(kept_state)"; rc=0
VERCEL_MODE=fail-sitemove KOSMOS_VERCEL_TRIES=2 KOSMOS_VERCEL_RETRY_S=0 run || rc=$?
[ "$rc" = 1 ] && [ "$(grep -c '^deploy' "$VERCEL_CALLS")" = 1 ] && grep -q "origin/main moved to" "$F/out" && [ "$(kept_state)" = "$before" ] \
  && ok "refuses: the site moved between tries (one deploy attempt, no second)" || bad "site moved between tries: rc=$rc tries=$(grep -c '^deploy' "$VERCEL_CALLS"); $(grep -v '^ ' "$F/out" | tail -2 | tr '\n' '|')"

# ---- an install harness running on this Mac ------------------------------------------------------------
cat > "$T/bin/harness-live" <<'EOSH'
#!/bin/bash
echo "12345 bash tools/test-install.sh"
EOSH
chmod +x "$T/bin/harness-live"
fixture harness; before="$(kept_state)"; HARNESS_PROBE="$T/bin/harness-live"
refuses "an install harness running" "an install harness (tools/test-install.sh) is already running"; unset HARNESS_PROBE

# ---- vercel exits 0 and nothing is served (kosmos#8494) ---------------------------------------------------
fixture nothing; before="$(kept_state)"; rc=0; VERCEL_MODE=nothing run || rc=$?
[ "$rc" = 1 ] && grep -q 'was not seen served' "$F/out" && grep -q 'before this build was seen served' "$F/out" && [ "$(kept_state)" = "$before" ] \
  && ok "vercel exits 0 with nothing served: not a success, and the kept folder is as it was" || bad "nothing served: rc=$rc; $(tail -3 "$F/out" | tr '\n' '|')"

# ---- the served Download pkg unreadable: asked three times, then refused ----------------------------------
fixture pkgunread; before="$(kept_state)"; rm -f "$F/served/dist/Kosmos.pkg.sha256"
refuses "the served Download pkg cannot be read" "could not read the served Kosmos.pkg.sha256"
n_pkg="$(awk '/\/Kosmos\.pkg\.sha256$/ {n++} END {print n+0}' "$CURL_CALLS")"
[ "$n_pkg" -ge 3 ] && ok "an unreadable Download pkg is asked three times before refusing" || bad "unreadable pkg asked $n_pkg times"

# ---- a kept manifest that is not the committed one ------------------------------------------------------
fixture keptman; printf '{"version":"%s","sha256":"other"}\n' "$V" > "$KEPT/kosmos-$V-arm64.manifest.json"; before="$(kept_state)"
refuses "a kept manifest that is not the committed one" "the kept manifest is not the one committed"

# ---- an orphan .sha256 of another version in the site's dist/ -------------------------------------------
fixture orphan; before="$(kept_state)"; printf '%s  kosmos-9.9.11-arm64.tar.gz\n' "$(printf '7%.0s' $(seq 64))" > "$SITE/dist/kosmos-9.9.11-arm64.tar.gz.sha256"
refuses "an orphan .sha256 of another version" "with no dist/kosmos-9.9.11-arm64.tar.gz beside it"

# ---- a death that bash 3.2 hands the EXIT trap as 0 still fails the run (kosmos#6831) -------------------
fixture die; cp "$K/tools/release-step8-rerun.sh" "$K/tools/release-step8-rerun-die.sh"
python3 - "$K/tools/release-step8-rerun-die.sh" <<'PYD'
import sys;p=sys.argv[1];s=open(p).read();o="trap 'exit 143' TERM\n";assert s.count(o)==1
open(p,'w').write(s.replace(o,o+': "${RERUN_TEST_NEVER_SET:?a death on an unset name}"\n'))
PYD
rc=0; PATH="$T/bin:$PATH" HOST=https://h KOSMOS_SITE="$SITE" KOSMOS_CUT_PROBE="$T/bin/no-cut" KOSMOS_HARNESS_PROBE="$T/bin/no-cut" KOSMOS_RUN_MARKER_DIR="$F/markers" \
  KOSMOS_LEFTOVERS_TRIES=1 KOSMOS_RERUN_PKG_READ_WAIT_S=0 TMPDIR="$F" \
  bash "$K/tools/release-step8-rerun-die.sh" "$V" "$KEPT" --log "$LOG" > "$F/out" 2>&1 || rc=$?
rm -f "$K/tools/release-step8-rerun-die.sh"
[ "$rc" != 0 ] && ! deployed && ok "a death on an unset name fails the run (rc=$rc), never a 0" || bad "a death exited 0: $(tail -2 "$F/out" | tr '\n' '|')"

# ---- already served: no deploy, straight on to verification ---------------------------------------------
fixture late; cp "$KEPT/kosmos-$V-arm64.tar.gz" "$KEPT/kosmos-$V-arm64.tar.gz.sha256" "$F/served/dist/"; run; rc=$?
[ "$rc" = 3 ] && ! deployed && grep -q 'is served already' "$F/out" && ok "this build served already (a late landing): no deploy" || bad "late landing: rc=$rc deployed=$(deployed && echo yes || echo no)"

# ---- the frozen tree is removed on every exit ------------------------------------------------------------
[ "$(git -C "$K" worktree list --porcelain | grep -c '^worktree ')" = 1 ] \
  && ok "no frozen-tree worktree is left behind in the kosmos repo" || bad "a frozen-tree worktree was left: $(git -C "$K" worktree list | tail -2 | tr '\n' '|')"

echo
[ "$FAILS" = 0 ] && { echo "all passed"; exit 0; } || { echo "$FAILS failed"; exit 1; }
