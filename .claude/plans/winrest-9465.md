# winrest-9465: the test files the Windows job does not select run nightly on hosted Windows (kosmos#9465)

**Done means:** a scheduled run on main has run every unselected file on Windows, its colour is read from the run, and a planted red is seen to reach the card.

- `tools/windows-rest.js` runs them (all test files minus windows-tests.js's selection), ten shards, red retried once at the shard's end. Reuses windows-tests.js's selection, shards, environment and failure reader, so the two cannot disagree about what is selected.
- `tools/windows-rest-card.js` files one card, comments with what is new, and closes it on green. A shard with no result is red.
- `.github/workflows/windows-rest.yml`: 10:00 UTC, main only by schedule; a dispatch touches the card only with `report: true`.

**Decided:** nightly, not per PR. It is ten hosted Windows jobs of under 9 minutes (the #8378 pass, run 46425838072), no fleet runner, and the PR job already runs the files that speak about Windows. Rejected: selecting all 2,463 files in the PR job (it would add about 80 runner minutes to every PR).

**After merge, by hand:** dispatch a throwaway branch with a planted failing file and `report: true` and see its trial card; remove the plant, dispatch it again and see that card close. Main's own card goes through the same code with another label; its first real report is the first scheduled night, so read that run whatever its colour.

**Measured on hosted Windows** (run 46432053637, ten shards, main 92a094b458 plus this branch): all 1,597 files ran, 0 flaky, 5 red, each twice, and each one a file winlast6-8378 fixes; six files skip every test.

**Deferred review nits:** past 200 reds, or the night after a lost shard, NEW can name files that were red before (a wrong line, never a wrong colour).

**Weakest premise:** one retry is enough to keep runner flakes off the card.
