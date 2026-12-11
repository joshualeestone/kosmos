# kosmos#10732: a slow Ubuntu mirror must not turn browser-checks red

## Measured (job 149527740116, 2026-12-10)
- "Need to get 177 MB of archives", 186 newly installed, 21 upgraded; every Get from http://azure.archive.ubuntu.com (the runner's own mirror list, file:/etc/apt/apt-mirrors.txt).
- 21:27:55 start, 21:37:48 timed out at package 131: about 300 KB/s overall. No check had run.

## Decision
1. Keep the downloaded packages between runs (actions/cache/restore before the install step, actions/cache/save after it, folder ~/apt-keep, apt pointed there by /etc/apt/apt.conf.d/99kosmos-keep). A warm run downloads only what is new.
2. Raise the step limit from 10 to 20 minutes, so a cold run on a slow mirror is slower, not red (at the measured rate 177 MB takes about 10 to 11 minutes).
3. tools/test-browser-checks-workflow.sh asserts the restore, the save (between the install and the checks), the apt setting and the limit; each assertion has a mutant that fails it.

## Rejected
- Retry on another mirror: the mirror was slow, not failing, so apt's mirror list never moves on; detecting "slow" needs a speed watchdog around apt, more moving parts than the cache, and a cold run would still pay it.
- An image with the packages already in it: a container image to build, host and keep current, for one step.
- Raising the limit alone: at a slower rate than measured, 20 minutes still runs out; the cache makes most runs independent of the mirror.

## Details
- Save is its own step right after the install (not the cache action's post step), so a red page check still leaves the packages for the next run; it is skipped on an exact-key hit.
- Key: apt-keep-<ImageOS>-<ImageVersion>-<hash of tools/provision-pw.sh>; restore-keys apt-keep- takes the newest older set when the image or the Playwright pin changes.
- apt checks a kept file's size and hash against the signed package lists before using it, so a wrong kept file is downloaded again, not installed. A pull request's cache is scoped to its own ref (it can read main's, not write it).
- `apt-get autoclean` after the install drops kept files no current list names, so the set does not grow without bound.
- apt writes as root; the install step chowns ~/apt-keep to the runner so the save step can read it.

## Weakest premise
That apt uses the kept folder through Dir::Cache::Archives when `playwright install-deps` runs apt-get itself. Measured only on the PR's own runs: the first (cold) run must show the save step saving about 170 MB, the second (warm) run "Need to get" far below 177 MB. If it does not, the step limit change still stands and the cache comes out.

## Finished looks like
A browser-checks run on a cold or slow mirror goes past 10 minutes on this step without going red, and a warm run's install step downloads little. Seen on this PR's own runs before the card closes.
