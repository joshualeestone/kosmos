# bc-full-ci-2518: run the FULL browser-check set in PR CI, judged against a measured runner-fragile list

Addresses #2518 (the CI-integration half; decision recorded on the card 2026-09-24 10:10 CDT).

## Problem
The cut's 3b runs every browser check. The PR-time CI job runs only a DOM-state allowlist, so a PR
can break a check only the cut runs and merge green: #3493 broke render-fields that way and the
0.6.91 staging cut caught it. The surface map covers 71 of 195 checks and cannot see a CSS
change by construction, so "run the covering checks" would not have caught #3493 (measured).

## Decision
- A second, ADVISORY job in browser-checks.yml runs the full set on the same PRs.
- browser-checks.sh writes a results file at its summary when KOSMOS_BC_RESULTS_FILE is set
  (a `complete` line, the count run, one line per failed check). Only at the summary, so a
  cut-short run has no file.
- tools/bc-ci-triage.sh reds the job only for a red outside
  docs/browser-checks/ci-runner-fragile.txt, or for a run that cannot be trusted (no file, not
  complete, zero checks). Each list entry names the run that showed it red on an unchanged tree.
- tools/test-bc-ci-triage-2518.sh pins the verdicts; wired into test:shell.
- The list starts EMPTY and is filled from this PR's own runs (this PR changes no rendered
  behaviour, so every red in them is the runner's), repeated before it is trusted.

## Rejected
- Covering-only (surface map): misses the CSS class, measured on #3493.
- Replacing the allowlist job: its green means something specific and fast.
- Blocking: kosmos has no required checks (#835), and a red that is usually noise trains
  everyone to ignore red. It is advisory until the fragile list is stable.

## Weakest premise
That a few baseline runs are representative: a check that flakes 1 run in 5 will not show in two
or three runs, and will later read as a PR's red. The list is meant to grow from measured runs.
