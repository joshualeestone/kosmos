# bcstanding-11576: nine New agent and Settings checks join the PR standing list

Card: kosmos#11576, step 3 ("measure whether the New agent and Settings checks are headless-robust enough for the
standing list: run each 10 times on the hosted runner; add only those with 0 false reds"). Step 1 merged as #11580.
Step 2 became #11578.

## Why

`render-settings-agy-3874` first ran in the 0.8.68 cut, two hours after #11555 had broken it: no PR or main run ran
it. A check on the standing list (`KOSMOS_BC_CI_ALLOWLIST` in .github/workflows/browser-checks.yml) runs on every PR
that runs the page layer, so a change that breaks it is caught on its own PR.

## The measurement

- **Mac-only checks** (docs/browser-checks/mac-only.txt) run in the PR's macos-latest job, so the evidence is the
  nightly full run (browser-checks-full.yml, macos-latest): its 14 runs from 12-06 to 12-19.
  render-settings-agy-3874, render-pjsettings, render-create-made, render-settings-nav and render-teamcreate-4557
  passed in all 14.
- **The others** run on ubuntu-latest at PR time, which the nightly does not cover, so a one-time branch
  (bcmeasure-11576, never merged, acked in the stranded list) ran nine of them (the eight added and
  render-newagent-paths-4556) 10 times each with the PR job's own
  steps: run 50614239723, 10 of 10 jobs green, 0 FAIL lines for every check.
- **Retries:** every failure is retried once (`run_one` in tools/browser-checks.sh), in the nightly and in the PR job,
  so a passing job can hide a first-attempt red. The `failed once, retrying` lines were counted for the nine added
  checks: 0 in the 14 nightly logs and 0 in run 50614239723. The nightly logs hold 31 such lines for other checks,
  so the count can see one.
- The candidates are every check whose name is a New agent, create or Settings check (17). The ones already on the
  list (render-settings-403-2047, render-createnav-2190, render-create-prefs-3081) are unchanged.

## The change

Nine checks are added at the end of the list, with a short comment above `KOSMOS_BC_CI_ALLOWLIST` stating the
measurement and the admissions; the reasoning and the left-out list go on #11576, where they can be corrected
without a PR. `tools/bc-mac-only.js split` sends render-settings-agy-3874 to the Mac job and the other eight to Linux.

## The rule, applied

The list admits DOM-state checks, never timing or animation. Measured against that:
- **Node-side waits:** each added check has at most two Node-side sleeps per page load, to let a page settle before reading it
  (render-pjcreate-nav-3134: its server boot plus 600 ms; render-settings-fit-5510: 400 and 150 ms;
  render-create-form: 500 ms; the rest none from Node). render-create-form's 50 ms loop inside the page is a poll with a 30 s deadline.
- **The timing exception, named in the comment:** render-settings-agy-3874 and render-settings-leftover-7825 sleep inside
  the page against the page's own timers, to check that a press too soon does nothing and a later one counts.
  agy-3874 presses 200 ms after arming against AGY_SWITCH_ARM_MS = 700 (3.5x), then about 1100 ms after (1.6x);
  leftover-7825 clicks 80 ms after the repaint against DEL_CHANGED_PAUSE_MS = 1000 (12x), then about 1180 ms after (80 + 1100). A late
  timer errs safe only on the second press. On the first it is the exposure: a stall of about 500 ms (agy-3874) or
  920 ms (leftover-7825) between the two in-page presses makes the quick press count, and the check goes red with no
  fault in the page. agy-3874 also sleeps inside the page elsewhere (1500, 1800 and 2800 ms) to
  let reads finish. agy-3874 is the check this card is about, so leaving it out would leave the card's own failure
  uncaught; both passed every run.
- **Left out, though each passed every run:**
  - render-teamcreate-4557: cost, 378 s on the Mac per run;
  - render-pjsettings: its Node-side waits (1300 ms and three of 1400 ms) and clicks race the page's 1 s auto-advance timer
    across two processes;
  - render-newagent-paths-4556: 26 Node-side waits;
  - render-settings-nav: 19 Node-side waits and an animation;
  - render-create-made: waits for the made mark's animation to settle.
- **render-pjcreate-nav-3134** sleeps a fixed 1200 ms for its server to boot (no readiness poll), a third timing
  admission; #11590 replaces it with a poll.
- **In-page sleeps:** render-settings-agy-3874 and render-settings-leftover-7825 also sleep inside the page for reads
  and repaints (about 25 and 10 waits, 30 ms to 2800 ms). render-create-openai-model-2140 has a 40 ms in-page settle, and render-settings-openai-goldbox sleeps 500 ms in
  the page after its click before reading the success box.
- **Layout and computed style:** render-settings-fit-5510, render-create-form, render-consolidated-settings-2842,
  render-settings-openai-goldbox and render-settings-agy-3874 assert rects or computed colours. The list already
  holds such a check (render-tophead-consolidated-2282); these are admitted on the same measured record, and the
  comment says so.
- **Screenshots:** render-settings-agy-3874 saves pictures only when SHOT_DIR is set; none of the added checks
  compares a picture.

## Cost

From the nightly's timings, the eight Linux checks take about 30 s together on a Mac, and
render-settings-agy-3874 about 31 s in a Mac job that already runs on every page PR.

## Tests

tools/test-browser-checks-workflow.sh passes (it pins the allowlist's form and its keystone check). This PR's own
browser-checks run is the first run of the new list in a PR.

## Weakest premise

That 10 Linux runs and 14 nightly Mac runs with 0 reds make a check safe on every PR. #2445's false reds were on a
slower, older runner; if one of these goes red without a real fault, take it off the list and say so on #11576.
The likeliest such red: render-pjcreate-nav-3134 boots its server with a fixed 1200 ms sleep and no readiness poll, so
a slow runner could refuse the first connection. It passed 10 of 10 on Linux; #11590 replaces the sleep with a poll.
