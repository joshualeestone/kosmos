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

**Step 8's checks are the same library functions** (site_deploy_export, site_vercel_deploy,
site_deploy_landed, site_deploy_serves_this_build, release_leftovers_guard_deploy, pkg_triple_check,
pkg_upload_filter_excludes, kosmos_setup_floor_tree_ok, release_linux_export_ok,
release_leftovers_mark_served), called with the kept build in place of the site checkout's copy.
**Steps 9 to 11 are release.sh's own lines, copied byte for byte** between a BEGIN and an END marker:
they define functions inline (9c's _pkg_served_check), so they cannot be called. The test extracts
release.sh's block (from `step "== 9. verify what is SERVED` to just before the line `# kosmos#6831: the cut reached its end`) and
fails when the two differ, with a control showing a one-character change is seen. So a change to
release.sh's steps 9 to 11 reds until the copy follows it.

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
3. **The site still points at it.** origin/main of the site, freshly fetched: latest-staging.json
   names `<V>` and the kept sha; latest.json does NOT name `<V>` (a prod cut also rewrites the
   unversioned download, which a rerun does not, so **staging cuts only**); the committed manifest
   names the kept sha and an app commit; and latest-linux-staging.json agrees with whether a Linux pair
   was kept. The manifest's SIGNATURE is checked at step 9d (verify-manifest.sh, KOSMOS_REQUIRE_SIG=1)
   after the deploy, exactly as in a cut; before the deploy only its sha and app commit are read.
4. **Not frozen** (pointer_freeze_fetch, as step 8).
5. **Served already?** release_leftovers_guard_deploy: another build of `<V>` served refuses. This
   build served (a late landing, as 0.7.26) skips the deploy and goes to step 9.
6. **No cut running here** (kosmos_refuse_if_cut_live): it could be deploying this very site. The rerun
   marks itself as a cut first (kosmos_mark_run cut), so a cut or a second rerun started meanwhile refuses.
7. **The Linux half** is bound by its own .sha256 and the committed Linux staging pointer; the cut log
   records no Linux sha, so the log check binds the Mac build only.
8. **Every other tarball the export carries** (and any tarball of V that is not a kept, verified pair is
   refused) (the site's dist/ holds the served history, and every
   deploy carries it) must be what the host already serves under that name: a leftover of another aborted
   cut would otherwise be published on a cache-immutable name. release.sh clears those at step 1g, which a
   rerun never runs.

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

The frozen tree is release_freeze at the manifest's `app.commit` (fetched if this checkout lacks it),
removed on every exit. The connector, native-app and Secure Enclave sums are taken from the kept
tarball the same way release.sh takes them from the one it built. Staging pkg: Kosmos-staging.pkg's
inputs must be the frozen tree's, and its bytes the ones the staging pointer's pkg_sha256 names,
when it names one (kosmos#8172; with none, only the inputs are checked here and 9c checks it after), before the deploy, since step 9 would refuse otherwise. The export's copy of the kept
tarball is hashed again against the sha checked at the start, and the landed check reads the export's
.sha256, so the bytes that deploy are the bytes that were verified. Then 9 (verify-served.sh, prod pointer unchanged on staging), 9b, 9c (Kosmos.pkg
unchanged on staging), 9d, 9e, 10, 11, and the staging hand-off text.

## On failure (card item 5)

Nothing is moved or deleted from the kept folder at any point: it is only read and copied. The site
checkout's working tree is only read (the freeze checks `git fetch` it) until the build is seen served; then the served pair is copied into its dist/
(docs/releasing.md asks for that after a late landing) and the version is marked served.

## Tests

`tools/test-release-step8-rerun.sh` (in test:shell, so it runs on the Linux shell shards too; about 25 s):
a fake site repo with a bare origin, a kept folder, a fake log, a `curl` on PATH serving a folder, a
`vercel` on PATH that copies the export there, and a throwaway kosmos repo for the frozen tree. A test seam
(KOSMOS_STEP8_RERUN_TEST_STOP=after-deploy) stops after step 8 with exit 3, so it can never read as a
finished release. The checks, each with a control that can fail:
- parity of steps 9-11 with release.sh; every variable they read and do not set is checked before them
  (derived from the block); every function they call is defined once the rerun's libs are sourced;
- the happy path (deployed, kept folder unchanged, pair copied, site clean), a Linux pair, a failed deploy
  then a second run, a late landing (no deploy);
- refusals, each on a fresh fixture whose untouched twin is the happy arm: log names another build, no
  record line, tampered tarball, wrong folder name, pointer moved on, prod cut, frozen, manifest names
  another build, Linux pointer without a pair, half a Linux pair, Linux pointer names another build,
  another build served, Download pkg moved, staging pkg from another tree, a promote between retries,
  a cut running, a rightly named folder not beside the site, a staging pkg the pointer does not name,
  a kept manifest that is not the committed one, an orphan .sha256 of another version, the served
  Download pkg unreadable (asked three times first), an install harness running, the site moved
  between tries, a leftover tarball of another version, an older tarball the host serves other bytes for.
- step 8's retry contract as release.sh has it since kosmos#9685's review rounds: a failed try that landed
  is not deployed again (KOSMOS_VERCEL_LANDED_IF), a refusal before a retry ends the retries and is named
  as the cause, vercel exiting 0 with nothing served fails;
- a death bash 3.2 hands the EXIT trap as 0 fails the run (kosmos#6831's finished flag, as release.sh);
- the names steps 9-11 need are checked at run time BEFORE the test seam, so every test run checks them.
  The seam takes two variables (KOSMOS_STEP8_RERUN_TEST=1 and ..._STOP=after-deploy).
Mutations measured red: the log check, the pair check, the staging-pkg check, the served check, the pkg
re-read on retry, the Linux sha compare, the other-tarballs check, the finished flag, LANDED_IF, the three pkg reads, the orphan
.sha256 check, the refused-retry text, a name dropped from the needs list, a lib dropped from the
sources. The cut marker was probed outside the test: a marked rerun makes a second one refuse.

## Not covered

- Left as they are, deliberately: a live cut's refusal text names release.sh's override and its log
  line, which do not apply to a rerun; the served check's refusal mentions step 7b; on a late landing the
  deploy-only checks (leftover and orphan tarballs) still refuse, in the safe direction; one unreadable
  answer for another version's tarball refuses without a retry (nothing is deployed). The death-on-an-
  unset-name arm can fail only on bash 3.2 (macOS); on bash 5 that death already exits 1.
- The export's re-hash after the copy guards a race (the kept folder changing mid-run) the test cannot
  stage between two lines of the script; it is read, not exercised.

- It is run by hand after a failed step 8, on the machine that ran the cut; it does not detect a
  failed cut by itself.
- The whole flow cannot be run for real without a real failed cut. The tests drive step 8 against a
  fake and pin steps 9 to 11 to release.sh's text; steps 9 to 11 themselves never run in the test.
- **Weakest premise:** that origin/main's tip is the right commit to deploy. If someone pushes an
  unrelated page change after the failed cut, the rerun deploys it too (the cut would have, at its next
  deploy). The pointer, manifest and Linux checks only prove the release files still name this build. It
  lists the site commits after the cut's pointer commit before deploying, so the operator sees them.
