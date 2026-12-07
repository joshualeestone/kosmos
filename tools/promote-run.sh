#!/usr/bin/env bash
# promote-run.sh - kosmos#10350: one promote, from the repo, that ENDS when a gate holds.
#
# Until now every promote ran from hand-made copies on the cut Mac (promote-<V>-{a,b,run,go}.sh), made by sed
# from the last set. Phase A ended on an echo, so it exited 0 even when tools/promote-channel.sh HELD (exit 2 or 3);
# the runner then started phase B, which waited up to 2 hours for a go-file, printing one line. On 0.8.51 that hold
# was found 16 minutes later by somebody reading the log. This script replaces those copies:
#
#   - it takes the version and the approved bytes as arguments, so nothing is edited per version;
#   - a hold ENDS it at once, exit 20, and its LAST line names the gate and the gate's own line:
#       PROMOTE-HELD <V>: <the gate's line>
#   - it never waits for a file. A forced promote is a second run with --force --hand-check "<what you checked>",
#     which promote-channel.sh itself requires and records.
#
#   tools/promote-run.sh --site <site checkout> --version <V> --sha <Mac sha256, 8+> --linux-sha <8+> \
#       --setup-sha <installer sha256, 8+> --commit <site commit that published V on staging> \
#       --approval "<who said GO, when, naming what>" [--port 16180] [--force --hand-check "<text>"]
#
# Exit: 0 promoted, committed and deployed (read DEPLOY rc on the line before: a deploy can fail after a promote)
#       20 HELD: a gate could not tell; NOTHING was promoted
#       21 REFUSED: promote-channel.sh refused (a broken build or a bad input); nothing was promoted
#       22 a check before the promote stopped it; nothing was promoted
#       23 the promote wrote the pointers but committing, pushing or deploying them failed: finish by hand
#       2  a usage error
# The last line of every run starts PROMOTE-DONE, PROMOTE-HELD, PROMOTE-REFUSED, PROMOTE-STOPPED or PROMOTE-UNFINISHED,
# so a watcher (or a person) needs to read only that one line.
#
# What this does NOT do (stated so nobody reads it as covered): it does not bring its own checkout up to date. It runs
# the promote-channel.sh beside it, so run it from a checkout of agent-workforce's main that is current (#10232 is the
# card for reading the tools from the shipped commit). It does not post anywhere: the fleet Mac's watcher reads the
# last line (a room post from inside a promote is one more thing that can fail in the middle of it).
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SITE="" V="" MSHA="" LSHA="" SSHA="" NC="" APPROVAL="" PORT=16180 FORCE=0 HAND=""
usage() { echo "promote-run: $*" >&2; echo "usage: promote-run.sh --site <dir> --version <V> --sha <8+> --linux-sha <8+> --setup-sha <8+> --commit <site commit> --approval \"<words>\" [--port N] [--force --hand-check \"<text>\"]" >&2; exit 2; }
while [ $# -gt 0 ]; do
  a="$1"; shift
  case "$a" in
    --force) FORCE=1; continue ;;
    --site|--version|--sha|--linux-sha|--setup-sha|--commit|--approval|--port|--hand-check)
      [ $# -gt 0 ] || usage "$a needs a value"; val="$1"; shift ;;
    *) usage "unknown argument $a" ;;
  esac
  case "$a" in
    --site) SITE="$val" ;; --version) V="$val" ;; --sha) MSHA="$val" ;; --linux-sha) LSHA="$val" ;;
    --setup-sha) SSHA="$val" ;; --commit) NC="$val" ;; --approval) APPROVAL="$val" ;; --port) PORT="$val" ;;
    --hand-check) HAND="$val" ;;
  esac
done
[ -n "$SITE" ] && [ -n "$V" ] && [ -n "$MSHA" ] && [ -n "$LSHA" ] && [ -n "$SSHA" ] && [ -n "$NC" ] && [ -n "$APPROVAL" ] || usage "every one of --site --version --sha --linux-sha --setup-sha --commit --approval is required"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage "--version must look like 0.8.51 (got '$V')"
for h in "$MSHA" "$LSHA" "$SSHA"; do [[ "$h" =~ ^[0-9a-f]{8,64}$ ]] || usage "a sha must be 8 to 64 lowercase hex characters (got '$h')"; done
[[ "$NC" =~ ^[0-9a-f]{7,40}$ ]] || usage "--commit must be 7 to 40 lowercase hex characters (got '$NC')"
[[ "$PORT" =~ ^[0-9]+$ ]] || usage "--port must be a number (got '$PORT')"
[ "$FORCE" = 0 ] || [ -n "$HAND" ] || usage "--force needs --hand-check \"<what you checked on $V, and how>\""
[ "$FORCE" = 1 ] || [ -z "$HAND" ] || usage "--hand-check goes with --force"

# Test seams (tools/test-promote-run-10350.sh): the two long-running tools it calls. Unset, they are the real ones.
CHANNEL_CMD="${KOSMOS_PROMOTE_RUN_CHANNEL_CMD:-bash $HERE/promote-channel.sh}"
DEPLOY_CMD="${KOSMOS_PROMOTE_RUN_DEPLOY_CMD:-sh $HERE/deploy-site.sh --promote}"

stop()  { echo "PROMOTE-STOPPED $V: $*"; exit 22; }
sha_of() { shasum -a 256 | awk '{print $1}'; }
ptr_field() { local x; x="$(sed -n "s/.*\"$1\": *\"\\([^\"]*\\)\".*/\\1/p")"; printf "%s" "${x%%$'\n'*}"; }   # first match; no early reader under pipefail (#8195)
starts() { case "$1" in "$2"*) return 0 ;; *) return 1 ;; esac; }

echo "promote-run $V start $(date '+%Y-%m-%d %H:%M:%S %Z'); approval: $APPROVAL"
echo "tools: $HERE ($(git -C "$HERE" rev-parse --short HEAD 2>/dev/null || echo 'not a git checkout'))"

# ---- the site checkout: back to what origin serves (docs/releasing.md "Before any promote") ----
git -C "$SITE" fetch -q origin || stop "could not fetch the site"
if ! git -C "$SITE" diff --quiet -- versions.html 2>/dev/null; then
  # A cut leaves versions.html edited. Throw that edit away only when origin already carries V's entry.
  git -C "$SITE" show origin/main:versions.html 2>/dev/null | grep -c "id=\"v${V//./-}\"" >/dev/null \
    || stop "the site's versions.html is edited and origin's has no v${V//./-} entry; not throwing away what may be a real edit"
  git -C "$SITE" checkout -q -- versions.html
fi
[ -z "$(git -C "$SITE" status --porcelain)" ] || { git -C "$SITE" status --short; stop "the site checkout is not clean (listed above)"; }
git -C "$SITE" merge -q --ff-only origin/main || stop "the site checkout cannot fast-forward to origin's main"

# ---- the approved bytes, read from the commit that published V on staging (kosmos#7005) ----
git -C "$SITE" merge-base --is-ancestor "$NC" origin/main 2>/dev/null || stop "site commit $NC is not on origin's main"
NP="$(git -C "$SITE" show "$NC:dist/latest-staging.json" 2>/dev/null)" || stop "$NC has no dist/latest-staging.json"
[ "$(printf '%s' "$NP" | ptr_field version)" = "$V" ] || stop "$NC's staging pointer does not name $V"
starts "$(printf '%s' "$NP" | ptr_field sha256)" "$MSHA" || stop "$NC's staging pointer sha256 does not start $MSHA"
starts "$(printf '%s' "$NP" | ptr_field setup_sha256)" "$SSHA" || stop "$NC's staging pointer setup_sha256 does not start $SSHA"
starts "$(git -C "$SITE" show "$NC:setup-staging" 2>/dev/null | sha_of)" "$SSHA" || stop "$NC:setup-staging does not hash to $SSHA"
T="$SITE/dist/kosmos-$V-arm64.tar.gz"
if [ ! -f "$T" ] && [ -f "$HOME/kosmos-$V-keep/kosmos-$V-arm64.tar.gz" ]; then
  cp "$HOME/kosmos-$V-keep/kosmos-$V-arm64.tar.gz"* "$SITE/dist/" && echo "restored the $V tarball from ~/kosmos-$V-keep"
fi
[ -f "$T" ] || stop "$T is missing (gitignored: fetch it from the served host, docs/releasing.md)"
starts "$(sha_of < "$T")" "$MSHA" || stop "$T does not hash to $MSHA"
LP="$(git -C "$SITE" show "$NC:dist/latest-linux-staging.json" 2>/dev/null)" || stop "$NC has no dist/latest-linux-staging.json"
[ "$(printf '%s' "$LP" | ptr_field version)" = "$V" ] || stop "$NC's Linux staging pointer does not name $V"
starts "$(printf '%s' "$LP" | ptr_field sha256)" "$LSHA" || stop "$NC's Linux staging pointer sha256 does not start $LSHA"
LT="$SITE/dist/kosmos-$V-linux-x64.tar.gz"
[ -f "$LT" ] || stop "$LT is missing"
starts "$(sha_of < "$LT")" "$LSHA" || stop "$LT does not hash to $LSHA"
echo "approved bytes on disk and in $NC: Mac $MSHA, Linux $LSHA, installer $SSHA"

# ---- the promote, with its gates ----
LOG="$HOME/promote-$V.log"
[ "${KOSMOS_PROMOTE_RUN_LOG:-}" = "" ] || LOG="$KOSMOS_PROMOTE_RUN_LOG"
if grep -q "\"version\": *\"$V\"" "$SITE/dist/latest.json" 2>/dev/null; then
  echo "dist/latest.json already names $V (an earlier run promoted it): not running the gates again" | tee "$LOG"; rc=0
else
  args=("$SITE" "$PORT" --version "$V" --sha "$MSHA")
  [ "$FORCE" = 0 ] || args+=(--force --hand-check "$HAND")
  echo "== promote-channel.sh ${args[*]} (full output: $LOG) =="
  $CHANNEL_CMD "${args[@]}" > "$LOG" 2>&1; rc=$?
  grep -E "gate (PASSED|FAILED|could not run|could not tell)|HOLD|REFUSING|forced|--force was given|Linux check" "$LOG"
  tail -n 6 "$LOG"
fi
echo "PROMOTE-GATES rc=$rc"
gate_line() {   # the gate's own line: its HOLD / could-not line, else its last line
  local l; l="$(grep -E "HOLD|could not (run|tell)|PARTIAL" "$LOG" | tail -n 1)"
  [ -n "$l" ] || l="$(grep -v '^[[:space:]]*$' "$LOG" | tail -n 1)"
  printf '%s' "$l" | LC_ALL=C tr -d '[:cntrl:]' | cut -c1-400
}
case "$rc" in
  0) ;;
  2|3) echo "PROMOTE-HELD $V: $(gate_line)"; exit 20 ;;
  *) echo "PROMOTE-REFUSED $V (promote-channel rc=$rc): $(gate_line)"; exit 21 ;;
esac

# ---- commit the pointers and deploy ----
unfinished() { echo "PROMOTE-UNFINISHED $V: $* (dist/latest.json is promoted in $SITE; finish by hand, docs/releasing.md)"; exit 23; }
grep -q "\"version\": *\"$V\"" "$SITE/dist/latest.json" || unfinished "promote-channel passed but dist/latest.json does not name $V"
if [ -f "$HERE/lib/setup-floor.sh" ]; then
  ( . "$HERE/lib/setup-floor.sh" && kosmos_setup_floor_tree_ok "the committed site after the $V promote" "$SITE" ) \
    || unfinished "the setup floor refuses the promoted site"
  echo "FLOOR-OK"
fi
LJ="$(cat "$SITE/dist/latest-linux.json" 2>/dev/null)"
[ "$(printf '%s' "$LJ" | ptr_field version)" = "$V" ] || unfinished "dist/latest-linux.json does not name $V"
starts "$(printf '%s' "$LJ" | ptr_field sha256)" "$LSHA" || unfinished "dist/latest-linux.json sha256 does not start $LSHA"
F=(dist/latest.json dist/latest-linux.json)
git -C "$SITE" diff --quiet -- setup setup.sha256 || F+=(setup setup.sha256)
if git -C "$SITE" diff --quiet -- "${F[@]}"; then
  echo "pointers already committed"
else
  git -C "$SITE" add -- "${F[@]}" && git -C "$SITE" commit -q -m "$V: promote to prod (${F[*]})" -- "${F[@]}" \
    || unfinished "could not commit the pointers"
fi
git -C "$SITE" push -q origin HEAD:main || unfinished "could not push the pointer commit"
echo "pointer commit on origin: $(git -C "$SITE" rev-parse --short HEAD)"
DLOG="$HOME/promote-$V-deploy.log"
[ "${KOSMOS_PROMOTE_RUN_LOG:-}" = "" ] || DLOG="$KOSMOS_PROMOTE_RUN_LOG.deploy"
( cd "$HERE/.." && $DEPLOY_CMD ) > "$DLOG" 2>&1; drc=$?
tail -n 8 "$DLOG"
echo "DEPLOY rc=$drc (full output: $DLOG)"
[ "$drc" = 0 ] || unfinished "deploy-site.sh --promote exited $drc (an rc 1 on the alias .sha256 line can be a stale read: measure from outside before redoing it)"
echo "PROMOTE-DONE $V: promoted, committed $(git -C "$SITE" rev-parse --short HEAD), deployed. Verify the served bytes (/verify-release) before saying so."
