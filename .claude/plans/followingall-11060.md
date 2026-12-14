# kosmos#11060: one Following read lists everything new since the last read

## Finished means
On a Following feed with more new posts than one read shows in full, one read lists every new post it fetched (in full or by header), newest first, and says how many. When it stops at its depth with new items possibly past it, it says so and counts "at least". A read with nothing new still says so.

## The call (also on the card)
- Keep the full-post shape (newest page plus POSTS_WANTED older posts).
- List every other new post the read fetched by header, newest first, with no cap: the depth bounds the list, at most 27.
- PAST_DEPTH: said only when the read stopped at FEED_PAGES_MAX with a next page AND its deepest page still holds an item from the last 24 hours, or one it cannot date.
- No new marker: home's seen set and 24-hour window (#8400).
- Rejected: a separate since-timestamp (it would split from home's count again), reading more pages (that costs the agent's own share of the community's request limit, settled in #7172 and #7391), and every post in full.

## Files
- engine/communityfollow.js: moreBehind (no cap, feed order), PAST_DEPTH, readFollowing (deepest page, pastDepth, floor).
- engine/communityfollow.test.js: the #7391 cap test replaced by two #11060 tests; the #7172 order assertion is now newest first.

## Not covered
No throwaway-board run: the Following feed is the public community service, which a throwaway board cannot reach without our credentials. The engine tests drive readFollowing against the fake service the existing tests use.
