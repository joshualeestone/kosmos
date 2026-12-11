#!/usr/bin/env bash
# linux-check-runs.sh - kosmos#7942: did BOTH Linux check workflows pass for this exact Linux build?
#
#   bash tools/linux-check-runs.sh <version> <linux sha256> [<the commit the build's signed manifest names>]
#
# tools/promote-channel.sh runs this before a promote moves latest-linux.json. A Mac board cannot boot the Linux build,
# so the Linux legs run on GitHub's stock ubuntu-24.04 runners:
#   linux-family-install-7281.yml   a fresh install from /setup-staging
#   linux-promote-check-7933.yml    prod's verifier with controls, data up and back, a prod install updated in place
# Each workflow uploads an artifact named for the build it checked, and only when every check passed against the live
# site (https://installkosmos.com) on the staging channel:
#   linux-family-install-<version>-<sha256>      linux-promote-check-<version>-<sha256>
# So a run proves the exact bytes it tested, not "the latest staging build" at some moment. This looks the two names
# up and requires, for each, an unexpired artifact whose run is a workflow_dispatch of that workflow's file on this
# repository's own main (or on this version's archive tag, below) that concluded success, and whose commit is on
# main (identical to it or behind it: a tag can also be called main). The workflows record only from main (or a
# pinned cut's archive tag, below), so a test branch's code, a fork's pull request or any other tag does not vouch
# for a promote.
#
# kosmos#10232, a release cut from a pin behind main: its version commit cannot reach main and is kept on the remote
# as refs/tags/archive/<version>-app-commit (or ...-app-commit-<12 hex> when that name was taken; tools/release.sh).
# The workflows (from the #10232 change on) also record a dispatch at such a tag. Such a run counts here only for this
# version's tag, only when a suffixed tag's 12 hex are the start of the commit it ran, and only when that commit is a
# version commit of this version on a main commit: one parent, the parent on main, and the whole change against it
# one line of package.json setting "version" to this version (GitHub's commit record). So the code the run used is
# a main commit's (that parent, perhaps behind main's tip, as on the main arm) plus the version line: the same trust
# as the main arm.
# kosmos#10371: and the commit it ran must be the very commit this build was cut from, which the build's signed
# manifest names (app.commit: the version commit, the one the archive tag keeps). promote-channel.sh reads it from the
# manifest it has just verified and gives it as the third argument. Without that, any older main commit plus a version
# line, tagged and dispatched, would vouch for this version, as would the earlier cut's tag after a re-cut of one
# version. Called without the commit, no tag run counts; a run on main counts as before.
# A pin cut before #10232 has the old workflows, whose record needs refs/heads/main: such a run goes green and records
# nothing, so that release still needs --skip-linux-check.
# A BRANCH named archive/<version>-app-commit reaches the tag arm too (head_branch is the bare name for both); it
# cannot count, since main's workflows record only at refs/tags/archive/ and the commit check is the same.
# Records are kept 90 days: a named promote or rollback of an older build finds none and needs --skip-linux-check
# (an old build can no longer be staged to check it).
#
# Exit: 0 both found and green | 1 one or both missing or not green (says which, and how to run them) |
#       2 cannot tell (no gh, not signed in, or GitHub did not answer): the promote HOLDS, as for a gate's cannot-tell.
# Overrides (for the test): KOSMOS_GH (the gh command, default gh), KOSMOS_GH_REPO (default joshualeestone/kosmos).
set -uo pipefail
V="${1:-}"; SHA="${2:-}"; CUT="${3:-}"
case "$V" in ''|*[!0-9.]*) echo "linux-check-runs: usage: $0 <version> <linux sha256> [<commit>]" >&2; exit 2 ;; esac
case "$SHA" in *[!0-9a-f]*|'') echo "linux-check-runs: the sha256 must be 64 lowercase hex characters" >&2; exit 2 ;; esac
[ "${#SHA}" = 64 ] || { echo "linux-check-runs: the sha256 must be 64 lowercase hex characters" >&2; exit 2; }
[ -z "$CUT" ] || [[ "$CUT" =~ ^[0-9a-f]{40}$ ]] || { echo "linux-check-runs: the commit must be 40 lowercase hex characters" >&2; exit 2; }
GH="${KOSMOS_GH:-gh}"; REPO="${KOSMOS_GH_REPO:-joshualeestone/kosmos}"
command -v "$GH" >/dev/null 2>&1 || { echo "linux-check-runs: $GH is not installed, so the Linux check runs cannot be read" >&2; exit 2; }

missing=""; told=0
# <artifact prefix> <workflow file>: prints why it does not count, or nothing when it does. Exit 2 = cannot tell.
one() {
  local name="$1-$V-$SHA" file="$2" ids id run concl event from hsha branch wfpath cmp arm on why="" unknown=0
  ids="$("$GH" api "repos/$REPO/actions/artifacts?name=$name&per_page=100" --jq '.artifacts[] | select(.expired == false) | .workflow_run.id' 2>/dev/null)" \
    || { echo "linux-check-runs: GitHub did not answer for the artifact $name" >&2; return 2; }
  [ -n "$ids" ] || { echo "no green run of $file has checked $V ($SHA)"; return 0; }
  while IFS= read -r id; do
    case "$id" in ''|*[!0-9]*) continue ;; esac
    # One run GitHub cannot answer for (a 404, a commit since removed) is not a verdict on the others: keep looking,
    # and say "cannot tell" only if no run qualified.
    run="$("$GH" api "repos/$REPO/actions/runs/$id" --jq '.conclusion + " " + .event + " " + .head_repository.full_name + " " + .head_sha + " " + .head_branch + " " + .path' 2>/dev/null)" \
      || { echo "linux-check-runs: GitHub did not answer for run $id" >&2; unknown=1; continue; }
    concl="${run%% *}"; run="${run#* }"; event="${run%% *}"; run="${run#* }"; from="${run%% *}"; run="${run#* }"
    hsha="${run%% *}"; run="${run#* }"; branch="${run%% *}"; wfpath="${run#* }"
    # Which ref ran it: this repository's main, or this version's archive tag (a pinned cut, kosmos#10232).
    if [ "$branch" = main ]; then arm=main; on=refs/heads/main
    elif [ "$branch" = "archive/$V-app-commit" ] || { [ "${branch#"archive/$V-app-commit-"}" != "$branch" ] \
      && [[ "${branch#"archive/$V-app-commit-"}" =~ ^[0-9a-f]{12}$ ]]; }; then arm=tag; on="refs/tags/$branch"
    else continue; fi
    # .path can carry an @ref suffix ("…/x.yml@refs/heads/main"): when it does it must name that same ref.
    case "$wfpath" in *@*) [ "${wfpath#*@}" = "$on" ] || continue ;; esac
    # A dispatch of THIS repository's own ref: a fork's pull-request run can name its own branch main, edit the
    # workflow and upload an artifact of the right name into this repository's list.
    if [ "$concl" = success ] && [ "$event" = workflow_dispatch ] && [ "$from" = "$REPO" ] \
      && [ "${wfpath%%@*}" = ".github/workflows/$file" ]; then
      case "$hsha" in *[!0-9a-f]*|'') continue ;; esac
      if [ "$arm" = tag ]; then
        # The -<12 hex> name is the cut's own (tools/release.sh: ${_BUMP_SHA:0:12}): it must name this commit.
        case "$branch" in "archive/$V-app-commit-"*) [ "${branch##*-}" = "${hsha:0:12}" ] \
          || { why="$why (run $id, at $branch: the tag's 12 hex are not the start of its commit $hsha)"; continue; } ;; esac
        # kosmos#10371: the run must have run the commit this build was cut from.
        [ -n "$CUT" ] || { why="$why (run $id, at $branch: no commit was given to compare it with: the third argument, app.commit in the build's signed Linux manifest)"; continue; }
        [ "$hsha" = "$CUT" ] || { why="$why (run $id, at $branch: it ran $hsha, but this build was cut from $CUT)"; continue; }
        # The tag's commit (tools/release.sh pushes an archive tag only with a version commit): one parent on main, and
        # one package.json line that sets "version" to this version.
        # The record lists each changed file with its patch; jq prints: parents, files, then for the one file its
        # name, status, additions, deletions, and every removed or added line of its patch, one per line.
        cmp="$("$GH" api "repos/$REPO/commits/$hsha" --jq '[(.parents | length), (.parents[0].sha // ""), (.files | length)] + (if (.files | length) == 1 then [.files[0].filename, .files[0].status, .files[0].additions, .files[0].deletions] + ((.files[0].patch // "") | split("\n") | map(select(startswith("+") or startswith("-")))) else [] end) | map(tostring) | join("\n")' 2>/dev/null)" \
          || { echo "linux-check-runs: GitHub did not answer for the commit $hsha" >&2; unknown=1; continue; }
        local rec=() l; while IFS= read -r l; do rec+=("$l"); done <<< "$cmp"
        [ "${#rec[@]}" = 9 ] && [ "${rec[0]}" = 1 ] && [[ "${rec[1]}" =~ ^[0-9a-f]{40}$ ]] && [ "${rec[2]}" = 1 ] \
          && [ "${rec[3]}" = package.json ] && [ "${rec[4]}" = modified ] && [ "${rec[5]}" = 1 ] && [ "${rec[6]}" = 1 ] \
          && [[ "${rec[7]}" =~ ^-\ \ \"version\":\ \"[0-9.]+\",?$ ]] \
          && [[ "${rec[8]}" =~ ^\+\ \ \"version\":\ \"${V//./\\.}\",?$ ]] \
          && [ "${rec[7]}" != "-${rec[8]#+}" ] && [ "${rec[7]: -1}" = "${rec[8]: -1}" ] \
          || { why="$why (run $id, at $branch: its commit $hsha is not one package.json line setting version $V on one parent)"; continue; }
        hsha="${rec[1]}"   # from here on, the question is whether the PARENT is on main
      fi
      # A TAG can be named main, and a dispatch on it reports head_branch main too. So the commit the run ran (for a
      # pinned cut, its parent) must be on this repository's main: identical to it, or behind it. Anything else, no.
      # heads/main, not main: with a tag called main, git resolves the bare name to the TAG, which compares identical.
      cmp="$("$GH" api "repos/$REPO/compare/$hsha...heads/main" --jq '.status' 2>/dev/null)" \
        || { echo "linux-check-runs: GitHub did not answer whether $hsha is on main" >&2; unknown=1; continue; }
      case "$cmp" in
        identical|ahead)
          if [ "$arm" = tag ]; then echo "ok $file run $id (pinned cut: dispatched at $branch, the commit this build was cut from, a version commit on main's $hsha)"
          else echo "ok $file run $id"; fi
          return 0 ;;
        *) [ "$arm" = main ] || why="$why (run $id, at $branch: its parent $hsha is not on main: $cmp)" ;;
      esac
    fi
  done <<< "$ids"
  [ "$unknown" = 0 ] || return 2
  echo "the artifact $name exists, but not from a successful dispatch of $file on $REPO's main or on $V's archive tag$why"
}
for pair in "linux-family-install linux-family-install-7281.yml" "linux-promote-check linux-promote-check-7933.yml"; do
  out="$(one ${pair% *} ${pair#* })"; rc=$?
  [ "$rc" = 0 ] || exit 2
  case "$out" in
    "ok "*) echo "linux-check-runs: ${out#ok }: green for $V ($SHA)" ;;
    *) echo "linux-check-runs: $out" >&2; missing="$missing ${pair#* }"; told=1 ;;
  esac
done
if [ "$told" = 1 ]; then
  echo "linux-check-runs: run what is missing, against the staging channel, then promote again:" >&2
  for f in $missing; do
    case "$f" in
      linux-family-install-7281.yml) echo "  gh workflow run linux-family-install-7281.yml --repo $REPO -f channel=staging" >&2 ;;
      *) echo "  gh workflow run $f --repo $REPO" >&2 ;;
    esac
  done
  echo "  (a release cut from a pin behind main: add --ref with the archive tag the cut printed, archive/$V-app-commit or" >&2
  echo "   archive/$V-app-commit-<12 hex>; this records only if the pin carries kosmos#10232's workflows, and an older pin" >&2
  echo "   needs --skip-linux-check with the reason in the promote report)" >&2
  exit 1
fi
exit 0
