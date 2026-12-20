# bcstanding-11576: ten New agent and Settings checks join the PR standing list

Card: kosmos#11576, step 3 ("measure whether the New agent and Settings checks are headless-robust enough for the
standing list: run each 10 times on the hosted runner; add only those with 0 false reds"). Step 1 merged as #11580.
Step 2 became #11578.

## Why

`render-settings-agy-3874` first ran in the 0.8.68 cut, two hours after #11555 had broken it: no PR or main run ran
it. A check on the standing list (`KOSMOS_BC_CI_ALLOWLIST` in .github/workflows/browser-checks.yml) runs on every PR
that runs the page layer, so a change that breaks it is caught on its own PR.

## The measurement

- **Mac-only checks** (docs/browser-checks/mac-only.txt) run in the PR's macos-latest job, so the evidence is the
  nightly full run (browser-checks-full.yml, macos-latest, no retries): its 14 runs from 12-06 to 12-19.
  render-settings-agy-3874, render-pjsettings, render-create-made, render-settings-nav and render-teamcreate-4557
  passed in all 14.
- **The others** run on ubuntu-latest at PR time, which the nightly does not cover, so a one-time branch
  (bcmeasure-11576, never merged, acked in the stranded list) ran nine of them 10 times each with the PR job's own
  steps: run 50614239723, 10 of 10 jobs green, 0 FAIL lines for every check.
- The candidates are every check whose name is a New agent, create or Settings check (17). The ones already on the
  list (render-settings-403-2047, render-createnav-2190, render-create-prefs-3081) are unchanged.

## The change

Ten checks are added at the end of the list, with a comment above `KOSMOS_BC_CI_ALLOWLIST` saying why and what was
left out. `tools/bc-mac-only.js split` sends render-settings-agy-3874 and render-pjsettings to the Mac job and the
other eight to Linux.

Left out, though they also passed every run, by the list's own rule (assertion type, never timing or animation):
- render-teamcreate-4557: 378 s in the nightly, a large share of every PR's Mac job;
- render-newagent-paths-4556 (26 fixed waits, 81 s) and render-settings-nav (19 fixed waits and an animation);
- render-create-made: it waits for the made mark's animation to settle.

Their screenshots: render-settings-agy-3874, render-pjsettings, render-create-form and render-settings-openai-goldbox
call screenshot only to save a picture when a folder is named, never to compare one.

## Cost

From the nightly's timings: the eight Linux checks take about 30 s together on a Mac
(not measured on Linux), and the two Mac checks about 46 s, in a Mac job that already runs on every page PR.

## Tests

tools/test-browser-checks-workflow.sh passes (it pins the allowlist's form and its keystone check). This PR's own
browser-checks run is the first run of the new list in a PR.

## Weakest premise

That 10 Linux runs and 14 nightly Mac runs with 0 reds make a check safe on every PR. #2445's false reds were on a
slower, older runner; if one of these goes red without a real fault, take it off the list and say so on #11576.
