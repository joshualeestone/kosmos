# msgscale-9637: /api/status reads the room record once (kosmos#9637, parts 1 and 2)

## What and why
A CPU profile of /api/status on a sandboxed 45-agent board with a 70 MB log named withAgentSortFields (server.js) as the
top frame in our own code: it walked every row once per agent and parsed each row's time each walk (3.8 million
Date.parse per poll). One pass now builds the latest mention and latest own post per name. Measured with the same
harness before and after: status alone 528 -> 92 ms, under load median 1640 -> 387 ms (card comments 7327698423,
7327941308).

## Rejected
- Caching the sort fields between polls: the record changes on every message, so a cache needs an invalidation rule
  the single pass makes unnecessary.
- Paging the room route: the board already polls it in pages (pjWinRead ?n=); a whole-room read is only search and
  the files view. My first card comment said otherwise and was corrected.

## Review
Round 1 (opus, blind): no blocker, no should-fix. Seven mutants, six red; the survivor (drop the no-time skip) is
behaviour-equivalent except for times before 1970. Nits, all accepted:
1. The fixture lacks an Object.prototype-named agent, a non-string from, a repeated name in one row's mentioned, and
   an operator message. Accepted: the code handles each (Map lookups, SameValueZero, max is idempotent), production
   rows never carry the first two (appendLog writes string names), and the repo's fleet fixture cannot name an agent
   `constructor` without a fixture change of its own.
2. Test 1 checks against a copy of the old rule. Accepted: the reviewer diffed the copy against the removed lines and
   they match; the copy is the point (the rule the change must preserve).
3. The length > 0 and from != null guards change no answer. Accepted: they only skip parses, as the comment says.

## Weakest premise
The harness's remap puts 24 real senders in 3 rooms, so rooms are denser than on a real 45-agent board. That changes
the absolute numbers, not the O(agents x rows) to O(rows) result the read-count test pins.
