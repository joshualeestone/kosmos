# runnergc-11018: compact a self-hosted runner's own checkout, by hand, one runner per run

Card: kosmos#11018. Splinter 15:33 CST 12-13: build a manual job that runs on one self-hosted runner, as that runner's own user, in its own workspace: print the size of .git/objects, list local branches and stashes (stop if any), expire the reflog and `git gc --prune=now` (not --aggressive), print the size after. No rm. One runner per dispatch.

## Why

The two runners' checkouts (_work/kosmos/kosmos) held 13 and 14 GB of .git/objects on 12-13, while a full clone's pack is about 490 MiB: each pull request run fetches its merge commit into the same checkout, and the old ones stay. The Mac was 90% full (20 GB free); the first routed iPhone UI half waits for 30 GB free (Splinter's condition on #11018). Nobody on the fleet holds that Mac's admin password, and none is to be used: the runner users can clean their own checkouts.

## What

- `.github/workflows/runner-gc.yml`: workflow_dispatch only, input `runner` (a choice of kosmos-ci-agent1s and kosmos-ci-agent1s-2), main only, read-only token, the self-hosted label set, no checkout step, one step. Both runners carry the same labels, so the job lands on whichever is free and acts only when it landed on the named one (a warning and rc 0 otherwise: dispatch again). A runner runs one job at a time, so nothing else uses the checkout meanwhile.
- The step refuses, changing nothing, when the workspace is not the top of a checkout, when its origin is not this repo, when a local branch holds a commit no remote-tracking ref has, or when there is a stash. Otherwise: reflog expire (now, all), `git gc --prune=now`, `git fsck --connectivity-only`, and the before and after sizes and free space.
- The top-level AGENT_WORKFORCE_CREATED_URL env that every workflow carries (#6742's guard).

## Tests

- tools/test-ci-runner-gc-11018.sh (in test:shell): the wiring parsed from the workflow, and the REAL step body run against throwaway repositories built like a runner's checkout (main from origin, one packed commit no ref reaches): wrong runner (nothing changed), foreign origin, a local-only commit, a stash (each refused, nothing changed), no checkout yet, and the named runner (the unreachable commit gone; HEAD and origin/main kept; before and after printed; fsck clean). CONTROL: the body without its gc line keeps the commit.

## Not done here

- A weekly schedule of the same job: Splinter asked for it separately, once this has run and shown whether the growth returns.
- A shallower fetch: test.yml needs full history (#1794).

## Weakest premise

That gc on a 13 GB object store finishes inside the 60-minute limit on that Mac beside other jobs' load. If it does not, the run is cancelled with git's own lock and temporary packs left behind; the next gc removes them.
