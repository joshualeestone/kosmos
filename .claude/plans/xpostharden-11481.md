# xpostharden-11481: five hardenings to tools/x-post.js left after #11479's review cap

Built on xpost-11479 (PR 11482); opened as a PR only after that merges, through Baron.

1. authorize waits out a passing 429, 500 or 504 from the callback, up to 5 in a row (BLIP_LIMIT); a 502 (a parked record that cannot be read) and any other status still stop at once; a 404 or a 503 (the normal "not yet" answers) resets the count; a failed request neither counts nor resets. While it errors the wait backs off (2, 4, 8, 16, 30 s at the default 2 s poll, at most 30 s each), so the five allowed cover about a minute of a rate limit. A 500 or 504 may have taken the parked code before it failed, so it counts as a possibly lost answer in the final message, like a request that threw, and the first one is said at once so the person can start again without waiting out the 30 minutes.
2. A token answer with no scope string saves nothing, even when the rest of the answer is good (X always states the granted scopes; without it the tweet.write check cannot run).
3. X_EXPECTED_USERNAME is trimmed before the leading @ is dropped; a blank one (or a bare @) means the default account; a space after the @ is ignored too.
4. An empty lock file older than 5 s (EMPTY_LOCK_MS) is reported stale, naming a run that stopped before writing its pid; a fresh empty one is a run in the moment between creating the lock and writing its pid, so it is still held.
5. A leading BOM in the post file is dropped before counting and sending.

Tests: one per item, in tools.x-post-11479.test.js; the old "500 stops at once" assertion goes (500 is now waited out), 502 still stops.
