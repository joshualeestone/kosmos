# flakycount-11527 (kosmos#11527)

## Finished means
1. `ios/tools/ui-flaky-count.sh` reads the UI job logs that gh 2.100 refuses for their colour codes (measured against GitHub: verdicts for most jobs, not 0).
2. A log that cannot be read is counted and said on stderr with gh's first error line; when jobs ran and no log was read the script ends non-zero (3).
3. `tools/test-ui-flaky-count-10311.sh` covers both against its stub gh, and the new checks fail on the old script.

## Decisions
- Same endpoint (`gh api .../jobs/<id>/logs`), retried with `--allow-escape-sequences` only when gh's error names the flag, as `tools/ci-tree-reuse.sh` does (kosmos#9526). Rejected: switching to `gh run view --job --log`, whose lines carry two tab-separated columns (job, step) before the timestamp, so every anchored pattern in the script would change; and passing the flag always, which an older gh rejects as an unknown flag.
- Exit 3, not 1: 1 already means the list of runs could not be read.
- Exit 3 also when runs were listed and no job list could be read (review 3): the same count of nothing by another route.
- Partly unreadable: the count stands (exit 0) and stderr says how many were left out.

## Validation
During the 0.8.67 freeze (m11167) no heavy local runs: the script's own test is run locally; the full suite runs in CI on the PR.
