# kosmos#9686: the checks tools/release-step8-rerun.sh makes before it deploys a build a failed cut kept aside.
#
# A cut that fails at step 8 (the deploy) after everything else passed leaves its build in
# <site>.aborted-<V>-<UTC stamp>/ (kosmos#9685). These functions decide whether that folder may be deployed
# as it is, without building anything again. Each one prints the reason it refuses and returns 1; none of
# them changes the kept folder or the site checkout.
#
# Sourced, not run. Uses node (for JSON) and git, as release.sh does.

# rerun_sha_of <.sha256 file>: the first field of its first line when it is 64 hex characters, else nothing.
rerun_sha_of() {
  local s
  s="$(awk 'NR==1 {print $1; exit}' "$1" 2>/dev/null || true)"
  case "$s" in *[!0-9a-f]*|'') return 1 ;; esac
  [ "${#s}" = 64 ] || return 1
  printf '%s\n' "$s"
}

# rerun_pair_ok <dir> <tarball name>: the tarball and its .sha256 are both there, and the .sha256 is the
# tarball's bytes. Prints the sha.
rerun_pair_ok() {
  local d="$1" n="$2" want real
  [ -f "$d/$n" ] || { echo "$d has no $n" >&2; return 1; }
  [ -f "$d/$n.sha256" ] || { echo "$d has $n but not $n.sha256" >&2; return 1; }
  want="$(rerun_sha_of "$d/$n.sha256")" || { echo "$d/$n.sha256 names no sha256" >&2; return 1; }
  real="$(shasum -a 256 "$d/$n" | awk '{print $1}')"
  [ "$real" = "$want" ] || { echo "$d/$n is not the build its .sha256 names (its bytes are ${real:0:12}, the .sha256 says ${want:0:12})" >&2; return 1; }
  printf '%s\n' "$want"
}

# rerun_kept_folder_ok <site> <version> <kept folder>
# The folder is one #9685 made for this site and this version, and it holds a whole Mac pair; a Linux pair,
# when any Linux file is there, must be whole too. Sets RERUN_SHA, RERUN_LINUX_SHA (empty when no Linux
# pair) and CUT_LINUX (yes|no).
rerun_kept_folder_ok() {
  local site="${1%/}" v="$2" kept="${3%/}" base want_parent have_parent
  RERUN_SHA=""; RERUN_LINUX_SHA=""; CUT_LINUX=no
  case "$v" in *[!0-9.]*|.*|*.|*..*|'') echo "'$v' is not a version like 0.8.42" >&2; return 1 ;; esac
  [ -d "$kept" ] && [ ! -L "$kept" ] || { echo "$kept is not a folder (a link is not taken for one)" >&2; return 1; }
  base="$(basename "$kept")"
  case "$base" in
    "$(basename "$site").aborted-$v-"[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
    *) echo "$base is not a folder a failed cut of $v kept for this site (it would be named $(basename "$site").aborted-$v-<UTC stamp>, kosmos#9685)" >&2; return 1 ;;
  esac
  want_parent="$(cd "$(dirname "$site")" 2>/dev/null && pwd -P)" || { echo "cannot read the folder that holds $site" >&2; return 1; }
  have_parent="$(cd "$(dirname "$kept")" 2>/dev/null && pwd -P)" || { echo "cannot read the folder that holds $kept" >&2; return 1; }
  [ "$want_parent" = "$have_parent" ] || { echo "$kept is not beside $site, where a failed cut of this site keeps its build" >&2; return 1; }
  RERUN_SHA="$(rerun_pair_ok "$kept" "kosmos-$v-arm64.tar.gz")" || return 1
  if [ -e "$kept/kosmos-$v-linux-x64.tar.gz" ] || [ -e "$kept/kosmos-$v-linux-x64.tar.gz.sha256" ]; then
    RERUN_LINUX_SHA="$(rerun_pair_ok "$kept" "kosmos-$v-linux-x64.tar.gz")" || return 1
    CUT_LINUX=yes
  fi
  return 0
}

# rerun_log_names_build <cut log> <version> <sha>
# The failed cut's own step 8 printed the sha of the build it tested and was about to deploy (the #5471
# record line). The kept build must be that one: a build the suite never ran must never be deployed.
# The LAST record line for this version counts (one log can hold an earlier attempt).
rerun_log_names_build() {
  local log="$1" v="$2" sha="$3" line got pre="THIS cut's build is sha256 "
  [ -f "$log" ] || { echo "no cut log at $log" >&2; return 1; }
  line="$(grep -F "(#5471 record) THIS cut's build is sha256 " "$log" 2>/dev/null | grep -F "/dist/kosmos-$v-arm64.tar.gz.sha256" | tail -1 || true)"
  [ -n "$line" ] || { echo "$log has no step 8 record line for $v (\"(#5471 record) THIS cut's build is sha256 ...\"); it is not the log of a cut of $v that reached its deploy" >&2; return 1; }
  got="${line#*"$pre"}"; got="${got%%;*}"   # the pattern as a quoted variable: literal in bash 3.2 and 5 alike (a \' inside the pattern is not)
  case "$got" in *[!0-9a-f]*|'') echo "the cut log's step 8 record names no readable sha ('${got:0:20}')" >&2; return 1 ;; esac
  [ "${#got}" = 64 ] || { echo "the cut log's step 8 record names no readable sha ('${got:0:20}')" >&2; return 1; }
  [ "$got" = "$sha" ] || { echo "the kept build (${sha:0:12}) is not the one the failed cut tested and tried to deploy (${got:0:12}, its log's step 8 record); refusing to deploy a build no suite ran" >&2; return 1; }
  return 0
}

# rerun_json_field <json text on stdin> <dotted field>: prints the field when it is a string.
rerun_json_field() {
  node -e '
    let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
      try { let o=JSON.parse(s); for (const k of process.argv[1].split(".")) o=(o==null?undefined:o[k]);
            if (typeof o==="string") process.stdout.write(o); } catch {}
    });' "$1"
}

# rerun_site_names_build <site> <version> <mac sha> <linux sha or empty>
# Reads the site's origin/main AS FETCHED (the caller fetched it): it must not be frozen, the staging pointer
# must name this version and this build, the prod pointer must not name this version (this tool reruns
# STAGING cuts only), the committed manifest must name this build, and the Linux staging pointer must
# agree with whether a Linux pair was kept. Sets SITE_SHA (origin/main), SHA (the manifest's app commit) and
# RERUN_PKG_SHA (the staging pointer's pkg_sha256, the Kosmos-staging.pkg step 9 holds the served one to;
# empty when the pointer names none).
rerun_site_names_build() {
  local site="$1" v="$2" sha="$3" lsha="$4" ptr got lptr
  SITE_SHA=""; SHA=""; RERUN_PKG_SHA=""
  SITE_SHA="$(git -C "$site" rev-parse -q --verify 'origin/main^{commit}' 2>/dev/null)" || { echo "$site has no origin/main" >&2; return 1; }
  if git -C "$site" cat-file -e "origin/main:dist/POINTER_FROZEN" 2>/dev/null; then
    echo "the site's origin/main is FROZEN (dist/POINTER_FROZEN, kosmos#6620); nothing is deployed while it is" >&2; return 1
  fi
  ptr="$(git -C "$site" show "origin/main:dist/latest.json" 2>/dev/null || true)"
  if [ "$(printf '%s' "$ptr" | rerun_json_field version)" = "$v" ]; then
    echo "the site's prod pointer (dist/latest.json) names $v: this was a prod cut, and this tool reruns staging cuts only (a prod cut also rewrites the unversioned download, which a rerun does not)" >&2; return 1
  fi
  ptr="$(git -C "$site" show "origin/main:dist/latest-staging.json" 2>/dev/null || true)"
  got="$(printf '%s' "$ptr" | rerun_json_field version)"
  [ "$got" = "$v" ] || { echo "the site's origin/main staging pointer names ${got:-no version}, not $v: the failed cut's site commit is not the current one (another cut or a revert came after it), so deploying its build now would serve something the pointer does not name" >&2; return 1; }
  RERUN_PKG_SHA="$(printf '%s' "$ptr" | rerun_json_field pkg_sha256)"
  got="$(printf '%s' "$ptr" | rerun_json_field sha256)"
  [ "$got" = "$sha" ] || { echo "the site's staging pointer names build ${got:0:12} for $v, not the kept one (${sha:0:12})" >&2; return 1; }
  got="$(git -C "$site" show "origin/main:dist/kosmos-$v-arm64.manifest.json" 2>/dev/null | rerun_json_field sha256)"
  [ "$got" = "$sha" ] || { echo "the site's committed dist/kosmos-$v-arm64.manifest.json names build ${got:-<none>}, not the kept one (${sha:0:12})" >&2; return 1; }
  SHA="$(git -C "$site" show "origin/main:dist/kosmos-$v-arm64.manifest.json" 2>/dev/null | rerun_json_field app.commit)"
  case "$SHA" in *[!0-9a-f]*|'') echo "the committed manifest names no app commit, so the tree this build came from cannot be frozen for step 9b" >&2; return 1 ;; esac
  [ "${#SHA}" = 40 ] || { echo "the committed manifest's app commit '$SHA' is not a full sha" >&2; return 1; }
  lptr="$(git -C "$site" show "origin/main:dist/latest-linux-staging.json" 2>/dev/null || true)"
  got="$(printf '%s' "$lptr" | rerun_json_field version)"
  if [ -n "$lsha" ]; then
    [ "$got" = "$v" ] || { echo "a Linux pair was kept, but the site's Linux staging pointer names ${got:-no version}, not $v" >&2; return 1; }
    got="$(printf '%s' "$lptr" | rerun_json_field sha256)"
    [ "$got" = "$lsha" ] || { echo "the site's Linux staging pointer names build ${got:0:12} for $v, not the kept Linux one (${lsha:0:12})" >&2; return 1; }
  elif [ "$got" = "$v" ]; then
    echo "the site's Linux staging pointer names $v but no Linux pair was kept: deploying would serve a pointer to a file that is not there" >&2; return 1
  fi
  return 0
}

# rerun_export_others_served <export> <host> <version> <linux kept: yes|no>
# site_deploy_export carries every tarball in the site checkout's dist/ (the served history rides along on
# every deploy). Any one that is not this version's must be what the host serves under that name already,
# or this deploy would publish it: a leftover of another aborted cut, on a cache-immutable name, would then
# make that version's real cut refuse as "another build is served". release.sh clears those at step 1g,
# which a rerun never runs. A tarball of THIS version must be one of the kept pairs the run verified: any
# other (a Linux pair the kept folder does not hold, say) was never checked against anything.
rerun_export_others_served() {
  local out="$1" host="${2%/}" v="$3" linux="${4:-no}" f n mine got bad=0
  for f in "$out/dist/kosmos-$v-"*.tar.gz*; do
    [ -f "$f" ] || continue
    n="$(basename "$f")"
    case "$n" in
      "kosmos-$v-arm64.tar.gz"|"kosmos-$v-arm64.tar.gz.sha256") ;;
      "kosmos-$v-linux-x64.tar.gz"|"kosmos-$v-linux-x64.tar.gz.sha256") [ "$linux" = yes ] || {
           echo "the export carries dist/$n, but the kept folder holds no Linux pair, so it was never verified (move it out of the site's dist/ first)" >&2; bad=1; } ;;
      *) echo "the export carries dist/$n, a file of $v that is not one of the kept pairs, so it was never verified (move it out of the site's dist/ first)" >&2; bad=1 ;;
    esac
  done
  # A .sha256 with no tarball beside it is the file release_leftovers_guard_deploy reads, so it counts too.
  for f in "$out"/dist/*.tar.gz.sha256; do
    [ -f "$f" ] || continue
    n="$(basename "$f" .sha256)"
    case "$n" in "kosmos-$v-"*) continue ;; esac
    [ -f "$out/dist/$n" ] || { echo "the export carries dist/$n.sha256 with no dist/$n beside it (a leftover; move it out of the site's dist/ first)" >&2; bad=1; }
  done
  for f in "$out"/dist/*.tar.gz; do
    [ -f "$f" ] || continue
    n="$(basename "$f")"
    case "$n" in "kosmos-$v-"*) continue ;; esac
    mine="$(rerun_sha_of "$f.sha256")" || { echo "the export carries dist/$n without a readable .sha256" >&2; bad=1; continue; }
    got="$(release_leftovers_get "$host/dist/$n.sha256")"
    case "${got%% *}" in
      200) [ "$(printf '%s' "${got#* }" | awk '{print $1}')" = "$mine" ] && continue
           echo "the export carries dist/$n (${mine:0:12}), but the host serves another build under that name" >&2 ;;
      404) echo "the export carries dist/$n, which the host does not serve (a leftover of another cut; move it out of the site's dist/ first)" >&2 ;;
      *)   echo "could not read $host/dist/$n.sha256 (answer ${got%% *}), so whether the export's dist/$n is what is served is unknown" >&2 ;;
    esac
    bad=1
  done
  [ "$bad" = 0 ]
}

# rerun_export_add_kept <export> <kept folder> <version>
# Copies the kept tarball pairs into the export's dist/. A file of the same name already in the export must
# be the same bytes (the export carries every tarball in the site's dist/, and a different one there means
# the site holds another build of this version). A kept manifest must equal the committed one the export holds.
rerun_export_add_kept() {
  local out="$1" kept="$2" v="$3" f n
  for f in "$kept"/kosmos-"$v"-arm64.tar.gz "$kept"/kosmos-"$v"-arm64.tar.gz.sha256 \
           "$kept"/kosmos-"$v"-linux-x64.tar.gz "$kept"/kosmos-"$v"-linux-x64.tar.gz.sha256; do
    [ -f "$f" ] || continue
    n="$(basename "$f")"
    if [ -e "$out/dist/$n" ]; then
      cmp -s "$f" "$out/dist/$n" || { echo "the export already holds a different dist/$n (the site's dist/ has another build of $v)" >&2; return 1; }
    else
      cp "$f" "$out/dist/$n" || { echo "could not copy $n into the export" >&2; return 1; }
    fi
    echo "   carried from the kept folder: dist/$n"
  done
  f="$kept/kosmos-$v-arm64.manifest.json"
  if [ -f "$f" ]; then
    cmp -s "$f" "$out/dist/kosmos-$v-arm64.manifest.json" || { echo "the kept manifest is not the one committed on the site's origin/main" >&2; return 1; }
  fi
  return 0
}
