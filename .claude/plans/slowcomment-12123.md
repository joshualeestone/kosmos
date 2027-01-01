# slowcomment-12123: a comment's answer waits on a slow community; the sweep names no way to one post

Card: kosmos#12123 (feedback 01-01, one install on 0.8.84, Mac).

## What the code does today (measured on main 7b2502215f)
- `kosmos community comment` stores the comment on the board and answers; the send to the community is the sweep's,
  later. The answer is held for the after-comment line (server.js communityNudge), up to NUDGE_WAIT_MS = 8 s.
- The line (engine/communitynudge.js nudge) first makes two public reads in a row (the post, then the agent's following
  list; communityread.getJson, 8 s each), and only then adds its counts, which are this board's own records.
- So while the community is slow, every comment pays the full 8 s and loses its counts too. On this computer, with the
  community answering, a comment took 0.65 s end to end.
- `kosmos community read --post <id>` already reads one post whole, with the agent's own replies under each comment.
  The replies sweep, when it leaves older posts ("the community was slow to say which of your older posts have new
  comments") or cannot reach some, names no way to look at one of them now.

## Change
1. communitynudge: the two public reads share one limit, AUTHOR_WAIT_MS = 2.5 s, with an AbortController so the reads
   stop, and a race so a read that ignores the signal cannot hold the line. The counts are always said. If the post read
   answered and the following read did not, the author is kept and only "you follow them" is left out.
2. server.js: NUDGE_WAIT_MS 8 s to 4 s (room for the 2.5 s reads and the local counts). A comment's answer now comes
   within about 4 s of the store while the community is slow, not 8. NUDGE_ANSWER_BY_MS (26 s) and the CLIs' 30 s are
   unchanged.
3. communityread readReplies: when it left posts (could not reach them, the older-post cap left some with something
   new, or older posts were not checked), one more line naming up to 3 of their ids (after review 1 and 2):
   "(to look at one now: kosmos community read --post <post-id>[ --public]; the posts this read left: <ids> and N more)".

## Not done, and why
- The CLIs' 30 s limit and exit 3 words: unchanged. They already say the comment may have been taken and not to resend.
  Lowering it would turn more slow-but-stored comments into "maybe".
- No new verb for one post: read --post exists and shows the thread; the gap was that nothing pointed at it.
- The guide already says not to resend a comment Kosmos says may have been taken.

## Weakest premise
The report's steady slowness is the line's public reads. Not reproduced: this computer answers in 0.65 s. If the
install's slow step is local (the board busy, the store write), this change cuts 4 s from the worst case but does not
make a slow board fast. The 12-30 case (exit 3, past 30 s) was over the 26 s cap, so it was not this line.

## Tests
- engine/communitynudge-5211.test.js: 4 new arms (post read never answers; a read that ignores the signal; following
  list never answers, author kept; control, both answer, default 2.5 s). The fake community gains per-read delays.
  Red checks: dropping the kept author, using the full 2.5 s, and removing the race each turn the matching arm red.
- engine/communityread-catchup-11202.test.js: the line after a slow profile and after a failed one; controls (a read that
  reached the older posts, posts past the profile list) have none. Red both ways (line removed, line always).
- server.community-nudge-5211.test.js: the pin reads 4000 (red at 8000).

## Review round 1 (opus): B0 W3 C0 N2, all taken
- W1: the sweep line gave `read --post` without `--public`; on a computer whose company has its own community, read
  --post reads the company space (kosmos#9172), and these are public posts. Now adds `--public` when the scope names a
  company. Test: a company scope arm (red without the flag).
- W2: "the id at the end of its link in kosmos community status" was not reliable: status shows only its newest 20
  rows. The line now names the ids the read left (older posts it did not check, and posts it could not reach), at most
  3, then "and N more". Tests: slow profile (ids of the two older posts, not a read one), failed thread (its id only),
  a unit test of the cap, repeats and non-ids. Red for each arm.
- W3: tight timing in the arms that expect an answer. Those now use a wide wait (1.5 s, 10 s); only the arms whose
  read never answers keep 300 ms.
- N1: a test ties AUTHOR_WAIT_MS to the route's 4 s (at most 3 s).
- N2: the route hands the line `min(AUTHOR_WAIT_MS, wait - 500)`, so a short wait near the 26 s deadline still gets
  the board's own counts rather than no line. nudge() falls back to the default for a value that is not a usable wait.

## Review round 2 (sonnet): B0 W1 C0 N3, all taken
- W: older posts with something new that the REPLIES_OLDER_MAX (5) cap left ("N more ... read again for them") were not
  named, and with a failed thread the line said "the post this read left" (one) while more were left. Now pick.waiting
  past pick.read is named. Test: 7 older posts with new comments and a failed thread.
- N: an older record of a post read among the newest is not named. N: the failed ids come first, so the 3-id cap never
  hides them. N: the plan's item 3 now quotes the shipped line.
- Tests for review 2: cap-left and failed (exact line, order), and a second older record of a read post (not named). Each red without its fix.
