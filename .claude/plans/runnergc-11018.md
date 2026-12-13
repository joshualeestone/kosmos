# runnergc-11018: compact a self-hosted runner's own checkout, by hand, one runner per run

Card: kosmos#11018. Splinter 15:33 CST 12-13: build a manual job that runs on one self-hosted runner, as that runner's own user, in its own workspace: print the size of .git/objects, list local branches and stashes (stop if any), expire the reflog and `git gc --prune=now` (not --aggressive), print the size after. No rm. One runner per dispatch.

## Why

The two runners' checkouts (_work/kosmos/kosmos) held 13 and 14 GB of .git/objects on 12-13, while a full clone's pack is about 490 MiB. Measured read-only on both runners 12-13: 1611 and 1680 packs holding 6.1 and 6.5 million object copies, against 546 thousand objects in a full clone here (11 packs). Their 5064 and 5065 origin branches and 380 tags match GitHub's (5066 and 380); the 1847 and 1316 refs/remotes/pull/* refs keep only their merge commits and trees. So the bulk is the same objects copied across fetch packs, which gc's repack into one pack removes even though they are reachable; the old pull refs are not deleted here (a ref deletion is a separate decision). Expected after: under about 1 GB each, about 25 GB freed in all. Why git's own auto gc never merged the packs is not known: neither runner has a gc.pid or gc.log (measured 12-13), so no auto gc died part-way. The weekly follow-up exists because the growth may return. The Mac was 90% full (20 GB free); the first routed iPhone UI half waits for 30 GB free (Splinter's condition on #11018). Nobody on the fleet holds that Mac's admin password, and none is to be used: the runner users can clean their own checkouts.

## What

- `.github/workflows/runner-gc.yml`: workflow_dispatch only, input `runner` (a choice of kosmos-ci-agent1s and kosmos-ci-agent1s-2), main only, read-only token, the self-hosted label set, no checkout step, one step. Both runners carry the same labels, so the job lands on whichever is free and acts only when it landed on the named one (otherwise a red NOT RUN that changed nothing, so a green run always means the named runner was compacted: dispatch again). A runner runs one job at a time, so nothing else uses the checkout meanwhile.
- The step refuses, changing nothing, when the workspace is not the top of a checkout, when its origin is not this repo, when a local branch holds a commit no remote-tracking ref has, when there is a stash, or when a top-level git lock file is present (index, HEAD, config, packed-refs, shallow; a stale gc.pid is left to git gc, which ignores a dead or 12-hour-old one). It discards reflog entries and objects nothing else reaches, including a commit only a reflog held. Otherwise: reflog expire (now, all), `git gc --prune=now`, `git fsck --connectivity-only`, and the before and after sizes and free space.
- The step runs under `shell: bash` (-eo pipefail), the flags its test uses, and a run with no checkout is a red NOT RUN too.
- The top-level AGENT_WORKFORCE_CREATED_URL env that every workflow carries (#6742's guard).

## Tests

- tools/test-ci-runner-gc-11018.sh (in test:shell): the wiring parsed from the workflow, and the REAL step body run against throwaway repositories built like a runner's checkout (main from origin, one packed commit no ref reaches; for the final case also a pull merge ref with HEAD detached at it, a commit only HEAD's reflog holds, and three packs holding copies of the same objects): wrong runner (red NOT RUN, nothing changed), a leftover packed-refs.lock and index.lock, foreign origin, a local-only commit, a stash (each refused, nothing changed), no checkout yet, and the named runner (one pack and no duplicate copies; the unreachable and reflog-only commits gone; the pull merge, detached HEAD and origin/main kept; before and after printed; fsck clean). CONTROLS: the body without its gc line keeps the commit and the three packs; without its reflog expire it keeps the reflog-only commit.

## Not done here

- A weekly schedule of the same job: Splinter asked for it separately, once this has run and shown whether the growth returns.
- A shallower fetch: test.yml needs full history (#1794).

## Weakest premise

That gc on a 13 GB object store finishes inside the 60-minute limit on that Mac beside other jobs' load. If it does not, the run is cancelled with git's own lock and temporary packs left behind; the next gc removes them. A kill while gc packs refs could leave a `.git/packed-refs.lock` (or a `gc.pid`). Not measured: what actions/checkout then does. Assume the worst, that the runner's next jobs fail their fetch until the lock file is removed as the runner's own user; that removal goes to Splinter first (nothing is deleted on that box without his yes). This job refuses to start on a checkout holding a top-level git lock file, so it never adds to one; a stale lock deeper in refs/ or logs/ is not checked, and a reflog expire that hits one fails part-way (some reflogs expired, no objects removed). If the after size is much larger than about 1 GB, that is said on #11018 and the full removal discussed, as Splinter asked.
