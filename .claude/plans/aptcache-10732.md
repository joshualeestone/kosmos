# kosmos#10732: a slow Ubuntu mirror must not turn browser-checks red

## Measured (job 149527740116, 2026-12-10)
- "Need to get 177 MB of archives", 186 newly installed, 21 upgraded; every Get from http://azure.archive.ubuntu.com (the runner's own mirror list, file:/etc/apt/apt-mirrors.txt).
- 21:27:55 start, 21:37:48 timed out at package 131: about 300 KB/s overall. No check had run.

## Decision
1. Keep the downloaded packages in a cache saved on MAIN by a small seed workflow (.github/workflows/apt-keep-seed.yml: on a push to main that changes what the set depends on, every day, and by hand). A pull request restores it before the install and never saves its own: a cache saved by a pull request is visible to that pull request alone, so the first run of every pull request (the case that failed) would stay cold, and about 170 MB per pull request would fill the repo cache in about 60 pull requests (review round 1).
2. The install moves into tools/ci-browser-deps.sh, run by both workflows, so the seed and the check install the same set. It points apt at ~/apt-keep (Dir::Cache::Archives), prunes it with autoclean and gives it to the runner for the save.
3. Raise the step limit from 10 to 20 minutes, so a cold run on a slow mirror is slower, not red (at the measured rate 177 MB takes about 10 to 11 minutes).
4. tools/test-browser-checks-workflow.sh asserts the restore, no pull-request save, the prefix restore, the script contents, the limit and the seed (main and schedule only, install then save); each has a mutant that fails it.

## Rejected
- Retry on another mirror: the mirror was slow, not failing, so apt's mirror list never moves on; detecting "slow" needs a speed watchdog around apt, more moving parts than the cache, and a cold run would still pay it.
- An image with the packages already in it: a container image to build, host and keep current, for one step.
- Raising the limit alone: at a slower rate than measured, 20 minutes still runs out; the cache makes most runs independent of the mirror.

## Details
- Seed key: apt-keep-<ImageOS>-<ImageVersion>-<hash of provision-pw.sh, ci-ubuntu-sources.sh and ci-browser-deps.sh>. The seed only looks the key up (lookup-only); on a miss it builds the set from an empty folder, so the empty-set check means apt used the folder, and no older packages carry forward; the browser checks restore by the prefix apt-keep-<ImageOS>- (their own key never matches by design), so they take the newest set for the image family.
- Trust boundary: a kept file is installed as it is (not assumed to be re-checked against the package lists), so only main saves the set; pull requests only restore it and cannot write a cache main or another pull request reads.
- Until the first seed run after merge (the merge itself changes the seed workflow, so it runs), pull requests are cold and rely on the 20-minute limit.

- Visible in every pull request run: the install step prints which kept set was restored and how many packages were kept before and after (review round 4).
- Deferred (review round 4): nothing alerts when a seed run fails; the browser checks then stay cold, held by the 20-minute limit. The card is not closed until a seed run on main is seen saving and a later pull request run is seen restoring it, with the install step time noted: the package indexes still come from the mirror, so a smaller "Need to get" alone does not show the step is no longer at the mirror mercy (review round 5).
- Deferred (review round 5): the kept set (about 170 MB) shares the repo 10 GB cache, least recently used first out; another large cache could push it out, and nothing checks for that. The seed runs daily, so an evicted or missing set is back within a day.
- Deferred (review round 8): whether a lookup-only check counts as a use for the 7-day unused eviction is not known; if it does not, a set nobody restored for a week can expire while the daily seed still finds it, until the seed key next changes. The worst case is a cold run under the 20-minute limit.

## Weakest premise
That apt uses the kept folder through Dir::Cache::Archives when `playwright install-deps` runs apt-get itself. Measured only after merge: the seed run on main must save about 170 MB, and the next pull request run must show "Need to get" far below 177 MB. This PR own run shows only that the script installs (a cold run within 20 minutes). If the warm run does not drop, the limit change stands and the cache comes out.

## Finished looks like
A browser-checks run on a cold or slow mirror goes past 10 minutes on this step without going red, and a pull request run after the first seed downloads less than a cold one: the set is built once per image, so packages updated on the mirror since are downloaded again. Seen on runs after merge before the card closes.
