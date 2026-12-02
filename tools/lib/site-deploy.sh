#!/bin/bash
# The tree a site deploy publishes: the COMMITTED site plus the release
# artifacts the release owns, by name, and nothing else (#649).
#
# ⚠️ WHY. release.sh deployed the shared site checkout's WORKING TREE, so a
# cut published whatever anybody had uncommitted there (a half-edited
# homepage, a stray file). It fired twice during the 0.5.22 cut and was
# caught by hand. And the gitignored release artifacts (tarballs, the pkg
# triple) reached production ONLY through that accident. This turns the
# accident into a decision: `git archive HEAD` for the pages, then each
# artifact class copied in by an explicit pattern, and a manifest that
# says what was carried and what was left behind. A file that is neither
# committed nor in a named class does not ship, whatever the working tree
# holds.
#
# What is carried, and why each is named:
#   dist/*.tar.gz + .sha256   the bundles: the current versioned pair (what
#                             installers prefer), the plain pair (older
#                             installers), the tmux pair, and every earlier
#                             versioned pair still on disk, because a
#                             latest.json read seconds before a deploy can
#                             still ask for the version it named. Pruning old
#                             versions is a separate decision, not this one.
#   dist/Kosmos.pkg, .sha256, .inputs   the installer package triple (#638)
#   dist/Kosmos-staging.pkg, .sha256, .inputs   a staging cut's triple (#8167)
#   .vercel/                  the project link the CLI deploys to
# Everything else comes from the commit.
#
# Two things a reader should know:
#   git archive honours export-ignore in .gitattributes / .git/info/attributes.
#   The site has neither today; one would drop committed files from the deploy
#   with no manifest entry (status is clean for committed files).
#   The Vercel CLI reads <cwd>/.git for a deployment's git metadata (commit,
#   author, dirty flag). The export has no .git, so the dashboard's Source
#   column is empty for these deploys; the manifest's "pages: commit" line
#   in the release log is the link from a deployment to its commit.
#
# Usage: source, then `site_deploy_export <site-checkout> <out-dir> [commit]`.
# The commit defaults to HEAD; the release passes the sha it pushed in 7b (read
# before the push, pushed by name),
# because the site checkout is shared and a commit can land between the push
# and the archive, and that one would ship unpushed.
# Prints a manifest; returns 0 on an export ready to deploy, 1 on a refusal
# (not a git checkout, no project link, archive failed, a partial pkg triple,
# the working tree could not be listed), never a partial tree that reads as
# ready.
_SITE_NL="$(printf '\nx')"; _SITE_NL="${_SITE_NL%x}"
_SITE_CARRIED=""
# kosmos#6738: the site's admin view decides "a version not yet served" from api/_servedversions.js, a table the site's
# tools/served-versions.sh builds from the git history of dist/latest*.json. Nothing rebuilt it when a pointer moved,
# so a just-released version counted as served from the table's last row on, and its release-test pings as real
# installs. This rebuilds it INSIDE THE EXPORT from the history of the very commit being deployed, so every deploy
# (a release, deploy-site.sh, a promote) serves a table that includes its own pointers. A commit cannot record
# itself, which is why this is not done as a commit. It never writes the shared site checkout: the generator runs
# from the export with the site's own .git named by GIT_DIR, and writes the export's copy. A commit from before the
# generator existed has none, and keeps its table. A generator that fails WARNS and leaves the committed table in
# place: a stale admin count is not a reason to refuse a deploy. Known limit (the site generator's, not this): a row's
# time is the pointer's COMMIT time, so a pointer committed hours before its deploy counts as served from the commit.
_site_served_versions() {
  # Review 2: safe under a caller's `set -e` on every line (a bare call, or inside $(...)): each command that can exit
  # non-zero for an expected reason (grep -c counting 0, a failed cp, mktemp) is guarded, so this can only ever warn.
  local site="$1" out="$2" sha="$3" gd tab tmp rows want lost grc=0 why
  tab="$out/api/_servedversions.js"   # its own line: bash expands every word of one `local` before assigning any (set -u)
  _SITE_SERVED_REBUILT=0
  [ -f "$out/tools/served-versions.sh" ] || return 0
  gd="$(git -C "$site" rev-parse --absolute-git-dir 2>/dev/null)" || { echo "   ⚠️ served-versions table NOT rebuilt (cannot find $site's .git); the committed one ships" >&2; return 0; }
  # Review 1: the committed table is kept aside and comes back on ANY doubt (a failed run, or fewer rows than it had:
  # a shallow clone's short history would otherwise turn older versions' real installs into "pre-release"), so this
  # never ships a worse table than the commit's, whatever the generator writes in place before it fails.
  tmp="$(mktemp -d "$out.served.XXXXXX" 2>/dev/null)" || { echo "   ⚠️ served-versions table NOT rebuilt (no temp dir beside $out); the committed one ships" >&2; return 0; }
  if [ -f "$tab" ]; then cp -p "$tab" "$tmp/keep" 2>/dev/null || { rm -rf "$tmp"; echo "   ⚠️ served-versions table NOT rebuilt (could not keep the committed one aside); the committed one ships" >&2; return 0; }; fi
  want="$(grep -c "^  \['" "$tmp/keep" 2>/dev/null || true)"; want="${want:-0}"
  rm -f "$tab"   # review 4: so a run that exits 0 without writing cannot pass as a rebuild of the commit's own table
  GIT_DIR="$gd" bash "$out/tools/served-versions.sh" "$sha" >/dev/null 2>"$tmp/err" || grc=$?
  rows="$(grep -c "^  \['" "$tab" 2>/dev/null || true)"; rows="${rows:-0}"
  # Review 5: EVERY committed row must still be there, not just as many rows: a cut-off history could drop the oldest
  # rows and add as many new ones, and those dropped rows are exactly the versions whose installs would turn "pre-release".
  lost=0; [ -f "$tmp/keep" ] && [ -f "$tab" ] && lost="$(grep "^  \['" "$tmp/keep" | grep -cvxFf "$tab" 2>/dev/null || true)"; lost="${lost:-0}"
  # Review 3: a whole module (its opening and its closing line), not just a header, or the admin API would fail to parse.
  if [ "$grc" = 0 ] && grep -q '^export const SERVED' "$tab" 2>/dev/null && grep -q '^]);$' "$tab" 2>/dev/null && [ "$rows" -ge "$want" ] && [ "$lost" = 0 ]; then
    _SITE_SERVED_REBUILT=1
    echo "   rebuilt api/_servedversions.js from the history of $(printf '%.8s' "$sha") ($rows rows; the commit had $want)"
  else
    # The reason is read from what the generator left, BEFORE the committed table is put back over it.
    if [ "$grc" != 0 ]; then why="the generator failed, exit $grc: $( [ -s "$tmp/err" ] && tail -1 "$tmp/err" || echo 'no message')"
    elif ! grep -q '^export const SERVED' "$tab" 2>/dev/null || ! grep -q '^]);$' "$tab" 2>/dev/null; then why="the generator wrote no whole table"
    elif [ "$rows" -lt "$want" ]; then why="it gave $rows rows, fewer than the commit's $want"
    else why="$lost of the commit's rows are missing from it"; fi
    if [ -f "$tmp/keep" ]; then cp -p "$tmp/keep" "$tab" 2>/dev/null || true; else rm -f "$tab"; fi
    echo "   ⚠️ served-versions table NOT rebuilt ($why); the committed one ships" >&2
  fi
  rm -rf "$tmp"
  return 0
}

site_deploy_export() {
  local site="${1:?site_deploy_export needs the site checkout}" out="${2:?site_deploy_export needs an output dir}" want="${3:-HEAD}"
  local head f n bytes tarf _pn _pkg_carried
  git -C "$site" rev-parse --verify HEAD >/dev/null 2>&1 || { echo "site_deploy_export: $site is not a git checkout with a HEAD" >&2; return 1; }
  [ -f "$site/.vercel/project.json" ] || { echo "site_deploy_export: no .vercel/project.json in $site; the CLI would not know the project" >&2; return 1; }
  head="$(git -C "$site" rev-parse --verify "$want^{commit}" 2>/dev/null)" || { echo "site_deploy_export: $want is not a commit in $site" >&2; return 1; }
  mkdir -p "$out" || return 1
  [ -z "$(ls -A "$out")" ] || { echo "site_deploy_export: $out is not empty; refusing to export into it" >&2; return 1; }
  _SITE_CARRIED="$_SITE_NL"
  # The committed tree, exactly. git archive reads the commit, never the
  # working tree, so a half-edited page ships as it was committed.
  # ⚠️ ARCHIVED TO A FILE AND GIT'S OWN STATUS TESTED, not a pipe: in a caller
  # without pipefail, `git archive | tar -x` on a failing git gave tar an
  # empty stream, tar exited 0, and the export was an empty site that read
  # as ready (measured). This function's promise has to hold on its own.
  # ⚠️ EVERY REFUSAL FROM HERE ON REMOVES $out: a half-extracted export that
  # a caller could deploy is worse than none.
  # The temp archive sits BESIDE $out (under BUILD_ROOT in the release), not
  # in the shared TMPDIR: a stale one there from an interrupted cut made an
  # unrelated suite run red (measured).
  tarf="$(mktemp "$out.archive.XXXXXX")" || { rm -rf "$out"; return 1; }
  if ! git -C "$site" archive --format=tar "$head" > "$tarf"; then echo "site_deploy_export: git archive of $head failed" >&2; rm -f "$tarf"; rm -rf "$out"; return 1; fi
  if ! tar -x -C "$out" -f "$tarf"; then echo "site_deploy_export: could not extract the archive of $head" >&2; rm -f "$tarf"; rm -rf "$out"; return 1; fi
  rm -f "$tarf"
  # kosmos#6620: the pointer-freeze marker is for the tools, not the public: its reason may name a live incident.
  # Removed before the served-versions table is written (kosmos#6738), so the table never lists it.
  rm -f "$out/dist/POINTER_FROZEN"
  _site_served_versions "$site" "$out" "$head"
  # The named artifact classes, from the working tree, because that is
  # where the release puts them and git does not carry them.
  mkdir -p "$out/dist" "$out/.vercel"
  # Hard links where the volume allows (the tarball set is ~940 MB and grows
  # ~50 MB a release; this Mac lost 5 GiB to one night of copies), cp otherwise.
  n=0; bytes=0
  for f in "$site"/dist/*.tar.gz "$site"/dist/*.tar.gz.sha256; do
    [ -f "$f" ] || continue
    _site_carry_allowed "$site" "dist/${f##*/}" || { rm -rf "$out"; return 1; }
    _site_carry "$f" "$out/dist/" || { rm -rf "$out"; return 1; }
    _SITE_CARRIED="${_SITE_CARRIED}dist/${f##*/}${_SITE_NL}"
    n=$((n+1)); bytes=$((bytes + $(wc -c < "$f" | tr -d ' ')))
  done
  echo "   carried: $n bundle files ($bytes bytes) from dist/*.tar.gz and .sha256 (top level of dist/ only)"
  # The pkg triple is one unit: a pkg without its checksum or its inputs
  # sidecar is what 9c reds on, ten minutes later. The release's 3c writes
  # all three before this runs; a partial set here means something else put
  # a pkg in the site dist, and that is a refusal, not a carry.
  # kosmos#8167: two names, each its own triple. Kosmos.pkg is the one the Download button serves (a prod
  # cut or a promote writes it); Kosmos-staging.pkg is a staging cut's (tools/lib/pkg-inputs.sh,
  # PKG_ALL_NAMES). Each is carried whole or not at all, and a site dist with neither carries no pkg.
  _pkg_carried=""
  for _pn in Kosmos.pkg Kosmos-staging.pkg; do
    [ -f "$site/dist/$_pn" ] || continue
    for f in "$_pn.sha256" "$_pn.inputs"; do
      [ -f "$site/dist/$f" ] || { echo "site_deploy_export: dist/$_pn is present without dist/$f; the triple deploys whole or not at all. Inside a cut, 3c publishes all three before this runs; by hand, run the release or remove the orphan pair." >&2; rm -rf "$out"; return 1; }
    done
    # COPIED, not linked: 9c compares the served pkg to this copy after the
    # deploy, and a hard link would follow an in-place overwrite of the
    # shared dist (3c's own copy is one; a concurrent cut is another) and re-aim
    # 9c at bytes this cut never deployed (measured: link count 2, new bytes
    # on both). The triple is about 115 KB; the link only earns its keep on the
    # tarball set, whose served copy 9b compares against the frozen tree.
    for f in "$_pn" "$_pn.sha256" "$_pn.inputs"; do
      _site_carry_allowed "$site" "dist/$f" || { rm -rf "$out"; return 1; }
      cp "$site/dist/$f" "$out/dist/" || { rm -rf "$out"; return 1; }; _SITE_CARRIED="${_SITE_CARRIED}dist/$f${_SITE_NL}"
    done
    echo "   carried: the pkg triple ($_pn, .sha256, .inputs)"
    _pkg_carried="$_pkg_carried $_pn"
  done
  [ -n "$_pkg_carried" ] || echo "   carried: no pkg (neither dist/Kosmos.pkg nor dist/Kosmos-staging.pkg is in the site dist)"
  case "$_pkg_carried" in
    *Kosmos-staging.pkg*) case " $_pkg_carried " in *" Kosmos.pkg "*) ;; *) echo "site_deploy_export: WARNING the staging pkg is carried but dist/Kosmos.pkg is not, so this export would drop the Download button's installer (kosmos#8167)" >&2 ;; esac ;;
  esac
  cp -R "$site/.vercel/." "$out/.vercel/" || { rm -rf "$out"; return 1; }
  echo "   carried: .vercel/ (project link)"
  echo "   pages:   commit $head$( [ "${_SITE_SERVED_REBUILT:-0}" = 1 ] && echo ', except api/_servedversions.js (rebuilt from its history, above)')"
  # What the working tree holds that this export does NOT ship, named, so a
  # person who expected a file to go live sees why it did not.
  _site_left_behind "$site" "$out" || { rm -rf "$out"; return 1; }
  # kosmos#1669: mark this directory as a release export.
  #
  # WHY A MARKER AND NOT AN INFERENCE. The 2026-08-31 outage was a production deploy made
  # to publish one source file. It was well-formed, authorised, and did exactly what
  # `vercel deploy --prod` does; it simply ran somewhere that had not carried the binaries,
  # so it replaced the full site with the tracked-only one and took the front door down for
  # about thirteen hours. Nothing refused it and nothing could have, because "is this
  # directory a release export?" was not an answerable question.
  #
  # It is answerable now. This file is the ONLY positive evidence that the carry step ran,
  # so a guard can require it rather than guessing from a path name, which any checkout
  # could imitate.
  #
  # ⚠️ A MISTAKE-GUARD, NOT A SECURITY BOUNDARY. Anyone can create this file. That is the
  # right strength for the failure it addresses: a careful agent doing a reasonable thing
  # in the wrong directory, not an adversary.
  #
  # Best-effort: a failure to write the marker must not fail a release. The guard that
  # consumes it fails toward permitting for the same reason - a check that blocks releases
  # when it breaks is worse than the defect it prevents.
  { printf 'kosmos-release-export\ncommit=%s\nexported=%s\n' \
      "$head" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$out/.kosmos-release-export"
  } 2>/dev/null || true
  echo "   marked:  .kosmos-release-export (commit $head)"
  return 0
}

_site_carry() {   # <file> <dir/>
  ln "$1" "$2" 2>/dev/null || cp "$1" "$2"
}
# May this working-tree file be carried? Two refusals, for every class:
#   tracked by git   a `git add -f` artifact would be overwritten by the
#                    working-tree copy and hidden from the manifest as carried
#                    (a modified tracked artifact shipping silently)
#   newline in name  the carried list is newline-delimited; such a name would
#                    split it and could hide another entry from the manifest
_site_carry_allowed() {   # <site> <relative-path>
  local site="$1" rel="$2"
  case "$rel" in *"$_SITE_NL"*) echo "site_deploy_export: $rel has a newline in its name; refusing to carry it" >&2; return 1;; esac
  if git -C "$site" ls-files --error-unmatch "$rel" >/dev/null 2>&1; then
    echo "site_deploy_export: $rel is tracked by git AND matches a carry pattern; the export would overwrite the committed copy with the working tree's. Untrack it or stop carrying it." >&2; return 1
  fi
  return 0
}

# Every working-tree entry that is not committed and was not CARRIED: modified,
# staged, deleted or untracked files, and ignored files the carry loop did not
# take. Keyed on what was actually carried (_SITE_CARRIED), not on the name
# patterns: an orphan Kosmos.pkg.sha256 with no pkg beside it, or a dotfile
# dist/.x.tar.gz the glob skips, matched the pattern and vanished from the
# manifest while not shipping (measured).
# node_modules, __pycache__ and *.pyc are skipped too: not a named class, but
# .vercelignore's exclusions, and listing them would bury the entries that
# matter. Renames print as "old -> new" as porcelain gives them.
# ⚠️ A FAILED LISTING IS A REFUSAL, and git's own reason is printed. An empty
# answer from a failing git status used to print "left behind: nothing", a
# positive clean-tree claim made from a tool failure.
_site_left_behind() {
  # 🛑 `entry`, NOT `path` (#1621/#1620). zsh TIES `path` to `PATH` as an array,
  # so declaring a scalar `local path` DESTROYS PATH for this function's dynamic
  # scope. Measured: `_site_left_behind:2: command not found: mktemp` on line 2 of
  # this function, before any assignment, because THE DECLARATION ALONE IS ENOUGH.
  # This file is normally EXECUTED under bash, where it is harmless; it bites the
  # agent who sources it into zsh to reuse a helper, which is a reasonable thing
  # to want. The failure reads as a broken machine rather than a broken script.
  # The other three tied names are `cdpath`, `fpath` and `manpath`.
  local site="${1:?}" out="${2:?}" line entry kind any=0 listf errf oldname
  listf="$(mktemp "$out.status.XXXXXX")" || return 1
  errf="$(mktemp "$out.status-err.XXXXXX")" || { rm -f "$listf"; return 1; }
  # -z: NUL-delimited, NEVER quoted. Porcelain v1 without -z C-quotes a name
  # with a space (whatever core.quotePath says) and a non-ASCII name, so a
  # carried "x y.tar.gz" missed the carried list and was printed as left
  # behind while it shipped (measured).
  # ⚠️ WRITTEN TO A FILE AND GIT'S OWN STATUS TESTED, not piped through tr:
  # in a caller without pipefail, tr's 0 hid a failing git status and the
  # function printed "left behind: nothing" (measured). Same rule as the
  # archive above: the promise holds on its own.
  if ! git -C "$site" status --porcelain -z --ignored --untracked-files=all > "$listf" 2>"$errf"; then
    echo "site_deploy_export: could not list the working tree of $site (git status failed: $(tr '\n' ' ' < "$errf"))" >&2; rm -f "$listf" "$errf"; return 1
  fi
  rm -f "$errf"
  while IFS= read -r -d '' line; do
    [ -n "$line" ] || continue
    # porcelain: two status columns, a space, the path (the first column can
    # itself be a space, so this is a cut by position, not by word).
    kind="${line:0:2}"; entry="${line:3}"
    # With -z a rename or copy is TWO records: "R  new" (index) or " R new"
    # (work tree, an intent-to-add), then the bare old name. The old name is consumed here, not re-parsed as a record (that
    # cut its first three characters off and printed a file that does not
    # exist, measured).
    oldname=""
    case "$kind" in R?|C?|?R|?C) IFS= read -r -d '' oldname || oldname="";; esac
    case "$_SITE_CARRIED" in *"${_SITE_NL}${entry}${_SITE_NL}"*) continue;; esac
    case "$entry" in
      .vercel/|.vercel/*) continue;;
      node_modules/*|node_modules|__pycache__/*|*.pyc) continue;;
    esac
    [ "$any" = 1 ] || { echo "   left behind (in the working tree, not in this deploy):"; any=1; }
    case "$kind" in
      '!!') echo "     ignored:   $entry";;
      '??') echo "     untracked: $entry";;
      A?)   echo "     staged, not committed: $entry (does not deploy)";;
      R?|C?|?R|?C) echo "     renamed, not committed: $oldname -> $entry (deploys as committed, under the old name)";;
      ?D|D?) echo "     deleted:   $entry (deploys as committed)";;
      *)    echo "     modified:  $entry (deploys as committed)";;
    esac
  done < "$listf"
  rm -f "$listf"
  [ "$any" = 1 ] || echo "   left behind: nothing (the working tree is the commit plus the named artifacts)"
  return 0
}

# #5471: did a deploy land although the CLI said it failed? `vercel deploy` has twice (0.7.26,
# 0.7.27) uploaded everything, started the production build, then exited non-zero with
# "Error: fetch failed" while polling it, and Vercel finished the build itself a minute later.
# A cut that calls that a failure invites a revert of what is live, or a re-cut that rebuilds a
# cache-immutable tarball name with different bytes. So step 8 asks the served host instead:
# run <check command...> (release.sh passes site_deploy_serves_this_build for this cut's tarball .sha256,
# which only this deploy can serve) up to <tries> times, <wait_s> apart. Returns 0
# on the first pass, 1 if none passes. It decides nothing about WHY the CLI failed: a failed
# upload simply never verifies, and the cut fails as before.
# <tries> must be a whole number of at least 1 (numerically, so "00" is refused: BSD seq counts 1 down to 0
# and would run the check twice), <wait_s> a whole number. release.sh checks its overrides with this
# BEFORE deploying, so a typo is refused while nothing has been deployed.
site_deploy_landed_args_ok() {   # <tries> <wait_s>
  case "$1" in ''|*[!0-9]*|?????*) echo "   KOSMOS_DEPLOY_LANDED_TRIES must be a whole number from 1 to 9999, got '$1'" >&2; return 1 ;; esac
  [ "$((10#$1))" -ge 1 ] || { echo "   KOSMOS_DEPLOY_LANDED_TRIES must be a whole number of at least 1, got '$1'" >&2; return 1; }
  case "$2" in ''|*[!0-9]*|?????*) echo "   KOSMOS_DEPLOY_LANDED_WAIT_S must be a whole number of seconds from 0 to 9999, got '$2'" >&2; return 1 ;; esac
  return 0
}
site_deploy_landed() {   # <tries> <wait_s> <verify command...>
  local tries="$1" wait_s="$2" i
  shift 2
  site_deploy_landed_args_ok "$tries" "$wait_s" || return 1
  tries=$((10#$tries))
  for i in $(seq 1 "$tries"); do
    if "$@"; then return 0; fi
    if [ "$i" -lt "$tries" ]; then echo "   (#5471: not served yet, check $i of $tries; waiting ${wait_s}s)"; sleep "$wait_s"; fi
  done
  return 1
}

# #5471: is the served <name> THIS cut's build? A pointer naming the version proves only that SOME deploy of
# it landed; an earlier attempt at the same version would pass that too. The served <name>.sha256 equal to
# the one this cut wrote beside its own tarball (<local .sha256>) can only come from this cut's upload,
# because no two builds have the same bytes (tools/build-kosmos-bundle.sh, the release manifest comment:
# codesign embeds a timestamp, tar and gzip embed mtimes). A query string keeps a CDN edge from answering
# with a cached copy (the no-cache request header alone is best-effort).
# Returns 0 only when both are read and equal; an unreadable side is "not this build".
site_deploy_serves_this_build() {   # <host> <local .sha256 file> <name>
  local host="$1" local_file="$2" name="$3" mine served
  mine="$(awk 'NR==1 {print $1}' "$local_file" 2>/dev/null)"
  [ -n "$mine" ] || return 1
  served="$(curl -fsS -m 30 -H 'Cache-Control: no-cache' "$host/dist/$name.sha256?landed=$(date +%s)$$" 2>/dev/null | awk 'NR==1 {print $1}')"
  [ -n "$served" ] && [ "$served" = "$mine" ]
}

# kosmos#7711: `vercel deploy` from a cut, surviving the refusal that has cost three cuts their last step. Mortals' sign-in
# is an 8-hour OAuth token the CLI refreshes just before its next request, and the deploy that made that refresh has
# answered "Error: Not authorized" in the same minute, while reads on the new token work. So any refresh is done first by
# `vercel whoami`, whose failure means nothing, and a deploy that exits 1 with those words is tried again
# KOSMOS_VERCEL_RETRY_S apart (default 60), up to KOSMOS_VERCEL_TRIES tries in all (default 4).
# kosmos#9685: with KOSMOS_VERCEL_RETRY_FETCH_FAILED=1 (release.sh's step 8 only), so is one whose output says
# "fetch failed", the CLI's network error. deploy-site.sh does not set it: it has no landed check to tell a late landing.
# Any other failure returns at once.
# KOSMOS_VERCEL_BEFORE_RETRY, if set, runs before each retry in a subshell; a refusal ends the retries and returns
# the hook's own code (kosmos#9685).
# KOSMOS_VERCEL_LANDED_IF, if set and true before a retry, ends the retries: the failed try went live (kosmos#9685).
# SITE_VERCEL_RETRY_REFUSED is 1 after a call whose retries a refusal ended, else empty, for the caller's failure text.
# KOSMOS_VERCEL_TMP holds the capture.
# Why Vercel refuses a new token is not known; each try prints the token's time left so the next refusal can be read
# against it.
# site_vercel_deploy <dir> <command that deploys...>: output as vercel gave it; returns the last try's exit code, or the refusing hook's.
site_vercel_token_left() {
  local f="${KOSMOS_VERCEL_AUTH_FILE:-$HOME/Library/Application Support/com.vercel.cli/auth.json}" at
  at=$(sed -nE 's/.*"expiresAt"[[:space:]]*:[[:space:]]*([0-9]+).*/\1/p' "$f" 2>/dev/null | head -1)
  case "$at" in ''|*[!0-9]*) printf 'unknown' ;; *) printf '%ss' "$(( at - $(date +%s) ))" ;; esac
}
site_vercel_deploy() {
  SITE_VERCEL_RETRY_REFUSED=
  local dir="$1" tries="${KOSMOS_VERCEL_TRIES:-4}" wait="${KOSMOS_VERCEL_RETRY_S:-60}" try=1 rc out hrc _vpat
  shift
  case "$tries" in ''|*[!0-9]*) tries=4 ;; esac
  case "$wait" in ''|*[!0-9]*) wait=60 ;; esac
  out=$(mktemp "${KOSMOS_VERCEL_TMP:-${TMPDIR:-/tmp}}/kosmos-vercel.XXXXXX") || return 1
  echo "   (#7711) sign-in token left before the refresh check: $(site_vercel_token_left)"
  ( cd "$dir" && vercel whoami ) > /dev/null 2>&1 || true
  while :; do
    echo "   (#7711) vercel deploy, try $try of $tries; sign-in token left: $(site_vercel_token_left)"
    { rc=0; "$@" || rc=$?; echo "$rc" > "$out.rc"; } 2>&1 | tee "$out" || true
    rc=$(cat "$out.rc" 2>/dev/null); rc=${rc:-1}
    _vpat='Not authorized'; [ "${KOSMOS_VERCEL_RETRY_FETCH_FAILED:-}" != 1 ] || _vpat='Not authorized|fetch failed'
    if [ "$rc" != 1 ] || [ "$try" -ge "$tries" ] || ! grep -qE "$_vpat" "$out"; then break; fi
    if grep -q 'Not authorized' "$out"; then echo "   (#7711) Vercel said Not authorized; trying again in ${wait}s"
    else echo "   (#9685) vercel said Error: fetch failed (a network error); trying again in ${wait}s"; fi
    sleep "$wait"
    # kosmos#9685: a failed try may have landed late (0.7.26); KOSMOS_VERCEL_LANDED_IF, if set and true, ends the
    # retries with the failed try's code, for the caller's own landed check to read.
    if [ -n "${KOSMOS_VERCEL_LANDED_IF:-}" ] && "$KOSMOS_VERCEL_LANDED_IF"; then
      echo "   (#9685) the failed try is served after all; not deploying again"; break
    fi
    # kosmos#9685: the hook runs in a subshell, so a refusal ends the RETRIES, not the caller: the hook's own code comes
    # back (deploy-site.sh tells its 75 and 76 apart by it, #8656), and the caller's failure path (release.sh, whose hooks
    # exit 1: the #5471 landed check) still asks whether the failed try landed late.
    if [ -n "${KOSMOS_VERCEL_BEFORE_RETRY:-}" ]; then
      hrc=0; ( "$KOSMOS_VERCEL_BEFORE_RETRY" ) || hrc=$?
      if [ "$hrc" != 0 ]; then
        rc=$hrc; SITE_VERCEL_RETRY_REFUSED=1
        echo "   (#9685) a check before the retry refused (above, code $hrc), so no retry. Its \"nothing was deployed\" means no NEW deploy: the failed try may still go live late"; break
      fi
    fi
    try=$(( try + 1 ))
  done
  rm -f "$out" "$out.rc"
  return "$rc"
}
