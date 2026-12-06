# pinarchive-10232 (kosmos#10232, first slice)

## Measured first
- 0.7.20 (10-03) and 0.8.50 (12-06) were cut from a pin behind main. Step 2 printed "COULD NOT PUSH THE BUMP" both
  times, as it must: main had moved, so the push of the version commit is never a fast-forward. Each time the shipped
  commit was pushed later by hand as `refs/tags/archive/<version>-app-commit`.
- On main at 2e82b570f5 nothing under tools/ creates or reads that tag name (grep of tools/*.sh, tools/*.js, tools/lib).
  The open pull request for kosmos#10233 (#10244) adds a line to `tools/windows/RELEASING.md` telling the Windows
  signer to fetch it; main's copy does not name the tag yet.

## In this branch
- `tools/release.sh`, step 2, the arm where the push to main failed: the version commit is offered to the remote as
  `refs/tags/archive/<version>-app-commit` (no force), the tag is read back from the remote, and the line printed says
  which happened: kept under the tag (and that main does NOT hold the release's commit), or the old warning. When a
  tag of that name already holds another commit (a second cut of one version), it is left alone and this cut's commit
  goes under `archive/<version>-app-commit-<its first twelve characters>`.
- Step 1's refusal on a diverged main reads nothing from the remote (a refusal must not wait on the network). When
  exactly one commit is stranded and its subject is a version bump, it prints a second choice beside the old recipe:
  the ls-remote check to run with that commit's id, reset only if a line is printed, and when none is, the whole
  command that keeps it under a tag first.
- `tools/test-release-bump-archive-10232.sh` extracts that block from release.sh and runs it against real local
  repositories: pinned, ordinary (control: no tag), tag taken by another commit, run twice, remote unreachable,
  HEAD unreadable (nothing pushed, so nothing deleted), an annotated tag on the same commit, both names taken, and
  the next cut's refusal (one bump, one commit that is not a bump, two stranded commits, a level main). 60 checks; registered in
  `test:shell`.

## Not in this branch (later slices of #10232)
- The promote reading its tools from the shipped commit.
- A stopped cut leaving a version commit on main that reads as the release.

## Rejected
- Forcing the tag: a tag of that name on another commit is a record of an earlier cut of the same version.
- Stopping the cut when neither push works: the block's existing rule is that a failed push is said and not fatal.
- Trusting the push's exit status: the tag is read back, so "kept" is the remote's answer.

## Weakest premise
The tag says where a commit can be fetched, not what shipped. A cut that stops after step 2, or an ordinary cut whose
push to main failed for a passing reason, leaves the same tag; a later cut of that version then finds the name taken,
says so, and uses the longer name. Anything that reads the tag as "the release" would be wrong; the signed manifest is what names it.

That one ls-remote right after the push is a fair reading of the remote. A tag deleted or moved a second later is not
seen; nothing here watches it afterwards.

## What would change my mind
A consumer that needs the shipped commit on a branch and not a tag, or a remote that refuses tag pushes from the cut
machine (then the old warning is printed, as today, and the hand step remains).
