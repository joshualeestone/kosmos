# Cutting a release

```
yarn release 0.2.12
```

Everything below is what that script does and why. It is written down because
the script itself lived in a scratchpad for three releases, and every
improvement it gained would have died with the session that wrote it.

## The order matters, and the reason is one defect each

1. **Clean main, and read the log.** The release ships what is merged, not what
   you remember merging. **The versions entry is also checked HERE, not only at
   step 7 (#1463)** -- presence and stamp both, so a missing or stale entry stops
   the cut in about three seconds instead of after the suite, the browser gate,
   the install gate and the build.

   🛑 **THIS MAKES THE ENTRY A HARD PRE-LAUNCH PRECONDITION, AND THAT IS A REAL
   CHANGE TO HOW A CUT IS RUN.** It used to be possible to launch and write the
   entry while the suite ran, because nothing read it until step 7. It is not any
   more: the cut refuses in the first three seconds. **The copy is ruled by
   somebody else, so if you do not have it yet, you cannot start.** That is
   deliberate -- waiting three seconds for ruled copy is better than spending
   fifteen minutes to be told the same thing -- but it is a loss of a working
   habit and you will meet it on every cut, not only on a slow one.

   **The What's new highlights are checked here too (#3955; the cut labels it
   `1b-ii`).** `web/whats-new.json` holds the 1 to 5 highlights the "Kosmos has
   been updated" window shows after an update:
   `{"version":"0.6.98","highlights":[{"icon":"spark","title":"...","line":"..."}]}`.
   It is BUILT from `release/whats-new-pool.json` (#5711: one list, the top 5 of
   everything not yet shown to Mac PROD users): add one pool item per user-visible
   change in this cut (`since` this version, `status` `pending`, a `rank` among the
   rest, 1 most important), run `node tools/whats-new-pool.js build <version>`, and
   commit both to main before the cut, like the versions entry; release.sh never
   writes it. Change wording in the pool and build again, never in the built file.
   A pool item whose change makes an existing command print something different
   carries `output`, the commands (`"output": ["kosmos task list"]`), and one you
   checked that changes none carries `"output": []` (#11609). `kosmos whats-new`
   then says per version which commands changed, and says "none" only when EVERY
   item of that version carries the field; one item without it, and that version
   claims nothing. Leave it off rather than guess. It speaks for the notes only, so
   a change that only an agent reading a command's output would notice still needs
   its own pool item (`"notesOnly": true` keeps it out of the people's window).
   Nothing is run by hand after a Mac PROD promote (#5713): `build` first reads what prod serves
   (installkosmos.com's prod pointer and its manifest, which names the commit that build was cut from) and,
   when prod is newer than the pool's `lastProd`, marks that version's highlights shown and records it, so
   commit `release/whats-new-pool.json` with the build. It refuses, writing nothing, if it cannot read prod or
   match what prod showed; `--offline` builds without the check and says so, and the next online build catches
   up. Since kosmos#8924 it reads what Windows prod serves the same way (`latest-win.json`, the manifest named from
   its version, the window at its commit), retires that window's Windows-only highlights and records `lastProdWin`;
   `prod-check` also stops (3) when Windows prod is newer than `lastProdWin`, so a Windows promote stops the next
   Mac cut until the pool is built again, and an unreadable Windows pointer gives the same 4 note as the Mac one.
   Since kosmos#9829 the same record stamps each note that build carried with the release that shipped it
   (`shipped.mac` / `shipped.windows`), which is what every build's release notes file it under. The first stamp on
   a platform records `stampsFloor` and marks the older notes it carried `"before-stamps"`; the note `build` prints names
   every note it stamped, and every marked note that was never shown. A release recorded by hand is stamped with
   `node tools/whats-new-pool.js stamp <V> --platform=mac|windows --ref=<the commit V was built from>` (plus
   `--after=<the release before it>` before that platform's first stamp); the refusals that send you to record by
   hand print it with the real values. A stamp is never moved by the tool: correct a wrong one by hand.
   The cut checks it too: step 1b-ii runs `node tools/whats-new-pool.js prod-check` and stops when prod is
   newer than the pool records (build again and commit), and (kosmos#7617) stops when `web/whats-new.json` is no
   longer what the pool builds for the version (its highlights), so a branch that adds or edits a pool item must
   rebuild the list in the same branch. It checks the frozen tree again at 2b-ii. Since kosmos#7349 release.sh also runs the 1b-ii checks
   early, right after its version and pointer-freeze checks and before it marks the cut, claims the machine or
   waits; a Mac prod promote, and a prod cut, end by naming the build to run once prod serves the new version.
   Before you hold merges for a cut, run the three checks yourself: `node tools/whats-new-check.js <V>
   web/whats-new.json --platform=mac` (0 and the highlights are for that version), and
   `node tools/whats-new-pool.js prod-check`: 0 or 4 (prod could not be read) and the cut goes on; 3 (prod is
   newer) or anything else (a broken pool or tool) and it stops, so merge a fresh build or fix the pool first; and
   `node tools/whats-new-pool.js build <V> --offline --out="$(mktemp)"`, whose highlights must equal the committed
   list's (if not, run the build on a branch and merge it); a non-zero exit stops the cut too, so fix the pool.
   A version that reached prod with no What's New at all (its `web/whats-new.json` missing, or for another version
   with no `"also"` naming it) needs nothing by hand when it is the very next version and this checkout has that build's
   commit: `prod-check` lets it through, and `build` records it (kosmos#9779). When it is further past, when that
   build's commit cannot be read at all, or when its file names the version but today's rules reject it, `build` asks
   a person and its message names the way for each case (on Windows always by hand, since `shown` moves the Mac
   record). Build the pool after each such release, before the next cut: two in a row leave one to record by hand. `icon` is one of `swarm`, `tasks`, `phone`,
   `list`, `chat`, `shield`, `spark`; a title of about 40 characters; one plain
   sentence for the line; no em dashes. At most one item
   in a file may carry `"badge": "app-store"` (kosmos#10681): the window draws it
   first, with Apple's App Store badge linking to the listing (the page owns the
   link, never the file). A highlight about one platform carries
   `"platforms": ["mac"]` (or `["windows"]`) and shows only there (#5224). A title or
   line that uses one of the platform words in `engine/whatsnew.js` `PLATFORM_WORDS`
   (Mac, macOS, Windows, PC and their spellings) must carry a tag listing exactly
   those platforms, or the check refuses the file. It is a word list, not a guarantee:
   all-lower-case "mac", "macs" and "windows" are not caught (a window on screen; every
   other platform word counts in any case), so
   capitalise the platform; upper-case "MAC" counts as the Mac, so reword "MAC
   address". Read each line as a user of the other platform. If every highlight is for
   one platform, the other platform's cut stops (release.sh and the Windows build each
   pass their platform): tag one for it, or set KOSMOS_CUT_NO_WHATS_NEW=1. A dismissal
   is recorded against the file's `"version"`, not its words, so changing a file's
   highlights after it has shipped (for example a Windows highlight added for the next
   Windows number in `"also"`) needs a new `"version"`, or people who dismissed it
   never see the change. A cut whose file is missing, not for the version being cut,
   or not one the window can draw stops here
   (`tools/whats-new-check.js` says why). **A hotfix with nothing to announce:**
   `KOSMOS_CUT_NO_WHATS_NEW_WHY="<why, in a sentence>" KOSMOS_CUT_NO_WHATS_NEW=1 yarn release X.Y.Z`,
   and that release shows no "Kosmos has been updated" window. The reason is required
   (kosmos#10252: four releases in a row went out with the opt-out and nobody noticed): without
   it the cut stops before it starts. The LAST line of a finished cut (and of a step 8 rerun) then reads `THIS RELEASE SHIPS WITH NO
   WHAT'S NEW WINDOW`, with the reason; a cut that shows the window ends `What's New: X.Y.Z
   shows ...`, and a cut whose check could not run ends `WHETHER THIS RELEASE SHOWS A WHAT'S NEW
   WINDOW IS NOT KNOWN`: read the list at the cut's commit before any promote. Whoever gives a promote its go reads that last line first. The check runs again on the frozen tree (`2b-ii`), since the
   shared checkout can move during a cut. **A Windows build checks the same file for its own
   version (#4928)**, so when Windows is cut on another number for the same release, add that
   number to the file's `"also"` list (`{"version":"0.7.16","also":["0.7.13"],...}`) and both
   platforms show the window; `KOSMOS_CUT_NO_WHATS_NEW=1` skips it there too.

   **Then, still in step 1, test-sign with the cut's own identity (#3579; the cut
   labels it `1c`)**, before anything is bumped or built. Step 4 signs Developer
   ID. Over a plain SSH session the login keychain is **locked**: the identity is
   listed, but codesign cannot reach the key and fails with
   `errSecInternalComponent`. That killed the 0.6.91 cut twice at step 4, after
   the full suite and the page layer, and a cut cannot resume. Now it stops in
   about a second and mutates nothing. **Driving a cut on Mortals over SSH:** in
   the SAME session that will run the cut, `security unlock-keychain
   ~/Library/Keychains/login.keychain-db` (it prompts for the login password),
   then run the cut in that session. An unlock in one SSH session did not reach a
   cut detached (nohup) into another. The preflight prints these commands when it
   finds the lock.
   Since #3647, 1c also checks the two credentials that step 3c's pkg rebuild
   would need, on every cut: that
   `security find-identity -v` lists the **Developer ID Installer** identity
   (missing or expired refuses), and that the notary key's secrets-map target
   (`KOSMOS_NOTARY_SECRET_TARGET` in `tools/lib/signing-identity.sh`, today
   `kosmos-notarize`) resolves to a readable file. Either one missing refuses at
   1c, naming every missing credential and its fix, instead of dying at 3c after
   the suite. Mortals holds all three signing credentials (app, installer, notary
   key).
   Since #5137, step 4 notarises the app binaries on every cut, so 1c also
   refuses a cut while `KOSMOS_NOTARIZE`, `KOSMOS_NOTARYTOOL_CMD`,
   `KOSMOS_NOTARY_CODESIGN_CMD`, `KOSMOS_NOTARY_LIPO_CMD`,
   `KOSMOS_NOTARY_RETRY_DELAYS`, or (since #5896 slice 3) `KOSMOS_STAPLER_CMD`,
   `KOSMOS_STAPLER_RETRY_DELAYS`, `KOSMOS_NOTARY_SPCTL_CMD` or
   `KOSMOS_NOTARY_XATTR_CMD` is exported (even empty), and then makes one
   authenticated `notarytool history` request to Apple with the notary key, so a
   bad key or an outage refuses before the bump is pushed. Since #5896 slice 3,
   step 4 also submits the sealed `app/Kosmos.app` in the same submission,
   staples its ticket, and refuses unless a quarantined copy is accepted by
   `spctl -a -t exec -vv` as "Notarized Developer ID" of our team (a downloaded,
   quarantined copy that is not notarised is rejected by `spctl`, measured on #5896).
   `KOSMOS_NOTARY_PROBE_BIN`
   is deliberately not refused: like `KOSMOS_CODESIGN_BIN` it replaces only that
   probe (the release-gate tests set it), says "not probed" when set, and step 4
   still notarises for real.

   **Last in step 1, the cut prints when each Claude sign-in on this machine ends
   (`1h`, kosmos#10086).** The promote's agent gate runs here hours later and held
   on 0.8.48, 0.8.51 and 0.8.52 because a sign-in had ended. **It is information
   only and never refuses or stalls the cut** (it waits about 100 seconds at most): "ends within two days or has ended"
   means sign in again before the promote, or plan the hand check. It reads only
   in a real cut (never under CI, a test run or a sandbox HOME, where it says why),
   and its lines are for this terminal and log only: cut them out before pasting a
   cut log anywhere public.
2. **Bump `package.json`.** One place. `engine/update.js` compares this against
   the served `latest.json`, numerically rather than lexically.
3. **The whole suite**, on the tree that ships. A red with node's tally at 0 (a shell
   stage or the browser-check gate) is re-run alone once (`tools/lib/cut-rerun-guard.sh`,
   #2006); green dismisses it as contention, red aborts the cut. One attempt by default
   (#5907); `KOSMOS_SUITE_RERUN_MAX=3` set before a cut allows up to 3.
4. **Build**, then copy the bundle, `.sha256` and `latest.json` to the site.
   The build notarises `kosmos-app`, `kosmos-tunnel` and the sealed
   `app/Kosmos.app` with Apple just before packing (#5137, #5896), refuses
   unless Apple's ticket lists every architecture slice's cdhash, then staples
   the ticket to the app and refuses unless a quarantined copy is accepted as
   "Notarized Developer ID" of our team. That waits on Apple: usually minutes,
   and past an hour when Apple is slow (each wait gives up at 30 minutes and is
   tried twice, the upload and log fetch retry, and a lagging staple is tried
   for up to about 8.5 minutes more). A failure there comes after the bump. It counts
   toward the cut's duration `D`, so a hand-stamped page (option (b) under the
   versions entry below) has less room than it did before #5137.
   ⚠️ The tarball and `latest.json` must land in the **same deploy**: shipping
   one without the other tells every installed copy to update to a version the
   download does not contain.
5. **Copy `/setup`.** 🛑 It is served from the site **root**, not from `dist/`,
   so copying the bundle does not carry it - and **both** paths run it: a new
   install (`curl … /setup | sh`) and an existing one updating itself
   (`engine/update.js` re-runs `setupUrl()`). It was stale on the site by a
   whole change before this step existed, **while three correct checks of the
   bundle passed.**
   **#5032: channelled.** A staging cut writes `/setup-staging` (+ `.sha256`) and
   leaves `/setup` at the prior prod installer; `tools/promote-channel.sh` copies
   the pair onto `/setup` at the promote. A prod-channel cut writes `/setup` as
   before. Staging boxes update from `/setup-staging` (`setupUrl()` keys on the
   install pointer). Before this, a staging cut's untested installer ran on every
   prod box against the old prod tarball.
6. **Confirm the bundle says the version** before publishing it.
7. **The versions page needs its entry, re-checked at the moment of deploy.**
   Step 1 already asked; this asks again because the site checkout can change
   under a cut that runs fifteen minutes, and a stamp that agreed with the clock
   at step 1 can be stale by now. Copy is ruled by Mona Lisa; the timestamp is
   the only field written at release time, and the page's own rule is never to
   edit an existing entry.
8. **Deploy.**
9. **Verify what is SERVED** - `tools/verify-served.sh`, retried, because a
   deploy is live before every edge has it and one read cannot tell "not
   published" from "not yet".
10. **Restart the board on THIS Mac, if it runs from this repo.**
   `tools/restart-local-board.sh`. Installs update themselves from what step
   9 verified; the developer's own board runs the repo under a hand-written
   launchd job and never did, so every release (and every merge that touched
   `engine/` or `server.js`) left it serving the previous code until somebody
   noticed: three stale-board incidents in one day (#360). It restarts only
   when `com.kosmos.board` exists AND its working directory is this repo, and
   says which case it found; from a worktree it declines, because the job
   runs main's code, not the worktree's. Between releases, `bash
   tools/restart-local-board.sh` from the main checkout is the one command.


## Why the verification is a separate script

`tools/verify-served.sh` **derives the artifact list from the code that fetches
each one**, and cites the line beside it:

| artifact | who fetches it |
|---|---|
| `/setup` | new installs, and `setupUrl()` in `engine/update.js` on every update (prod) |
| `/setup-staging` | staging installs and staging boxes' updates (#5032) |
| `/dist/latest.json` | `engine/update.js:82`, every 15 minutes |
| `/dist/kosmos-arm64.tar.gz` + `.sha256` | `install/setup.sh` |
| `/dist/tmux-arm64.tar.gz` + `.sha256` | `install/setup.sh:373` |

🔑 **A hand-maintained list of "things we ship" drifts from the things actually
fetched, and the drift is invisible.** Deriving it means a new fetch in the
product becomes a new line in the check rather than something somebody has to
remember.

⚠️ **It leads with a 404 control.** An empty body and a missing file look
identical, and a wrong URL reads as an outage - that happened to a reviewer
within a minute of 0.2.11 going out. The control's own first version was buggy
(`curl -fsS … || echo 404` printed `404404`, because `-f` makes curl exit
non-zero and the fallback appends), which is the best argument for it.

## Proving a check can fail

```
bash tools/prove-it-fails.sh <test-file> <label> <node-expression>
```

Breaks the code on purpose, runs the named test, and restores.

🛑 **It refuses on a dirty tree, and that refusal is the point.** The loop ends
in `git checkout`, which discards uncommitted work silently. On 2026-08-21 that
ate a real fix **seven times in one day** - twice unnoticed until a test written
minutes later failed, and once a reverted state was committed on top of the loss.

⚠️ **"Commit before you perturb" was written down after the first one and failed
six more times.** A habit that has to hold seven times a day is not a habit, it
is a load-bearing assumption. The tool holds it instead.

## What is deliberately not automated

- **The versions-page copy.** It is ruled, not generated.
- **The merge.** Josh's standing rule is that a ready PR gets merged without
  waiting for him, but *what* goes in a release is a judgement about what has
  been through review.

## After a failed cut, before the next one

Seven attempts were needed to serve 0.5.24 on 2026-08-24. Five stopped on true
reds, and the gates were right every time. Two stopped on what the previous
attempt had left behind, and those are the ones this section exists to end. A
failed cut is not clean: it may have written into the site checkout before it
died, and the next attempt trips on the leftovers with a message that describes
a different problem.

**First: did it actually fail? (#5471)** A cut that stopped at step 8 may have shipped. `vercel deploy`
has exited non-zero ("Error: fetch failed") after uploading everything while Vercel finished the build
and went live a minute later (0.7.26, 0.7.27). Step 8 now checks for that itself. And an exit 0 is not
proof either: on 0.8.05 the CLI returned 0 after a partial upload with no deployment made (#8494). So on ANY exit it
compares the served `dist/kosmos-<V>-arm64.tar.gz.sha256` with the one the cut wrote, up to
`KOSMOS_DEPLOY_LANDED_TRIES` times (default 24, a whole number from 1 to 9999), `KOSMOS_DEPLOY_LANDED_WAIT_S`
apart (default 15 s, 0 to 9999; step 1 refuses a bad value before anything is built or pushed). It prints this
cut's sha before it starts waiting:
- **It matched:** the log says `THE DEPLOY LANDED although vercel deploy exited N` (after a failure) or
  `vercel deploy exited 0 and this cut's build is served` (after a success), and the cut carries on.
- **An exit 0 that never matched** says `vercel deploy exited 0, but no deployment of this cut's <V> build was
  seen served` and fails the same way as the next case.
- **It never matched:** the cut fails. Compare the sha it printed with the served one before you revert
  anything or re-cut (a re-cut rebuilds a cache-immutable tarball name with different bytes):

  ```
  curl -fsS "https://installkosmos.com/dist/kosmos-<V>-arm64.tar.gz.sha256?t=$(date +%s)"
  ```
  The same sha means this cut landed late; a different one means another build of `<V>` is served.
  **If it landed late, the release shipped: do not revert and do not re-cut.** Step 7b had already
  pushed the site commit before deploying, so the site repo matches what is served. Steps 9 onward did
  not run: 9 (what users receive), 9b (the served bundle is the frozen tree), 9c (the served `.pkg`), 9d
  (the manifest), 9e (the outside audit) and the steps after them. Step 9's checks can be run by hand
  (`KOSMOS_VERIFY_POINTER=latest-staging.json KOSMOS_VERIFY_SETUP=setup-staging SITE=<site> REPO=<repo> bash tools/verify-served.sh`
  on a staging cut, `latest.json` and `setup` on a `KOSMOS_CUT_CHANNEL=prod` cut, with `<repo>` a checkout
  at the cut's version: it reads the version from `package.json` and hashes `install/setup.sh`); the
  others stay unverified unless you repeat them, so say so where you record the release. On a staging
  cut, confirm prod's `latest.json` and `/setup` did not move.

  **The tested build is kept, and a network error is retried (kosmos#9685).** Step 8 tries `vercel deploy` again,
  up to 4 tries 60 s apart, when it ends on `Error: fetch failed` as well as on `Not authorized` (a promote through `tools/deploy-site.sh`
  still retries only `Not authorized`: it has no landed check). Before each
  retry it first asks whether the failed try is served after all, then runs the freeze and served checks and, on a
  staging cut, the served `Kosmos.pkg` check (kosmos#8167). If the failed try is served, or any of those checks
  refuses, there is no retry and the landed check below decides whether the cut goes on: a refusal's "nothing was
  deployed" means no new deploy, and the failed try can still go live late, as on 0.7.26 (then the cut goes on as deployed, even past a freeze
  that appeared meanwhile, because that deploy already moved the pointer). If the cut still fails,
  its unserved version-named files (the tarballs, their `.sha256` files and the manifest) are moved out of the
  site's `dist/` into `<site>.aborted-<V>-<UTC stamp>/` beside the checkout instead of being deleted: never
  deployed from there, kept so the build the suite tested is not lost. Remove the folder by hand once the cut is
  resolved: `<V>` serves, or it is re-cut as a new version.

  **Deploy that kept build without re-cutting (kosmos#9686), staging cuts only.** On the machine that ran the cut,
  from an up-to-date main checkout of kosmos (it runs its own copy of the deploy checks), once no cut is running:

  ```
  tools/release-step8-rerun.sh <V> <site>.aborted-<V>-<UTC stamp> --log <the failed cut's log>
  ```

  It refuses unless the kept build is the one the log's step 8 record line says was tested, and the site's
  origin/main still names it on staging (pointer, committed manifest, Linux pointer). It then deploys an export of
  origin/main plus the kept files with step 8's checks, and runs release.sh's steps 9 to 11. It deploys
  origin/main's tip, so any site commit pushed after the cut ships with the build; it lists those commits
  before deploying. It never changes the
  kept folder, so a failed rerun can be run again. It marks itself as a cut, so no cut starts beside it. Once
  the build is served it copies the pair into the site's `dist/`. A prod cut (`KOSMOS_CUT_CHANNEL=prod`) is
  still re-cut, pinned at the pushed bump: a prod cut also
  rewrites the unversioned download, which the rerun does not do.

  **Run a promote with `tools/promote-run.sh`, not hand-made copies (kosmos#10350).** Set the site-deploy hold
  below first, with a value naming the version: the script stops if it is not set for V, and pushes nothing if it is cleared while the gates run. Clear it
  after the served bytes are verified. It takes the version and the approved bytes as arguments
  (`--site --version --sha --linux-sha --setup-sha --commit --approval`), needs the site checkout on main and puts
  it back to what origin serves (stopping on a commit origin does not have), checks the approved bytes on disk and
  in the commit that published them, runs `tools/promote-channel.sh --version --sha --commit`, then commits the
  pointers (with the approval in the commit), pushes and deploys with this checkout's tools. While the gates run it
  prints nothing for 30 minutes or more; their output is in the log it names at the start. **A gate that holds ENDS
  it, exit 20,** and its last line reads `PROMOTE-HELD <V>: <the gate's line>`. It never waits for a go-file: a
  forced promote is a second run with `--force --hand-check "<what you checked on V, and how>"`. Once its arguments
  are accepted, a run's last line starts `PROMOTE-DONE`, `PROMOTE-HELD`, `PROMOTE-REFUSED`, `PROMOTE-STOPPED` or
  `PROMOTE-UNFINISHED` (exit 0, 20, 21, 22, 23), so a watcher reads one line. After an UNFINISHED from the push, the deploy, or
  a hold cleared while the gates ran (each comes after its pointer commit), set the hold if it is off and run it
  again: it does not rerun the gates for a pointer written by a commit marked `Promote-Run:` (a marker, not a proof:
  either way the pointers and installer must be byte for byte the approved commit's staging files before anything
  is pushed), and it pushes that commit if it is still unpushed. If the push was refused because origin moved, rebase that one commit onto
  origin/main by hand first. After any other UNFINISHED the checkout is left as it is, and the next run stops on it
  until it is finished by hand. A run that ends without a verdict of its own still ends on a `PROMOTE-UNFINISHED`
  line, exit 23. It stops if origin's pointer already names V and no run of it wrote that pointer. With `--claude-passed <file>` (kosmos#11337) it also commits
  `dist/claude-passed.json`, the Claude Code version boards may move to, in the same pointer commit: give it the file the
  #10779 watch writes on the fleet Mac (`~/.local/state/claude-redraw/claude-passed.json`, copied to the machine that
  runs the promote). It is published only at a promote, never at a staging cut, because boards on every channel read
  the one file. A missing or malformed file, or a version lower than the published one, never stops the promote: the
  published copy stays and one `claude-passed:` line says why (`--claude-passed-lower` publishes a lower one on purpose; a published
  copy that cannot be read is replaced by any valid version, and the line says it was unreadable). The one stop: an
  earlier run's unpushed promote commit whose carried file no longer reads as a version is not pushed.
  A re-run whose pointers an earlier run already committed, pushed or not, leaves it as it is, so it never reaches origin apart from
  them; publish it at the next promote. The deploy's served checks do not read this file: after DONE, fetch
  `https://installkosmos.com/dist/claude-passed.json` and check its version. Run it from a current checkout of main: it uses the tools beside it
  and does not update itself. On 0.8.51 the copied phase A exited 0 on a hold and phase B waited for a file; the
  hold was found 16 minutes later by reading the log.

  **Hold automatic site deploys for the promote (kosmos#6305).** The site-deploy backstop (kosmos#6266, a job on
  Mortals) asks GitHub for a site deploy whenever the site's main is ahead of what is served. Before promoting, set
  the hold, and clear it once the promote is served and checked:

  ```
  gh variable set SITE_DEPLOY_HOLD --repo joshualeestone/chaoskosmos-site --body "promoting <V>"
  gh variable delete SITE_DEPLOY_HOLD --repo joshualeestone/chaoskosmos-site
  ```

  While it is set, the backstop asks nothing and its last tick says `held: <reason>`. It holds ONLY the backstop. The
  site's deploy workflow does not read the variable, so its own runs still deploy site main during a hold: a push to
  the site repo, its 15-minute schedule, and a manual run. Do not push to the site or run its workflow during a
  promote; its schedule is best effort and may still fire. If the
  variable cannot be read (the backstop's gh login lost access), the backstop holds too, every tick, until that read
  works again; its last tick says so. A forgotten hold stops automatic site deploys, so clear it in the same sitting;
  `gh variable list --repo joshualeestone/chaoskosmos-site` shows whether one is set.

  **Before any promote, put the site checkout back to what is served, in this order.**
  1. **The tracked files, from origin.** Step 7b and the trap leave the checkout behind origin's main:
     its local `dist/latest-staging.json` (or `latest.json`) still names the PREVIOUS version, and
     `tools/promote-channel.sh` reads that local pointer. Fast-forward to origin's main (on 0.7.27 the
     only local change was `versions.html`, identical to origin's, so it was discarded first). That also
     brings back the tracked manifest and installer files.
  2. **The tarball pair, from the served host.** The trap moved the untracked
     `dist/kosmos-<V>-arm64.tar.gz` and `.sha256` out of `dist/` into `<site>.aborted-<V>-<UTC stamp>/` if this
     cut created them (kosmos#9685), and a refresh cannot bring back gitignored files, so promote-channel.sh
     would refuse on a missing artifact. Fetch them from the host; the kept copies are a cross-check (the same
     bytes, when it landed late):

     ```
     cd <site>/dist
     curl -fsS -O "https://installkosmos.com/dist/kosmos-<V>-arm64.tar.gz"
     curl -fsS -O "https://installkosmos.com/dist/kosmos-<V>-arm64.tar.gz.sha256"
     shasum -a 256 -c "kosmos-<V>-arm64.tar.gz.sha256"
     ```
     The sha must also equal the one the cut printed.
  3. **The unversioned pair** (`kosmos-arm64.tar.gz` and `.sha256`, also gitignored) needs nothing on a
     staging cut: it is prod's build, and a staging cut serves it unchanged (measured on 0.7.27: served
     and local both 0.7.25's). On a `KOSMOS_CUT_CHANNEL=prod` cut the trap put back the PREVIOUS release's
     pair, so fetch the served one the same way, or the next deploy from this checkout serves the old
     pair again.

  The cut's own record still shows it failing, with the CLI's exit code.

The cut prints this sha before it deploys, so it is in the log however the cut ends. Keep the log: once a
failed cut ends, its trap moves the local `.sha256` (if this cut created it) out of the site into
`<site>.aborted-<V>-<UTC stamp>/` (kosmos#9685), and if that move fails it deletes it, leaving the log line as
the only record. A terminal Ctrl-C usually ends the whole cut through its own trap. A deploy stopped
by an interrupt or terminate that reached vercel alone (exit 130 or 143), or a cut whose own
`.sha256` cannot be read (it printed `<unreadable>`), fails at once without waiting. Any other failure,
including one before anything was uploaded (not authorized, no project link), waits the full time first;
Ctrl-C ends that wait safely.

1. **The versions entry's stamp.** **Two shapes, and the second removes the guess.**

   **(a) Leave it as a FILE and let the cut stamp it (#1455, preferred).** Write the
   entry into `$REPO/.release-entry.html` (or wherever `KOSMOS_ENTRY_FILE` points),
   with the literal word `TIMESTAMP` where the time goes. Step 1 accepts it as pending;
   step 7a inserts it and stamps it with the minute it actually publishes. **Nothing to
   predict, so nothing to age.** The file is gitignored: it is an input to a release,
   not a tracked file. The copy is still yours to write - only the timestamp and the
   placement are mechanical.

   ⚠️ **After a SUCCESSFUL cut the file is NOT removed (#2513).** It stays at
   `$REPO/.release-entry.html` still holding the id of the version you just shipped
   and the literal `TIMESTAMP` placeholder, unreplaced: step 7a's stamp is written
   onto the page (`$SITE/versions.html`), never back into this file. Nothing
   incorrect can ship through it: the NEXT cut's
   step 1 refuses the leftover file - its id still names the shipped version, not the
   one now being cut - naming the file and stating why, before anything is built.
   (Version mismatch is the reason THIS leftover trips; step 1 also refuses a pending
   file for missing/duplicate `article` blocks or a missing `TIMESTAMP`, each named
   the same way.) But that refusal is an extra, surprising paragraph on an
   otherwise-clean start. **Overwrite the file with the next
   release's entry, or delete it, when you begin the next cut** and the refusal
   never appears. Having the cut remove it for you was rejected deliberately (#2513):
   the cut path is the highest-blast-radius file in the tree, and a cut that deletes
   an operator-written input is the exact move `release_site_restore` already refuses,
   since it never removes what it did not certainly create. (This is a different
   leftover from the dead-attempt one below: that is a FAILED attempt leaving the
   entry on the PAGE; this is a SUCCESSFUL cut leaving the source FILE.)

   **(b) Hand-stamp it on the page.** **Set `rel-d` to about FIFTEEN minutes AHEAD
   of launch**, in the site's `versions.html`. This is the original flow, unchanged and
   still fully gated. The detail below is why the window is what it is, and it applies
   only to this shape: under (a) the stamp is written at the deploy, so it is zero
   minutes old when the gate reads it.

   **Two gates read it, and they do not use the same window (#1463).**

   | gate | accepts in the PAST | accepts in the FUTURE |
   |---|---|---|
   | step 1, before anything is built | **4 minutes** | 20 minutes |
   | step 7, at the moment of deploy   | 20 minutes     | 20 minutes |

   The entry is written once, by hand, so every failed attempt ages it; attempt
   four died on a 40-minute gap after three earlier attempts had burned the
   window. **Step 1 is stricter on the past side on purpose:** an entry already
   fifteen minutes old would pass a 20-minute window at step 1 and then read
   `+15 + D` at step 7 and die after the suite, the browser gate, the install
   gate and the build. Step 1 can see that it is doomed, so it says so in three
   seconds. The future side is 20 at both and is deliberately not widened, since
   a forward stamp is what the guard was built to catch.

   ⚠️ **Stamp for when you expect to PUBLISH, never for now.** A now-stamp passes
   step 1 and then arrives at step 7 having aged by the length of the cut, which
   is what a re-cut most often dies on. This is also why the two refusals give
   different advice: step 1 says "stamp for publication", step 7 says "paste the
   clock line", because at step 7 there is no cut left to age it.

   🛑 **AND THERE IS A CEILING THIS CHANGE INTRODUCES.** With `A` the minutes you
   stamp ahead and `D` the cut's duration, step 1 needs `A <= 20` (nothing may be
   stamped further ahead than the future bound) and step 7 needs `A >= D - 20`
   (it must not have gone stale by the time we deploy).

   | you stamp | the cut can take up to |
   |---|---|
   | `A = 15`, the recommendation above | **`D = 35`** |
   | `A = 20`, the most step 1 allows   | `D = 40`, the absolute ceiling |

   ⚠️ **So the wall an operator actually meets is 35 minutes, not 40.** Forty is
   reachable only by stamping the full twenty ahead, which is not what the
   headline tells you to do. If a cut is running long, stamping further ahead
   buys time up to `A = 20` and no further; past `D = 40` nothing passes both.

   ⚠️ **This is a real loss and it is worth knowing before you meet it.** Before
   #1463 only step 7 read the stamp, so `A` could simply track `D` and an
   arbitrarily slow cut still worked. **So if a cut is crawling and you are
   re-stamping repeatedly to chase it, stop: re-stamping cannot succeed.** The
   fix is to shorten the cut, or to widen `KOSMOS_LATE_PAST_BOUND` deliberately,
   never to keep guessing at the stamp. Nothing in the code pins `D <= 40`; it
   is a property of the machine on the night. Since #5137 `D` includes step 4's
   wait on Apple's notary service, which a slow night at Apple alone can push
   past 40 minutes; prefer option (a) when Apple is slow.

   ⚠️ **AND IF STEP 1 SAYS "IN THE PAST" ON AN ENTRY YOU JUST WROTE, CHECK THAT
   YOU STAMPED IN CENTRAL.** The gate reads the stamp as an America/Chicago
   wall-clock time on any machine (#1464), so the entry must carry a Central time.
   The refusal prints the Central clock it compares against ("the clock says:
   ..."); copy THAT line, do not run `date` on a non-Central machine, whose local
   time the gate would read as hours off. On a Central cutting machine the
   machine's own `date` is already Central, so it works there without thinking
   about it; the trap is a non-Central box.

   ⚠️ It bites harder than it used to because the past side is now 4 minutes
   rather than 20, so a four-minute difference between two clocks that never
   mattered before can refuse you. The timezone half of this -- the gate reading
   machine-local time while the page is written in Central -- WAS carded as
   **#1464 and is now fixed**: the reader forces America/Chicago (DST-aware) and
   the writer emits the correct CDT or CST label, so a non-Central machine and the
   November switch both read correctly.

   ⚠️ **The tighter bound also refuses some entries step 7 would have accepted.**
   The 4 is derived from a cut taking about fifteen minutes: an entry any older reaches step 7 over the 20-minute line; on a fast cut
   (`D = 8`) an entry ten minutes old would have reached step 7 reading 18 and
   passed, and step 1 refuses it at 10. That is deliberate and it costs one
   re-stamp and three seconds, but it is a real false refusal and you should
   recognise it rather than hunt for a cause.

   ⚠️ **All THREE bounds are overridable if you genuinely need to**, not just the
   late one: `KOSMOS_STEP1_PAST_BOUND`, `KOSMOS_LATE_PAST_BOUND` and
   `KOSMOS_FUTURE_BOUND`. The step 1 bound is the one that will have stopped you.
   The future bound was undocumented here while being equally overridable, which
   is the worst combination: reachable and unmentioned.

   📌 **How binding is the ceiling in practice? NO RECORDED CUT HAS EVER TAKEN
   MORE THAN TWENTY MINUTES to reach step 7.** So the `D <= 35` wall is real and
   has never been hit. It is documented because it is a property this change
   introduced, not because it is a live problem.

   ⚠️ **A COUNT USED TO SIT HERE AND IT IS DELIBERATELY GONE.** It read "87 cuts
   ... 12.5 to 19.2 minutes". Three separate passes over
   `~/.claude/logs/cut-suite-runs.log` produced **87, 82 and 73** for the same
   question, because the log has to be paired started-to-completed, some
   completions carry early step labels, and a few rows are sub-minute aborts.
   **I published the 87 and it did not reproduce even for me.**

   ⇒ The maximum is robust and every pass agreed on it; the population was
   decoration and I kept getting it wrong BECAUSE it was decoration. Re-derive a
   count yourself if you need one, and state your pairing rule when you do.

   📌 **Where fifteen comes from.** Measured on the 0.6.06 attempt of 2026-08-28:
   launch 21:56:18, step 7 at 22:12:04, so **15m 46s**, and a slow browser gate
   stretches it. An earlier version of this runbook said ten to twelve minutes;
   that figure is superseded, not merely supplemented, and it has been removed
   rather than left standing above its own correction.

2. **A versioned tarball from the dead attempt.** If the attempt got past 4b it
   copied `dist/kosmos-<V>-arm64.tar.gz` into the site checkout. The next build
   produces different bytes (builds are not byte-reproducible: codesign
   timestamps, tar mtimes), and step 4b then refuses "different bytes for a
   cache-immutable name". That guard is right when the file was SERVED.
   **Step 1g now decides this itself, before anything is built (kosmos#8562):**
   it refuses at once if an earlier cut of `<V>` from this clone was seen served
   at step 8 (a marker in the clone's git dir); otherwise it reads the served
   `kosmos-<V>-<family>.tar.gz.sha256` for each family, with a made-up version
   and the prod pointer's own version as controls, and moves never-served
   leftovers into a dated folder beside the site checkout (nothing deleted). It
   refuses on anything it cannot read cleanly. A committed Mac manifest of `<V>`
   with no leftover file makes it read the host too (kosmos#8563): served is
   refused there, before any build; never served goes on with a one-line note,
   because step 4b copies a new Mac manifest over it. **The name itself is guarded later,
   at 7b (before the site commit) and step 8 (before vercel and each retry):**
   each reads the served `.sha256` again and refuses if another build of `<V>` is
   served, retrying a short host blip for at least two minutes (up to about
   eight when every read times out). That narrows the
   window to the deploy itself; it does not close it.
   To check by hand, read the `.sha256`, not the tarball:
   `curl -s -w ' %{http_code}' https://installkosmos.com/dist/kosmos-<V>-arm64.tar.gz.sha256`.
   A checksum with a 200 means it was served (bump the version). A 404, the same
   as `kosmos-0.0.0-x-arm64.tar.gz.sha256` gets, means it is not served now
   (move the local files aside and re-cut; step 8 still checks before it
   deploys). Anything else (a 5xx, a timeout) proves neither: read it again
   later. A committed Linux manifest for `<V>` from the dead attempt's step 7b
   commit also has to go (revert that site commit), or step 4b refuses it; step
   1g says so.
3. **The site checkout's uncommitted state.** A dead attempt can leave
   `dist/latest.json`, `setup.sha256` **and, under shape (a), the versions entry
   itself** modified.

   🛑 **The pending-entry shape has a leftover of its own, and it is the one that will
   surprise you.** Step 7a inserts the entry into `$SITE/versions.html`. If the attempt
   dies at 7a or later, the entry is now ON THE PAGE, stamped for the minute that
   attempt reached 7a. The retry therefore takes the ORIGINAL gate, on the page, at the
   4-minute past bound - so once that stamp is more than four minutes old the next
   attempt refuses, and step 1's advice ("leave it as an entry file carrying TIMESTAMP
   and the deploy stamps it for you") is advice you already followed and cannot
   re-engage.

   ✅ **The fix is one line and it is not obvious from the refusal:** remove the
   inserted entry from `$SITE/versions.html` (`git -C <site> checkout -- versions.html`
   if nothing else in it is yours), leaving your `.release-entry.html` in place. The
   next attempt inserts and stamps it again, fresh.

   ⭐ "Nothing to predict, so nothing to age" is true of an attempt that dies BEFORE
   7a, which is most of them. It stops being true the moment the entry is on the page.

   As for `dist/latest.json` and `setup.sha256`: the next successful cut makes them
   consistent and commits them; until then, nobody should deploy the site by hand
   (`vercel deploy` from the checkout publishes the working tree, #649).
4. **The tree must hold still.** Every attempt freezes to the sha at its start
   and takes ~25 minutes; a merge that lands mid-cut cannot be in it, and a page
   check that reads the live checkout can go red on it. Attempt six died on a
   Settings change that merged at minute three. So every cut holds merges for its
   duration, and the hold lifts the moment the cut's pointer flips
   (`latest-staging.json` for a staging cut, `latest.json` for prod) or the cut is
   called off. The cut's own banner at step 2b says so (#6130).

A red at any step is read, not retried. Of the seven, four found real defects
(a caution that had vanished from the product, a bundle expectation frozen at
the broken state, a phone layout stacking on itself, a bundle that could not
install); a "retry the flake" would have shipped every one of them.
