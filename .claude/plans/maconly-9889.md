# maconly-9889: page checks on Linux in pull requests, the Mac-only ones on a Mac (kosmos#9889, lever 2)

Baron picked the shape on #9889 (issuecomment-7416745462), from April's proposal (7416729285).

## Build
- docs/browser-checks/mac-only.txt: the 38 checks red on ubuntu-latest and green on macos-latest (runs 47340872074 and 47307360826), each `<name><TAB><class><TAB><why, with a card>`. Classes: linux-board 17, mac-fixture 7, font 11, webkit 2, touch 1, untraced 0.
- tools/bc-mac-only.js: parse (throws naming the line) and split; CLI `split <names>` prints `linux=` / `mac=` for $GITHUB_OUTPUT.
- tools.browser-checks-mac-only.test.js: sorted, unique, every name runnable (bc-pr-select runnable()), an untraced line names a card other than #9889; controls for each rule; the CLI.
- .github/workflows/browser-checks.yml: select (ubuntu, the #4119 selection plus the split), browser-checks (ubuntu, same check name), browser-checks-macos (macos-latest, skipped when mac= is empty). tools/bc-mac-only.js joins the path filter.
- tools/test-browser-checks-workflow.sh: the per-job invariants for the three jobs.
- docs/browser-checks/README.md: which OS runs a check.

## Baron's conditions
1. reasons, a stale-name test, untraced needs a card: done (0 untraced: update-toast traced to the Linux update pointer #7281, orgchart-phone-718 to #5052's touch finding).
2. Linux job keeps `browser-checks`, Mac job `browser-checks-macos`, plus `browser-checks-select`: done. Say all three in Fleet Builders when the PR opens (it runs the Mac job on every page PR from then on) and again at merge. A select failure turns `browser-checks` red, never a skip.
3. Before/after Mac minutes AND Mac queue wait on the PR (the Mac job still runs on every page PR, so the number of Mac jobs per PR does not fall until the 4 fixed-list Mac-only checks can run on Linux); after merge, read the first 20 PR runs on Linux for reds that pass on a rerun.

## Gate weight
The #2085 keystone pair (render-gated-next, click-first-run) is on the Mac-only list, so on a PR it runs only in browser-checks-macos. Baron's merge pool and every watcher must read browser-checks-macos as a gate of the same weight as browser-checks; say so when the PR opens.

## Validation
Focused (Splinter 11-30): the new test 5/5 and a stale-name mutant red; test-browser-checks-workflow.sh green with three mutants red (Mac job on ubuntu, no skip condition, no pipefail); the split step's script run from the parsed YAML with a malformed list (rc 1) and a no-pipefail control (rc 0); browser-checks-pr-select-4119, tools.browser-checks-wired, test-ci-created-url-6742 green. The pull request's own run is the end-to-end proof (it changes the workflow, so it runs it).

## Weakest premise
One Linux run: the flake rate is unknown until the first 20 PR runs are read (condition 3).

## Fixture probe (branch fixtureos-9889, run 47374203373)
Six mac-fixture checks are green on ubuntu once they write the platform's job file; they come off this list in whichever of the two PRs merges second. render-update-toast was re-sorted to linux-board (a Linux offer is manual, #7938) and render-start-agent-3410's cause rewritten (the sandbox has no systemd dry run).
