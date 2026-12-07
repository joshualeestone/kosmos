# linuxpin-10232: the Linux check runs count for a release cut from a pin behind main

Card: kosmos#10232, slice "the Linux check runs are dispatched at, and counted for, the shipped commit's own workflow
file when the release is a pinned cut". Slice 1 (PR #10254) keeps the pinned cut's version commit on the remote as
refs/tags/archive/<V>-app-commit (or <V>-app-commit-<12 hex> when that name is taken).

## Problem
0.8.50 was cut from a pin behind main. Its version commit is the pin plus one package.json line and is not on main.
tools/linux-check-runs.sh counts only a workflow_dispatch on main whose commit is on main, and both Linux workflows
record (upload the artifact) only when github.ref is refs/heads/main. Main's copy of linux-family-install-7281.yml
had changed after the pin, so a run on main tested other workflow code than the release's. For 0.8.50 a stand-in
script was used by hand.

## Change
1. `.github/workflows/linux-family-install-7281.yml` and `linux-promote-check-7933.yml`: the record step/job also
   runs when github.ref is a pinned cut's archive tag: `refs/tags/archive/<x>-app-commit` or
   `refs/tags/archive/<x>-app-commit-<suffix>`. Everything else in the record conditions is unchanged.
2. `tools/linux-check-runs.sh`: a run also counts when, besides success / workflow_dispatch / this repository /
   the workflow file:
   - its head_branch is `archive/<V>-app-commit` or `archive/<V>-app-commit-<12 lowercase hex>` for THIS version,
     and its path suffix, if any, names that same tag;
   - its commit is a version commit of V on a main commit: exactly one parent, the parent on main (compare
     identical or ahead), and the only change against the parent is package.json with one line removed and one
     added, the added line `"version": "V"` (read from GitHub's commit API).
   The main arm is unchanged and checked first. The ok line names which arm counted the run.
3. `tools/test-linux-check-runs-7942.sh`: the fake gh answers `commits/<sha>`; cases for the tag arm and each of its
   refusals (another version's tag, a tag name that is not the archive shape, two parents, parent not on main, a
   second file, a second line, another version in the line, a path suffix naming another ref), plus the main arm as
   before.
4. docs/staging-channel.md: one sentence on the pinned-cut arm and how to dispatch at the tag.

## Not in this slice
The promote reading its tools from the shipped commit (needs #10363 first). Dispatching the runs is still by hand:
`gh workflow run <file> --ref archive/<V>-app-commit`, and the missing-run message says so for a pinned release.

## Weakest premise
That GitHub reports head_branch as the bare tag name (archive/<V>-app-commit) for a workflow_dispatch on a tag. The
0.8.50 run 47676916122 is the evidence to read before relying on it.

## Status
- [x] read run 47676916122: workflow_dispatch, head_branch archive/0.8.50-app-commit, path with no @ suffix, head_sha the shipped commit cb0ea13b4d; GitHub commit record: one parent, one file package.json, +1 -1
- [x] workflows, checker, tests (70 then, 82 after the review rounds; a mutant for each refusal reds a test), doc
- [x] round 1 (opus): a suffixed tag must name its own commit (12 hex = the start of its sha); docs, hint and comments say what is enforced (main code plus the version line, not the release pin) and that a pin cut before this change records nothing and needs --skip-linux-check; header and workflow comments updated; tests for a mismatched suffix and a commit record with no patch
- [x] round 2 (sonnet): every refused tag run is named in the message (it kept only the last); both version lines must sit at the top level (two spaces, as this repo writes package.json), so a nested "version" key is refused; the ok line names the ref as GitHub reports it, not as refs/tags
- [x] round 3 (opus): a tag run refused because its parent is not on main is now named with the reason; a tag on a commit already on main (a cut that made no version commit) counts, main code exactly; promote-channel.sh header names --ref for a pinned cut
- [x] round 4 (sonnet): the -<12 hex> suffix check now runs before the on-main shortcut, so it holds on both paths; docs say "a main commit's code" (the parent may be behind main's tip, as on the main arm)
- [x] round 5 (opus): dropped round 3's on-main shortcut (release.sh pushes an archive tag only with a version commit, so it was unreachable and its comment described a path that does not exist); tests for a renamed package.json, additions disagreeing with the patch and a dotless version, each with a mutant; header reflowed; a note that a branch named like the tag cannot count
- [x] round 6 (sonnet): both version lines must end alike (a dropped or added comma refused); tests for that and for a BRANCH named like the archive tag; header lines reflowed. Deferred: binding the tag's parent to the pin in the release's signed manifest (same trust as the main arm, documented; needs the manifest work in "Not in this slice")
- [x] round 7 (opus): a test for a suffix with more before its last 12 hex (the 12-hex regex had no test that failed alone; a mutant now reds it); the header's first sentence names the tag arm; workflow comments say "on a main commit"; two comment lines reflowed
- [x] round 8 (sonnet): header and doc lines reflowed. Its WARNING (the tag's parent is not bound to the release's pin) is the round 6 deferral; a card holds it
- [x] challenge loop: 8 rounds, stopped at the cap with no BLOCKER
