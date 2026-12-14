#!/usr/bin/env bash
# promote-channel.sh - kosmos#2036, the staging->prod PROMOTE side.
#
# Promote the staging pointer to prod: point `dist/latest.json` at exactly the bytes
# `dist/latest-staging.json` already names, after verifying (a) those bytes are present
# and their served sha matches the pointer, and (b) the #2036/#2063 experience gate says a
# fresh session can USE the board on that build. It is a POINTER copy - it never rebuilds,
# so prod gets the exact artifact staging verified. That same-bytes property is the whole
# reason the channel lives in the pointer and not in the artifact (Kitty, 2026-09-03).
#
# #5032: when the staging pointer names its installer (setup_sha256) it also rewrites `setup` and `setup.sha256`
# (from setup-staging), which must be committed with `latest.json`.
# 🛑 IT DOES NOT DEPLOY. It rewrites `latest.json` in the SITE CHECKOUT's dist/; the next
# site deploy publishes it. Same boundary as publish-staging-pointer.sh / #2008.
#
# The experience gate (tools/staging-experience-check.sh, #2063) can only PASS where a
# fresh enforcing board exists. On the dev box it returns cannot-tell (2) by construction
# (the board runs from source and never enforces), so promote HOLDS there - correctly: you
# cannot promote from a machine that cannot test the update. Run this on/against the fresh
# staging machine, or use --force --hand-check "<what you checked>" after a HAND verification (which never overrides a
# provably-broken board - exit 1 is always a refusal).
#
# ONE SNAPSHOT (both families). The staging pointer is copied ONCE, at the start, and every
# field, the gate, and the promoted copy come from that snapshot. A staging publish that lands
# while a gate runs therefore cannot put an unapproved, unverified pointer onto prod; if the
# staging pointer changed during the promote, the promote refuses with nothing written.
# (Not with --version, below: there the snapshot comes from a commit, which cannot change.)
#
# THE WINDOWS FAMILY (--family win). The same pointer copy for Windows:
# `dist/latest-win-staging.json` (written by publish-kosmos-windows.sh, whose default channel
# is staging) onto `dist/latest-win.json`, with the same bare-filename, sidecar-verify and
# same-sha checks on the pointer's `versioned` zip. It then refreshes the alias
# kosmos-win-<arch>.zip to those bytes. There is no manifest check (a Mac-only field), and the
# Mac board gates do not run. Instead, BOTH of these are required, and NEITHER can be forced
# (--force is refused for this family):
#   1. JOSH'S GO FOR THIS EXACT BUILD: --approved-version <V> --approved-sha <sha256>, which
#      must equal the staging pointer (his rule, 2026-09-12: everything goes to staging, and to
#      prod only after his approval), and --approval-ref <Slack message ts or permalink> naming
#      the message where he gave it. Anything missing or mismatched is a refusal before any
#      write. The approval is logged (the version, the sha, the reference, the verification
#      record's path and sha256, and a UTC time; never who typed it) to the approval log
#      (tools/lib/win-approval.sh). A log that cannot be written is a refusal too.
#      🛑 THIS RECORDS A HUMAN DECISION; IT IS NOT A CHECK. An agent must NEVER pass these flags
#      without Josh's recorded go for this exact sha (the message --approval-ref names). The
#      flags prove only that someone typed the sha; the rule is that Josh decided.
#   2. THE VERIFICATION RECORD: tools/win-staging-verified.sh (0 pass / 1 fail or ambiguous ->
#      refuse / 2 no record -> HOLD). Its header defines where the record lives and its shape.
#      The record names the same sha, so the approval, the record and the pointer all name one
#      build. It is written on the Windows box; when the promote runs elsewhere (the site
#      checkout is on the Mac), the record is copied there by hand, and the record sha256 in the
#      approval log is the link back to the file the Windows box wrote.
# The Mac promote has no approval flag today; this is Windows-only.
#
# A NAMED VERSION (--version <V>, Mac only, kosmos#7005). By default the build promoted is whatever
# latest-staging.json names NOW, so a pending prod GO froze staging: a staging cut would replace the
# approved build. With --version, the pointer and installer come from a site commit (on HEAD) whose
# latest-staging.json names V, so staging can move on. The commits naming V that --commit and --sha (when
# given) leave, and that are on origin/main (when the site has an origin), must name the same build;
# the one used is the newest whose committed setup-staging hashes to its pointer's setup_sha256 (the
# staging cut's own commit, which carries both), else the newest naming V (both among the commits --sha and
# --commit leave). If a later commit naming V has a pointer that differs in more than its installer, the
# promote refuses until --commit names which one is right. --sha <8+ characters of its
# sha256> names which build Josh approved: needed when V was cut more than once (a re-cut after an abort),
# and with --force, so a forced promote is tied to the approved bytes, not only to a version that could be
# mistyped. --commit <sha> picks the commit itself (it must still name V, and every check still applies to it). A V
# older than the build prod serves now is refused unless --allow-older is given (a rollback
# is a decision, not a typo). The checks below run on the pointer and installer that commit holds and on
# the files they name in the checkout's dist/ (the artifact and its sidecar, which are not in git, and the
# manifest and its signature): sha, signature, installer floor, and the gates (the experience gate expects
# V, so a board on a later staging build answers cannot-tell and the promote HOLDS). What
# differs: the installer pair is read from the commit (the working tree's setup-staging is not checked or
# used), the live staging pointer is not read, so the moved-during-the-gates check does not apply, and
# instead the artifact is re-verified right before the first write.
#
# Usage:
#   tools/promote-channel.sh <site-checkout> [port] [--force --hand-check "<what you checked>"] [--skip-linux-check]
#     [port]  the port the experience gate should probe (the fresh staging board's port,
#             which is per-account and usually NOT 16180). Also settable via KOSMOS_PORT.
#             Give the port so a wrong-port HOLD does not push you toward --force, which
#             bypasses the gate entirely.
#     --hand-check "<text>"  required with --force (kosmos#8960), 20 or more bytes after clean-up: the check of THIS build you
#             did by hand, which the forced promote rests on. It is printed beside every gate --force passes, and
#             recorded, with the version and sha, in promote-forced.log (beside promote-plus-unverified.log) on
#             the promoting machine, and on the promote-plus-unverified.log line when Kosmos+ could not confirm the build.
#             It is not proof a check happened: it makes the operator write one down, and puts it in the log.
#   tools/promote-channel.sh <site-checkout> [port] --version <V> [--sha <sha256 prefix>] [--commit <site sha>]
#                            [--allow-older] [--force --hand-check "<text>"] [--skip-linux-check]
#             promote V from its own staging commit, whatever staging names now (see above)
#   tools/promote-channel.sh <site-checkout> --family win --approved-version <V> \
#       --approved-sha <sha256> --approval-ref <Slack message ts or permalink>
#             (only on Josh's go for that exact build; see above)
# Overrides (mainly for the test):
#   KOSMOS_PROMOTE_GATE_CMD   the experience gate to run (default: bash <repo>/tools/staging-experience-check.sh)
#   KOSMOS_PROMOTE_LINUX_CHECK_CMD   the Linux check-runs lookup (default: bash <repo>/tools/linux-check-runs.sh)
#             called with <version> <linux sha256> and, when the build's manifest names it, the commit it was cut from
#   KOSMOS_PROMOTE_BOARD_WAIT   seconds to wait for the gate's board to run V before the Mac gates (default 1800, or 600
#             with --force, which already rests on a hand check; 0 = no wait). A board on the prod channel never takes V
#             before the promote, so with one of those the wait only runs out: set 0.
#   KOSMOS_PROMOTE_BOARD_WAIT_STEP   seconds between looks (default 30; 0 is refused while the wait is on)
#   KOSMOS_PROMOTE_BOARD_SILENT_WAIT   the longest the wait goes on while nothing answers, or only a server error does
#             (default 600): an install takes a few minutes; a wrong port, a stopped board or one stuck on a 5xx never
#             gets past it, and the gate then refuses it, about ten minutes later than with no wait; 0 stops at the
#             first silent look
#   KOSMOS_PROMOTE_BOARD_VERSION_CMD  prints the version the board runs (default: bash <repo>/tools/staging-experience-check.sh
#             --print-version). It is given [port] as its last argument, and its exit is read as the default reader's
#             is: 0 a version on stdout, 1 nothing answered, 2 cannot tell. It must bound its own time: the limits
#             are checked between looks, so a reader that hangs holds the promote. When KOSMOS_PROMOTE_GATE_CMD is set
#             and this is not, there is no wait: the board is not known.
#
# THE BOARD WAIT (kosmos#8960). A board on the staging channel updates itself to V a few minutes after staging serves V.
# Run the gates before that and the experience gate either refuses (exit 1: nothing answers on the port while the board
# installs) or cannot tell (the board still runs the release before V), which is how 0.8.19 ended up forced. So before
# the gates, promote waits, up to KOSMOS_PROMOTE_BOARD_WAIT seconds, while nothing answers on the gate's port, it
# answers only with a server error, or it answers with a version older than V, and prints what it is waiting for. It
# does not wait for a board that runs V, a later release (a named promote after staging moved on), a version that cannot
# be compared with V, or one whose version it cannot read (unless that follows a silence: a board still starting).
# A silence is capped by KOSMOS_PROMOTE_BOARD_SILENT_WAIT (see above). When the time runs
# out it says so and runs the gates anyway, which then hold or refuse exactly as they would have. The gates are not
# loosened: exit 1 still refuses.
#
# THE LINUX CHECK RUNS (kosmos#7942). When the promote moves latest-linux.json, both Linux workflows must be green for
# that exact Linux build (version and sha256), or the promote refuses before any gate or write: this Mac cannot boot
# the Linux build, so GitHub's ubuntu-24.04 runners do (tools/linux-check-runs.sh says what counts). Run them first:
#     gh workflow run linux-family-install-7281.yml -f channel=staging
#     gh workflow run linux-promote-check-7933.yml
# A release cut from a pin behind main: add --ref <the archive tag the cut printed> to both (kosmos#10232).
# --skip-linux-check promotes without them, and says so in a banner when it starts and again in the closing lines. It
# is separate from --force on purpose: --force is for the Mac gates, and passing it never skips this. Not both green
# exits 1 (a refusal); the runs could not be read exits 2 (a HOLD). Records are kept 90 days, so a named promote or
# rollback of an older build has none and needs --skip-linux-check.
#   (the Windows gate has no command override: it is always tools/win-staging-verified.sh)
set -uo pipefail

SITE=""; FORCE=0; SKIP_LINUX_CHECK=0; PORT=""; FAMILY="mac"; APPROVED_VERSION=""; APPROVED_SHA=""; APPROVAL_REF=""; NAMED_VERSION=""; NAMED_SHA=""; NAMED_PICK=""; ALLOW_OLDER=0; HAND_CHECK=""
while [ $# -gt 0 ]; do
  a="$1"; shift
  case "$a" in
    --force) FORCE=1 ;;
    --allow-older) ALLOW_OLDER=1 ;;
    --skip-linux-check) SKIP_LINUX_CHECK=1 ;;
    --family|--approved-version|--approved-sha|--approval-ref|--version|--sha|--commit|--hand-check)
      [ $# -gt 0 ] || { echo "promote-channel: $a needs a value" >&2; exit 1; }
      case "$a" in
        --family) FAMILY="$1" ;;
        --approved-version) APPROVED_VERSION="$1" ;;
        --approved-sha) APPROVED_SHA="$1" ;;
        --approval-ref) APPROVAL_REF="$1" ;;
        --version) NAMED_VERSION="$1" ;;
        --sha) NAMED_SHA="$1" ;;
        --commit) NAMED_PICK="$1" ;;
        --hand-check) HAND_CHECK="$1" ;;
      esac
      shift ;;
    --family=*) FAMILY="${a#--family=}" ;;
    --approved-version=*) APPROVED_VERSION="${a#--approved-version=}" ;;
    --approved-sha=*) APPROVED_SHA="${a#--approved-sha=}" ;;
    --approval-ref=*) APPROVAL_REF="${a#--approval-ref=}" ;;
    --version=*) NAMED_VERSION="${a#--version=}" ;;
    --sha=*) NAMED_SHA="${a#--sha=}" ;;
    --commit=*) NAMED_PICK="${a#--commit=}" ;;
    --hand-check=*) HAND_CHECK="${a#--hand-check=}" ;;
    -*) echo "promote-channel: unknown option $a" >&2; exit 1 ;;
    *)
      if [ -z "$SITE" ]; then SITE="$a"
      elif [ -z "$PORT" ]; then
        case "$a" in *[!0-9]*) echo "promote-channel: expected a numeric [port], got '$a'" >&2; exit 1 ;; esac
        PORT="$a"
      else echo "promote-channel: unexpected extra argument $a" >&2; exit 1
      fi ;;
  esac
done
case "$FAMILY" in
  mac)
    [ -z "$APPROVED_VERSION$APPROVED_SHA$APPROVAL_REF" ] || { echo "promote-channel: --approved-version/--approved-sha/--approval-ref are for --family win only (the Mac promote is gated by its experience and agent-spawn gates)" >&2; exit 1; } ;;
  win)
    echo "promote-channel: NOTE the served Windows files live in the R2 bucket kosmos-dist-win, which this script does not write; a Windows release from the Windows PC uses tools/windows/publish-r2.ps1 (tools/windows/RELEASING.md, #3725)." >&2
    [ -z "$NAMED_VERSION" ] || { echo "promote-channel: --version is for the Mac promote only; a Windows promote names its build with --approved-version/--approved-sha" >&2; exit 1; }
    [ "$FORCE" = 0 ] || { echo "promote-channel: --force is refused for --family win - neither Josh's go nor the Windows verification record can be forced." >&2; exit 1; }
    [ -z "$PORT" ] || { echo "promote-channel: --family win takes no [port] (its gate reads the verification record, not a board)" >&2; exit 1; } ;;
  linux) echo "promote-channel: the Linux family is not promoted on its own: a Mac promote moves latest-linux.json with latest.json, to the same version (kosmos#7281 lockstep). Run it without --family." >&2; exit 1 ;;
  *) echo "promote-channel: --family must be 'mac' or 'win' (got '$FAMILY')" >&2; exit 1 ;;
esac
# kosmos#8960: --force promotes past a gate that could not tell "on the strength of a HAND verification", so it must name
# that verification. On 0.8.19 (11-23) a wrapper script forced on its own whenever a gate held, and the log claimed a hand
# check nobody had done. Checked here, before anything is read or written, so no wrapper can skip it.
case "$HAND_CHECK" in -*) echo "promote-channel: --hand-check needs the text of the check, not another option (got '$(printf '%s' "$HAND_CHECK" | LC_ALL=C tr -d '[:cntrl:]')'). Nothing was written." >&2; exit 1 ;; esac
if [ "$FORCE" = 1 ]; then
  _hc="$(printf '%s' "$HAND_CHECK" | LC_ALL=C tr '[:space:]' ' ' | LC_ALL=C tr -d '[:cntrl:]' | LC_ALL=C tr -s ' ' | LC_ALL=C sed 's/^ //; s/ $//')"
  _hcn="$(printf '%s' "$_hc" | LC_ALL=C wc -c | tr -d ' ')"   # bytes, in every locale (a ${#} count follows LANG)
  [ "${_hcn:-0}" -ge 20 ] || { echo "promote-channel: --force needs --hand-check \"<what you checked on this build, and how>\" (20 or more bytes): --force promotes past a gate that could not tell, on a hand check, so name the check you did. Nothing was written." >&2; exit 1; }
  HAND_CHECK="$_hc"
else
  [ -z "$HAND_CHECK" ] || { echo "promote-channel: --hand-check goes with --force (it names the hand check a forced promote rests on). Nothing was written." >&2; exit 1; }
fi
# kosmos#7281 slice C2: the marker tools/lib/release-linux.sh reads (grep -x) to allow a PROD Linux cut. It says this
# script moves the Linux pointer with the Mac one (promote_linux_* below). Keep it exactly as written, on its own line.
PROMOTE_MOVES_LINUX=1
. "$(cd "$(dirname "$0")" && pwd)/lib/promote-linux.sh" || { echo "promote-channel: cannot load tools/lib/promote-linux.sh" >&2; exit 1; }
SITE="${SITE:-${KOSMOS_SITE:-$HOME/work/chaoskosmos-site}}"
[ -z "$NAMED_VERSION" ] || [[ "$NAMED_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "promote-channel: --version must be a version such as 0.7.64 (got '$NAMED_VERSION')" >&2; exit 1; }
[ "$ALLOW_OLDER" = 0 ] || [ -n "$NAMED_VERSION" ] || { echo "promote-channel: --allow-older goes with --version" >&2; exit 1; }
[ -z "$NAMED_SHA" ] || [ -n "$NAMED_VERSION" ] || { echo "promote-channel: --sha goes with --version" >&2; exit 1; }
# A named promote's gates usually hold (the cut box's board has moved past V), so --force is its common path: tie it
# to the approved build's bytes, not only to a version number.
[ -z "$NAMED_VERSION" ] || [ "$FORCE" = 0 ] || [ -n "$NAMED_SHA" ] || { echo "promote-channel: --version with --force needs --sha <8+ characters of the approved build's sha256>, so a forced promote names the bytes Josh approved, not only a version" >&2; exit 1; }
[ -z "$NAMED_PICK" ] || [ -n "$NAMED_VERSION" ] || { echo "promote-channel: --commit goes with --version" >&2; exit 1; }
[ -z "$NAMED_PICK" ] || [[ "$NAMED_PICK" =~ ^[0-9a-f]{7,40}$ ]] || { echo "promote-channel: --commit must be 7 to 40 lowercase hex characters of a site commit (got '$NAMED_PICK')" >&2; exit 1; }
[ -z "$NAMED_SHA" ] || [[ "$NAMED_SHA" =~ ^[0-9a-f]{8,64}$ ]] || { echo "promote-channel: --sha must be 8 to 64 lowercase hex characters of the build's sha256 (got '$NAMED_SHA')" >&2; exit 1; }
[ -d "$SITE/dist" ] || { echo "promote-channel: no $SITE/dist" >&2; exit 1; }
# kosmos#6620: no release pointer moves while the site is frozen (tools/pointer-freeze.sh, the incident pin).
. "$(cd "$(dirname "$0")" && pwd)/lib/pointer-freeze.sh" || { echo "promote-channel: cannot load tools/lib/pointer-freeze.sh" >&2; exit 1; }
# kosmos#8167: the installer pkg moves with the promote, as /setup does (#5032).
. "$(cd "$(dirname "$0")" && pwd)/lib/pkg-inputs.sh" || { echo "promote-channel: cannot load tools/lib/pkg-inputs.sh" >&2; exit 1; }
pointer_freeze_refuse "$SITE" promote-channel.sh || exit 1
command -v node >/dev/null 2>&1 || { echo "promote-channel: node is required" >&2; exit 1; }

# The family decides which two pointers and which pointer field names the versioned artifact.
# Everything below reads these, so the same-bytes checks and the atomic copy are one code path.
if [ "$FAMILY" = win ]; then
  STAGING_NAME="latest-win-staging.json"; PROD_NAME="latest-win.json"; ARTIFACT_FIELD="versioned"
  STAGING_PUBLISHER="publish-kosmos-windows.sh, whose default channel is staging"
else
  STAGING_NAME="latest-staging.json"; PROD_NAME="latest.json"; ARTIFACT_FIELD="artifact"
  STAGING_PUBLISHER="publish-staging-pointer.sh"
fi
STAGING="$SITE/dist/$STAGING_NAME"
[ -n "$NAMED_VERSION" ] || [ -f "$STAGING" ] || { echo "promote-channel: no $STAGING - publish a staging pointer first ($STAGING_PUBLISHER)" >&2; exit 1; }

# THE SNAPSHOT (see the header): taken once; the live staging path is only compared against it
# again right before the write.
SNAP="$(mktemp "${TMPDIR:-/tmp}/promote-channel-staging.XXXXXX")" || { echo "promote-channel: could not make a temp file for the staging snapshot" >&2; exit 1; }
PTMP=""
STMP=""
_kl_dir=""   # #6609: the served release key list, read from the site's origin/main
_pc_qlog=""  # #6922: the agent-spawn gate's queue log; a promote killed while the gate waits in the queue must not leave it
NAMED_DIR="" # kosmos#7005: the named version's installer pair, read from its commit
trap 'promote_linux_cleanup; rm -f "$SNAP" ${PTMP:+"$PTMP"} ${STMP:+"$STMP"}; [ -z "$_kl_dir" ] || rm -rf "$_kl_dir"; [ -z "$_pc_qlog" ] || [ "$_pc_qlog" = /dev/null ] || rm -f "$_pc_qlog"; [ -z "$NAMED_DIR" ] || rm -rf "$NAMED_DIR"' EXIT   # a signal mid-promote must not leak a temp
[ -n "$NAMED_VERSION" ] || cp "$STAGING" "$SNAP" || { echo "promote-channel: could not snapshot $STAGING" >&2; exit 1; }

# Read a pointer's fields via node (exact JSON, never a sed heuristic). read_field reads the
# staging SNAPSHOT; read_pointer_field <file> <field> reads any.
read_pointer_field() { node -e 'try{process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]||""))}catch{}' "$1" "$2" 2>/dev/null || true; }
read_field() { read_pointer_field "$SNAP" "$1"; }
# kosmos#7005: the installer the promote checks and copies; with --version, the pair from the named commit.
SETUP_SRC="$SITE/setup-staging"
SETUP_HAND="cp setup-staging setup && cp setup-staging.sha256 setup.sha256"
SNAP_LABEL="$STAGING"
PTR_WORDS="the staging pointer"; PTR_SUBJ="staging"; PTR_SHA_WORDS="staging pointer"   # named mode names its commit instead
FORCE_WORDS="--force with --hand-check \"<what you checked>\""   # named mode also needs --sha, and says so wherever it offers --force
SETUP_MISMATCH_HINT="(A later staging cut replaced it, or the checkout is stale.)"
SETUP_HAND_HINT="setup-staging, copy setup-staging (+ .sha256) onto setup (+ .sha256) by hand"
if [ -n "$NAMED_VERSION" ]; then
  NAMED_DIR="$(mktemp -d "${TMPDIR:-/tmp}/promote-channel-named.XXXXXX")" || { NAMED_DIR=""; echo "promote-channel: could not make a temp folder for the named installer" >&2; exit 1; }
  # Every commit on HEAD whose pointer names V. Usually one, the staging cut's (pointer and installer together); a
  # later hand republish of V is another, and it may name no installer, or sit beside a later cut's setup-staging.
  # -G narrows the walk to commits whose diff mentions V (it also finds the commit that replaced V, and its dots match
  # any character): every candidate is read and kept only if its pointer names V exactly. It finds every commit that
  # changed V's pointer because the pointer is ONE line (tools/lib/write-latest-pointer.js), so any change to it
  # removes and adds the line holding the version; a hand-edited multi-line pointer would break that.
  git -C "$SITE" rev-parse --verify -q HEAD >/dev/null || { echo "promote-channel: $SITE is not a git checkout with a HEAD, so --version cannot read the commit that published $NAMED_VERSION - refusing; nothing was written." >&2; exit 1; }
  # Only a commit the site has published was ever served to staging: with an origin, a commit that is not on
  # origin/main is not a candidate at all (so a local, never-pushed one cannot cause a disagreement). A site with no
  # origin (a local test site) cannot say, and the promote says so.
  _has_origin=""; _unpub=""
  if git -C "$SITE" remote get-url origin >/dev/null 2>&1; then
    _has_origin=1
    pointer_freeze_fetch "$SITE" || { echo "promote-channel: could not fetch the site to check which commits naming $NAMED_VERSION were published - refusing; nothing was written." >&2; exit 1; }
    # The walk below reads HEAD's history: a checkout behind origin would miss a later commit naming V (a re-cut), and
    # so never see that V names more than one build. It must hold all of origin/main.
    git -C "$SITE" merge-base --is-ancestor origin/main HEAD \
      || { echo "promote-channel: this checkout is behind the site's origin/main, so commits naming $NAMED_VERSION there would not be seen - refusing; nothing was written. Bring the site checkout to origin's main first." >&2; exit 1; }
  fi
  NAMED_COMMIT=""; _paired=""; _builds=""; _seen=""; _newest=""
  for _c in $(git -C "$SITE" log --format=%H -G "\"version\": *\"$NAMED_VERSION\"" HEAD -- "dist/$STAGING_NAME" 2>/dev/null); do
    git -C "$SITE" show "${_c}:dist/$STAGING_NAME" > "$NAMED_DIR/candidate.json" 2>/dev/null || continue
    [ "$(read_pointer_field "$NAMED_DIR/candidate.json" version)" = "$NAMED_VERSION" ] || continue
    case "$_c" in "$NAMED_PICK"*) ;; *) continue ;; esac   # --commit: only that commit (empty: every commit)
    _s="$(read_pointer_field "$NAMED_DIR/candidate.json" sha256)"
    [ -n "$_s" ] || continue   # no bytes named: not a usable pointer for V, so not a candidate
    case "$_s" in "$NAMED_SHA"*) ;; *) continue ;; esac   # --sha: only the build it names (empty: every build)
    # Last, so an unpublished commit is reported only when it is what --sha/--commit would otherwise have chosen.
    if [ -n "$_has_origin" ] && ! git -C "$SITE" merge-base --is-ancestor "$_c" origin/main 2>/dev/null; then
      _unpub="${_unpub:+$_unpub }${_c:0:10}"; continue
    fi
    _seen="${_seen:+$_seen; }sha256 ${_s:0:12} in ${_c:0:10} ($(git -C "$SITE" log -1 --date=short --format=%cd "$_c"))"
    # The build a commit names: its bytes, artifact and manifest. Every commit naming V must name the same one.
    _b="$_s|$(read_pointer_field "$NAMED_DIR/candidate.json" "$ARTIFACT_FIELD")|$(read_pointer_field "$NAMED_DIR/candidate.json" manifest)"
    # A space-separated list: pointer fields are bare filenames and hex, never with spaces (a space would read as a
    # disagreement, which refuses).
    case " $_builds " in *" $_b "*) ;; *) _builds="${_builds:+$_builds }$_b" ;; esac
    [ -n "$NAMED_COMMIT" ] || NAMED_COMMIT="$_c"   # the newest commit kept (all kept commits name one build, or it refuses below)
    _ps="$(read_pointer_field "$NAMED_DIR/candidate.json" setup_sha256)"
    if [ -z "$_paired" ] && [ -n "$_ps" ] \
       && [ "$(git -C "$SITE" show "${_c}:setup-staging" 2>/dev/null | shasum -a 256 | awk '{print $1}')" = "$_ps" ]; then _paired="$_c"; fi
  done
  if [ -z "$NAMED_COMMIT" ]; then
    _why="(Pull the site, or check the version.)"
    { [ -n "$NAMED_SHA" ] || [ -n "$NAMED_PICK" ]; } && _why="(Check the version, and the --sha or --commit given.)"
    [ -z "$_unpub" ] || _why="Commits naming it that are not on the site's origin/main, so staging never served them: $_unpub."
    _pub=""; [ -z "$_has_origin" ] || _pub="published "
    echo "promote-channel: no ${_pub}commit on $SITE's HEAD has a $STAGING_NAME naming $NAMED_VERSION${NAMED_SHA:+ with a sha256 starting $NAMED_SHA}${NAMED_PICK:+ in a commit starting $NAMED_PICK} - refusing; nothing was written. $_why" >&2; exit 1
  fi
  case "$_builds" in *" "*)
    # What the operator can do depends on how they disagree: on the bytes (--sha picks one, or more of it does), or
    # only on the artifact or manifest name (--sha cannot separate them; --commit names the one to use).
    _nshas="$(set -f; IFS=' '; printf '%s\n' $_builds | cut -d'|' -f1 | sort -u | wc -l | tr -d ' ')"
    if [ "$_nshas" = 1 ]; then _way="They name the same bytes but a different artifact or manifest, which --sha cannot separate: name the commit whose pointer is right with --commit <its sha>."
    elif [ -n "$NAMED_SHA" ]; then _way="More than one build's sha256 starts with $NAMED_SHA: give more of the approved build's sha256."
    else _way="$NAMED_VERSION was cut more than once: name the build that was approved with --sha <its sha256, 8 or more characters>."; fi
    echo "promote-channel: commits naming $NAMED_VERSION disagree on its build ($_seen) - refusing; nothing was written. $_way" >&2; exit 1 ;;
  esac
  _newest="$NAMED_COMMIT"
  [ -z "$_unpub" ] || echo "promote-channel: NOTE ignoring commits naming $NAMED_VERSION that are not on the site's origin/main (never served to staging): $_unpub" >&2
  [ -z "$_paired" ] || NAMED_COMMIT="$_paired"
  # The cut's own commit can win over a later commit naming the same build (--sha and --commit have already narrowed
  # the set). Say so when the two pointers match apart from the installer; refuse when they differ in more, since a
  # republish may carry a correction and which pointer is right is the operator's to name (--commit).
  if [ -n "$_newest" ] && [ "$_newest" != "$NAMED_COMMIT" ]; then
    git -C "$SITE" show "${_newest}:dist/$STAGING_NAME" > "$NAMED_DIR/newest.json" 2>/dev/null
    git -C "$SITE" show "${NAMED_COMMIT}:dist/$STAGING_NAME" > "$NAMED_DIR/chosen.json" 2>/dev/null
    if node -e 'const r=f=>{const p=JSON.parse(require("fs").readFileSync(f,"utf8"));delete p.setup_sha256;return p};const A=r(process.argv[1]),B=r(process.argv[2]);if(A.pkg_sha256&&B.pkg_sha256&&A.pkg_sha256!==B.pkg_sha256)process.exit(1);delete A.pkg_sha256;delete B.pkg_sha256;process.exit(require("util").isDeepStrictEqual(A,B)?0:1)' "$NAMED_DIR/newest.json" "$NAMED_DIR/chosen.json" 2>/dev/null; then
      _ns="$(read_pointer_field "$NAMED_DIR/newest.json" setup_sha256)"; _cs="$(read_pointer_field "$NAMED_DIR/chosen.json" setup_sha256)"
      if [ "$_ns" = "$_cs" ] || [ -z "$_ns" ]; then
        echo "promote-channel: NOTE using ${NAMED_COMMIT:0:10} for $NAMED_VERSION; ${_newest:0:10}, a later commit naming it, points at the same build" >&2
      else
        echo "promote-channel: NOTE using ${NAMED_COMMIT:0:10} for $NAMED_VERSION; ${_newest:0:10}, a later commit naming it, points at the same build but names installer ${_ns:0:12}, not the ${_cs:0:12} this promote checks and copies to /setup (its setup-staging does not match it; --commit ${_newest:0:10} would refuse on that)" >&2
      fi
    else
      # Which of two different pointers for V is the right one is not this script's to guess: a later one may carry a
      # correction, the earlier one is the cut's own. The operator names it.
      echo "promote-channel: ${NAMED_COMMIT:0:10} ($NAMED_VERSION's cut) and ${_newest:0:10} (a later commit naming $NAMED_VERSION) have pointers that differ in more than the /setup installer they name, or name different installer pkgs - refusing; nothing was written. Name the one to promote with --commit <its sha>." >&2
      exit 1
    fi
    rm -f "$NAMED_DIR/newest.json" "$NAMED_DIR/chosen.json"
  fi
  if [ -n "$_has_origin" ]; then
    # One baseline for "what prod serves": the rollback guard, the signature checks and the tunnel gate's control all
    # read prod's pointer, so the checkout's must be origin's (a checkout behind origin, or holding a promote that was
    # never deployed, would give each of them a wrong one).
    _orig_prod="$(git -C "$SITE" show "origin/main:dist/$PROD_NAME" 2>/dev/null)" || _orig_prod=""
    [ "$_orig_prod" = "$(cat "$SITE/dist/$PROD_NAME" 2>/dev/null)" ] \
      || { echo "promote-channel: this checkout's dist/$PROD_NAME is not origin's (behind it, or holding a promote that was never deployed) - refusing; nothing was written. Bring the site checkout to origin's main first." >&2; exit 1; }
  else
    echo "promote-channel: NOTE the site has no origin remote, so whether ${NAMED_COMMIT:0:10} was ever published cannot be checked" >&2
  fi
  git -C "$SITE" show "${NAMED_COMMIT}:dist/$STAGING_NAME" > "$SNAP" || { echo "promote-channel: could not read $STAGING_NAME from $NAMED_COMMIT - refusing; nothing was written." >&2; exit 1; }
  rm -f "$NAMED_DIR/candidate.json"
  SNAP_LABEL="the $STAGING_NAME committed in ${NAMED_COMMIT:0:10}"
  PTR_WORDS="the pointer committed in ${NAMED_COMMIT:0:10}"; PTR_SUBJ="$PTR_WORDS"; PTR_SHA_WORDS="$PTR_WORDS"
  FORCE_WORDS="--force with --sha <8+ characters of $NAMED_VERSION's sha256> and --hand-check \"<what you checked>\""
  SETUP_MISMATCH_HINT="(The installer committed beside $SNAP_LABEL is not the one it names.)"
  SETUP_SRC="$NAMED_DIR/setup-staging"
  for _f in setup-staging setup-staging.sha256; do
    git -C "$SITE" cat-file -e "${NAMED_COMMIT}:$_f" 2>/dev/null || continue
    git -C "$SITE" show "${NAMED_COMMIT}:$_f" > "$NAMED_DIR/$_f" || { echo "promote-channel: could not read $_f from $NAMED_COMMIT - refusing; nothing was written." >&2; exit 1; }
  done
  SETUP_HAND="git show ${NAMED_COMMIT}:setup-staging > setup && git show ${NAMED_COMMIT}:setup-staging.sha256 > setup.sha256"
  # Only V's own cut commit changes setup-staging; beside any other commit naming V (a republish) setup-staging is
  # whatever an earlier commit left, maybe a LATER cut's, so it is not offered as V's installer.
  if git -C "$SITE" diff-tree --root --no-commit-id --name-only -r "$NAMED_COMMIT" -- setup-staging | grep -qx setup-staging; then
    SETUP_HAND_HINT="the installer committed beside $SNAP_LABEL, run $SETUP_HAND (in $SITE)"
  else
    SETUP_HAND_HINT="an installer, find it by hand: ${NAMED_COMMIT:0:10} did not commit one, so the setup-staging beside it may belong to another cut. Copy that cut's setup-staging (+ .sha256) onto setup (+ .sha256)"
  fi
  echo "promote-channel: --version $NAMED_VERSION: the staging pointer committed in $(git -C "$SITE" log -1 --format='%h (%s)' "$NAMED_COMMIT"), and the installer in that commit's tree, not what $STAGING_NAME names now"
fi
V="$(read_field version)"; SHA="$(read_field sha256)"; ARTIFACT="$(read_field "$ARTIFACT_FIELD")"

# Defense in depth on a prod path: artifact/manifest names come from the staging pointer and
# are used directly as filesystem paths below, so reject any value that is not a bare filename
# (a pointer should only ever name a file in dist/, never a path). Out of the accidental-
# corruption threat model -- anyone who can write the pointer can write latest.json -- but cheap.
reject_pathy() { case "$2" in *"/"*|*".."*) echo "promote-channel: $PTR_WORDS's $1 ('$2') is not a bare filename - refusing" >&2; exit 1 ;; esac; }
reject_pathy "$ARTIFACT_FIELD" "$ARTIFACT"
# kosmos#7281: the Linux family moves with the Mac pointer or the promote refuses, decided before any gate or write.
if [ "$FAMILY" = mac ]; then promote_linux_prepare "$SITE" "$V" "${NAMED_VERSION:+$NAMED_COMMIT}" || exit 1; fi
# kosmos#7942: both Linux check workflows green for this exact Linux build, or no promote (before any gate or write).
LINUX_CHECK_SAID=""
if [ "$FAMILY" = mac ] && [ "$PROMOTE_LINUX" = yes ]; then
  _lc_sha="$(printf '%s' "$PROMOTE_LINUX_ARTS" | awk '{print $2}')"
  if [ "$SKIP_LINUX_CHECK" = 1 ]; then
    LINUX_CHECK_SAID="LINUX CHECK RUNS SKIPPED (--skip-linux-check)"
    {
      echo "promote-channel: !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
      echo "promote-channel: !!! --skip-linux-check: Linux $V ($_lc_sha) goes to prod WITHOUT its check runs."
      echo "promote-channel: !!! Nobody has seen this Linux build install, start or update. Say so in the promote report."
      echo "promote-channel: !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    } >&2
  else
    LINUX_CHECK_CMD="${KOSMOS_PROMOTE_LINUX_CHECK_CMD:-bash $(cd "$(dirname "$0")/.." && pwd)/tools/linux-check-runs.sh}"
    # The override exists for the tests; anywhere else it replaces the lookup, so it is said as loudly as a skip.
    [ -z "${KOSMOS_PROMOTE_LINUX_CHECK_CMD:-}" ] || echo "promote-channel: !!! KOSMOS_PROMOTE_LINUX_CHECK_CMD is set: the Linux check runs are asked of '$KOSMOS_PROMOTE_LINUX_CHECK_CMD', not tools/linux-check-runs.sh." >&2
    echo "promote-channel: checking the Linux check runs for $V ($_lc_sha): $LINUX_CHECK_CMD"
    # kosmos#10371: the commit this build was cut from, from its manifest (promote_linux_prepare has just verified the
    # signature), and only when that manifest describes these bytes. A check run at a pinned cut's archive tag counts
    # only for that commit. Nothing read (an odd or dirty manifest) means no tag run counts; a run on main still does.
    _lc_commit="$(node -e 'try{const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));const a=m.app||{};if(m.version===process.argv[2]&&m.sha256===process.argv[3]&&a.dirty===false&&/^[0-9a-f]{40}$/.test(String(a.commit)))process.stdout.write(a.commit)}catch{}' "$SITE/dist/$(printf '%s' "$PROMOTE_LINUX_ARTS" | awk '{print $3}')" "$V" "$_lc_sha" 2>/dev/null || true)"
    [ -n "$_lc_commit" ] || echo "promote-channel: note: no commit could be read from the Linux manifest for $V ($_lc_sha): it names another build, a dirty tree or no commit. A check run at an archive tag will not count; one on main still does." >&2
    $LINUX_CHECK_CMD "$V" "$_lc_sha" ${_lc_commit:+"$_lc_commit"}; _lc_rc=$?
    case "$_lc_rc" in
      0) LINUX_CHECK_SAID="linux check runs green for $_lc_sha" ;;
      1) echo "promote-channel: REFUSED: the Linux check runs are not both green for $V ($_lc_sha). Nothing was written. (--skip-linux-check overrides, loudly.)" >&2
         # A named promote (a rollback, or a build staging has moved past) cannot be checked now: the workflows check
         # what staging serves, and records are kept 90 days. Say so, so the remedy above is not a dead end.
         [ -z "$NAMED_VERSION" ] || echo "promote-channel: $V is a named promote: if it is no longer what staging serves and has no record from when it was (records are kept 90 days), it cannot be checked now, and --skip-linux-check is the way through (say why in the promote report)." >&2
         exit 1 ;;
      *) echo "promote-channel: HOLD: could not read the Linux check runs for $V ($_lc_sha) (exit $_lc_rc). Nothing was written. (--skip-linux-check overrides, loudly.)" >&2; exit 2 ;;
    esac
  fi
elif [ "$SKIP_LINUX_CHECK" = 1 ]; then
  echo "promote-channel: note: --skip-linux-check has nothing to skip (this promote does not move latest-linux.json)" >&2
fi
# kosmos#6149 point 1 (after the bare-filename check, before any write): prod must never be pointed at a Mac build older than the setup floor; the installer prod serves beside it is checked below.
if [ "$FAMILY" = mac ]; then
  . "$(dirname "$0")/lib/setup-floor.sh" || { echo "promote-channel: cannot load tools/lib/setup-floor.sh" >&2; exit 1; }
  # The snapshot's own bytes (what is copied to prod), so a doubled key is refused here too: readers of a doubled key
  # disagree about which build it names.
  kosmos_setup_floor_pointer_ok "$PTR_WORDS being promoted" "$(cat "$SNAP")" || exit 1
fi
[ -n "$V" ] && [ -n "$SHA" ] && [ -n "$ARTIFACT" ] || { echo "promote-channel: $SNAP_LABEL is missing version/sha256/$ARTIFACT_FIELD - not a usable pointer" >&2; exit 1; }
# kosmos#7005: a named V older than what prod serves is a rollback, and needs saying so (--allow-older): with the gates
# holding on a board that has moved on, --force is this mode's usual path, and a mistyped version must not ride it.
if [ -n "$NAMED_VERSION" ]; then
  # What prod serves is origin's latest.json (fetched above when the site has an origin); a checkout behind origin,
  # or holding a promote not yet deployed, would give a wrong baseline. Without an origin, the checkout's is all there is.
  if [ -n "$_has_origin" ] && git -C "$SITE" rev-parse -q --verify "origin/main:dist/$PROD_NAME" >/dev/null 2>&1; then
    git -C "$SITE" show "origin/main:dist/$PROD_NAME" > "$NAMED_DIR/prod.json" 2>/dev/null
    _prodv="$(read_pointer_field "$NAMED_DIR/prod.json" version)"; _prods="$(read_pointer_field "$NAMED_DIR/prod.json" sha256)"; _prodsrc="the site's origin/main"
  else
    _prodv="$(read_pointer_field "$SITE/dist/$PROD_NAME" version)"; _prods="$(read_pointer_field "$SITE/dist/$PROD_NAME" sha256)"
    if [ -n "$_has_origin" ]; then _prodsrc="this checkout (origin's main has none)"; else _prodsrc="this checkout (no origin to read)"; fi
  fi
  echo "promote-channel: --version $V; $PROD_NAME on $_prodsrc names ${_prodv:-nothing}"
  # 0 V is not older, 1 V is older, anything else (2: a version that is not numbers; node failing) cannot tell.
  _cmp=0
  # A prod pointer that is there but names no version cannot be compared: only no pointer at all is a first promote.
  if [ -z "$_prodv" ]; then
    if [ -f "$SITE/dist/$PROD_NAME" ] || { [ -n "$_has_origin" ] && git -C "$SITE" rev-parse -q --verify "origin/main:dist/$PROD_NAME" >/dev/null 2>&1; }; then _cmp=2; _prodv="(no version)"; fi
  else node -e 'const a=process.argv[1].split(".").map(Number),b=process.argv[2].split(".").map(Number);if(a.concat(b).some(Number.isNaN))process.exit(2);for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)process.exit(d>0?0:1)}process.exit(0)' "$V" "$_prodv" 2>/dev/null || _cmp=$?
  fi
  case "$_cmp" in
    0) # The same version with other bytes is a replacement, not a rollback: allowed, and said.
       [ "$_prodv" = "$V" ] && [ -n "$_prods" ] && [ "$_prods" != "$SHA" ] \
         && echo "promote-channel: NOTE prod already serves $V as other bytes (sha256 ${_prods:0:12}); this promote replaces them with ${SHA:0:12}" >&2 ;;
    1) [ "$ALLOW_OLDER" = 1 ] || { echo "promote-channel: $V is older than $_prodv ($PROD_NAME on $_prodsrc) - refusing; nothing was written. A rollback needs --allow-older as well." >&2; exit 1; }
       echo "promote-channel: --allow-older: rolling prod back from $_prodv to $V" >&2 ;;
    *) [ "$ALLOW_OLDER" = 1 ] || { echo "promote-channel: $V cannot be compared with '$_prodv' ($PROD_NAME on $_prodsrc), so it may be a rollback - refusing; nothing was written. Pass --allow-older to replace it anyway." >&2; exit 1; }
       echo "promote-channel: --allow-older: replacing '$_prodv' with $V without knowing which is newer" >&2 ;;
  esac
fi

# THE SAME-BYTES INVARIANT, checked before the gate and before any promote: the artifact
# the staging pointer names must EXIST and its served sha must verify in place AND equal the
# pointer's sha. This is the refusal that makes promote safe - it can only ever point prod at
# bytes that are present and match what staging advertised. Not overridable by --force.
[ -f "$SITE/dist/$ARTIFACT" ] || { echo "promote-channel: $PTR_SUBJ names $ARTIFACT, which is not in $SITE/dist - refusing to promote a missing artifact" >&2; exit 1; }
[ -f "$SITE/dist/$ARTIFACT.sha256" ] || { echo "promote-channel: $ARTIFACT.sha256 sidecar is missing - cannot verify the bytes" >&2; exit 1; }
( cd "$SITE/dist" && shasum -a 256 --status -c "$ARTIFACT.sha256" ) \
  || { echo "promote-channel: $ARTIFACT does not verify against its sidecar - refusing to promote unverified bytes" >&2; exit 1; }
DISK_SHA="$(awk '{print $1}' "$SITE/dist/$ARTIFACT.sha256")"
[ "$DISK_SHA" = "$SHA" ] || { echo "promote-channel: $PTR_SHA_WORDS sha ($SHA) != the served artifact sha ($DISK_SHA) - refusing (the pointer does not describe the bytes on disk)" >&2; exit 1; }

# #5032: the installer moves with the pointer. A staging cut publishes /setup-staging and leaves /setup
# (what prod installs and prod updates run) at the prior prod installer, and its pointer NAMES that
# installer (setup_sha256). The promote copies the pair onto /setup below. Checked HERE, before any
# write and BEFORE the board gates (they take minutes; this is the predictable refusal on a stale checkout), so a
# refusal leaves prod untouched and costs seconds:
#   - the staging pointer names no installer: a cut before #5032, or a pointer republished by hand
#     (publish-staging-pointer.sh cannot know which installer a build was cut with). /setup is left
#     as it is, and the promote says so.
#   - it names one: setup-staging must be COMMITTED and UNMODIFIED (a working-tree copy that was never
#     committed was never served), it must hash to the pointer's setup_sha256, and its sidecar must name
#     the same bytes. Anything else refuses: the promote would otherwise pair the build with an
#     installer it was not cut with.
SETUP_STAGING=""
PTR_SETUP="$(read_field setup_sha256)"
if [ "$FAMILY" = mac ] && [ -n "$PTR_SETUP" ]; then
  [ -z "$NAMED_VERSION" ] || { [ -f "$SETUP_SRC" ] && [ -f "$SETUP_SRC.sha256" ]; } \
    || { echo "promote-channel: the pointer for $NAMED_VERSION names installer $PTR_SETUP but its commit has no setup-staging pair - refusing; nothing was written." >&2; exit 1; }
  [ -n "$NAMED_VERSION" ] || for _f in setup-staging setup-staging.sha256; do
    git -C "$SITE" ls-files --error-unmatch "$_f" >/dev/null 2>&1 \
      || { echo "promote-channel: the staging pointer names installer $PTR_SETUP but $SITE/$_f is not committed - refusing; nothing was written. (Refresh the site checkout, or remove a leftover from an aborted cut.)" >&2; exit 1; }
    git -C "$SITE" diff --quiet HEAD -- "$_f" \
      || { echo "promote-channel: $SITE/$_f differs from its committed copy, so the working tree is not what staging served - refusing; nothing was written." >&2; exit 1; }
  done
  _sg="$(shasum -a 256 < "$SETUP_SRC" | awk '{print $1}')"
  _sw="$(awk 'NR==1{print $1}' "$SETUP_SRC.sha256")"
  [ "$_sg" = "$PTR_SETUP" ] \
    || { echo "promote-channel: setup-staging hashes to $_sg but $PTR_WORDS names installer $PTR_SETUP - refusing; nothing was written. $SETUP_MISMATCH_HINT" >&2; exit 1; }
  [ "$_sw" = "$_sg" ] \
    || { echo "promote-channel: setup-staging.sha256 names '${_sw:-nothing}', not the setup-staging bytes $_sg - refusing; nothing was written." >&2; exit 1; }
  SETUP_STAGING="$_sg"
  # kosmos#6149: setup-staging is about to become /setup: it must know the read-only app (before any write).
  kosmos_setup_floor_installer_ok "setup-staging (about to become /setup)" "$SETUP_SRC" || exit 1
# (No /setup in the site at all: nothing here to check; deploy-site's export check covers whatever is published.)
elif [ "$FAMILY" = mac ] && [ -f "$SITE/setup" ]; then
  # kosmos#6149: no installer named, so prod keeps its /setup beside the promoted pointer: the COMMITTED one (what a
  # deploy serves) must know the read-only app too. Checked before the gates (minutes), and nothing re-checks its bytes
  # before the write (setup-staging's are held by its sha re-check there); deploy-site's export check is the authority.
  git -C "$SITE" ls-files --error-unmatch setup >/dev/null 2>&1 && git -C "$SITE" diff --quiet HEAD -- setup \
    || { echo "promote-channel: $SITE/setup is not committed or differs from its committed copy, so it is not what prod serves - refusing; nothing was written." >&2; exit 1; }
  kosmos_setup_floor_installer_ok "the /setup prod keeps serving" "$SITE/setup" || exit 1
fi


# kosmos#8960: is version $1 older than $2? rc 0 older, 1 not older, 2 cannot compare. Dotted numbers are compared field
# by field, ignoring anything after a "-" or "+"; equal numbers written differently (0.8.20-rc1 against 0.8.20), or
# a version that is not dotted numbers, are rc 2.
version_older() {
  local a="${1%%[-+]*}" b="${2%%[-+]*}" x y
  case "$a.$b" in *[!0-9.]*|.*|*..*) return 2 ;; esac
  while [ -n "$a" ] || [ -n "$b" ]; do
    x="${a%%.*}"; y="${b%%.*}"; x="${x:-0}"; y="${y:-0}"
    [ "$((10#$x))" -lt "$((10#$y))" ] && return 0
    [ "$((10#$x))" -gt "$((10#$y))" ] && return 1
    case "$a" in *.*) a="${a#*.}" ;; *) a="" ;; esac
    case "$b" in *.*) b="${b#*.}" ;; *) b="" ;; esac
  done
  [ "$1" = "$2" ] && return 1
  return 2
}

# kosmos#8960: THE BOARD WAIT (see the header). Returns 0 to go on to the gates; 1 only when the settings are unusable.
wait_for_board_on_v() {
  local _default_wait=1800; [ "$FORCE" != 1 ] || _default_wait=600
  local want="$1" limit="${KOSMOS_PROMOTE_BOARD_WAIT:-$_default_wait}" step="${KOSMOS_PROMOTE_BOARD_WAIT_STEP:-30}" cmd port_words
  case "$limit" in ''|*[!0-9]*) echo "promote-channel: KOSMOS_PROMOTE_BOARD_WAIT must be a number of seconds, not '$limit' - refusing" >&2; return 1 ;; esac
  port_words=":${PORT:-${KOSMOS_PORT:-16180}}"
  if [ "$limit" = 0 ]; then echo "promote-channel: board wait off (KOSMOS_PROMOTE_BOARD_WAIT=0): the gates run now, whatever the board on $port_words runs."; return 0; fi
  local silent_limit="${KOSMOS_PROMOTE_BOARD_SILENT_WAIT:-600}"
  case "$silent_limit" in ''|*[!0-9]*) echo "promote-channel: KOSMOS_PROMOTE_BOARD_SILENT_WAIT must be a number of seconds, not '$silent_limit' - refusing" >&2; return 1 ;; esac
  case "$step" in ''|*[!0-9]*|0) echo "promote-channel: KOSMOS_PROMOTE_BOARD_WAIT_STEP must be a number of seconds above 0, not '$step' - refusing" >&2; return 1 ;; esac
  if [ -n "${KOSMOS_PROMOTE_BOARD_VERSION_CMD:-}" ]; then cmd="$KOSMOS_PROMOTE_BOARD_VERSION_CMD"
  elif [ -n "${KOSMOS_PROMOTE_GATE_CMD:-}" ]; then
    echo "promote-channel: no board wait: KOSMOS_PROMOTE_GATE_CMD is set, so which board the gate checks is not known here."; return 0
  else cmd="bash $(cd "$(dirname "$0")/.." && pwd)/tools/staging-experience-check.sh --print-version"; fi
  local start=$SECONDS waited=0 bv rc why last_why="" last_said=-1 silent_since=""
  while :; do
    rc=0; bv="$($cmd ${PORT:+"$PORT"} 2>/dev/null)" || rc=$?
    bv="$(printf '%s' "$bv" | head -1 | tr -d '[:space:]')"
    [ "$rc" = 1 ] || [ "$rc" = 2 ] || silent_since=""
    if [ "$rc" = 0 ] && [ -n "$bv" ]; then
      if [ "$bv" = "$want" ]; then echo "promote-channel: the board on $port_words runs $want: the gates check $want itself."; return 0; fi
      local o=0; version_older "$bv" "$want" || o=$?
      case "$o" in
        0) why="it runs $bv, older than $want (still to update)" ;;
        1) echo "promote-channel: no board wait: the board on $port_words runs $bv, later than $want, and will not run $want again; the gates say what that means."; return 0 ;;
        *) echo "promote-channel: no board wait: the board on $port_words reports '$bv', which cannot be compared with $want; the gates say what that means."; return 0 ;;
      esac
    elif [ "$rc" = 1 ] || { [ -n "$silent_since" ] && [ "$rc" = 2 ]; }; then
      # A cannot-tell answer right after a silence is a board still starting, and counts as part of the silence.
      why="nothing answers on $port_words, or only with a server error (a board installing an update or starting, or down)"
      [ "$rc" = 1 ] || why="the board on $port_words is still starting: it answered, but not with a version (reader exit 2)"
      [ -n "$silent_since" ] || silent_since=$SECONDS
      if [ $((SECONDS - silent_since)) -ge "$silent_limit" ]; then
        BOARD_WAIT_RAN_OUT=1
        echo "promote-channel: stopped waiting after $((SECONDS - silent_since))s with no version from the board (KOSMOS_PROMOTE_BOARD_SILENT_WAIT=$silent_limit), longer than an install takes: $why. A wrong port, or a board that is not running, looks like this. Running the gates anyway." >&2
        return 0
      fi
    else echo "promote-channel: no board wait: cannot read which version the board on $port_words runs (version reader exit $rc); the gates say why."; return 0
    fi
    waited=$((SECONDS - start))   # real time: a look itself can take 15 s or more
    if [ "$waited" -ge "$limit" ]; then
      BOARD_WAIT_RAN_OUT=1
      echo "promote-channel: stopped waiting after ${waited}s: $why. Running the gates anyway; they hold or refuse as they would have." >&2
      return 0
    fi
    # Say it on the first look, when the reason changes, and about every five minutes; not on every look.
    if [ "$last_said" -lt 0 ] || [ "$why" != "$last_why" ] || [ $((waited - last_said)) -ge 300 ]; then
      echo "promote-channel: waiting for the board on $port_words to run $want before the gates: $why (${waited}s of ${limit}s; KOSMOS_PROMOTE_BOARD_WAIT=0 skips this)"
      last_said="$waited"; last_why="$why"
    fi
    # Never sleep past either limit, so the last look lands on it.
    local nap="$step" left=$((limit - waited))
    [ "$left" -ge "$nap" ] || nap="$left"
    if [ -n "$silent_since" ]; then
      left=$((silent_limit - (SECONDS - silent_since)))
      [ "$left" -lt 1 ] && left=1
      [ "$left" -ge "$nap" ] || nap="$left"
    fi
    sleep "$nap"
  done
}

if [ "$FAMILY" = mac ]; then
  # The pointer promote is about to copy to latest.json also advertises the manifest; do not
  # promote a prod pointer to a manifest that has gone missing since publish.
  MANIFEST="$(read_field manifest)"
  reject_pathy manifest "$MANIFEST"
  [ -n "$MANIFEST" ] && [ -f "$SITE/dist/$MANIFEST" ] || { echo "promote-channel: $PTR_WORDS advertises manifest '${MANIFEST:-<none>}', which is not in $SITE/dist - refusing to promote a pointer to a missing manifest" >&2; exit 1; }
  # kosmos#7005: the commit pins the artifact's sha, not the manifest's; a named promote runs long after the cut, so
  # it records which manifest bytes it checked.
  [ -z "$NAMED_VERSION" ] || echo "promote-channel: --version $V: manifest $MANIFEST from dist/ (sha256 $(shasum -a 256 < "$SITE/dist/$MANIFEST" | awk '{print $1}'))"
  # #6468 ask 2: a prod install running a release that ships engine/manifest-verify.js refuses any update whose
  # manifest is not signed by a pinned key, so promoting such a version past those installs would strand them.
  # A .sig that is there must verify; a missing one refuses once the release prod serves NOW checks signatures
  # (a version cut before signing can still be promoted over a prod that does not check them).
  _sign_js="$(cd "$(dirname "$0")" && pwd)/lib/manifest-sign.js"
  if [ -f "$SITE/dist/$MANIFEST.sig" ]; then
    node "$_sign_js" verify "$SITE/dist/$MANIFEST" "$SITE/dist/$MANIFEST.sig" >/dev/null \
      || { echo "promote-channel: $MANIFEST.sig does not verify under a pinned key - refusing; every checking install would refuse this update (#6468)" >&2; exit 1; }
    # Round 7: and under the keys prod's CURRENT release pins, which is what its installs check with.
    _cur="$(sed -n 's/.*"manifest"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$SITE/dist/$PROD_NAME" 2>/dev/null | head -1)" || _cur=""
    if [ -n "$_cur" ]; then
      reject_pathy manifest "$_cur"
      _vu=0; [ -f "$SITE/dist/$_cur" ] && { node "$_sign_js" verify-under "$SITE/dist/$MANIFEST" "$SITE/dist/$MANIFEST.sig" "$SITE/dist/$_cur" >/dev/null || _vu=$?; } || _vu=2
      case "$_vu" in
        0) : ;;
        1) echo "promote-channel: $MANIFEST.sig is not signed by a key prod's current release ($_cur) accepts - refusing; its installs would refuse this update (#6468)" >&2; exit 1 ;;
        *) echo "promote-channel: prod's current manifest ($_cur) cannot be read to tell which keys its installs accept - refusing (#6468)" >&2; exit 1 ;;
      esac
    fi
  else
    _prod_manifest="$(sed -n 's/.*"manifest"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$SITE/dist/$PROD_NAME" 2>/dev/null | head -1)" || _prod_manifest=""
    [ -z "$_prod_manifest" ] || reject_pathy manifest "$_prod_manifest"
    if [ -n "$_prod_manifest" ]; then
      # A prod pointer that names a manifest promote cannot read is "cannot tell", which refuses: reading it as "prod
      # does not check signatures" would strand every install that does.
      _ns=0; [ -f "$SITE/dist/$_prod_manifest" ] && { node "$_sign_js" needs-sig "$SITE/dist/$_prod_manifest" || _ns=$?; } || _ns=2
      case "$_ns" in
        1) : ;;
        0) echo "promote-channel: $MANIFEST has no .sig, and the release prod serves now ($_prod_manifest) checks signatures - refusing; its installs would refuse this update (#6468)" >&2; exit 1 ;;
        *) echo "promote-channel: $MANIFEST has no .sig, and prod's current manifest ($_prod_manifest) cannot be read to tell whether its installs check signatures - refusing (#6468)" >&2; exit 1 ;;
      esac
    fi
  fi
  # #6609 phase 2c: with a recovery key pinned, installs take the served release key list before they check an update, so
  # the build being promoted must be signed by a key that list names (a list published after the staging cut can drop
  # it), signed or not. Read from the site's origin/main after a fetch, as release.sh step 1c reads it: this checkout
  # may be behind what is served. Off (no recovery key): nothing is fetched or checked.
  # needs-list: 0 on, 3 off; anything else (the tool or its verifier failing to load) refuses rather than reading as off.
  _nl=0; node "$_sign_js" needs-list || _nl=$?
  case "$_nl" in 0|3) : ;; *) echo "promote-channel: could not tell whether this checkout checks the release key list (manifest-sign.js needs-list exited $_nl) - refusing (#6609)" >&2; exit 1 ;; esac
  if [ "$_nl" = 0 ]; then
    git -C "$SITE" fetch -q origin main 2>/dev/null || { echo "promote-channel: could not fetch the site to read the served release key list - refusing (#6609)" >&2; exit 1; }
    _kl_dir="$(mktemp -d)" || { _kl_dir=""; echo "promote-channel: could not make a temp folder for the release key list - refusing (#6609)" >&2; exit 1; }
    git -C "$SITE" show "origin/main:dist/release-keys.json" > "$_kl_dir/release-keys.json" 2>/dev/null || rm -f "$_kl_dir/release-keys.json"
    git -C "$SITE" show "origin/main:dist/release-keys.json.sig" > "$_kl_dir/release-keys.json.sig" 2>/dev/null || rm -f "$_kl_dir/release-keys.json.sig"
    _kl=0; node "$_sign_js" verify-under-list "$SITE/dist/$MANIFEST" "$SITE/dist/$MANIFEST.sig" "$_kl_dir/release-keys.json" "$_kl_dir/release-keys.json.sig" >/dev/null || _kl=$?
    rm -rf "$_kl_dir"; _kl_dir=""
    [ "$_kl" = 0 ] || { echo "promote-channel: $MANIFEST is not signed by a key the served release key list names - refusing; installs with the recovery key check on would refuse this update (#6609)" >&2; exit 1; }
  fi

  BOARD_WAIT_RAN_OUT=0; wait_for_board_on_v "$V" || exit 1   # kosmos#8960: see THE BOARD WAIT in the header

  # THE EXPERIENCE GATE (#2063). 0 = a fresh session can use the board -> promote; 1 = the
  # board is provably broken for a fresh session (#2023) -> refuse, never forceable; 2 =
  # cannot-tell here (no enforcing fresh board) -> HOLD, forceable only after a HAND check.
  GATE_CMD="${KOSMOS_PROMOTE_GATE_CMD:-bash $(cd "$(dirname "$0")/.." && pwd)/tools/staging-experience-check.sh}"
  # Forward [port] to the gate as its arg1 (the gate reads arg1 -> KOSMOS_PORT -> 16180). Giving
  # the fresh staging board's real port here is what keeps a wrong-port HOLD from pushing an
  # operator toward --force. When no port is given the gate falls back to KOSMOS_PORT/16180.
  echo "promote-channel: running the experience gate: $GATE_CMD${PORT:+ (port $PORT)}"
  # #5084: the gate refuses to speak for $V from a board on another version (cannot-tell, exit 2).
  BOARD_OTHER=""
  if [ -n "$NAMED_VERSION" ]; then
    # kosmos#7005: keep what the gate said, to learn whether it READ the board on another version (its #5084 line
    # "the board on :<port> runs <W>, not <V>"), as against a version it could not read at all.
    KOSMOS_GATE_EXPECT_VERSION="$V" $GATE_CMD ${PORT:+"$PORT"} | tee "$NAMED_DIR/experience-gate.log"; GATE_RC=${PIPESTATUS[0]}   # stdout only: stderr stays where default mode leaves it
    BOARD_OTHER="$(sed -n 's/.*cannot-tell: the board on :[0-9]* runs \([^ ,]*\), not .*/\1/p' "$NAMED_DIR/experience-gate.log" | head -1)"
    [ "$BOARD_OTHER" != "$V" ] || BOARD_OTHER=""
  else
    KOSMOS_GATE_EXPECT_VERSION="$V" $GATE_CMD ${PORT:+"$PORT"}; GATE_RC=$?
  fi
  case "$GATE_RC" in
    0) echo "promote-channel: gate PASSED - a fresh session can use $V (the gate checked a board running $V)." ;;
    1) echo "promote-channel: gate FAILED (exit 1) - the board is broken for a fresh session (the #2023 class). REFUSING to promote; --force does not override a provably-broken board." >&2; exit 1 ;;
    2)
      if [ "$FORCE" = 1 ]; then
        echo "promote-channel: gate could not run here (exit 2, cannot-tell) and --force was given - promoting on the strength of a HAND verification. NOTE: the experience was NOT automatically verified." >&2
        echo "promote-channel: the hand check named for this --force: $HAND_CHECK" >&2
        # #5084 (Baron's review): on a fleet board the gate HOLDS for every promote, so the #2023 check runs only if
        # someone runs it after the deploy. Say exactly how.
        # (${X:+a}${X:-b} is not an if/else: with X set, :- adds X itself. The port words are chosen first.)
        _gate_board="(KOSMOS_PORT, else :16180)"; [ -z "$PORT" ] || _gate_board="(:$PORT)"
        if [ -n "$NAMED_VERSION" ]; then
          # kosmos#7005: the board here has moved on to a later staging build and will never report $V again.
          _gate_state="which could not be tied to $V"; [ -z "$BOARD_OTHER" ] || _gate_state="which runs $BOARD_OTHER"
          echo "promote-channel: AFTER the deploy, run the check it could not on a board that runs $V: not the board the gate checked $_gate_board, $_gate_state, but a Mac on the prod channel once it has updated to $V, or a fresh install from /setup. KOSMOS_GATE_EXPECT_VERSION=$V bash $(cd "$(dirname "$0")/.." && pwd)/tools/staging-experience-check.sh <that board's port>" >&2
        else
          echo "promote-channel: AFTER the deploy, once the board the gate checked $_gate_board reports $V, run the check it could not: KOSMOS_GATE_EXPECT_VERSION=$V bash $(cd "$(dirname "$0")/.." && pwd)/tools/staging-experience-check.sh${PORT:+ $PORT}" >&2
        fi
      else
        if [ -n "$NAMED_VERSION" ]; then
          echo "promote-channel: gate could not tell (exit 2) - its cannot-tell line above says why: no fresh enforcing board here, or a board that is not running $V (#5084; with --version, usually a board that has moved on to a later staging build). HOLDING. Run this against a board on $V, or verify $V by hand and pass --force with --sha <8+ characters of its sha256> and --hand-check \"<what you checked>\"." >&2
        else
          echo "promote-channel: gate could not tell (exit 2) - its cannot-tell line above says why: no fresh enforcing board here, or a board that is not running $V (#5084). HOLDING. Run this on/against a fresh staging board on $V, or pass --force with --hand-check \"<what you checked>\" after verifying $V by hand." >&2
        fi
        [ "$BOARD_WAIT_RAN_OUT" = 0 ] || echo "promote-channel: the board wait already ran out on this run; on a rerun (with --force, say) KOSMOS_PROMOTE_BOARD_WAIT=0 skips it." >&2
        exit 2
      fi ;;
    *) echo "promote-channel: gate returned an unexpected code ($GATE_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac

  # THE AGENT-SPAWN GATE (#2036/#2129). The experience gate above proves a fresh BROWSER can
  # reach the board (#2023); it does NOT exercise agent spawn. #2129 was exactly that gap -
  # spawned agents wedged at the Claude Code trust prompt while the board served fine, so the
  # experience gate alone would PASS a #2129 build. This second gate creates a Claude and an
  # OpenAI agent, confirms each comes ONLINE and answers a first message, and removes them (kosmos#6906: so it runs on
  # a populated board). Same exit contract: 0 online -> promote; 1 a
  # trust wedge / auth / never-online (#2129 class) -> refuse, never forceable (one exception, kosmos#7005: with
  # --version, on a board the experience gate READ as another version, it is cannot-tell, below); 2 cannot-tell
  # (no enforcing board, a provider not signed in, or no answer in time) -> HOLD, forceable
  # only after a HAND check. Override the command via KOSMOS_PROMOTE_AGENT_GATE_CMD.
  # kosmos#6906: the gate creates real agents, and a launchd job file made during someone's full validation reds that
  # run's #3011 guard (it did, 2026-10-22, on Mortals). So by default it takes a real turn in the machine's suite queue
  # (tools/queued-heavy.sh, or KOSMOS_PROMOTE_AGENT_QUEUE: waits for no suite to be running and holds the machine claim
  # while it runs). An explicit KOSMOS_PROMOTE_AGENT_GATE_CMD runs as given, with no queue.
  # 🛑 The queue's OWN exit codes overlap the gate's (it exits 2, 3, 4, 7, 75 for its own reasons, before the gate runs; 7 is a nearly full disk, #10262), so
  # the verdict is the gate's only when the queue's "QUEUED-HEAVY ... END rc=<n>" line says the gate ran and what it
  # answered. No such line: the gate never got a turn, which is cannot-tell (2), never PARTIAL and never a refusal.
  _pc_repo="$(cd "$(dirname "$0")/.." && pwd)"
  _pc_claude_untested=""
  if [ -n "${KOSMOS_PROMOTE_AGENT_GATE_CMD:-}" ]; then
    AGENT_GATE_CMD="$KOSMOS_PROMOTE_AGENT_GATE_CMD"
    echo "promote-channel: running the agent-spawn gate: $AGENT_GATE_CMD${PORT:+ (port $PORT)}"
    $AGENT_GATE_CMD ${PORT:+"$PORT"}; AGENT_RC=$?
  else
    _pc_queue="${KOSMOS_PROMOTE_AGENT_QUEUE:-$_pc_repo/tools/queued-heavy.sh}"
    AGENT_GATE_CMD="bash $_pc_repo/tools/staging-agent-online-check.sh"
    echo "promote-channel: running the agent-spawn gate in the machine's queue: $_pc_queue agent-spawn-gate $AGENT_GATE_CMD${PORT:+ (port $PORT)}"
    _pc_qlog="$(mktemp "${TMPDIR:-/tmp}/promote-agentgate.XXXXXX")" || _pc_qlog=/dev/null   # no log: no END line: cannot-tell
    bash "$_pc_queue" agent-spawn-gate $AGENT_GATE_CMD ${PORT:+"$PORT"} 2>&1 | tee "$_pc_qlog"; _pc_qrc=${PIPESTATUS[0]}
    AGENT_RC="$(sed -n 's/^QUEUED-HEAVY [0-9:]* END rc=\([0-9][0-9]*\):.*/\1/p' "$_pc_qlog" | tail -1)"
    _pc_inherited=""; grep -q "agent-spawn-gate runs now, inside the turn" "$_pc_qlog" 2>/dev/null && _pc_inherited=1
    # kosmos#11050: the gate's own verdict line when Claude stopped at Claude Code's external imports question.
    grep -q "PASS (Claude first message NOT tested)" "$_pc_qlog" 2>/dev/null && _pc_claude_untested=1
    [ "$_pc_qlog" = /dev/null ] || rm -f "$_pc_qlog"; _pc_qlog=""   # #6922: the EXIT trap must not remove a reused name
    if [ -z "$AGENT_RC" ] && [ -n "$_pc_inherited" ]; then
      # Started inside a turn that already holds the machine (an inherited claim): the queue exec'd the gate itself and
      # prints no END line, so its exit code IS the gate's.
      AGENT_RC="$_pc_qrc"
      case "$AGENT_RC" in 0|1|2|3) ;; *) echo "promote-channel: the agent-spawn gate did not finish with a verdict (rc=$AGENT_RC) - treating it as cannot-tell." >&2; AGENT_RC=2 ;; esac
    elif [ -z "$AGENT_RC" ]; then
      echo "promote-channel: the agent-spawn gate never got a turn in the machine's queue (the queue exited $_pc_qrc) - treating it as cannot-tell." >&2
      AGENT_RC=2
    else
      case "$AGENT_RC" in
        0|1|2|3) ;;
        *) # 75 (the queue stopped it), 126/127 (it could not start), 128+n (killed): not a verdict the gate gave
           echo "promote-channel: the agent-spawn gate did not finish with a verdict (END rc=$AGENT_RC) - treating it as cannot-tell." >&2
           AGENT_RC=2 ;;
      esac
    fi
  fi
  # kosmos#7005: in named mode the board is usually on a later staging build. Only when the experience gate READ the
  # board's version and it is another one is this gate's FAIL or PARTIAL a verdict about that other build, and so
  # cannot-tell for $V (a HOLD, which a hand check of $V can --force). A version it could not read (a dev box, a wrong
  # port) may be $V itself, so there, as in default mode, a FAIL still refuses.
  if [ -n "$BOARD_OTHER" ] && { [ "$AGENT_RC" = 1 ] || [ "$AGENT_RC" = 3 ]; }; then
    echo "promote-channel: the agent-spawn gate answered $AGENT_RC on a board running $BOARD_OTHER, not $V, so it says nothing about $V's build - treating it as cannot-tell, which the --force given passes on the strength of your hand check of agent spawn on $V. A cause on this machine rather than in the build (a sign-in, a trust prompt) would hit $V too." >&2
    AGENT_RC=2
  fi
  case "$AGENT_RC" in
    0) if [ -n "$_pc_claude_untested" ]; then
         echo "promote-channel: agent-spawn gate PASSED with Claude's first message NOT tested - the OpenAI agent answered a first message; the Claude agent stopped at Claude Code's external imports question, which Kosmos leaves to the person (kosmos#11050)."
       elif [ -n "${KOSMOS_PROMOTE_AGENT_GATE_CMD:-}" ]; then
         echo "promote-channel: agent-spawn gate PASSED (exit 0) - its verdict above says which agents answered a first message (kosmos#11050: Claude's may not have been tested)."
       else
         echo "promote-channel: agent-spawn gate PASSED - a fresh Claude and OpenAI agent came online and answered a first message (the #2129 class is not present)."
       fi
       # #5084: it ran on the same board. When the experience gate could not tie that board to $V (cannot-tell,
       # then --force), this pass is not a check of $V either; say so beside it rather than let it read as one.
       [ "$GATE_RC" = 2 ] && echo "promote-channel: NOTE: that board was not shown to run $V (the experience gate above could not tell), so this agent-spawn pass is not a check of $V." >&2
       ;;
    1) echo "promote-channel: agent-spawn gate FAILED (exit 1) - the CLAUDE agent did not come online (trust wedge/auth/timeout, the #2129 class). REFUSING to promote; --force does not override a provably-broken build." >&2; exit 1 ;;
    2)
      if [ "$FORCE" = 1 ]; then
        echo "promote-channel: agent-spawn gate could not run here (exit 2, cannot-tell) and --force was given - promoting on the strength of a HAND verification. NOTE: agent spawn was NOT automatically verified." >&2
        echo "promote-channel: the hand check named for this --force: $HAND_CHECK" >&2
      else
        echo "promote-channel: agent-spawn gate could not run here (exit 2, cannot-tell) - no enforcing board, a provider not signed in, a first-run question on a Claude account the gate fell back to, or an agent that did not answer in time (the gate says which above). HOLDING. Fix what it names and run again, or pass $FORCE_WORDS after verifying by hand." >&2
        exit 2
      fi ;;
    3)
      # PARTIAL: the Claude arm is online (the #2129 fix works) but the OpenAI/Codex arm failed.
      # This may be a SEPARATE codex-spawn issue #2129 does not fix, so it must NOT auto-hold the
      # whole promote (Splinter, 2026-09-04). It is forceable: the operator routes the decision
      # (typically promote the Claude fix + OpenAI gating and chase the codex issue separately).
      if [ "$FORCE" = 1 ]; then
        [ "$GATE_RC" = 2 ] && echo "promote-channel: NOTE: that board was not shown to run $V (the experience gate above could not tell), so this agent-spawn result is not a check of $V." >&2
        echo "promote-channel: agent-spawn gate PARTIAL (exit 3, Claude online / OpenAI-Codex arm failed) and --force was given - promoting the Claude fix + OpenAI gating; the OpenAI/Codex spawn issue is a separate card. NOTE: the OpenAI arm was NOT verified online." >&2
        echo "promote-channel: the hand check named for this --force: $HAND_CHECK" >&2
      else
        echo "promote-channel: agent-spawn gate PARTIAL (exit 3) - the CLAUDE arm is ONLINE (the #2129 fix works) but the OpenAI/Codex arm did NOT come online. This may be a separate codex-spawn issue #2129 does not fix. NOT auto-holding: surface WHICH arm failed to the operator - the Claude fix + OpenAI gating are shippable. Re-run with $FORCE_WORDS to promote them now and chase the codex issue separately, or hold for an operator ruling." >&2
        exit 3
      fi ;;
    *) echo "promote-channel: agent-spawn gate returned an unexpected code ($AGENT_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac

  # THE FIRST KOSMOS+ SIGN-IN GATE (#2036, after #3827). The two gates above never touch
  # Kosmos+, and #3827's parseSaid bug broke exactly the FIRST in-app Kosmos+ sign-in while every
  # check ran from a Mac already signed in. An agent takes the fresh staging board through a real
  # first sign-in (tools/plus-signin-fresh.js: the code from the seed inbox via the Gmail
  # connector, #1591) and leaves a record for this sha; this gate reads it from the SNAPSHOT.
  # tools/plus-signin-auto.sh (kosmos#9018) does that whole run in one command, on a throwaway board
  # booted from the pointer's own tarball.
  # 0 pass -> promote; 1 fail or ambiguous -> refuse, never forceable; 2 cannot tell -> WARN and
  # promote (#3940, Josh 2026-09-26 11:54 CDT: "I don't need to test that part on staging ... that
  # shouldn't hold us up from pushing this live"). Exit 2 covers no record, an attempt still in
  # flight (deliberately NOT waited for any more), and a gate that could not run; the gate's own
  # line says which, and it is what gets logged. Once the promote has actually happened (the moment
  # the prod pointer is renamed into place), one line goes to promote-plus-unverified.log in the record directory
  # OF THE MACHINE THAT RAN THE PROMOTE, so which prod builds went out without a first Kosmos+
  # sign-in check stays answerable. A record that says FAIL still refuses: a measured break, not a
  # missing check. (Josh's go for a Mac prod promote is a process rule; this script has no flag
  # for it, see the header.) Override via KOSMOS_PROMOTE_PLUS_GATE_CMD.
  PLUS_GATE_CMD="${KOSMOS_PROMOTE_PLUS_GATE_CMD:-bash $(cd "$(dirname "$0")" && pwd)/plus-signin-verified.sh}"
  echo "promote-channel: running the first Kosmos+ sign-in gate: $PLUS_GATE_CMD"
  # stdout only: the gate prints its verdict there, and the logged reason must be that line, never
  # a stray diagnostic from stderr (which still reaches the terminal, uncaptured).
  PLUS_OUT="$($PLUS_GATE_CMD "$SNAP")"; PLUS_RC=$?
  [ -n "$PLUS_OUT" ] && printf '%s\n' "$PLUS_OUT"
  PLUS_UNVERIFIED=0; PLUS_REASON=
  case "$PLUS_RC" in
    0) echo "promote-channel: first Kosmos+ sign-in gate PASSED for $V." ;;
    1) echo "promote-channel: first Kosmos+ sign-in gate FAILED (exit 1) - a fresh Kosmos+ sign-in does not work on $V (the #3827 class), or its record is ambiguous. REFUSING to promote; --force does not override it." >&2; exit 1 ;;
    2)
      echo "promote-channel: WARNING first Kosmos+ sign-in gate could not confirm $V (exit 2) - this does not hold the promote (#3940, Josh's ruling 2026-09-26); it goes ahead if the remaining checks pass. A first Kosmos+ sign-in was NOT verified on this build." >&2
      PLUS_UNVERIFIED=1
      # The gate's last line says WHY (no record, an attempt in flight, the gate could not run).
      PLUS_REASON="$(printf '%s\n' "$PLUS_OUT" | awk 'NF{l=$0} END{print l}' | tr '\t\r' '  ')"
      [ -n "$PLUS_REASON" ] || PLUS_REASON="(the gate printed nothing)" ;;
    *) echo "promote-channel: first Kosmos+ sign-in gate returned an unexpected code ($PLUS_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac

  # THE BOARD RENDERS GATE (#9929, the page-renders half of #2036). Every gate above talks HTTP, so a build whose page
  # loads but whose script dies on first paint (a syntax error in web/index.html, a module that 404s) passed them all.
  # tools/board-render-auto.sh opens the pointer's own tarball, booted as the same sandboxed throwaway board the
  # sign-in run uses, in a real headless browser, with a JavaScript-off control, and leaves a record for this sha
  # beside the sign-in record; this reads it from the SNAPSHOT. The same contract as the sign-in gate: 0 pass;
  # 1 a record says the page did not run, or is ambiguous -> refuse, never forceable; 2 no record -> WARN, promote,
  # and one line goes to promote-render-unverified.log once prod has moved. Override via KOSMOS_PROMOTE_RENDER_GATE_CMD.
  RENDER_GATE_CMD="${KOSMOS_PROMOTE_RENDER_GATE_CMD:-bash $(cd "$(dirname "$0")" && pwd)/board-render-verified.sh}"
  echo "promote-channel: running the board-renders gate: $RENDER_GATE_CMD"
  RENDER_OUT="$($RENDER_GATE_CMD "$SNAP")"; RENDER_RC=$?
  [ -n "$RENDER_OUT" ] && printf '%s\n' "$RENDER_OUT"
  # #9929 (Splinter 12-05 09:36): no record (2) means nobody ran board-render-auto.sh for this build, as on 0.8.48,
  # so the promote runs it ONCE here on the same snapshot (no seed, no mailbox; it downloads the pointer's tarball and
  # checks its sha256), then asks the gate again. A run that records nothing leaves the answer at 2: the warning below
  # stands. KOSMOS_PROMOTE_RENDER_AUTO=0 skips the run; KOSMOS_PROMOTE_RENDER_AUTO_CMD is the seam tests substitute.
  if [ "$RENDER_RC" = 2 ] && [ "${KOSMOS_PROMOTE_RENDER_AUTO:-1}" != 0 ]; then
    RENDER_AUTO_CMD="${KOSMOS_PROMOTE_RENDER_AUTO_CMD:-bash $(cd "$(dirname "$0")" && pwd)/board-render-auto.sh --pointer}"
    echo "promote-channel: no board-renders record for $V; running it now: $RENDER_AUTO_CMD <snapshot> --tarball $SITE/dist/$ARTIFACT"
    # board-render-auto.sh traps INT and exits 2, which reads as "recorded nothing" and would let the promote go on
    # after an operator's Ctrl-C. This trap notes the interrupt, and an interrupted run stops the promote.
    RENDER_AUTO_INT=""; trap 'RENDER_AUTO_INT=1' INT
    $RENDER_AUTO_CMD "$SNAP" --tarball "$SITE/dist/$ARTIFACT"; RENDER_AUTO_RC=$?
    trap - INT
    [ -z "$RENDER_AUTO_INT" ] || { echo "promote-channel: interrupted during board-render-auto; NOT promoting $V" >&2; exit 130; }
    echo "promote-channel: board-render-auto exit $RENDER_AUTO_RC; asking the board-renders gate again"
    RENDER_OUT="$($RENDER_GATE_CMD "$SNAP")"; RENDER_RC=$?
    [ -n "$RENDER_OUT" ] && printf '%s\n' "$RENDER_OUT"
  fi
  RENDER_UNVERIFIED=0; RENDER_REASON=
  case "$RENDER_RC" in
    0) echo "promote-channel: board-renders gate PASSED for $V." ;;
    1) echo "promote-channel: board-renders gate FAILED (exit 1) - in a real browser the board page of $V did not run (or its record is ambiguous). REFUSING to promote; --force does not override it." >&2; exit 1 ;;
    2)
      echo "promote-channel: WARNING board-renders gate could not confirm $V (exit 2) - this does not hold the promote; it goes ahead if the remaining checks pass. No real browser was shown to run this build's page." >&2
      RENDER_UNVERIFIED=1
      RENDER_REASON="$(printf '%s\n' "$RENDER_OUT" | awk 'NF{l=$0} END{print l}' | tr '\t\r' '  ')"
      [ -n "$RENDER_REASON" ] || RENDER_REASON="(the gate printed nothing)" ;;
    *) echo "promote-channel: board-renders gate returned an unexpected code ($RENDER_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac

  # THE TUNNEL HANDSHAKE GATE (#4270). None of the gates above touch remote access: a build whose
  # connector cannot fetch a ticket, authenticate at the relay or serve would pass them all and
  # reach every Kosmos+ Mac. This runs the connector FROM THE STAGED TARBALL (the exact bytes being
  # promoted) against the live relay with the reserved gate identity. Same contract: 0 promote;
  # 1 the build is broken -> refuse, never forceable; 2 cannot-tell -> HOLD, forceable only after
  # a HAND check. The CONTROL is the build prod serves now ($PROD_NAME's artifact): when the
  # candidate fails, the gate runs the control with the same identity, so an outage or a lapsed
  # identity (the control fails too) holds instead of blaming this build.
  # Override via KOSMOS_PROMOTE_TUNNEL_GATE_CMD (it receives --tarball <the staged artifact>, and
  # --control-tarball <the served one> when prod's artifact is on disk).
  TUNNEL_GATE_CMD="${KOSMOS_PROMOTE_TUNNEL_GATE_CMD:-bash $(cd "$(dirname "$0")" && pwd)/tunnel-handshake-gate.sh}"
  TUNNEL_CONTROL=()
  SERVED_ART="$(read_pointer_field "$SITE/dist/$PROD_NAME" "$ARTIFACT_FIELD")"
  # A bare filename only, as for every pointer field here. A path-like one does not refuse the
  # promote (it is the CONTROL, not the bytes being promoted); it only means no control.
  case "$SERVED_ART" in *"/"*|*".."*) echo "promote-channel: NOTE $PROD_NAME's $ARTIFACT_FIELD ('$SERVED_ART') is not a bare filename; not using it as the tunnel gate's control" >&2; SERVED_ART="" ;; esac
  if [ -n "$SERVED_ART" ] && [ -f "$SITE/dist/$SERVED_ART" ]; then
    TUNNEL_CONTROL=(--control-tarball "$SITE/dist/$SERVED_ART")
  else
    echo "promote-channel: NOTE no served artifact on disk to use as the tunnel gate's control ($PROD_NAME names '${SERVED_ART:-nothing}'); a candidate failure will HOLD rather than refuse." >&2
  fi
  echo "promote-channel: running the tunnel handshake gate on $ARTIFACT's connector (control: ${SERVED_ART:-none}): $TUNNEL_GATE_CMD"
  $TUNNEL_GATE_CMD --tarball "$SITE/dist/$ARTIFACT" ${TUNNEL_CONTROL[@]+"${TUNNEL_CONTROL[@]}"}; TUNNEL_RC=$?
  case "$TUNNEL_RC" in
    0) echo "promote-channel: tunnel handshake gate PASSED - $V's connector fetched a ticket, authenticated at the live relay and served." ;;
    1) echo "promote-channel: tunnel handshake gate FAILED (exit 1) - $V's connector cannot reach remote access (the gate's FAIL line above names the step and why). REFUSING to promote; --force does not override it." >&2; exit 1 ;;
    2)
      if [ "$FORCE" = 1 ]; then
        echo "promote-channel: tunnel handshake gate could not run here (exit 2, cannot-tell) and --force was given - promoting on the strength of a HAND verification. NOTE: remote access was NOT automatically verified." >&2
        echo "promote-channel: the hand check named for this --force: $HAND_CHECK" >&2
      else
        echo "promote-channel: tunnel handshake gate could not tell (exit 2; its CANNOT TELL line above says why) - the coordinator or relay is down or mid-deploy, the served build's connector fails too, no gate identity is enrolled here (kosmos-relay deploy/release-gate.md), or another connector holds the gate identity. HOLDING. Fix that and run again; pass $FORCE_WORDS only after verifying remote access by hand." >&2
        exit 2
      fi ;;
    *) echo "promote-channel: tunnel handshake gate returned an unexpected code ($TUNNEL_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac
else
  # WINDOWS: derive the alias BEFORE anything is written, so a name that cannot be derived is a
  # refusal with prod untouched (the Mac derives it after the pointer write, below). The pointer's
  # `artifact` must BE that alias: the promoted latest-win.json names it as the download, so it
  # has to be the file this promote refreshes.
  _arch="${ARTIFACT#kosmos-$V-win-}"; _arch="${_arch%.zip}"
  if [ -z "$_arch" ] || [ "$ARTIFACT" != "kosmos-$V-win-$_arch.zip" ]; then
    echo "promote-channel: cannot derive the Windows alias from $ARTIFACT (expected kosmos-$V-win-<arch>.zip) - refusing before any write." >&2
    exit 1
  fi
  ALIAS="kosmos-win-$_arch.zip"
  POINTER_ALIAS="$(read_field artifact)"
  [ "$POINTER_ALIAS" = "$ALIAS" ] || { echo "promote-channel: the staging pointer's artifact ('$POINTER_ALIAS') is not the alias $ALIAS this promote refreshes - refusing (the promoted latest-win.json would name a download that does not hold these bytes)." >&2; exit 1; }

  # GATE 1: JOSH'S GO FOR THIS EXACT BUILD. A recorded human decision, not a check (see the
  # header). The refusal names the version and the pointer, never the sha to paste: the approval
  # has to come from Josh's message, not from this script's output.
  . "$(cd "$(dirname "$0")" && pwd)/lib/win-approval.sh"
  if [ -z "$APPROVED_VERSION" ] || [ -z "$APPROVED_SHA" ] || [ -z "$APPROVAL_REF" ]; then
    echo "promote-channel: REFUSING - Josh's go is required. A Windows promote needs his explicit approval for this exact build ($V, the sha256 in $STAGING), passed as --approved-version <V> --approved-sha <sha256> --approval-ref <the Slack ts or permalink of his message>. Pass it only once he has approved that sha; nothing was written." >&2
    exit 1
  fi
  [ "$APPROVED_SHA" = "$SHA" ] || { echo "promote-channel: REFUSING - the approval names sha256 $APPROVED_SHA, which is not the staged build's ($STAGING). Josh's go covers one exact build; nothing was written." >&2; exit 1; }
  [ "$APPROVED_VERSION" = "$V" ] || { echo "promote-channel: REFUSING - the approval names version $APPROVED_VERSION, but the staged build is $V. Josh's go covers one exact build; nothing was written." >&2; exit 1; }
  win_approval_ref_ok "$APPROVAL_REF" || { echo "promote-channel: REFUSING - --approval-ref '$APPROVAL_REF' is not a Slack message ts or permalink (letters, digits and . _ : / ? = & % # + - only). Nothing was written." >&2; exit 1; }

  # GATE 2: THE VERIFICATION RECORD for the same sha, read from the SNAPSHOT. Never forceable:
  # 1 refuses, 2 HOLDS. On a pass the gate names the record it read and that record's sha256.
  WIN_GATE="$(cd "$(dirname "$0")" && pwd)/win-staging-verified.sh"
  echo "promote-channel: running the Windows verification gate on the snapshot of $STAGING_NAME: bash $WIN_GATE"
  WIN_GATE_OUT="$(bash "$WIN_GATE" "$SNAP" 2>&1)"; WIN_RC=$?
  printf '%s\n' "$WIN_GATE_OUT"
  case "$WIN_RC" in
    0) echo "promote-channel: Windows gate PASSED - the verification record passes $V ($SHA)." ;;
    1) echo "promote-channel: Windows gate FAILED (exit 1) - the verification record fails or is ambiguous. REFUSING to promote; nothing overrides this." >&2; exit 1 ;;
    2) echo "promote-channel: Windows gate cannot tell (exit 2) - no verification record for this build here. HOLDING. Verify the staged build on the Windows box first (and copy its record here if the promote runs elsewhere); this cannot be forced." >&2; exit 2 ;;
    *) echo "promote-channel: Windows gate returned an unexpected code ($WIN_RC) - refusing to promote on an ambiguous result" >&2; exit 1 ;;
  esac
  RECORD_LINE="$(printf '%s\n' "$WIN_GATE_OUT" | sed -n 's/^win-staging-verified: record_sha256=\([0-9a-f]\{64\}\) record=\(.*\)$/\1 \2/p' | head -1)"
  RECORD_SHA="${RECORD_LINE%% *}"; RECORD_PATH="${RECORD_LINE#* }"
  [ -n "$RECORD_LINE" ] && [ -n "$RECORD_SHA" ] && [ -n "$RECORD_PATH" ] || { echo "promote-channel: the Windows gate passed but did not name the record it read - refusing on an ambiguous result; nothing was written." >&2; exit 1; }
fi

# THE STAGING POINTER MUST NOT HAVE MOVED. The gates passed for the snapshot's build; if a
# staging publish landed meanwhile, refuse rather than promote something nobody re-checked.
[ "$FAMILY" != mac ] || promote_linux_unchanged "$SITE" || exit 1   # kosmos#7281
[ -n "$NAMED_VERSION" ] || cmp -s "$STAGING" "$SNAP" || { echo "promote-channel: REFUSING - $STAGING_NAME changed while the promote ran (a new staging publish?). The gates passed for the build it named at the start ($V), not for what it names now. Nothing was written; re-run the promote for the build you mean." >&2; exit 1; }

if [ "$FAMILY" = win ]; then
  # Record Josh's go BEFORE any write; an approval that cannot be logged was not given. The record
  # path goes last because it may contain spaces.
  APPROVAL_LINE="$(date -u +%FT%TZ) family=win path=promote version=$V sha256=$SHA approval_ref=$APPROVAL_REF record_sha256=$RECORD_SHA approval=given record=$RECORD_PATH"
  win_append_approval_line "$APPROVAL_LINE" || { echo "promote-channel: REFUSING - could not record Josh's go in $WIN_APPROVAL_LOG (an approval that is not logged is not given). Nothing was written." >&2; exit 1; }
  echo "promote-channel: Josh's go recorded in $WIN_APPROVAL_LOG: $APPROVAL_LINE"
fi

# #5032: re-checked here, right before the first write: setup-staging must still be the bytes checked above (the
# gates take minutes, and a site pull meanwhile could replace it).
if [ -n "$SETUP_STAGING" ] && { [ "$(shasum -a 256 < "$SETUP_SRC" | awk '{print $1}')" != "$SETUP_STAGING" ] \
     || [ "$(awk 'NR==1{print $1}' "$SETUP_SRC.sha256")" != "$SETUP_STAGING" ]; }; then
  echo "promote-channel: setup-staging changed while the gates ran - refusing; nothing was written." >&2; exit 1
fi
# kosmos#7005: a named promote does not have the staging-pointer re-check above to catch V being re-cut while the gates
# ran (a re-cut replaces V's tarball and sidecar in dist/), so it re-verifies the bytes here, before the first write.
if [ -n "$NAMED_VERSION" ]; then
  ( cd "$SITE/dist" && shasum -a 256 --status -c "$ARTIFACT.sha256" ) && [ "$(awk '{print $1}' "$SITE/dist/$ARTIFACT.sha256")" = "$SHA" ] \
    || { echo "promote-channel: $ARTIFACT is no longer the bytes checked above (sha256 $SHA; was $V re-cut while the gates ran?) - refusing; nothing was written." >&2; exit 1; }
fi

# kosmos#8167: the installer pkg. A staging cut publishes dist/Kosmos-staging.pkg and leaves dist/Kosmos.pkg
# (the Download button's file) alone, so a promote is what moves the installer. Decided and CHECKED here, before
# the first write; copied below, after /setup. For a pointer that names no pkg (cut before kosmos#8172), only a
# promote of what staging serves NOW may carry the staging pkg: a named promote (--version) then leaves Kosmos.pkg
# as it is and says so, because the staging pkg may belong to a later cut.
PKG_PROMOTE=0
# kosmos#8172: a pointer that NAMES its pkg (pkg_sha256, written by the cut) decides the copy by that name, for a
# named promote too (its pointer comes from its own commit). A pointer without the field keeps #8167's rule below.
_pkg_named=""; [ "$FAMILY" != mac ] || _pkg_named="$(read_field pkg_sha256)"
# One shape check (64 lower-case hex) and one warning: anything else present is malformed.
if [ -n "$_pkg_named" ] && ! [[ "$_pkg_named" =~ ^[0-9a-f]{64}$ ]]; then
  echo "promote-channel: WARNING $SNAP_LABEL has a malformed pkg_sha256 ('${_pkg_named:0:20}'), so the installer pkg is not moved; the pointer still promotes. Fix the pointer by hand." >&2
  _pkg_named="malformed"
fi
if [ "$_pkg_named" = malformed ]; then
  :
elif [ -n "$_pkg_named" ]; then
  _pkg_have="$(pkg_triple_check "$SITE/dist" "$PKG_PROD_NAME" 2>/dev/null)" || _pkg_have=""
  _pkg_ssha="$(pkg_triple_check "$SITE/dist" "$PKG_STAGING_NAME" 2>/dev/null)" || _pkg_ssha=""
  if [ "$_pkg_have" = "$_pkg_named" ]; then
    echo "   $PKG_PROD_NAME is already the pkg $SNAP_LABEL names (${_pkg_named:0:12}): nothing to copy"
  elif [ "$_pkg_ssha" = "$_pkg_named" ]; then
    _pkg_host="${KOSMOS_SITE_URL:-https://installkosmos.com}"
    _pkg_served="$(curl -fsSL -m 30 -H 'Cache-Control: no-cache' "$_pkg_host/dist/$PKG_STAGING_NAME.sha256" 2>/dev/null)" || _pkg_served=""
    _pkg_served="${_pkg_served%%[[:space:]]*}"
    if [ "$_pkg_served" = "$_pkg_named" ]; then
      PKG_PROMOTE=1
    else
      echo "promote-channel: WARNING dist/$PKG_STAGING_NAME is the pkg $SNAP_LABEL names (${_pkg_named:0:12}) but $_pkg_host serves no $PKG_STAGING_NAME of those bytes (it serves ${_pkg_served:-none}), so it is not copied and $PKG_PROD_NAME is left as it is; the pointer still promotes. latest.json will then name a pkg the Download button does not serve. NOTHING ALARMS ON THAT LATER: this line is the signal, and a by-hand KOSMOS_VERIFY_POINTER=latest.json tools/verify-served.sh shows it. Serve the staging pkg (deploy from the cut box), then promote again." >&2
    fi
  else
    echo "promote-channel: WARNING $SNAP_LABEL names installer pkg ${_pkg_named:0:12}, and neither dist/$PKG_PROD_NAME (${_pkg_have:-missing or broken}) nor dist/$PKG_STAGING_NAME (${_pkg_ssha:-missing or broken}) is a whole triple with those bytes, so $PKG_PROD_NAME is left as it is; the pointer still promotes. latest.json will then name a pkg the Download button does not serve. NOTHING ALARMS ON THAT LATER: this line is the signal, and a by-hand KOSMOS_VERIFY_POINTER=latest.json tools/verify-served.sh shows it. To put the named pkg back: get that build's pkg triple from the box that cut it (its site dist held it as Kosmos-staging.pkg), check it hashes to ${_pkg_named:0:12}, copy it in with pkg_triple_copy (tools/lib/pkg-inputs.sh) as Kosmos.pkg, and deploy (kosmos#8172)." >&2
  fi
elif [ "$FAMILY" = mac ] && [ -f "$SITE/dist/$PKG_STAGING_NAME" ]; then
  # A broken staging triple (a staging cut that aborted mid-copy, a hand copy) must not block the POINTER promote,
  # which does not depend on it: the installer is left as it is, loudly, and the pointer promotes.
  if ! _pkg_ssha="$(pkg_triple_check "$SITE/dist" "$PKG_STAGING_NAME")"; then
    echo "promote-channel: WARNING dist/$PKG_STAGING_NAME is not a whole, self-consistent triple (above), so it is not copied and $PKG_PROD_NAME is left as it is; the pointer still promotes. Move the $PKG_STAGING_NAME files aside (deploy-site.sh fetches the served triple back) and promote again to move the installer." >&2
  elif [ -f "$SITE/dist/$PKG_PROD_NAME" ] && cmp -s "$SITE/dist/$PKG_STAGING_NAME" "$SITE/dist/$PKG_PROD_NAME" \
     && cmp -s "$SITE/dist/$PKG_STAGING_NAME.inputs" "$SITE/dist/$PKG_PROD_NAME.inputs"; then
    echo "   $PKG_PROD_NAME is already the staging pkg (${_pkg_ssha:0:12}): nothing to copy"
  elif [ -n "$NAMED_VERSION" ]; then
    echo "promote-channel: NOTE dist/$PKG_STAGING_NAME (${_pkg_ssha:0:12}) differs from $PKG_PROD_NAME, but a named promote cannot tell whether it belongs to $NAMED_VERSION, so $PKG_PROD_NAME is left as it is. To move the installer too, promote what staging serves (no --version), or copy the triple by hand: pkg_triple_copy in tools/lib/pkg-inputs.sh." >&2
  else
    # Only a staging pkg the host SERVES has been through a cut's 9c. A local one that is not served (a staging cut
    # that aborted after 3c) is never copied: the pointer still promotes, and Kosmos.pkg stays as it is, loudly.
    _pkg_host="${KOSMOS_SITE_URL:-https://installkosmos.com}"
    _pkg_served="$(curl -fsSL -m 30 -H 'Cache-Control: no-cache' "$_pkg_host/dist/$PKG_STAGING_NAME.sha256" 2>/dev/null)" || _pkg_served=""
    _pkg_served="${_pkg_served%%[[:space:]]*}"
    if [ -n "$_pkg_served" ] && [ "$_pkg_served" = "$_pkg_ssha" ]; then
      PKG_PROMOTE=1
    else
      echo "promote-channel: WARNING dist/$PKG_STAGING_NAME (${_pkg_ssha:0:12}) is not what $_pkg_host serves as $PKG_STAGING_NAME (served: ${_pkg_served:-nothing read}), so it is not copied onto $PKG_PROD_NAME and the Download button keeps its installer. Promote again once the staging pkg is served, or deploy it from the cut box first." >&2
    fi
  fi
fi

# Promote: copy the staging SNAPSHOT to prod. A pointer copy - the artifact bytes are already
# served and unchanged; only which pointer prod fetches changes. Written ATOMICALLY (temp in
# the same dir + rename): latest.json is the prod pointer every install fetches, so an
# interrupted write must never leave it truncated. rename(2) within one directory is atomic.
# The temp copy is proven to BE the verified snapshot before it replaces prod.
# kosmos#7281 review 1 (W1): the Linux pointer's temp copy is made and checked BEFORE latest.json moves, so all that is
# left after it is one rename.
[ "$FAMILY" != mac ] || promote_linux_stage "$SITE" || exit 1
PTMP="$(mktemp "$SITE/dist/.$PROD_NAME.XXXXXX")" || { echo "promote-channel: could not make a temp file in $SITE/dist" >&2; exit 1; }
cp "$SNAP" "$PTMP" || { echo "promote-channel: could not write $PROD_NAME" >&2; exit 1; }
if ! cmp -s "$SNAP" "$PTMP" || [ "$(read_pointer_field "$PTMP" "$ARTIFACT_FIELD")" != "$ARTIFACT" ] || [ "$(read_pointer_field "$PTMP" sha256)" != "$SHA" ]; then
  echo "promote-channel: the temp copy of the verified staging pointer does not read back as it (a faulty filesystem?) - refusing; $PROD_NAME was not touched." >&2
  exit 1
fi
mv "$PTMP" "$SITE/dist/$PROD_NAME" || { echo "promote-channel: could not write $PROD_NAME" >&2; exit 1; }
PTMP=""
# kosmos#7281: the Linux pointer, one rename right behind latest.json. A failure does not exit here: the log line,
# /setup and the alias below still run, and the promote refuses at the end (promote_linux_refuse_if_failed).
[ "$FAMILY" != mac ] || promote_linux_commit "$SITE"
# #3940: the prod pointer now names this build, so from here on the promote has HAPPENED even if a
# later step (the read-back, the alias) fails and exits. Log it now, not at the end: a promote
# refused BEFORE this line leaves nothing, one that changed prod always leaves its line.
if [ "$FAMILY" != win ] && [ "${PLUS_UNVERIFIED:-0}" = 1 ]; then
  PLUS_HOME="${HOME:-}"
  PLUS_LOG_DIR="${KOSMOS_PLUS_VERIFY_DIR:-${PLUS_HOME:+$PLUS_HOME/.local/state/kosmos/release-verify}}"
  PLUS_LOG="${PLUS_LOG_DIR:+$PLUS_LOG_DIR/promote-plus-unverified.log}"
  PLUS_HOST="$(hostname -s 2>/dev/null)"; [ -n "$PLUS_HOST" ] || PLUS_HOST=unknown
  if [ -n "$PLUS_LOG" ] && mkdir -p "$PLUS_LOG_DIR" 2>/dev/null \
     && { printf '%s\thost=%s\tversion=%s\tsha256=%s\tforce=%s\tfirst Kosmos+ sign-in NOT verified; promoted per #3940 (Josh 2026-09-26)\treason=%s\thand_check=%s\n' \
            "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$PLUS_HOST" "$(printf '%s' "$V" | tr '\t\n' '  ')" "$(printf '%s' "$SHA" | tr '\t\n' '  ')" "$FORCE" "$PLUS_REASON" "${HAND_CHECK:-none}" >> "$PLUS_LOG"; } 2>/dev/null; then
    echo "promote-channel: recorded in $PLUS_LOG (on this machine, $PLUS_HOST)" >&2
  else
    echo "promote-channel: WARNING could not append to ${PLUS_LOG:-the unverified-promote log (no HOME and no KOSMOS_PLUS_VERIFY_DIR)}; the promote happened and this output is the only record." >&2
  fi
fi
# kosmos#9929: likewise a build no real browser was shown to run, one line in the same folder, once prod has moved.
if [ "$FAMILY" != win ] && [ "${RENDER_UNVERIFIED:-0}" = 1 ]; then
  RENDER_HOME="${HOME:-}"
  RENDER_LOG_DIR="${KOSMOS_PLUS_VERIFY_DIR:-${RENDER_HOME:+$RENDER_HOME/.local/state/kosmos/release-verify}}"
  RENDER_LOG="${RENDER_LOG_DIR:+$RENDER_LOG_DIR/promote-render-unverified.log}"
  RENDER_HOST="$(hostname -s 2>/dev/null)"; [ -n "$RENDER_HOST" ] || RENDER_HOST=unknown
  if [ -n "$RENDER_LOG" ] && mkdir -p "$RENDER_LOG_DIR" 2>/dev/null \
     && { printf '%s\thost=%s\tversion=%s\tsha256=%s\tforce=%s\tboard page NOT shown to run in a real browser (#9929)\treason=%s\n' \
            "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RENDER_HOST" "$(printf '%s' "$V" | tr '\t\n' '  ')" "$(printf '%s' "$SHA" | tr '\t\n' '  ')" "$FORCE" "$RENDER_REASON" >> "$RENDER_LOG"; } 2>/dev/null; then
    echo "promote-channel: recorded in $RENDER_LOG (on this machine, $RENDER_HOST)" >&2
  else
    echo "promote-channel: WARNING could not append to ${RENDER_LOG:-the unverified-render log (no HOME and no KOSMOS_PLUS_VERIFY_DIR)}; the promote happened and this output is the only record." >&2
  fi
fi
# kosmos#8960: a FORCED promote always leaves a line naming the hand check it rested on, whatever the Kosmos+ gate
# answered, in the same folder as the Kosmos+ record (on this machine). Written once prod has moved, like that line.
if [ "$FAMILY" != win ] && [ "$FORCE" = 1 ]; then
  FORCED_HOME="${HOME:-}"
  FORCED_DIR="${KOSMOS_PLUS_VERIFY_DIR:-${FORCED_HOME:+$FORCED_HOME/.local/state/kosmos/release-verify}}"
  FORCED_LOG="${FORCED_DIR:+$FORCED_DIR/promote-forced.log}"
  FORCED_HOST="$(hostname -s 2>/dev/null)"; [ -n "$FORCED_HOST" ] || FORCED_HOST=unknown
  if [ -n "$FORCED_LOG" ] && mkdir -p "$FORCED_DIR" 2>/dev/null \
     && { printf '%s\thost=%s\tversion=%s\tsha256=%s\tpromoted with --force\thand_check=%s\n' \
            "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$FORCED_HOST" "$(printf '%s' "$V" | tr '\t\n' '  ')" "$(printf '%s' "$SHA" | tr '\t\n' '  ')" "$HAND_CHECK" >> "$FORCED_LOG"; } 2>/dev/null; then
    echo "promote-channel: the forced promote and its hand check are recorded in $FORCED_LOG (on this machine, $FORCED_HOST)" >&2
  else
    echo "promote-channel: WARNING could not append to ${FORCED_LOG:-the forced-promote log (no HOME and no KOSMOS_PLUS_VERIFY_DIR)}; the hand check is not in promote-forced.log, so keep this output: $HAND_CHECK" >&2
  fi
fi
# #5032: the staging installer onto /setup (checked before any write, above), right after the pointer
# and its #3940 log line (so a failure here is still logged), and before the alias, so an alias failure never leaves
# the pointer promoted with /setup not yet copied. Temp + rename, as the
# pointer: /setup is what every prod install and update runs, so a cut-off copy must never be served.
if [ -n "$SETUP_STAGING" ]; then
  for _f in setup setup.sha256; do
    _t="$(mktemp "$SITE/.$_f.XXXXXX")" && STMP="$_t" || { echo "promote-channel: could not make a temp file for $_f (latest.json is promoted; /setup is NOT yet). Finish by hand before any deploy: $SETUP_HAND (in $SITE), then commit them with latest.json (re-running promote-channel.sh also works, but repeats the gates)." >&2; exit 1; }
    cp "$SETUP_SRC${_f#setup}" "$_t" && chmod 644 "$_t" && mv "$_t" "$SITE/$_f" && STMP="" \
      || { rm -f "$_t"; echo "promote-channel: could not write $_f (latest.json is promoted; /setup is NOT yet). Finish by hand before any deploy: $SETUP_HAND (in $SITE), then commit them with latest.json." >&2; exit 1; }
  done
  cmp -s "$SETUP_SRC" "$SITE/setup" && cmp -s "$SETUP_SRC.sha256" "$SITE/setup.sha256" \
    && [ "$(shasum -a 256 < "$SITE/setup" | awk '{print $1}')" = "$SETUP_STAGING" ] \
    || { echo "promote-channel: /setup does not read back as the verified setup-staging - check both by hand before any deploy" >&2; exit 1; }
  echo "   copied the staging installer onto /setup (sha256 $SETUP_STAGING)"
elif [ "$FAMILY" = mac ]; then
  echo "   $PTR_WORDS names no installer (cut before #5032, or republished by hand): /setup left as it is"
  # Review 2: say it loudly when a committed staging installer differs from /setup. Then prod gets this
  # build beside the OLDER installer, the pairing #5032 removes; copying is not safe either, because
  # nothing says the staging installer belongs to this build.
  if [ -f "$SETUP_SRC" ] && ! cmp -s "$SETUP_SRC" "$SITE/setup"; then
    echo "promote-channel: WARNING setup-staging differs from /setup and the promoted pointer names no installer, so prod now serves $V beside the OLDER /setup. If $V was cut with $SETUP_HAND_HINT and commit them with $PROD_NAME." >&2
  fi
fi
# kosmos#8167: the staging pkg onto the Download button's name (checked before any write, above). After /setup
# and before the read-back, like /setup: a failure here leaves the pointer promoted and says exactly what is left.
if [ "$PKG_PROMOTE" = 1 ]; then
  pkg_triple_copy "$SITE/dist" "$PKG_STAGING_NAME" "$SITE/dist" "$PKG_PROD_NAME" \
    || { echo "promote-channel: could not copy dist/$PKG_STAGING_NAME onto dist/$PKG_PROD_NAME ($PROD_NAME is promoted; the Download button's installer is NOT yet). Finish by hand before any deploy: pkg_triple_copy \"$SITE/dist\" $PKG_STAGING_NAME \"$SITE/dist\" $PKG_PROD_NAME (tools/lib/pkg-inputs.sh)." >&2; exit 1; }
  cmp -s "$SITE/dist/$PKG_STAGING_NAME" "$SITE/dist/$PKG_PROD_NAME" && [ "$(pkg_triple_check "$SITE/dist" "$PKG_PROD_NAME")" = "$_pkg_ssha" ] \
    || { echo "promote-channel: dist/$PKG_PROD_NAME does not read back as the verified staging pkg - check it by hand before any deploy" >&2; exit 1; }
  echo "   copied the staging installer pkg onto $PKG_PROD_NAME (sha256 ${_pkg_ssha:0:12}; same bytes, no re-sign). deploy-site.sh --promote ships it only if these are the SERVED Kosmos-staging.pkg's bytes; otherwise it keeps the served $PKG_PROD_NAME and says so."
fi
# Prove the promote landed: the prod pointer now names the same artifact + sha as the snapshot.
PROD_ART="$(read_pointer_field "$SITE/dist/$PROD_NAME" "$ARTIFACT_FIELD")"
PROD_SHA="$(read_pointer_field "$SITE/dist/$PROD_NAME" sha256)"
[ "$PROD_ART" = "$ARTIFACT" ] && [ "$PROD_SHA" = "$SHA" ] || { echo "promote-channel: $PROD_NAME was renamed into place from the verified snapshot but does not read back as it (a faulty filesystem?). Check $PROD_NAME by hand before any deploy." >&2; exit 1; }
# Windows: the promoted pointer must be the snapshot byte for byte (one writer,
# tools/lib/write-latest-win-pointer.js, wrote it for both channels).
if [ "$FAMILY" = win ]; then
  cmp -s "$SNAP" "$SITE/dist/$PROD_NAME" || { echo "promote-channel: $PROD_NAME is not a byte-for-byte copy of the verified $STAGING_NAME snapshot (a faulty filesystem?). Check it by hand before any deploy." >&2; exit 1; }
fi

# #2036: refresh the unversioned prod alias (kosmos-<arch>.tar.gz) to the promoted bytes. The
# alias is the prod download fallback (old installers, and a modern install whose versioned fetch
# fails) and must track the CURRENT prod version. A staging cut deliberately leaves the alias at
# the prior prod bytes (release.sh gates its alias publish on a prod cut), so the PROMOTE is where
# the alias moves. Copy the just-verified versioned artifact onto the alias and re-derive its
# .sha256 named for the alias (verified in place by sha256_publish_as). The next deploy carries it.
# (Windows: the alias kosmos-win-<arch>.zip, derived and checked above before any write.)
if [ "$FAMILY" = mac ]; then
  _arch="${ARTIFACT#kosmos-$V-}"; _arch="${_arch%.tar.gz}"
  ALIAS="kosmos-$_arch.tar.gz"
  # REFUSE rather than report a successful promote with a stale or wrongly-named alias. latest.json
  # is already promoted here, so a silent stale prod alias (an old installer/fallback keeps getting
  # the prior version) is exactly the prod-facing surprise this card exists to prevent. The
  # recomposition check catches any artifact whose name does not have the kosmos-<V>-<arch>.tar.gz
  # shape (e.g. a version/name mismatch): then the strip is a no-op and the recomposed name differs.
  if [ -z "$_arch" ] || [ "$ARTIFACT" != "kosmos-$V-$_arch.tar.gz" ]; then
    echo "promote-channel: cannot derive the prod alias from $ARTIFACT (expected kosmos-$V-<arch>.tar.gz) -- latest.json was promoted but the prod alias would be stale. Refusing; refresh kosmos-<arch>.tar.gz by hand or fix the artifact name." >&2
    exit 1
  fi
fi
cp "$SITE/dist/$ARTIFACT" "$SITE/dist/$ALIAS" || { echo "promote-channel: could not refresh the prod alias $ALIAS" >&2; exit 1; }
. "$(cd "$(dirname "$0")" && pwd)/lib/sha256-name.sh"
sha256_publish_as "$SITE/dist/$ARTIFACT.sha256" "$SITE/dist/$ALIAS.sha256" "$ALIAS" \
  || { echo "promote-channel: could not write $ALIAS.sha256 (the alias may be half-refreshed)" >&2; exit 1; }
# The refreshed alias must hold the PROMOTED bytes (the sha the snapshot names), not whatever the
# versioned name held a moment ago.
[ "$(awk 'NR==1{print $1}' "$SITE/dist/$ALIAS.sha256")" = "$SHA" ] || { echo "promote-channel: the refreshed alias $ALIAS does not hash to the promoted sha $SHA - refresh it by hand before any deploy" >&2; exit 1; }
echo "   refreshed the prod alias $ALIAS to $V"
[ "$FAMILY" != mac ] || promote_linux_refuse_if_failed || exit 1   # kosmos#7281 review 1 (W1)


if [ "$FAMILY" = win ]; then
  # Not "to prod": users are served the Windows files from R2, which this does not write (#3725).
  echo "promote-channel: updated the SITE CHECKOUT's $PROD_NAME to $V ($ARTIFACT). This does NOT change what users are served: that is tools/windows/publish-r2.ps1 -Promote."
  # kosmos#8924: the pool records what WINDOWS prod serves too, so once publish-r2.ps1 -Promote serves $V the next Mac cut's
  # prod-check stops on it until the pool is built again. Said here, where the promoter can act on it (not on a rollback).
  [ "$ALLOW_OLDER" = 1 ] || echo "promote-channel: NEXT, once Windows users are served $V: node tools/whats-new-pool.js build <the next cut's version> on a branch, merged to main. It records $V's Windows-only highlights as shown (kosmos#8924); until then the next cut stops at its What's New check. If web/whats-new.json at $V's Windows build commit is missing, or for another version with no \"also\" naming $V (so it showed no window), and $V is the very next version after the pool's lastProdWin, and the cut's checkout has fetched that build's commit (push its release branch), the next cut lets it through and its build records it (kosmos#9779)."
else
  echo "promote-channel: PROMOTED $V to prod - $PROD_NAME now points at the exact bytes staging verified ($ARTIFACT)."
  [ "${PLUS_UNVERIFIED:-0}" = 1 ] && echo "promote-channel: NOTE a first Kosmos+ sign-in was NOT verified on $V (#3940); see ${PLUS_LOG:-the output above}."
  [ "${RENDER_UNVERIFIED:-0}" = 1 ] && echo "promote-channel: NOTE no real browser was shown to run $V's board page (#9929); see ${RENDER_LOG:-the output above}."
  # kosmos#7349: the What's New pool records what prod SERVES (#5713), so it falls behind the moment this promote is
  # deployed, and the next cut stops on it before it claims the machine. Said here, where the promoter can act on it.
  # Not on a rollback (--allow-older): prod then serves older than the pool records, which prod-check passes, and a build
  # has nothing to record.
  [ "$ALLOW_OLDER" = 1 ] || echo "promote-channel: NEXT, once the deploy serves $V: node tools/whats-new-pool.js build <the next cut's version> on a branch, merged to main. It records $V's highlights as shown; until it merges, the next cut stops at its What's New check (kosmos#7349). If web/whats-new.json at $V's commit is missing, or for another version with no \"also\" naming $V (so the app showed no window), and $V is the very next version after the pool's lastProd, the next cut lets it through and its build records it (kosmos#9779)."
fi
echo "   -> $(cat "$SITE/dist/$PROD_NAME")"
# kosmos#7942: the Linux check runs' outcome, last, so a skip is the last thing on the screen as well as the first.
if [ "$SKIP_LINUX_CHECK" = 1 ] && [ "$PROMOTE_LINUX" = yes ]; then
  echo "promote-channel: !!! $LINUX_CHECK_SAID: Linux $V was promoted without a green install, start or update run (prod serves it after the next deploy)." >&2
elif [ -n "$LINUX_CHECK_SAID" ]; then
  echo "promote-channel: $LINUX_CHECK_SAID"
fi
echo "promote-channel: the next site deploy publishes the prod pointer. No rebuild happened."
[ -n "$SETUP_STAGING" ] && echo "promote-channel: COMMIT setup and setup.sha256 together with $PROD_NAME (#5032): a deploy serves the committed site, and deploy-site.sh refuses a committed /setup that does not hash to the pointer's setup_sha256."
[ "$PROMOTE_LINUX" != yes ] || echo "promote-channel: COMMIT dist/latest-linux.json in the same commit as $PROD_NAME (kosmos#7281 lockstep)."
# Review 7 (W2): deploy-site refuses a Linux pointer that moves backwards unless the rollback is named to it.
[ "$PROMOTE_LINUX" != yes ] || [ "$ALLOW_OLDER" != 1 ] || echo "promote-channel: this is a rollback, so deploy it with KOSMOS_LINUX_ROLLBACK=$V set (deploy-site refuses a Linux pointer that moves backwards without it)."

if [ "$FAMILY" = win ]; then
  win_append_approval_line "$(date -u +%FT%TZ) family=win path=promote version=$V sha256=$SHA approval_ref=$APPROVAL_REF promoted=yes" \
    || echo "promote-channel: WARNING could not append the promote outcome to $WIN_APPROVAL_LOG (the approval line above is recorded; the promote happened)" >&2
  # A Windows-only promote does not move latest.json, so deploy-site.sh --promote (which exists to
  # publish a MOVED latest.json) would refuse it as "nothing to promote"; a plain --publish carries
  # the committed Windows files (they are tracked, shipped by git archive).
  echo "promote-channel: commit dist/$PROD_NAME, dist/$ALIAS and dist/$ALIAS.sha256, then deploy with tools/deploy-site.sh --publish."
  echo "promote-channel: NOTE users are served the Windows files from R2 (kosmos-dist-win), which this does not write; tools/windows/publish-r2.ps1 -Promote is what moves served prod (#3725)."
  exit 0
fi

# #2159: PREVIEW the release-notes social posts (X + LinkedIn) for the promoted version, so the
# operator sees what will be announced. NOT a live post here (no --publish): a promote flips the
# pointer but the served go-live is the SUBSEQUENT deploy, so announcing now would post a version
# users cannot yet fetch. The live post is the prod CUT's job (release.sh, which deploys within the
# cut); for a promoted release, post on the deploy or by hand. Best-effort preview. (Mac only: the
# notes are keyed to the Mac release.)
KOSMOS_RELEASE_IS_PROD=1 KOSMOS_SITE="$SITE" bash "$(cd "$(dirname "$0")" && pwd)/post-release-notes.sh" "$V" \
  || echo "promote-channel: release-notes preview returned non-zero (harmless; the promote succeeded)"
