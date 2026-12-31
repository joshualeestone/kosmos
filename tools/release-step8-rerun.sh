#!/bin/bash
# kosmos#9686: rerun a failed STAGING cut's step 8 (the deploy) alone, from the build it kept aside, then
# steps 9 onward. For a cut that passed every gate and lost only its upload (0.8.42's first cut: vercel said
# "Error: fetch failed"), this replaces a full re-cut of about two hours with a deploy of the tested build.
#
#   tools/release-step8-rerun.sh <version> <kept folder> --log <the failed cut's log>
#
# The kept folder is the one the failed cut named in its "moved aside: ... to <site>.aborted-<V>-<stamp>"
# lines (kosmos#9685). Run it on the machine that ran the cut, from the kosmos checkout, never while a cut
# runs there.
#
# Before anything is changed it refuses unless:
#   - the kept folder is this site's, for this version, and holds a whole Mac pair (and a whole Linux pair
#     if any Linux file is there), each .sha256 being its tarball's bytes;
#   - the failed cut's log names that same Mac build in its step 8 record line: the build its suite
#     tested (the log records no Linux sha; a kept Linux pair is bound by its own .sha256 and by the
#     committed Linux staging pointer, which the cut wrote after its gates);
#   - the site's origin/main, fetched now, is not frozen, its staging pointer and committed manifest name
#     this version and this build, its prod pointer does not (staging cuts only), and its Linux staging
#     pointer agrees with whether a Linux pair was kept;
#   - no other build of this version is served (a build of it served already skips the deploy);
#   - no cut is running on this machine (and this run marks itself as one, so a cut or a second rerun
#     started meanwhile refuses);
#   - the Download button's Kosmos.pkg in the export is the one served now, and the staging pkg's inputs
#     are the frozen tree's.
# Then it deploys an export of origin/main plus the kept files, with step 8's checks before the deploy and
# before each retry, waits until the build is served, and runs steps 9 to 11 exactly as release.sh does
# (the block below the BEGIN line is release.sh's own, byte for byte; tools/test-release-step8-rerun.sh
# fails when the two differ).
#
# It never moves or deletes anything in the kept folder, and the site checkout is only read until the
# build is served (its working tree, that is: the freeze checks `git fetch` it, which moves its remote refs);
# then the served pair is copied into its dist/, as docs/releasing.md asks after a cut that landed late, and
# the version is recorded as served (release_leftovers_mark_served).
set -euo pipefail

V="${1:-}"; KEPT="${2:-}"; LOG=""
[ "$#" -ge 2 ] && shift 2 || set --
while [ "$#" -gt 0 ]; do
  case "$1" in
    --log) LOG="${2:-}"; [ "$#" -ge 2 ] && shift 2 || shift ;;
    *) echo "release-step8-rerun: unknown argument '$1'" >&2; exit 2 ;;
  esac
done
if [ -z "$V" ] || [ -z "$KEPT" ] || [ -z "$LOG" ]; then
  echo "usage: tools/release-step8-rerun.sh <version> <kept folder> --log <the failed cut's log>" >&2; exit 2
fi
KEPT="${KEPT%/}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
MAIN_REPO="$REPO"
SITE="${KOSMOS_SITE:-$HOME/work/chaoskosmos-site}"; SITE="${SITE%/}"
# Staging only: rerun_site_names_build refuses a version the prod pointer names.
CUT_CHANNEL=staging; POINTER_FILE="latest-staging.json"; SETUP_FILE="setup-staging"
PKG_NAMES_PUBLISHED=""   # nothing is published by this run; 9c reads every name as "current"

. "$REPO/tools/lib/cut-guard.sh"
. "$REPO/tools/lib/board-shape.sh"
. "$REPO/tools/lib/whats-new-optout.sh"   # kosmos#10252: the last line says whether what ships shows a What's New window
. "$REPO/tools/lib/release-linux.sh"
. "$REPO/tools/lib/pointer-freeze.sh"
. "$REPO/tools/lib/site-deploy.sh"
. "$REPO/tools/lib/setup-floor.sh"
. "$REPO/tools/lib/release-leftovers.sh"
. "$REPO/tools/lib/release-freeze.sh"
. "$REPO/tools/lib/pkg-inputs.sh"
. "$REPO/tools/lib/signing-identity.sh"
. "$REPO/tools/lib/release-step8-rerun.sh"
LINUX_POINTER_FILE="$(release_linux_pointer_file "$CUT_CHANNEL")"   # kosmos#7281: latest-linux-staging.json

# kosmos#12042: each step also touches this run's cut marker, as release.sh's step() does, so the queue (queued-heavy.sh
# _qh_cut_fresh) holds an ordinary turn while this rerun moves on, and lets go a bounded time after its last step.
step() {
  echo "$1" || true
  local _s8f; _s8f="$(_kosmos_marker_dir 2>/dev/null)/cut.$$"
  [ -f "$_s8f" ] && touch "$_s8f" 2>/dev/null
  return 0
}

step "== 8r. refuse unless the kept build is the tested one and the site still names it (kosmos#9686) =="
# Never beside a running cut: it may be deploying this very site.
# Marked as a cut (kosmos#1796), as release.sh marks itself, BEFORE the check: the check then excludes this
# run by its cookie, and a cut or a second rerun started while this one deploys or restarts the board sees it.
kosmos_mark_run cut
kosmos_refuse_if_cut_live "the step 8 rerun" || exit 1
# Nor beside an install harness, as release.sh: steps 10 and 11 restart com.kosmos.board and rewrite the
# installed kosmos CLI, which a harness's real-folder checks would see.
kosmos_refuse_if_harness_live "the step 8 rerun" "wait for it; the rerun has no override" || exit 1
rerun_kept_folder_ok "$SITE" "$V" "$KEPT" || { echo "nothing was deployed"; exit 1; }
echo "   kept build: kosmos-$V-arm64.tar.gz ${RERUN_SHA:0:12}${RERUN_LINUX_SHA:+, and kosmos-$V-linux-x64.tar.gz ${RERUN_LINUX_SHA:0:12}}"
rerun_log_names_build "$LOG" "$V" "$RERUN_SHA" || { echo "nothing was deployed"; exit 1; }
echo "   the failed cut's step 8 record names this build: it is the one its suite tested"
pointer_freeze_fetch "$SITE" || { echo "could not fetch the site's origin/main, so whether it still names this build is unknown; nothing was deployed"; exit 1; }
rerun_site_names_build "$SITE" "$V" "$RERUN_SHA" "$RERUN_LINUX_SHA" || { echo "nothing was deployed"; exit 1; }
echo "   the site's origin/main ($(printf '%.12s' "$SITE_SHA")) names $V on staging as this build; its app commit is $(printf '%.12s' "$SHA")"

# Already served? The guard refuses another build of V; this build served means a late landing, so the
# deploy is skipped and the served bytes are verified from step 9 on.
_rerun_served_check() {
  release_leftovers_guard_deploy "${HOST:-https://installkosmos.com}" "$V" arm64 "$RERUN_SHA" 8 || exit 1
  if [ "$CUT_LINUX" = yes ]; then
    release_leftovers_guard_deploy "${HOST:-https://installkosmos.com}" "$V" linux-x64 "$RERUN_LINUX_SHA" 8 || exit 1
  fi
}
_rerun_served_check
_ALREADY_SERVED=0; _SERVED_SEEN=0
if site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$KEPT/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; then
  _ALREADY_SERVED=1; _SERVED_SEEN=1
  echo "   this build of $V is served already (the failed cut's upload landed late): no deploy; verifying from step 9"
fi

BUILD_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-step8-rerun.XXXXXX")" || { echo "no temp dir"; exit 1; }
BUILD=""
# kosmos#6831, as release.sh: on bash 3.2 a death on an unset name or ${X:?} reaches this trap with $? 0, so
# only the last line's _RERUN_FINISHED=1 makes a 0 a success; any other 0 exits as 1.
_RERUN_FINISHED=0
_rerun_exit() {
  local rc=$?
  if [ "$rc" = 0 ] && [ "${_RERUN_FINISHED:-0}" != 1 ]; then
    rc=1; echo "release-step8-rerun: stopped before finishing; the cause is above. Treat the rerun as FAILED (kosmos#6831)" >&2 || true
  fi
  if [ -n "$BUILD" ]; then release_thaw "$MAIN_REPO" "$BUILD" || true; fi
  rm -rf "${BUILD_ROOT:?}"
  if [ "$rc" != 0 ]; then
    if [ "$rc" = 3 ] && [ "${KOSMOS_STEP8_RERUN_TEST:-}" = 1 ] && [ "${KOSMOS_STEP8_RERUN_TEST_STOP:-}" = after-deploy ]; then
      : # the test seam said so itself
    elif [ "${DEPLOYED:-0}" = 1 ] || [ "${_SERVED_SEEN:-0}" = 1 ]; then
      echo "release-step8-rerun: stopped (exit $rc) AFTER the build was seen served: $V is live on staging and a later step failed (read it above); do not rerun the deploy, verify it. The kept folder $KEPT is as it was." >&2
    else
      echo "release-step8-rerun: stopped (exit $rc) before this build was seen served; the kept folder $KEPT is as it was, so this can be run again (a deploy that landed late is then found served and not deployed again)" >&2
    fi
  fi
  exit "$rc"
}
trap _rerun_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# The tree this build came from, frozen as step 9b and 9c need it (release.sh: REPO is the frozen tree).
git -C "$MAIN_REPO" cat-file -e "$SHA^{commit}" 2>/dev/null \
  || git -C "$MAIN_REPO" fetch -q origin "$SHA" 2>/dev/null \
  || { echo "the build's app commit $SHA is not in $MAIN_REPO; nothing was deployed"; exit 1; }
BUILD="$(release_freeze "$MAIN_REPO" "$SHA" "$BUILD_ROOT")" || { BUILD=""; echo "could not freeze the tree at $SHA; nothing was deployed"; exit 1; }
REPO="$BUILD"

# The compiled helpers' sums, from the kept tarball, as release.sh takes them from the one it built.
_rerun_member_sha() {
  local tmp out
  tmp="$(mktemp "$BUILD_ROOT/member.XXXXXX")"
  if tar -xzOf "$KEPT/kosmos-$V-arm64.tar.gz" "$1" > "$tmp" 2>/dev/null && [ -s "$tmp" ]; then
    out="$(shasum -a 256 "$tmp" | awk '{print $1}')"; rm -f "$tmp"; printf '%s\n' "$out"
  else
    rm -f "$tmp"; return 1
  fi
}
TUNNEL_SHA="$(_rerun_member_sha app/bin/kosmos-tunnel)" || { echo "the kept build carries no app/bin/kosmos-tunnel; nothing was deployed"; exit 1; }
NATIVE_APP_SHA="$(_rerun_member_sha app/bin/kosmos-app)" || { echo "the kept build carries no app/bin/kosmos-app; nothing was deployed"; exit 1; }
SE_SHA="$(_rerun_member_sha app/bin/kosmos-se)" || SE_SHA=""
KC_SHA="$(_rerun_member_sha app/bin/kosmos-kc)" || KC_SHA=""   # kosmos#10228, the same way
_pkg_want="$(pkg_input_sha "$REPO")" || { echo "could not compute the pkg input sha from the frozen tree; nothing was deployed"; exit 1; }
PKG_NAMES="$(pkg_names_for_channel "$CUT_CHANNEL")" || { echo "could not work out the pkg names for $CUT_CHANNEL; nothing was deployed"; exit 1; }

step "== 8. deploy, from an export of the site's origin/main plus the kept build (kosmos#9686) =="
# The checks below gate the deploy. On a late landing there is no deploy, but they also set what 9c holds the
# served files to, so they still run; a refusal then must not read as "nothing happened".
if [ "$_ALREADY_SERVED" = 1 ]; then _nd="this build of $V is ALREADY SERVED (a late landing) and was NOT verified: run steps 9 on by hand (docs/releasing.md, after a failed cut)"
else _nd="nothing was deployed"; fi
_site_export="$BUILD_ROOT/site-export"
site_deploy_export "$SITE" "$_site_export" "$SITE_SHA" || { echo "could not export the site for deploy; $_nd"; exit 1; }
rerun_export_add_kept "$_site_export" "$KEPT" "$V" || { echo "$_nd"; exit 1; }
# The bytes that deploy are the export's copy, so they are the ones held to the verified sha (the kept folder
# could change between the check above and this copy).
[ "$(shasum -a 256 "$_site_export/dist/kosmos-$V-arm64.tar.gz" | awk '{print $1}')" = "$RERUN_SHA" ] \
  || { echo "the export's kosmos-$V-arm64.tar.gz is not the build checked at the start (${RERUN_SHA:0:12}): the kept folder changed during the run; $_nd"; exit 1; }
if [ "$CUT_LINUX" = yes ]; then
  [ "$(shasum -a 256 "$_site_export/dist/kosmos-$V-linux-x64.tar.gz" | awk '{print $1}')" = "$RERUN_LINUX_SHA" ] \
    || { echo "the export's kosmos-$V-linux-x64.tar.gz is not the build checked at the start; the kept folder changed during the run; $_nd"; exit 1; }
fi
rerun_export_others_served "$_site_export" "${HOST:-https://installkosmos.com}" "$V" "$CUT_LINUX" || { echo "$_nd"; exit 1; }
echo "   every other tarball the export carries is the one the host already serves under its name"
# The deploy is origin/main's tip, not the failed cut's own site commit (plan: weakest premise). Name what
# landed on the site after the cut's pointer commit, so the operator sees what ships with this build.
_ptr_commit="$(git -C "$SITE" log -1 --format=%H origin/main -- "dist/$POINTER_FILE" 2>/dev/null || true)"
if [ -n "$_ptr_commit" ] && [ "$_ptr_commit" != "$SITE_SHA" ]; then
  echo "   NOTE: the site moved after the cut's pointer commit ${_ptr_commit:0:10}; these ship with this build too:"
  git -C "$SITE" log --format='     %h %s' "$_ptr_commit..$SITE_SHA" 2>/dev/null || true
else
  echo "   the site's tip is the cut's pointer commit: nothing else ships with this build"
fi
# kosmos#8167: the Download button's installer must be the one served now. The failed cut never deployed,
# so served now is what was served before it.
# An UNREADABLE answer is asked again (3 reads, KOSMOS_RERUN_PKG_READ_WAIT_S apart, default 10), as release.sh's
# _vdep_pkg_check (kosmos#9685); a different sha is returned at once.
_rerun_pkg_now() {
  local now="" i
  for i in 1 2 3; do
    now="$(curl -fsSL -m 30 -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$PKG_PROD_NAME.sha256" 2>/dev/null)" || now=""
    now="${now%%[[:space:]]*}"
    [ -z "$now" ] && [ "$i" -lt 3 ] && { sleep "${KOSMOS_RERUN_PKG_READ_WAIT_S:-10}"; continue; }
    break
  done
  printf '%s' "$now"
}
PKG_PROD_SERVED_SHA="$(_rerun_pkg_now)"
case "$PKG_PROD_SERVED_SHA" in *[!0-9a-f]*|'') echo "could not read the served $PKG_PROD_NAME.sha256 (read '${PKG_PROD_SERVED_SHA:0:20}'); $_nd (kosmos#8167)"; exit 1 ;; esac
[ "${#PKG_PROD_SERVED_SHA}" = 64 ] || { echo "the served $PKG_PROD_NAME.sha256 names no sha256; $_nd (kosmos#8167)"; exit 1; }
_pkg_exp="$(pkg_triple_check "$_site_export/dist" "$PKG_PROD_NAME")" \
  || { echo "the site export has no whole $PKG_PROD_NAME triple (above); $_nd (kosmos#8167)"; exit 1; }
[ "$_pkg_exp" = "$PKG_PROD_SERVED_SHA" ] \
  || { echo "the site export's $PKG_PROD_NAME (${_pkg_exp:0:12}) is not the one served now (${PKG_PROD_SERVED_SHA:0:12}); deploying would change the Download button's installer; $_nd (kosmos#8167). To fix: put the served Kosmos.pkg, .sha256 and .inputs back into $SITE/dist, as release.sh's step 3c does"; exit 1; }
echo "   the export's $PKG_PROD_NAME is the one served now (${PKG_PROD_SERVED_SHA:0:12})"
for _pkg_name in $PKG_NAMES; do
  [ "$_pkg_name" = "$PKG_PROD_NAME" ] && continue
  _pkg_got="$(pkg_triple_check "$_site_export/dist" "$_pkg_name")" \
    || { echo "the site export has no whole $_pkg_name triple (above); $_nd"; exit 1; }
  # kosmos#8172: step 9 holds the served staging pkg to the bytes the staging pointer names.
  if [ -n "$RERUN_PKG_SHA" ] && [ "$_pkg_got" != "$RERUN_PKG_SHA" ]; then
    echo "the export's $_pkg_name (${_pkg_got:0:12}) is not the one the site's staging pointer names (${RERUN_PKG_SHA:0:12}): it changed after the failed cut; step 9 would refuse it, so $_nd"; exit 1
  fi
  [ "$(pkg_sidecar_inputs "$_site_export/dist/$_pkg_name.inputs")" = "$_pkg_want" ] \
    || { echo "the export's $_pkg_name was not built from this build's tree (inputs $(pkg_sidecar_inputs "$_site_export/dist/$_pkg_name.inputs" | cut -c1-12), the tree's ${_pkg_want:0:12}); step 9c would refuse it, so $_nd"; exit 1; }
  echo "   the export's $_pkg_name was built from this build's tree (inputs ${_pkg_want:0:12})"
done
if [ "$CUT_LINUX" = yes ]; then
  release_linux_export_ok "$_site_export" "$V" || { echo "$_nd"; exit 1; }
fi
kosmos_setup_floor_tree_ok "the rerun's site export" "$_site_export" || { echo "$_nd"; exit 1; }
set +e; _dep_dropped="$(pkg_upload_filter_excludes "$_site_export/.vercelignore")"; _dep_frc=$?; set -e
if [ "$_dep_frc" = 1 ]; then echo "the export has no .vercelignore; $_nd"; exit 1
elif [ "$_dep_frc" != 0 ]; then echo "could not evaluate the export's .vercelignore (rc=$_dep_frc); $_nd"; exit 1
elif [ -n "$_dep_dropped" ]; then echo "the export's .vercelignore would drop $_dep_dropped; $_nd"; exit 1
fi
site_deploy_landed_args_ok "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" || { echo "$_nd"; exit 1; }

if [ "$_ALREADY_SERVED" = 0 ]; then
  echo "   (#5471 record) THIS rerun deploys build sha256 $RERUN_SHA; once deployed it is served as ${HOST:-https://installkosmos.com}/dist/kosmos-$V-arm64.tar.gz.sha256"
  # Step 8's checks before the deploy and before each retry: the freeze, re-read from a fresh fetch, and
  # whether another build of V got served meanwhile.
  _vdep_freeze_check() {
    if pointer_freeze_fetch "$SITE"; then
      if git -C "$SITE" cat-file -e "origin/main:dist/POINTER_FROZEN" 2>/dev/null; then
        echo "the site's origin/main is FROZEN now (dist/POINTER_FROZEN, kosmos#6620); nothing was deployed."
        exit 1
      fi
    else
      echo "   (#6620) could not fetch origin/main to re-check the pointer freeze before deploying; going on (it was read moments ago)"
    fi
  }
  _vdep_freeze_check
  _rerun_served_check
  # The Download pkg too: a promote that lands during a retry wait moves it, and deploying this export
  # then would put the older one back (kosmos#8167), as release.sh's _vdep_before_retry.
  _rerun_pkg_check() {
    local now; now="$(_rerun_pkg_now)"
    [ "$now" = "$PKG_PROD_SERVED_SHA" ] || { echo "the served $PKG_PROD_NAME is now ${now:-unreadable}, not ${PKG_PROD_SERVED_SHA:0:12} as when this export was checked (a promote, or it could not be read); nothing more is deployed (kosmos#8167)"; exit 1; }
  }
  # kosmos#9685, as release.sh: the helper runs these in a subshell before a retry, so a refusal ends the
  # retries, not this run, and the landed check below still asks whether the failed try went live. It first
  # asks _vdep_landed_now, so a failed try that is already served is never deployed again.
  # And the site itself: this export is origin/main at SITE_SHA, so a retry after someone else deployed a
  # newer site would roll their pages and pointers back. (_vdep_freeze_check has just fetched.)
  _rerun_site_check() {
    local now; now="$(git -C "$SITE" rev-parse -q --verify 'origin/main^{commit}' 2>/dev/null || true)"
    [ "$now" = "$SITE_SHA" ] || { echo "the site's origin/main moved to ${now:0:12} since this export (${SITE_SHA:0:12}); a retry would deploy the older site over it, so nothing more is deployed"; exit 1; }
  }
  _vdep_before_retry() { _vdep_freeze_check; _rerun_site_check; _rerun_served_check; _rerun_pkg_check; }
  _vdep_landed_now() { site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$_site_export/dist/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; }
  _vdep_rc=0
  _vdep_once() { ( cd "$_site_export" && vercel deploy --prod --yes ); }
  # KOSMOS_VERCEL_RETRY_FETCH_FAILED=1, as release.sh's step 8: the network error is the case this tool exists
  # for, and the landed check below covers a failed try that landed (kosmos#9685 made that retry opt-in).
  KOSMOS_VERCEL_BEFORE_RETRY=_vdep_before_retry KOSMOS_VERCEL_LANDED_IF=_vdep_landed_now KOSMOS_VERCEL_RETRY_FETCH_FAILED=1 KOSMOS_VERCEL_TMP="$BUILD_ROOT" site_vercel_deploy "$_site_export" _vdep_once || _vdep_rc=$?
  case "$_vdep_rc" in
    130|143) echo "vercel deploy was stopped by a signal (exit $_vdep_rc); not waiting to see whether it landed"; exit "$_vdep_rc" ;;
  esac
  echo "   vercel deploy exited $_vdep_rc; checking that this build is served (up to about $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24} * 10#${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}))s)"
  if site_deploy_landed "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" \
       site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$_site_export/dist/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; then
    _SERVED_SEEN=1
    echo "   this build is served: the served kosmos-$V-arm64.tar.gz.sha256 is ${RERUN_SHA:0:12}"
  else
    echo "vercel deploy exited $_vdep_rc and this build of $V was not seen served after $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24})) checks. It may still land: compare the served .sha256 with $RERUN_SHA before trying again. The kept folder is as it was, so this rerun can be run again."
    [ -z "${SITE_VERCEL_RETRY_REFUSED:-}" ] || echo "   The cause: a check before the retry refused, printed above, so no retry was made (kosmos#9685)."
    exit 1
  fi
fi

# Served: the site checkout now carries the served pair, as after a cut that landed (docs/releasing.md). From
# the export, whose bytes are the ones hashed and deployed, not from the kept folder.
for _f in "$_site_export"/dist/kosmos-"$V"-arm64.tar.gz "$_site_export"/dist/kosmos-"$V"-arm64.tar.gz.sha256 \
          "$_site_export"/dist/kosmos-"$V"-linux-x64.tar.gz "$_site_export"/dist/kosmos-"$V"-linux-x64.tar.gz.sha256; do
  [ -f "$_f" ] || continue
  _n="$(basename "$_f")"
  if [ -e "$SITE/dist/$_n" ]; then
    cmp -s "$_f" "$SITE/dist/$_n" || echo "   NOTE: the site checkout's dist/$_n is not the served one; left as it is (fetch the served pair back before any promote, docs/releasing.md)" >&2
  else
    if cp "$_f" "$SITE/dist/$_n"; then echo "   copied the served dist/$_n into the site checkout"
    else echo "   NOTE: could not copy the served dist/$_n into the site checkout (above); fetch the served pair back before any promote (docs/releasing.md)" >&2; fi
  fi
done
release_leftovers_mark_served "$SITE" "$V"
DEPLOYED=1

# Everything the block below reads and does not set itself (tools/test-release-step8-rerun.sh derives this
# list from the block and fails when a name is missing). Empty is allowed only for the second group. Checked
# here, before the test seam, so the tests run it too.
RERUN_BLOCK_NEEDS="_pkg_want _site_export BUILD BUILD_ROOT CUT_CHANNEL KOSMOS_SIGN_TEAM_ID MAIN_REPO NATIVE_APP_SHA PKG_NAMES PKG_PROD_NAME PKG_PROD_SERVED_SHA POINTER_FILE REPO SETUP_FILE SHA SITE TUNNEL_SHA V"
RERUN_BLOCK_MAY_BE_EMPTY="SE_SHA KC_SHA PKG_NAMES_PUBLISHED"
for _n in $RERUN_BLOCK_NEEDS; do
  [ -n "${!_n:-}" ] || { echo "release-step8-rerun: $_n is empty before steps 9-11; refusing to verify with it"; exit 1; }
done
for _n in $RERUN_BLOCK_MAY_BE_EMPTY; do
  [ "${!_n+set}" = set ] || { echo "release-step8-rerun: $_n is unset before steps 9-11"; exit 1; }
done
echo "   steps 9-11 have every value they read (${RERUN_BLOCK_NEEDS// /, })"

if [ "${KOSMOS_STEP8_RERUN_TEST:-}" = 1 ] && [ "${KOSMOS_STEP8_RERUN_TEST_STOP:-}" = after-deploy ]; then
  # TEST-ONLY seam (tools/test-release-step8-rerun.sh): it takes BOTH variables, so one left in an operator's
  # environment does nothing. It exits 3, never 0, so a run that stops here can never read as a finished
  # release.
  echo "release-step8-rerun: TEST SEAM: stopped after step 8; steps 9 onward were NOT run" >&2
  exit 3
fi

# ---- BEGIN release.sh steps 9-11, byte for byte (kosmos#9686; tools/test-release-step8-rerun.sh pins it) ----
step "== 9. verify what is SERVED, from the code that fetches it =="
# ⚠️ Retried, because a deploy is live before every edge has it, and a single
# read cannot tell "not published" from "not yet".
SERVED_OK=0
for i in 1 2 3 4 5 6; do
  # #2036: verify the CHANNEL pointer ($POINTER_FILE) names this version. In the default
  # staging channel this checks dist/latest-staging.json; the versioned-artifact, sha,
  # setup and tmux checks in verify-served.sh are pointer-independent and unchanged.
  # #5032: and the channel's installer (KOSMOS_VERIFY_SETUP), /setup-staging on a staging cut.
  if KOSMOS_VERIFY_POINTER="$POINTER_FILE" KOSMOS_VERIFY_SETUP="$SETUP_FILE" SITE="$SITE" REPO="$REPO" bash "$REPO/tools/verify-served.sh"; then SERVED_OK=1; break; fi
  echo "   (attempt $i did not match; waiting)"
  sleep 10
done
if [ "$SERVED_OK" != 1 ]; then
  echo "SOMETHING A USER RECEIVES IS STILL WRONG AFTER SIX READS"
  exit 1
fi
# #2036: a STAGING cut must NOT have moved prod. Assert the prod pointer (latest.json) does
# NOT name this version -- it still serves the prior release until an explicit promote. This
# is the guard that prevents the 0.6.25 class (a cut reaching every user directly). The prod
# escape hatch (KOSMOS_CUT_CHANNEL=prod) writes latest.json itself, so it is exempt.
if [ "$CUT_CHANNEL" = staging ]; then
  _prod_ptr="$(curl -fsS -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/latest.json" 2>/dev/null || true)"
  if [ -z "$_prod_ptr" ]; then
    # Not fail-open: say the read was inconclusive rather than letting an empty body pass as
    # "unchanged". The real guarantee is structural -- a staging cut never writes or commits
    # dist/latest.json (the pointer write and _site_paths are gated to the channel pointer) -- so
    # this network read is a belt-and-suspenders confirmation, and its absence is not a failure.
    echo "   (could not read the served prod latest.json to confirm; the structural guarantee still holds -- a staging cut never writes or commits latest.json)"
  elif printf '%s' "$_prod_ptr" | grep -q "\"$V\""; then
    echo "   PROD POINTER latest.json ALREADY NAMES $V after a STAGING cut -- prod should be untouched. Refusing." >&2
    exit 1
  else
    echo "   prod pointer (latest.json) unchanged -- $V is on staging only, awaiting promote"
  fi
fi

step "== 9b. the served bundle is the frozen tree, file by file (#597) =="
# The log's "built <sha>" is measured here rather than remembered: every
# tree-derived file in the versioned tarball people download (app/ and the
# top-level bin/kosmos) equals the frozen tree, web/index.html after the one
# substitution the build makes.
# ⚠️ RETRIED like step 9, and for the same reason: step 9 hit one edge; the
# edge THIS fetch lands on can still be a beat behind, and a single try would
# raise "not the tree that was tested" as a false alarm on cache lag rather
# than a real mismatch. Six reads, then it is real.
_served_tgz="$(mktemp)"
_bundle_ok=0
# #610 nit 1: the loop reaches its failure for THREE distinct causes, and the old
# single message ("not the tree that was tested") named only the last one, so a
# corrupt download or a persistent curl failure read as a content mismatch. Split
# the combined condition so each attempt records which cause it hit, and name it in
# the final message. release_bundle_matches_tree returns 0 = match, 1 = per-file
# content mismatch (it prints the per-file diffs), 2 = unreadable/malformed/missing
# app|bin member, or a broken derivation (it prints its own reason). curl failing at
# all is the third, separate cause.
_bundle_cause="no attempt ran"
for i in 1 2 3 4 5 6; do
  if ! curl -fsSL -m 120 "${HOST:-https://installkosmos.com}/dist/kosmos-$V-arm64.tar.gz" -o "$_served_tgz"; then
    _bundle_cause="the served tarball could not be downloaded (curl failed) - a network/host problem, not a bundle mismatch"
    echo "   (attempt $i: $_bundle_cause; waiting)"; sleep 10; continue
  fi
  # `|| _m=$?` keeps this set -e safe AND captures the code the combined `&&` threw away.
  _m=0; release_bundle_matches_tree "$_served_tgz" "$BUILD" "$TUNNEL_SHA" "$NATIVE_APP_SHA" sealed "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[subject.OU] = \"${KOSMOS_SIGN_TEAM_ID:?signing-identity.sh was not sourced}\"" "$SE_SHA" "$KC_SHA" || _m=$?   # #5896, as at step 4b
  if [ "$_m" = 0 ]; then _bundle_ok=1; break; fi
  if [ "$_m" = 2 ]; then _bundle_cause="the served tarball is unreadable, malformed, or missing an app/ or bin/ member (see the reason above) - NOT a per-file content mismatch"
  else _bundle_cause="the served bundle's contents differ from the frozen tree (see the per-file diffs above)"; fi
  echo "   (attempt $i: $_bundle_cause; waiting)"; sleep 10
done
rm -f "$_served_tgz"
if [ "$_bundle_ok" = 1 ]; then
  echo "   the served kosmos-$V-arm64.tar.gz is ${SHA:0:12}: every tree file (app/ and bin/kosmos) matches, the connector is ${TUNNEL_SHA:0:12}, and the native app is ${NATIVE_APP_SHA:0:12}${SE_SHA:+, and the Secure Enclave admin signer is ${SE_SHA:0:12}}${KC_SHA:+, and the keychain lock check is ${KC_SHA:0:12}}"
else
  echo "THE SERVED BUNDLE DID NOT VERIFY AGAINST THE TREE THAT WAS TESTED (${SHA:0:12}) AFTER SIX READS: $_bundle_cause"; exit 1
fi

step "== 9c. the served installer .pkg is the one step 3c left in the site dist (#638, B guard) =="
# Step 3c decided from the site's working copy; this reads the SERVED host,
# because the deploy carries the pkg by name from an export (step 8) and an
# edge can serve the prior pair (Kosmos.pkg and its .sha256 share one cache).
# Four facts, all from the wire, and the red names the one that failed: the
# served inputs sidecar is the source's, the served pkg's bytes are the served
# checksum's, the sidecar vouches for those bytes, and those bytes are the
# site dist's. Retried like 9 and 9b: cache lag is not staleness until six
# reads agree. ⚠️ NO BARE `x="$(curl ...)"` CAPTURES: under set -e a 404 on
# the first read (a path that has never existed on the edge, exactly this
# step's first run) would kill the script before the loop retried, and the
# six-read message would never print. Every fetch lands in a file inside the
# if chain, the same shape as step 4's tar guard and step 9b. The temp dir
# lives under BUILD_ROOT so the EXIT trap from 2b removes it if the cut dies
# before the function's own rm runs.
# kosmos#8167: checked PER NAME. Each name 3c manages for this channel must serve the SOURCE's inputs.
# On a staging cut, Kosmos.pkg (the Download button's file) is also read: it must be the bytes the
# export carried AND hash to PKG_PROD_SERVED_SHA, the served sha 3c recorded before this cut deployed.
# The export alone is not enough, because the export copies whatever the site dist held.
# _pkg_served_check <name> <source|unchanged>: 0 = the six-read loop agreed, 1 = it did not; the
# failing fact is left in _pkg_fact.
_pkg_served_check() {
  local name="$1" mode="$2" i real
  _pkg_ok=0; _pkg_fact=""
  _pkg_dir="$(mktemp -d "$BUILD_ROOT/pkg9c.XXXXXX")" || { _pkg_fact="could not make a temp dir under $BUILD_ROOT"; return 1; }
  for i in 1 2 3 4 5 6; do
    _pkg_fact="the served $name inputs sidecar could not be fetched"
    if curl -fsSL -m 30 -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$name.inputs" -o "$_pkg_dir/inputs"; then
      _pkg_fact="the served $name inputs ($(pkg_sidecar_inputs "$_pkg_dir/inputs" | cut -c1-12)) are not the source's (${_pkg_want:0:12})"
      if [ "$mode" = unchanged ] || [ "$(pkg_sidecar_inputs "$_pkg_dir/inputs")" = "$_pkg_want" ]; then
        _pkg_fact="the served $name or its .sha256 could not be fetched"
        if curl -fsSL -m 120 "${HOST:-https://installkosmos.com}/dist/$name" -o "$_pkg_dir/pkg" \
           && curl -fsSL -m 30 "${HOST:-https://installkosmos.com}/dist/$name.sha256" -o "$_pkg_dir/sha256"; then
          real="$(_pkg_hash < "$_pkg_dir/pkg" | awk '{print $1}')"
          _pkg_fact="the served $name's bytes (${real:0:12}) are not its served checksum's ($(awk '{print substr($1,1,12)}' "$_pkg_dir/sha256"))"
          if [ "$real" = "$(awk '{print $1}' "$_pkg_dir/sha256")" ]; then
            _pkg_fact="the served $name sidecar vouches for other bytes ($(pkg_sidecar_pkgsha "$_pkg_dir/inputs" | cut -c1-12)) than the served pkg's (${real:0:12})"
            if [ "$(pkg_sidecar_pkgsha "$_pkg_dir/inputs")" = "$real" ]; then
              _pkg_fact="the served $name is not the one the export deployed (an edge is holding the prior pair, or this cut changed a file it must not)"
              # Against the EXPORT's copy (the file that deployed; a real copy
              # under BUILD_ROOT, not a link), not the shared working tree, which
              # can be replaced in place during the ten-minute wait.
              if cmp -s "$_pkg_dir/pkg" "$_site_export/dist/$name"; then
                _pkg_fact="the served $name (${real:0:12}) is not the one served before this cut (${PKG_PROD_SERVED_SHA:0:12})"
                if [ "$mode" != unchanged ] || [ "$real" = "$PKG_PROD_SERVED_SHA" ]; then _pkg_ok=1; break; fi
              fi
            fi
          fi
        fi
      fi
    fi
    echo "   (attempt $i, $name: $_pkg_fact; waiting)"
    sleep 10
  done
  rm -rf "$_pkg_dir"
  [ "$_pkg_ok" = 1 ]
}
for _pkg_name in $PKG_NAMES; do
  if _pkg_served_check "$_pkg_name" source; then
    case " $PKG_NAMES_PUBLISHED " in
      *" $_pkg_name "*) echo "   the served $_pkg_name is the one published in 3c: inputs ${_pkg_want:0:12}, checksum agrees, sidecar vouches for these bytes" ;;
      *) echo "   the served $_pkg_name is current: inputs ${_pkg_want:0:12} match source, checksum agrees, sidecar vouches for these bytes" ;;
    esac
  else
    case " $PKG_NAMES_PUBLISHED " in
      *" $_pkg_name "*) echo "THE SERVED INSTALLER $_pkg_name IS NOT THE ONE 3c PUBLISHED, AFTER SIX READS: $_pkg_fact." ;;
      *) echo "THE SERVED INSTALLER $_pkg_name IS NOT THE SITE DIST'S (3c did not rebuild it), AFTER SIX READS: $_pkg_fact." ;;
    esac
    echo "   Either the deploy did not carry dist/$_pkg_name* or an edge is holding the prior pair."; exit 1
  fi
done
if [ "$CUT_CHANNEL" = staging ]; then
  if _pkg_served_check "$PKG_PROD_NAME" unchanged; then
    echo "   the served $PKG_PROD_NAME is the one this staging cut left alone: the Download button's installer did not move (kosmos#8167)"
  else
    echo "THE SERVED $PKG_PROD_NAME IS NOT THE ONE THIS STAGING CUT LEFT IN THE SITE DIST, AFTER SIX READS: $_pkg_fact."
    echo "   A staging cut must not change the installer the Download button serves (kosmos#8167)."; exit 1
  fi
fi

step "== 9d. the served manifest answers for the served bytes (#776) =="
# The manifest the build wrote (step 4) was committed beside the pointer (7b)
# and deployed (8); this reads BOTH back from the wire and checks the
# artifact's sha and every file's sha against it. Not a volunteer's check
# after the fact: a cut is not done until the served bytes are the ones the
# build recorded. Small cuts, many times a day (Josh, 2026-08-25), is exactly
# when a check that depends on someone being awake stops happening.
if ! KOSMOS_REQUIRE_SIG=1 bash "$REPO/tools/verify-manifest.sh" "$V"; then
  echo "THE SERVED MANIFEST DOES NOT ANSWER FOR THE SERVED BYTES. The pointer is live; what it points at is not what the build recorded. Do not announce this cut; read the mismatch above."
  exit 1
fi

step "== 9e. the served artifact, audited from OUTSIDE the build (Splinter's check, owned by the cut since 2026-08-26) =="
# Every check above ran inside the build or read back what the build recorded.
# #927 is what that blind spot costs: a dead Applications icon shipped for
# eighteen releases because the build's own selftest ran on a macOS 26 host
# and could not see a macOS 26 floor. This fetches the SERVED pointer, tarball
# and installer and asks the bytes: floor on every Mach-O it finds (discovers,
# never enumerates), signatures, the .sha256's name, /setup against the site,
# known-prefix credentials, with its own controls. 0.5.47 through 0.5.60
# shipped with nobody running it; a step nobody has to remember is the fix.
# It runs AFTER the flip, against what is served, never the staged tree; a red
# here leaves the pointer live and the record line reads served=1 exit=1,
# which is the honest state: served, and failed the outside audit.
# --repo is the SHARED checkout (MAIN_REPO), not the frozen build tree: the
# check compares served /setup against ../chaoskosmos-site beside the repo,
# and the build tree has no site beside it. 0.5.65's 9e reported that check
# UNPROVEN and failed the cut on a sound artifact for exactly this reason.
# #5032: and the channel's installer, /setup-staging on a staging cut (its floor is this tree's).
# #12037: and the tarball of the version THIS cut served. Without --version the check reads latest.json, the prod
# pointer, so a staging cut audited the previous prod build (0.8.81's 9e failed on 0.8.80's bytes; 0.8.82's passed on
# 0.8.81's). Both channels serve dist/kosmos-$V-arm64.tar.gz, so the version alone names the right bytes.
if ! KOSMOS_VERIFY_SETUP="$SETUP_FILE" bash "$REPO/tools/kosmos-artifact-check.sh" --repo "$MAIN_REPO" --version "$V"; then
  echo "THE SERVED ARTIFACT FAILED THE OUTSIDE AUDIT (the lines above say which check). The pointer is live. Do not announce this cut as verified; read the red, and bump rather than republish if bytes must change."
  exit 1
fi

step "== 10. the board on THIS Mac, if it runs from this repo or the libexec deploy (#1164) =="
# 🛑 Installs update themselves from what step 9 verified; the developer's own
# board runs the repo under launchd and never did, so every release left it
# serving the previous code until somebody noticed (#360). Gated on the job
# existing AND running from this repo; it says which case it found.
# ⚠️ #2087: a generous deadline HERE, because this runs on a LOADED release machine
# (the full suite + a full build + a sandboxed install just ran). restart-local-board.sh
# already passes a slow-but-healthy board that flips late (exit 0) and only reds a board
# that NEVER serves the new version -- but its 45s default was measured too short under a
# cut's load: 0.6.27's board flipped at ~50s and read as "never served", failing a cut
# whose bytes had already shipped and verified at steps 8-9. 120s keeps the #360 catch
# (a genuinely stale board still reds, just later) while a slow-but-fine board no longer
# false-reds. Costs nothing on a healthy cut (the check exits the instant the board flips),
# and an operator env override still wins.
#
# 🔑 #1164: BEFORE the restart, if THIS Mac's board runs from the LIBEXEC DEPLOY
# (shape (b) -- WD == install-board.sh's DEST), refresh that deployed copy from THIS
# cut's tree, so the restart below brings the board back on the code this cut just
# published rather than the previously deployed version. Three board shapes exist
# across the fleet and this step must act on ONLY one of them:
#   (a) repo working tree -- WD == the shared checkout. No deploy: the board already
#       runs the tree; restart-local-board.sh restarts it (the #360 path). Untouched here.
#   (b) libexec deploy    -- WD == the DEST below. THIS is the only case that deploys.
#   (c) end-user bundle    -- runs `/bin/bash .../.local/share/kosmos/bin/kosmos start`;
#       its launchd job has NO working-directory line, so WD parses EMPTY. Untouched.
# 🛑 FAIL SAFE: we deploy ONLY when the live job's working directory is EXACTLY the
# DEST -- any empty/foreign/unrecognised WD (which is what shape (c) and a bundle box
# like a normal user's Mac present) is left completely alone. We NEVER repoint a
# repo-tree or bundle board to libexec as a side effect of a cut; an (a)->(b) cutover
# is a deliberate human step. The shape signal is read the SAME way
# restart-local-board.sh reads it (launchctl print -> `working directory = `).
# ⚠️ IF THE DEPLOY FAILS THE CUT REDS (set -e), on purpose: a failed deploy leaves DEST
# stale, and the restart below verifies the board against DEST's OWN version -- so it
# would pass a stale board green. Reding here is the only place a failed libexec deploy
# is caught, exactly as step 11 reds a stale CLI it cannot refresh.
# 🔑 SOURCE IS THE FROZEN TREE ($REPO == $BUILD here), not $MAIN_REPO: the shared
# checkout can be fast-forwarded past this cut's sha mid-run (the freeze notice warns of
# it), which would deploy a version OTHER than the one steps 8-9 just verified -- the
# same reasoning step 11 uses to source the CLI from the frozen tree.
_board_libexec="$(board_shape_libexec_default)"
_board_info="$(launchctl print "gui/$(id -u)/com.kosmos.board" 2>/dev/null || true)"
_board_wd="$(board_shape_working_dir "$_board_info")"
# #2860: this cut acts on shape (b) ONLY. Pass an empty repo-tree arg so board_shape_of
# can only return `libexec` (WD == the DEST) or `other` -- an (a) repo-tree board is left
# for restart-local-board.sh, exactly as before. Same classifier restart uses.
if [ "$(board_shape_of "$_board_wd" "" "$_board_libexec")" = libexec ]; then
  step "== 10a. refresh the libexec-deployed board from this cut (#1164) =="
  echo "   com.kosmos.board runs from the libexec deploy ($_board_libexec); refreshing it from the frozen tree before the restart"
  bash "$REPO/deploy/install-board.sh" --refresh-only
fi
KOSMOS_BOARD_WAIT_SECS="${KOSMOS_BOARD_WAIT_SECS:-120}" bash "$MAIN_REPO/tools/restart-local-board.sh"

step "== 11. the installed kosmos CLI on THIS Mac =="
# 🛑 Same #360 shape as step 10, for the COMMAND rather than the board (#1758).
# An in-app update swaps app/, never bin/, so the `kosmos` an agent runs stays
# whatever the first install put there: #1674 (`kosmos reply --help` sent as a
# message) merged, shipped in the bundle the comparator above already verifies,
# and still bit an agent the next day, because agents run that binary, not the
# repo or the bundle. This refreshes an installed CLI to install/kosmos and
# byte-verifies it; it leaves the repo's own copy and a CLI-less Mac alone, and
# REFUSES (reds the cut under set -e) if it finds a stale install it cannot
# refresh -- a silent skip here is the exact defect. tools/test-refresh-local-cli.sh
# proves both the refresh and the refusal arm.
# 🔑 SOURCE IS THE FROZEN TREE, not the shared checkout. $BUILD is what step 7's
# comparator verified the served bundle against, so sourcing from $BUILD/install/
# kosmos makes the installed CLI byte-identical to what this cut published; a
# shared-checkout source ($MAIN_REPO) could have been fast-forwarded past $SHA
# mid-run (the freeze notice warns of exactly this) and install a CLI that does
# not match the served bundle. The script still runs from $MAIN_REPO so its
# repo-copy gate protects a dev whose `kosmos` is the shared checkout's own copy.
REFRESH_CLI_SOURCE="$BUILD/install/kosmos" bash "$MAIN_REPO/tools/refresh-local-cli.sh"

# #2036: in the staging channel the build is NOT live to users -- it is on latest-staging.json,
# held for a fresh-user verify + an explicit promote. Print the exact hand-off so this is never
# silent. A prod-channel cut (the current default) skips this: it already moved prod.
if [ "$CUT_CHANNEL" = staging ]; then
  echo ""
  echo "== $V is on STAGING, NOT prod =="
  echo "   Prod (latest.json, and the /setup installer) still serves the prior release; nothing users have updates to $V yet."
  echo "   To take $V to prod, on a FRESH (no-token) machine or account -- NOT this build machine,"
  echo "   which holds a board token and so is blind to the no-token failure class that killed 0.6.25:"
  echo "     1. install/update it on the staging channel:"
  echo "          fresh install:  curl -fsSL ${HOST:-https://installkosmos.com}/setup-staging | KOSMOS_UPDATE_CHANNEL=staging sh"
  echo "                          (the var goes on the sh, NOT on curl: an env prefix binds to the LEFT of a pipe,"
  echo "                           so putting it before curl sets it for curl and setup then installs PROD)"
  echo "          existing box:   set AGENT_WORKFORCE_UPDATE_CHANNEL=staging for its auto-updater"
  echo "     2. exercise it: open the board and click (a person, or an agent driving a browser)"
  echo "     3. Linux (kosmos#7942): run both, from main, and wait for green; promote refuses without them:"
  echo "          gh workflow run linux-family-install-7281.yml -f channel=staging"
  echo "          gh workflow run linux-promote-check-7933.yml"
  echo "     4. promote:  tools/promote-channel.sh \"$SITE\" <that-board's-port>"
  echo "        (promote-channel HOLDS unless a FRESH session can use the board -- the #2063 gate)"
  echo "   Rollback is a pointer flip, no rebuild: restore the prior pointer AND the installer it names, by hand"
  echo "   (#5032: deploy-site.sh refuses a /setup that does not hash to the pointer's setup_sha256; the prior"
  echo "   installer is the setup pair committed with that pointer, docs/staging-channel.md step 5). Promoting a"
  echo "   PRIOR staging pointer refuses once a newer staging cut replaced setup-staging; restore by hand instead."
  echo "   (#5032 transition: staging boxes still on a build before #5032 update with /setup, prod's installer,"
  echo "   until they run a build carrying it, so test THIS cut's installer with a FRESH install from /setup-staging.)"
fi

# #2159: on a PROD cut the build is now live to users, so generate the release-notes social posts.
# post-release-notes.sh is DRY-RUN by default and CANNOT auto-publish without a deliberate
# multi-gate enable (KOSMOS_SOCIAL_AUTOPOST=1 + live creds + a one-time approval marker), so a prod
# cut previews the notes and a bad note can never auto-publish. A staging cut does not call it (not
# live). Best-effort: the release already shipped, so a hook non-zero must not fail the cut.
if [ "$CUT_CHANNEL" = prod ]; then
  echo ""
  # kosmos#7349: a prod cut moves prod as a promote does, so the What's New pool is now behind what prod serves, and
  # the next cut stops at its first What's New check until a fresh build merges. Said where the operator can act.
  echo "NEXT: prod serves $V now, so node tools/whats-new-pool.js build <the next cut's version> on a branch, merged to main. It records $V's highlights as shown; until it merges, the next cut stops at its What's New check (kosmos#7349)."
  # kosmos#9779: an opt-out cut that shipped no What's New, and is the very next version after the pool's lastProd,
  # does not stop the next cut: its prod-check lets it through and its build records it, both read at $V's own commit.
  [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" != "1" ] || echo "      (this cut ran with KOSMOS_CUT_NO_WHATS_NEW=1: if web/whats-new.json at this cut's commit is missing, or for another version with no \"also\" naming $V (so the app showed no window), and $V is the very next version after the pool's lastProd, the next cut lets it through, but still run the build above before the cut after that (another such cut first would leave two versions to record by hand); if its file names $V but the window could not draw it, record it with node tools/whats-new-pool.js shown $V --promoted --none; otherwise (a file for $V that the window draws, or whose highlights are all Windows-only) build as above, kosmos#9779)"
  KOSMOS_RELEASE_IS_PROD=1 KOSMOS_SITE="$SITE" bash "$MAIN_REPO/tools/post-release-notes.sh" "$V" --publish \
    || echo "post-release-notes: hook returned non-zero (the release still shipped; this is best-effort)"
fi
# ---- END release.sh steps 9-11 ----
echo "release-step8-rerun: $V deployed from the kept build and verified as served (kosmos#9686)"
kosmos_whats_new_last_line "$BUILD" "$V" "The reason given at the cut was not passed to this rerun; the cut's own log has it, at step 1b-ii." || true   # kosmos#10252: as release.sh ends
_RERUN_FINISHED=1
