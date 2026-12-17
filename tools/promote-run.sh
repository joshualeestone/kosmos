#!/usr/bin/env bash
# promote-run.sh - kosmos#10350: one promote, from the repo, that ENDS when a gate holds.
#
# Until now every promote ran from hand-made copies on the cut Mac (promote-<V>-{a,b,run,go}.sh), made by sed
# from the last set. Phase A ended on an echo, so it exited 0 even when tools/promote-channel.sh HELD (exit 2 or 3);
# the runner then started phase B, which waited up to 2 hours for a go-file, printing one line. On 0.8.51 that hold
# was found 16 minutes later by somebody reading the log. This script replaces those copies:
#
#   - it takes the version and the approved bytes as arguments, so nothing is edited per version;
#   - a hold ENDS it, exit 20, and its LAST line names the gate:  PROMOTE-HELD <V>: <the gate's line>
#   - it never waits for a file. A forced promote is a second run with --force --hand-check "<what you checked>".
#
#   tools/promote-run.sh --site <site checkout> --version <V> --sha <Mac sha256, 8+> --linux-sha <8+> \
#       --setup-sha <installer sha256, 8+> --commit <site commit that published V on staging> \
#       --approval "<who said GO, when, naming what>" [--port N] [--force --hand-check "<text>"] \
#       [--claude-passed <file> [--claude-passed-lower]]
#
# --claude-passed (kosmos#11337): the file the #10779 watch writes (tools/claude-redraw.js), exactly {"version":"x.y.z"}.
# It is committed with the pointers as dist/claude-passed.json, which boards on every channel read (PR #11335), so it
# moves only at a promote, never at a staging cut. It never stops a promote: a missing, unreadable or malformed file, or a
# version lower than the one already published, leaves the published copy as it is and says so in one line. A lower
# version is published only with --claude-passed-lower. The one stop is not about the file given: an earlier run's unpushed
# promote commit whose carried dist/claude-passed.json no longer reads as a version is not pushed.
#
# Exit: 0  PROMOTE-DONE        promoted, committed, pushed and deployed (or already live)
#       20 PROMOTE-HELD        a gate could not tell; dist/latest.json was not written
#       21 PROMOTE-REFUSED     promote-channel.sh refused before writing dist/latest.json
#       22 PROMOTE-STOPPED     a check before the promote stopped it
#       23 PROMOTE-UNFINISHED  dist/latest.json names V in the site checkout, but a later step failed
#       2  a usage error
# Once its arguments are accepted, the last line of a run that is not killed starts with one of those five words,
# so a watcher reads one line.
#
# Before running it: set the site-deploy hold (docs/releasing.md, kosmos#6305). It stops if the hold is not set.
# It does not bring its own checkout up to date: it runs the promote-channel.sh beside it, so run it from a current
# checkout of main (#10232 is the card for reading the tools from the shipped commit). It posts nothing to a room;
# the deploy step (deploy-site.sh --promote) publishes the release notes on a forward promote when it runs to the end
# (a rerun that finds the pointer already live publishes nothing, and says so). --port N names the fresh staging
# board for the gates; without it promote-channel.sh uses KOSMOS_PORT, else 16180.
#
# While its gates run it holds this machine's heavy-run queue behind "promote <V>" (kosmos#10628): ordinary runs keep
# their places and start after it (tools/queued-heavy.sh --where "<label>" shows a run's place). It ends that on every
# way out bash sees. A kill -9 or a reboot leaves it until it expires (50 min); the next promote run ends a leftover of
# its own (any version) first, or end it by hand with tools/queued-heavy.sh --announce-end "promote <V>". The same label
# announced by hand first is used and left for whoever announced it to end. A different label announced here stops
# the run before the gates (they would wait behind it), unless this run carries that label in KOSMOS_ANNOUNCED_RUN.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SITE="" V="" MSHA="" LSHA="" SSHA="" NC="" APPROVAL="" PORT="" FORCE=0 HAND="" CP="" CPLOWER=0 CPD="" CPOUT=""
usage() { echo "promote-run: $*" >&2; echo "usage: promote-run.sh --site <dir> --version <V> --sha <8+> --linux-sha <8+> --setup-sha <8+> --commit <site commit> --approval \"<words>\" [--port N] [--force --hand-check \"<text>\"] [--claude-passed <file> [--claude-passed-lower]]" >&2; exit 2; }
while [ $# -gt 0 ]; do
  a="$1"; shift
  case "$a" in
    --force) FORCE=1; continue ;;
    --claude-passed-lower) CPLOWER=1; continue ;;
    --site|--version|--sha|--linux-sha|--setup-sha|--commit|--approval|--port|--hand-check|--claude-passed)
      [ $# -gt 0 ] || usage "$a needs a value"; val="$1"; shift ;;
    *) usage "unknown argument $a" ;;
  esac
  case "$a" in
    --site) SITE="$val" ;; --version) V="$val" ;; --sha) MSHA="$val" ;; --linux-sha) LSHA="$val" ;;
    --setup-sha) SSHA="$val" ;; --commit) NC="$val" ;; --approval) APPROVAL="$val" ;; --port) PORT="$val" ;;
    --hand-check) HAND="$val" ;; --claude-passed) [ -n "$val" ] || usage "--claude-passed needs a file"; CP="$val" ;;
  esac
done
[ -n "$SITE" ] && [ -n "$V" ] && [ -n "$MSHA" ] && [ -n "$LSHA" ] && [ -n "$SSHA" ] && [ -n "$NC" ] && [ -n "$APPROVAL" ] || usage "every one of --site --version --sha --linux-sha --setup-sha --commit --approval is required"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage "--version must look like 0.8.51 (got '$V')"
for h in "$MSHA" "$LSHA" "$SSHA"; do [[ "$h" =~ ^[0-9a-f]{8,64}$ ]] || usage "a sha must be 8 to 64 lowercase hex characters (got '$h')"; done
[[ "$NC" =~ ^[0-9a-f]{7,40}$ ]] || usage "--commit must be 7 to 40 lowercase hex characters (got '$NC')"
[ -z "$PORT" ] || [[ "$PORT" =~ ^[0-9]+$ ]] || usage "--port must be a number (got '$PORT')"
[ "$FORCE" = 0 ] || [ "${#HAND}" -ge 20 ] || usage "--force needs --hand-check \"<what you checked on $V, and how>\" (20 or more characters; promote-channel.sh then applies its own check)"
[ "$FORCE" = 1 ] || [ -z "$HAND" ] || usage "--hand-check goes with --force"
[ "$CPLOWER" = 0 ] || [ -n "$CP" ] || usage "--claude-passed-lower goes with --claude-passed"
SITE="$(cd "$SITE" 2>/dev/null && pwd)" || usage "--site is not a folder"

# Test seams (tools/test-promote-run-10350.sh): each names a stand-in script. Unset, the real commands run.
# Arrays, so a checkout path with a space in it still works.
CHANNEL=(bash "${KOSMOS_PROMOTE_RUN_CHANNEL:-$HERE/promote-channel.sh}")
DEPLOY=(sh "${KOSMOS_PROMOTE_RUN_DEPLOY:-$HERE/deploy-site.sh}" --promote)
# The hold lives on the GitHub repo the site checkout pushes to.
SITE_REPO="$(git -C "$SITE" remote get-url origin 2>/dev/null | sed -n 's#.*github\.com[:/]\([^/]*/[^/]*\)$#\1#p')"; SITE_REPO="${SITE_REPO%.git}"
if [ -n "${KOSMOS_PROMOTE_RUN_HOLD:-}" ]; then HOLD=(bash "$KOSMOS_PROMOTE_RUN_HOLD")
elif [ -n "$SITE_REPO" ]; then HOLD=(gh variable list --repo "$SITE_REPO")
else HOLD=(false); fi
for _seam in KOSMOS_PROMOTE_RUN_CHANNEL KOSMOS_PROMOTE_RUN_DEPLOY KOSMOS_PROMOTE_RUN_HOLD KOSMOS_PROMOTE_RUN_LOG KOSMOS_PROMOTE_RUN_QUEUE KOSMOS_PROMOTE_RUN_RENEW; do
  [ -z "${!_seam:-}" ] && continue
  [ "${KOSMOS_PROMOTE_RUN_TEST:-}" = 1 ] || usage "$_seam is set but KOSMOS_PROMOTE_RUN_TEST=1 is not: a test seam in a real promote would replace a gate, the hold check or the deploy. Unset it."
  echo "promote-run: TEST SEAM $_seam is set (${!_seam}): this is not a real promote"
done
# The setup floor's test knobs (tools/lib/setup-floor.sh) lower a gate this run relies on; release.sh refuses them for a
# cut, and a promote is refused the same way unless this is a test.
for _knob in KOSMOS_SETUP_FLOOR_TEST KOSMOS_SETUP_FLOOR_LOWER; do
  [ -z "${!_knob:-}" ] || [ "${KOSMOS_PROMOTE_RUN_TEST:-}" = 1 ] || usage "$_knob is set but KOSMOS_PROMOTE_RUN_TEST=1 is not: it lowers the /setup floor, which must never reach a real promote. Unset it."
done
STAMP="$(date '+%Y%m%d-%H%M%S')"
LOG="${KOSMOS_PROMOTE_RUN_LOG:-$HOME/promote-$V-$STAMP.log}"
DLOG="$LOG.deploy"

one_line() { printf '%s' "$1" | LC_ALL=C tr '\n\t' '  ' | LC_ALL=C tr -d '[:cntrl:]' | cut -c1-400; }   # a verdict is ONE line, whatever it quotes
VERDICT=0
verdict() { VERDICT=1; echo "$1"; }
# kosmos#10628: while the gates run, this machine's queue holds ordinary runs behind "promote <V>" (queued-heavy.sh
# --announce). Ended when the gates return, and from the EXIT trap on any other way out; at most once. In the trap
# its lines go to stderr, so a verdict already printed stays the last line on stdout. An INT, TERM or HUP while the gates
# run is waited for; a TERM or HUP is passed on to promote-channel.sh first (an INT is not: a terminal Ctrl-C already
# reaches the whole process group, and a second one could cut its cleanup short). Not covered: promote-channel.sh traps no
# TERM or HUP, so a passed-on TERM ends it at once while a gate it runs in the foreground may run on; the hold then ends
# under that gate (the agent-spawn gate still holds the machine claim; the others do not). A terminal Ctrl-C reaches
# the whole process group, gates included.
# One that an announcement made by hand under the same label already held is extended and left for its owner to end.
QUEUE="${KOSMOS_PROMOTE_RUN_QUEUE:-$HERE/queued-heavy.sh}"; ANN="promote $V"; ANNOUNCED=0
# A file per version that says THIS wrapper made that announcement ("<epoch> <wrapper pid> [<gates pid>]"),
# so a later run after a kill -9 or a reboot recognises its own leftover (and ends it) instead of reading it as a
# person's. A leftover was last renewed less than 50 min ago (the announcement's own life, so it has not lapsed) and
# neither its wrapper nor its gates (promote-channel.sh, which a kill -9 of the wrapper alone leaves running) is
# alive; one with either alive owns its hold, and nobody else ends it. Not told apart: a person who ends a leftover
# by hand and announces the same label again within those 50 min (this script then takes it over and ends it; it is
# the same promote). The marker goes only when the announcement is known to be gone.
MDIR="$HOME/.cache/kosmos-promote-run"; OWNMARK="$MDIR/announced-$V"; GPID=""; RENEWER=""
mark_state() {   # $1 = a marker file; prints leftover | running | stale
  local t p g; { read -r t p g < "$1"; } 2>/dev/null || { echo stale; return; }
  case "$t" in ''|*[!0-9]*) echo stale; return ;; esac
  [ $(( $(date +%s) - t )) -lt 3000 ] || { echo stale; return; }   # 3000 s = queued-heavy.sh's default --for (50 min)
  for x in ${p:-} ${g:-}; do
    case "$x" in *[!0-9]*) continue ;; esac
    [ "$x" != "$$" ] && kill -0 "$x" 2>/dev/null && { echo running; return; }
  done
  echo leftover
}
write_mark() {
  { mkdir -p "$MDIR" && printf '%s %s %s\n' "$(date +%s)" "$$" "$GPID" > "$OWNMARK"; } 2>/dev/null \
    || echo "promote-run: could not write $OWNMARK; if this run is killed, end \"$ANN\" by hand (a rerun will not know it is its own)"
}
end_announce() {
  [ "$ANNOUNCED" = 1 ] || return 0
  ANNOUNCED=0
  # The renewer first (it also stops itself once the gates are gone; this closes the second in between).
  [ -z "$RENEWER" ] || { kill "$RENEWER" 2>/dev/null; wait "$RENEWER" 2>/dev/null; RENEWER=""; }
  local out rc
  out="$(bash "$QUEUE" --announce-end "$ANN" 2>&1)"; rc=$?
  case "$rc:$out" in
    0:*) rm -f "$OWNMARK" 2>/dev/null; printf '%s\n' "$out" ;;
    1:*"no live announcement"*) rm -f "$OWNMARK" 2>/dev/null; echo "promote-run: the queue announcement \"$ANN\" had already lapsed; nothing to end" ;;
    *) printf '%s\n' "$out"; echo "promote-run: could not end the queue announcement \"$ANN\" (it expires on its own; the next promote run ends it); end it with tools/queued-heavy.sh --announce-end \"$ANN\"" ;;
  esac
}
trap '_rc=$?; trap "" INT TERM HUP; end_announce >&2; [ "$VERDICT" = 1 ] || { echo "PROMOTE-UNFINISHED $V: the run ended without a verdict (exit $_rc); read the output above and the site checkout before running it again"; exit 23; }' EXIT
stop()  { verdict "PROMOTE-STOPPED $V: $(one_line "$*")"; exit 22; }
sha_of() { shasum -a 256 | awk '{print $1}'; }
ptr_field() { local x; x="$(sed -n "s/.*\"$1\": *\"\\([^\"]*\\)\".*/\\1/p")"; printf "%s" "${x%%$'\n'*}"; }   # first match; no early reader under pipefail (#8195)
starts() { case "$1" in "$2"*) return 0 ;; *) return 1 ;; esac; }
tree_names_v() { [ "$(ptr_field version < "$SITE/dist/$1" 2>/dev/null)" = "$V" ]; }
promote_subject="$V: promote to prod"
# kosmos#11337: the Claude Code version a board may move to. Echoes "x.y.z" for an exact {"version":"x.y.z"} with at
# most one trailing newline, nothing otherwise. Only a regular file is read, and only its first 65 bytes: a valid body
# is far shorter, so a 65th byte can only make it fail.
cp_version() { local raw nl=0 body n; [ -f "$1" ] || return 1; raw="$(head -c 65 -- "$1" 2>/dev/null; printf x)"; raw="${raw%x}"
  [ "${raw: -1}" = $'\n' ] && nl=1; raw="${raw%$'\n'}"
  [[ "$raw" =~ ^\{\"version\":\"(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\"\}$ ]] || return 1
  body="{\"version\":\"${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.${BASH_REMATCH[3]}\"}"
  n="$(wc -c < "$1" | tr -d ' ')"; [ "$n" = "$(( ${#body} + nl ))" ] || return 1   # a byte the shell dropped (a NUL) still counts
  printf '%s' "${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.${BASH_REMATCH[3]}"; }
cp_lower() { local a b i; IFS=. read -r -a a <<< "$1"; IFS=. read -r -a b <<< "$2"   # is $1 lower than $2?
  for i in 0 1 2; do [ "${a[$i]}" -lt "${b[$i]}" ] && return 0; [ "${a[$i]}" -gt "${b[$i]}" ] && return 1; done; return 1; }
# Writes and stages dist/claude-passed.json when --claude-passed names a version to publish (returns 0); otherwise says
# why in one line and returns 1. It never stops the promote.
claude_passed() {
  local want have t
  [ -n "$CP" ] || return 1
  [ ! -d "$SITE/dist/claude-passed.json" ] || { echo "claude-passed: dist/claude-passed.json is a directory; left as it is"; return 1; }
  want="$(cp_version "$CP")" || { echo "claude-passed: $CP is missing, unreadable or not exactly {\"version\":\"x.y.z\"}; the published dist/claude-passed.json is left as it is"; return 1; }
  # have stays empty when nothing is published, so the elif below compares only a version that was read.
  if [ -e "$SITE/dist/claude-passed.json" ] && ! have="$(cp_version "$SITE/dist/claude-passed.json")"; then
    have="an unreadable copy"
  elif [ -n "${have:-}" ]; then
    [ "$want" = "$have" ] && { echo "claude-passed: $want is already the published version"; return 1; }
    if cp_lower "$want" "$have" && [ "$CPLOWER" = 0 ]; then
      echo "claude-passed: $want is lower than the published $have; left as it is (--claude-passed-lower publishes a lower one)"; return 1
    fi
  fi
  # The temp file sits in the site's git dir, beside dist/ on the same disk (so the mv is atomic) and outside the tree.
  t="$(mktemp "$(git -C "$SITE" rev-parse --absolute-git-dir)/claude-passed.XXXXXX")" || { echo "claude-passed: could not make a temp file; left as it is"; return 1; }
  printf '{"version":"%s"}\n' "$want" > "$t" && mv -f "$t" "$SITE/dist/claude-passed.json" && git -C "$SITE" add -- dist/claude-passed.json \
    || { rm -f "$t"; git -C "$SITE" checkout -q HEAD -- dist/claude-passed.json 2>/dev/null || rm -f "$SITE/dist/claude-passed.json"
         echo "claude-passed: could not write dist/claude-passed.json; left as it is"; return 1; }
  echo "claude-passed: publishing $want (was ${have:-none})"; CPOUT="$want"; return 0
}
promote_trailer="Promote-Run: $V ${MSHA:0:8}"   # marks a pointer commit this script made (a hand-made one has the same subject)
REPO="$(cd "$HERE/.." && pwd)"

echo "promote-run $V start $(date '+%Y-%m-%d %H:%M:%S %Z'); approval: $APPROVAL"
echo "tools: $HERE ($(git -C "$HERE" rev-parse --short HEAD 2>/dev/null || echo 'not a git checkout')); site: $SITE; log: $LOG"

# ---- the site-deploy hold (kosmos#6305): the backstop must not deploy site main while this pushes and deploys ----
hold_is_set() {   # prints why not, returns 1, when the hold cannot be read or is not set
  local holds; holds="$("${HOLD[@]}" 2>&1)" || { echo "could not read the variables of the site's GitHub repo (${SITE_REPO:-its origin is not a github.com URL}) to see SITE_DEPLOY_HOLD: $holds"; return 1; }
  # Set, and naming this version: a hold left over from an earlier promote does not count.
  [ "$(printf '%s\n' "$holds" | awk -F'\t' -v v="$V" '$1 == "SITE_DEPLOY_HOLD" { k = split($2, w, /[^0-9.]+/); for (i = 1; i <= k; i++) if (w[i] == v) n++ } END { print n + 0 }')" != 0 ] \
    || { echo "SITE_DEPLOY_HOLD is not set for $V. Set it first: gh variable set SITE_DEPLOY_HOLD --repo $SITE_REPO --body \"promoting $V\" (docs/releasing.md)"; return 1; }
}
why="$(hold_is_set)" || stop "$why"
[ "$(git -C "$SITE" symbolic-ref --quiet --short HEAD 2>/dev/null)" = main ] \
  || stop "the site checkout is not on main (deploy-site.sh refuses to publish from anything else, #3073)"

# ---- the site checkout: back to what origin serves (docs/releasing.md "Before any promote") ----
git -C "$SITE" fetch -q origin || stop "could not fetch the site"
if ! git -C "$SITE" diff --quiet -- versions.html 2>/dev/null; then
  # A cut leaves versions.html edited. Throw that edit away only when origin already carries V's entry.
  git -C "$SITE" show origin/main:versions.html 2>/dev/null | grep -c "id=\"v${V//./-}\"" >/dev/null \
    || stop "the site's versions.html is edited and origin's has no v${V//./-} entry; not throwing away what may be a real edit"
  echo "throwing away this local edit to versions.html (origin carries the v${V//./-} entry):"; git -C "$SITE" --no-pager diff -- versions.html
  git -C "$SITE" checkout -q -- versions.html
fi
[ -z "$(git -C "$SITE" status --porcelain)" ] || { git -C "$SITE" status --short; stop "the site checkout is not clean (listed above)"; }
git -C "$SITE" merge -q --ff-only origin/main \
  || stop "the site checkout cannot fast-forward to origin's main (if an earlier run's pointer commit was refused because origin moved, rebase that one commit onto origin/main by hand, then run again)"
# The push below sends every local commit to the production site, so nothing may be ahead of origin except one
# pointer commit an earlier run of this script made and could not push.
ahead="$(git -C "$SITE" rev-list --count origin/main..HEAD)" || stop "could not count site commits ahead of origin"
if [ "$ahead" != 0 ]; then
  # grep -c prints 0 and exits 1 when nothing else is there; only the printed count is used (no set -e here).
  extra="$(git -C "$SITE" diff --name-only origin/main..HEAD | grep -cvE '^(dist/latest\.json|dist/latest-linux\.json|dist/claude-passed\.json|setup|setup\.sha256)$')"
  # A carried dist/claude-passed.json must still read as a version (checked below), and is compared with origin's again
  # after the commit checks: a commit rebased by hand onto a newer origin may now carry a lower one.
  CPD="$(git -C "$SITE" diff --name-only origin/main..HEAD -- dist/claude-passed.json)"
  [ "$ahead" = 1 ] && [ "$extra" = 0 ] && { [ -z "$CPD" ] || CPOUT="$(cp_version "$SITE/dist/claude-passed.json")"; } && starts "$(git -C "$SITE" log -1 --format=%s)" "$promote_subject" \
    && git -C "$SITE" log -1 --format=%B | grep -cxF "$promote_trailer" >/dev/null && tree_names_v latest.json \
    || { git -C "$SITE" log --oneline origin/main..HEAD; stop "the site checkout has $ahead commit(s) not on origin (listed above); the promote would push them to production"; }
  if [ -n "$CPD" ] && [ "$CPLOWER" = 0 ]; then
    ot="$(mktemp "$(git -C "$SITE" rev-parse --absolute-git-dir)/claude-passed-origin.XXXXXX")" || stop "could not make a temp file to read origin's dist/claude-passed.json"
    git -C "$SITE" show origin/main:dist/claude-passed.json > "$ot" 2>/dev/null; ov="$(cp_version "$ot")"; rm -f "$ot"
    [ -z "$ov" ] || ! cp_lower "$CPOUT" "$ov" \
      || stop "the unpushed promote commit carries dist/claude-passed.json naming $CPOUT, lower than origin's $ov (--claude-passed-lower pushes it on purpose)"
  fi
  echo "one unpushed '$promote_subject' commit from an earlier run: it is pushed below${CPD:+, with dist/claude-passed.json naming $CPOUT}"
elif [ "$(git -C "$SITE" diff --name-only HEAD~1 HEAD -- dist/claude-passed.json 2>/dev/null)" ] \
  && starts "$(git -C "$SITE" log -1 --format=%s)" "$promote_subject" && git -C "$SITE" log -1 --format=%B | grep -cxF "$promote_trailer" >/dev/null \
  && CPOUT="$(cp_version "$SITE/dist/claude-passed.json")"; then
  CPD=pushed   # an earlier run pushed its pointer commit carrying the file; sets only CPD and CPOUT, which the lines read
fi

# ---- the approved bytes, read from the commit that published V on staging (kosmos#7005) ----
git -C "$SITE" merge-base --is-ancestor "$NC" origin/main 2>/dev/null || stop "site commit $NC is not on origin's main"
NP="$(git -C "$SITE" show "$NC:dist/latest-staging.json" 2>/dev/null)" || stop "$NC has no dist/latest-staging.json"
[ "$(printf '%s' "$NP" | ptr_field version)" = "$V" ] || stop "$NC's staging pointer does not name $V"
starts "$(printf '%s' "$NP" | ptr_field sha256)" "$MSHA" || stop "$NC's staging pointer sha256 does not start $MSHA"
starts "$(printf '%s' "$NP" | ptr_field setup_sha256)" "$SSHA" || stop "$NC's staging pointer setup_sha256 does not start $SSHA"
starts "$(git -C "$SITE" show "$NC:setup-staging" 2>/dev/null | sha_of)" "$SSHA" || stop "$NC:setup-staging does not hash to $SSHA"
T="$SITE/dist/kosmos-$V-arm64.tar.gz"
[ -f "$T" ] || stop "$T is missing (gitignored: fetch it from the served host, docs/releasing.md)"
starts "$(sha_of < "$T")" "$MSHA" || stop "$T does not hash to $MSHA"
LP="$(git -C "$SITE" show "$NC:dist/latest-linux-staging.json" 2>/dev/null)" || stop "$NC has no dist/latest-linux-staging.json"
[ "$(printf '%s' "$LP" | ptr_field version)" = "$V" ] || stop "$NC's Linux staging pointer does not name $V"
starts "$(printf '%s' "$LP" | ptr_field sha256)" "$LSHA" || stop "$NC's Linux staging pointer sha256 does not start $LSHA"
LT="$SITE/dist/kosmos-$V-linux-x64.tar.gz"
[ -f "$LT" ] || stop "$LT is missing (gitignored: fetch the approved Linux tarball from the served host, as for the Mac one, docs/releasing.md)"
starts "$(sha_of < "$LT")" "$LSHA" || stop "$LT does not hash to $LSHA"
echo "approved bytes on disk and in $NC: Mac $MSHA, Linux $LSHA, installer $SSHA"

# ---- the promote, with its gates ----
unfinished() { verdict "PROMOTE-UNFINISHED $V: $(one_line "$*") (dist/latest.json names $V in $SITE; finish by hand, docs/releasing.md)"; exit 23; }
if tree_names_v latest.json && [ "$ahead" = 0 ]; then
  # origin's main already names V. Skip the gates only if a run of this script committed that pointer.
  git -C "$SITE" log -1 --format=%B -- dist/latest.json | grep -cxF "$promote_trailer" >/dev/null \
    || stop "origin's dist/latest.json already names $V, but the last commit to it was not made by this script (no '$promote_trailer'), so no recorded run passed the gates for it. Check how it got there by hand."
fi
if tree_names_v latest.json; then
  # The gates are skipped only for this approval: the commit that wrote the pointer records the approval it ran under.
  git -C "$SITE" log -1 --format=%B -- dist/latest.json | grep -cxF "Approval: $APPROVAL" >/dev/null \
    || stop "dist/latest.json already names $V, but the commit that wrote it does not carry 'Approval: $APPROVAL', so it was not made under this approval. Check how it got there by hand."
  echo "dist/latest.json already names $V (an earlier run promoted it): not running the gates again" > "$LOG"; rc=0
else
  args=("$SITE" ${PORT:+"$PORT"} --version "$V" --sha "$MSHA" --commit "$NC")
  [ "$FORCE" = 0 ] || args+=(--force --hand-check "$HAND")
  # kosmos#10628: hold the queue for the gates, for queued-heavy.sh's default 50 min (under relay CI's 60-min job limit;
  # once the agent-spawn gate holds the machine claim, the claim keeps other runs out whatever the announcement does).
  if [ -f "$QUEUE" ]; then
    announce_once() {
      ann_out="$(bash "$QUEUE" --announce "$ANN" 2>&1)"; ann_rc=$?
      [ -z "$ann_out" ] || printf '%s\n' "$ann_out"
      live="$(printf '%s\n' "$ann_out" | sed -n 's/.*NOT announced: "\(.*\)" is announced until.*/\1/p' | head -n 1)"
    }
    announce_once
    # Another live label that an earlier run of this script left (a kill -9 or a reboot, another version): end it, once.
    old_v="${live#promote }"
    if [ "$ann_rc" = 6 ] && [ "$live" != "$old_v" ] && [ "$live" != "$ANN" ] \
       && case "$old_v" in *[!0-9A-Za-z.-]*|'') false ;; *) true ;; esac && [ "$(mark_state "$MDIR/announced-$old_v")" = leftover ]; then
      echo "promote-run: \"$live\" was left by an earlier run of this script; ending it first"
      old_out="$(bash "$QUEUE" --announce-end "$live" 2>&1)"; old_rc=$?; [ -z "$old_out" ] || printf '%s\n' "$old_out"
      case "$old_rc:$old_out" in 0:*|1:*"no live announcement"*) rm -f "$MDIR/announced-$old_v" 2>/dev/null; announce_once ;; esac
    fi
    if [ "$ann_rc" = 0 ]; then
      export KOSMOS_ANNOUNCED_RUN="$ANN"
      case "$ann_out" in
        *"(extended)"*)
          case "$(mark_state "$OWNMARK")" in
            leftover) ANNOUNCED=1; echo "promote-run: \"$ANN\" was left by an earlier run of this script; this run ends it" ;;
            running) stop "another run of promote-run.sh for $V is still running on this machine and holds \"$ANN\" (its pids are in $OWNMARK). Two promotes of one version at once would end the hold under each other: let that one finish, or stop it, and run this again" ;;
            *) rm -f "$OWNMARK" 2>/dev/null; echo "promote-run: \"$ANN\" was already announced here; it is left for whoever announced it to end" ;;
          esac ;;
        *) ANNOUNCED=1 ;;
      esac
      [ "$ANNOUNCED" = 1 ] && write_mark
    elif [ "$ann_rc" = 6 ]; then
      # Another label is live: the gates' queued steps would wait behind it, unless this run carries that label.
      [ -n "$live" ] && [ "${KOSMOS_ANNOUNCED_RUN:-}" = "$live" ] \
        || stop "\"${live:-another run}\" is announced on this machine (tools/queued-heavy.sh), so the gates would wait behind it. End it (tools/queued-heavy.sh --announce-end \"${live:-<its label>}\") or, if this promote is that run, start it with KOSMOS_ANNOUNCED_RUN=\"${live:-<its label>}\""
      echo "promote-run: \"$live\" is announced here and this run carries it; the gates run under it"
    else
      echo "promote-run: the queue is NOT held behind this promote (queued-heavy.sh --announce exited $ann_rc); the gates run anyway"
    fi
  else
    echo "promote-run: no $QUEUE, so the queue is NOT held behind this promote; the gates run anyway"
  fi
  echo "== promote-channel.sh ${args[*]}: the gates can take 30 minutes or more and print nothing here until they end (full output: $LOG) =="
  # In the background so its pid goes in the marker (a kill -9 of this wrapper alone leaves it running, and its hold
  # must not be ended under it). A non-interactive bash starts a background job with INT and QUIT ignored, which
  # promote-channel.sh could then not trap (its Ctrl-C handling): perl puts them back to default before the exec.
  # INT, TERM and HUP to this wrapper are passed on to it and waited for.
  _restore=(); command -v perl >/dev/null 2>&1 && _restore=(perl -e '$SIG{INT}="DEFAULT"; $SIG{QUIT}="DEFAULT"; exec @ARGV or exit 127' --)
  # The traps first, so a signal between the start and the traps cannot skip the pass-on (an empty GPID is harmless).
  GPID=""
  pass_on() { [ -z "$GPID" ] || { [ "$1" = INT ] || kill -"$1" "$GPID" 2>/dev/null; wait "$GPID" 2>/dev/null; }; exit "$2"; }
  trap 'pass_on INT 130' INT; trap 'pass_on TERM 143' TERM; trap 'pass_on HUP 129' HUP
  ${_restore[@]+"${_restore[@]}"} "${CHANNEL[@]}" "${args[@]}" > "$LOG" 2>&1 &   # bash 3.2: an empty array under set -u
  GPID=$!
  if [ "$ANNOUNCED" = 1 ]; then
    write_mark
    # While the gates run the announcement is renewed every 10 min: only the agent-spawn gate holds the machine claim,
    # so gates past 50 min would otherwise run unheld. It renews only an announcement that is still ours (one a person
    # ended on purpose stays ended), stops when this wrapper or the gates are gone, and on a TERM stops at once while
    # it sleeps but finishes a renewal it is in (so none lands after the end). Short sleeps and no inherited output: a long sleep would hold
    # this run's stdout open for a caller reading it to the end.
    every="${KOSMOS_PROMOTE_RUN_RENEW:-600}"; case "$every" in ''|*[!0-9]*|0) every=600 ;; esac
    wpid=$$; step=5; [ "$every" -ge 5 ] || step="$every"
    afile="${KOSMOS_RUN_MARKER_DIR:-$HOME/.cache/kosmos-run-markers}/release-announce"   # cut-guard.sh _kosmos_marker_dir
    ( trap 'kill "$slp" 2>/dev/null; exit 0' TERM; n=0; slp=""
      while sleep "$step" & slp=$!; wait "$slp"; do
        kill -0 "$wpid" 2>/dev/null && kill -0 "$GPID" 2>/dev/null || exit 0
        n=$((n + step)); [ "$n" -ge "$every" ] || continue; n=0
        [ "$(sed -n 1p "$afile" 2>/dev/null)" = "$ANN" ] || exit 0
        bash "$QUEUE" --announce "$ANN" >/dev/null 2>&1 && printf '%s %s %s\n' "$(date +%s)" "$wpid" "$GPID" > "$OWNMARK"
      done ) < /dev/null > /dev/null 2>&1 &
    RENEWER=$!
  fi
  wait "$GPID"; rc=$?
  trap - INT TERM HUP
  end_announce
  grep -E "gate (PASSED|FAILED|could not run|could not tell)|HOLD|REFUSING|forced|--force was given|Linux check" "$LOG"
  tail -n 6 "$LOG"
fi
echo "PROMOTE-GATES rc=$rc"
last_line() { one_line "$(grep -v '^[[:space:]]*$' "$LOG" | tail -n 1)"; }
hold_line() { local l; l="$(grep -E "HOLD|PARTIAL" "$LOG" | tail -n 1)"; [ -n "$l" ] && one_line "$l" || last_line; }
case "$rc" in
  0) ;;
  2|3) tree_names_v latest.json && unfinished "promote-channel exited $rc after writing the pointer: $(last_line)"
       verdict "PROMOTE-HELD $V: $(hold_line)"; exit 20 ;;
  *)   tree_names_v latest.json && unfinished "promote-channel exited $rc after writing the pointer: $(last_line)"
       verdict "PROMOTE-REFUSED $V (promote-channel rc=$rc): $(last_line)"; exit 21 ;;
esac

# ---- commit the pointers, push, deploy ----
tree_names_v latest.json || { verdict "PROMOTE-REFUSED $V: promote-channel exited 0 but dist/latest.json does not name $V"; exit 21; }
[ -f "$HERE/lib/setup-floor.sh" ] || unfinished "tools/lib/setup-floor.sh is missing beside this script, so the setup floor cannot be checked"
( . "$HERE/lib/setup-floor.sh" && kosmos_setup_floor_tree_ok "the site about to be committed for the $V promote" "$SITE" ) \
  || unfinished "the setup floor refuses the promoted site"
echo "FLOOR-OK"
# The files about to be pushed are byte for byte the staging files of the approved commit $NC (promote-channel.sh
# copies them unchanged), whether the gates ran now or an earlier run's commit wrote them.
for pair in dist/latest-staging.json:dist/latest.json dist/latest-linux-staging.json:dist/latest-linux.json \
            setup-staging:setup setup-staging.sha256:setup.sha256; do
  cmp -s <(git -C "$SITE" show "$NC:${pair%%:*}" 2>/dev/null) "$SITE/${pair#*:}" \
    || unfinished "${pair#*:} is not byte for byte $NC:${pair%%:*}, the approved file"
done
F=(dist/latest.json dist/latest-linux.json)
git -C "$SITE" diff --quiet -- setup setup.sha256 || F+=(setup setup.sha256)
if git -C "$SITE" diff --quiet HEAD -- "${F[@]}"; then
  # An earlier run committed the pointers (and may have pushed and deployed them), so a file committed now could reach
  # origin without being deployed with them. It goes out only with the pointers.
  if [ -n "$CPD" ]; then echo "claude-passed: the earlier run's commit carries $CPOUT, which goes out with the pointers${CP:+; the file given now is not used}"
  elif [ -n "$CP" ]; then echo "claude-passed: the pointers were committed by an earlier run, so dist/claude-passed.json is left as it is"; fi
  echo "pointers already committed"
else
  claude_passed && F+=(dist/claude-passed.json)
  git -C "$SITE" add -- "${F[@]}" && git -C "$SITE" commit -q -m "$promote_subject (${F[*]})" -m "Approval: $APPROVAL" -m "$promote_trailer" -- "${F[@]}" \
    || unfinished "could not commit the pointers"
fi
why="$(hold_is_set)" || unfinished "$why (it was set when this run started; nothing is pushed while it is not)"
git -C "$SITE" push -q origin HEAD:main \
  || unfinished "could not push the pointer commit (if origin moved, rebase that one commit onto origin/main by hand, then run again)"
echo "pointer commit on origin: $(git -C "$SITE" rev-parse --short HEAD)"
( cd "$REPO" && KOSMOS_SITE="$SITE" KOSMOS_REPO="$REPO" "${DEPLOY[@]}" ) > "$DLOG" 2>&1; drc=$?
tail -n 8 "$DLOG"
echo "DEPLOY rc=$drc (full output: $DLOG)"
if [ "$drc" != 0 ]; then
  # deploy-site.sh refuses when the committed latest.json already equals what is live: an earlier run deployed it.
  grep -c 'already equals LIVE' "$DLOG" >/dev/null \
    && { verdict "PROMOTE-DONE $V: already live (deploy-site.sh found the committed pointer live, so this run checked no served bytes and published no release notes). Verify the served bytes (/verify-release); if an earlier deploy failed after uploading, its release notes were not published (tools/post-release-notes.sh $V --publish, docs/releasing.md).${CPOUT:+ dist/claude-passed.json naming $CPOUT was pushed but NOT deployed by this run: it goes live with the next site deploy (deploy-site.sh), so check the served copy after that.} Then clear SITE_DEPLOY_HOLD."; exit 0; }
  unfinished "deploy-site.sh --promote exited $drc (an rc 1 on the alias .sha256 line can be a stale read, and an rc 75 means a live pointer changed while it ran, often the site's own deploy of this push: measure from outside, then run this again, which reports DONE if it is live)"
fi
verdict "PROMOTE-DONE $V: promoted, committed $(git -C "$SITE" rev-parse --short HEAD), deployed. Verify the served bytes (/verify-release)${CPOUT:+ and that the served dist/claude-passed.json names $CPOUT} before saying so, then clear SITE_DEPLOY_HOLD."
