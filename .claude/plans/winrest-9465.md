# winrest-9465: the test files the Windows job does not select run nightly on hosted Windows (kosmos#9465)

**Done means:** a scheduled run on main has run every unselected file on Windows, its colour is read from the run, and a planted red is seen to reach the card.

- `tools/windows-rest.js` runs them (all test files minus windows-tests.js's selection), ten shards, red retried once at the shard's end. Reuses windows-tests.js's selection, shards, environment and failure reader, so the two cannot disagree about what is selected.
- `tools/windows-rest-card.js` files one card, comments with what is new, and closes it on green. A shard with no result is red.
- `.github/workflows/windows-rest.yml`: 10:00 UTC, main only by schedule; a dispatch touches the card only with `report: true`.

**Decided:** nightly, not per PR. It is ten hosted Windows jobs of under 9 minutes, no fleet runner, and the PR job already runs the files that speak about Windows. Rejected: selecting all 2,463 files in the PR job (it would add about 80 runner minutes to every PR).

**After merge, by hand:** dispatch a throwaway branch with a planted failing file and `report: true`, see the card, dispatch main to see it close.

**Weakest premise:** one retry is enough to keep runner flakes off the card.
