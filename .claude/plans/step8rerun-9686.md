# kosmos#9686: rerun a failed cut's step 8 alone, from the build it kept

Branch `step8rerun-9686`, from `step8-9685` (kosmos#9685, Baron, in review). Renet Tilley, 12-02.

## The problem

0.8.42's first cut passed every gate and lost its last step to `vercel deploy`'s "Error: fetch failed".
#9685 now keeps the unserved build in `<site>.aborted-<V>-<UTC stamp>/` instead of deleting it. Nothing
deploys from there, so a cut that failed only at its upload still costs a full re-cut (about 2 h 15 min).

## The call

A new tool, `tools/release-step8-rerun.sh <V> <kept folder> --log <the failed cut's log>`, that checks
the kept build is the one the failed cut tested and that the site still points at it, deploys it with
the same checks step 8 runs, and then runs steps 9 onward.

**It calls the same library functions step 8 and 9 call; it copies none of them.** The ~400 lines of
step 8 to 11 in release.sh are glue around functions in tools/lib (site_deploy_export,
site_vercel_deploy, site_deploy_landed, site_deploy_serves_this_build, release_leftovers_guard_deploy,
pkg_triple_check, release_bundle_matches_tree, kosmos_setup_floor_tree_ok, ...) and scripts
(verify-served.sh, verify-manifest.sh, kosmos-artifact-check.sh, restart-local-board.sh,
refresh-local-cli.sh). A parity test lists every check release.sh's steps 8 to 11 run and fails if
the rerun neither runs it nor names it as deliberately skipped, so the two cannot drift silently.

**Rejected:**
- A `release.sh` mode that skips steps 1b to 7b. The script is 2,466 lines of sequential state;
  skipping half of it means guarding every variable the skipped half sets, in the one script that
  ships every release. Too much risk for this card.
- Moving steps 8 to 11 out of release.sh into a shared function file. Right in the long run, but it
  rewrites the release path the night it is in use, and many tests pin release.sh text.

## Refusals, before anything is changed (card items 1, 3 and "Care")

1. **The kept folder** is `<SITE>.aborted-<V>-<stamp>` beside the site checkout, and holds
   `kosmos-<V>-arm64.tar.gz` and its `.sha256`, whose sha is the tarball's bytes. A Linux pair, if
   kept, must verify the same way, or the run refuses.
2. **The cut log** names this build: its step 8 line "(#5471 record) THIS cut's build is sha256 X" for
   `<V>` must equal the kept `.sha256`. Never deploy a build the suite did not test.
3. **The site still points at it.** origin/main of the site, freshly fetched: the channel is the
   pointer that names `<V>` (latest-staging.json for staging, latest.json for prod; neither or both
   refuses), its sha is the kept one, and the committed manifest `dist/kosmos-<V>-arm64.manifest.json`
   names the same sha, with a signature that verifies.
4. **Not frozen** (pointer_freeze_fetch, as step 8).
5. **Served already?** release_leftovers_guard_deploy: another build of `<V>` served refuses. This
   build served (a late landing, as 0.7.26) skips the deploy and goes to step 9.

## The deploy (card items 2 and 4)

- `site_deploy_export` of the site's origin/main tip into a temp folder (the pages as committed plus
  the artifacts the working tree carries, such as Kosmos.pkg), then the kept files copied into its
  `dist/`. The shared site checkout is only read.
- Staging: the export's Kosmos.pkg must be the one served NOW (the cut never deployed, so served now
  is what was served before it), as step 8's #8167 check.
- Linux export check, setup floor, the .vercelignore filter, the landed-args check: as step 8.
- `site_vercel_deploy` with the freeze and served checks before each retry; then the landed check
  against the kept `.sha256`; then `release_leftovers_mark_served`.

## Steps 9 onward

The frozen tree is `git archive` of the manifest's `app.commit` (it must be a commit in this repo),
and the connector and native-app hashes come from the signed manifest, not from a build folder the
trap deleted. Then 9 (verify-served.sh, prod pointer unchanged on staging), 9b, 9c (Kosmos.pkg
unchanged on staging), 9d, 9e, 10, 11, and the staging hand-off text.

## On failure (card item 5)

Nothing is moved or deleted from the kept folder at any point: it is only read and copied.

## Tests

`tools/test-release-step8-rerun.sh`, hermetic: a fake site repo with a pushed pointer commit, a kept
folder, a fake log, stubbed `vercel` and `curl`, a fake served host. Arms for every refusal (each with
its passing control), a deploy that lands, a deploy that fails and leaves the kept folder whole, and a
build already served (no deploy). The parity test as above.

## Not covered

- It is run by hand after a failed step 8, on the machine that ran the cut; it does not detect a
  failed cut by itself.
- The whole flow cannot be run for real without a real failed cut. The tests drive it against a fake.
