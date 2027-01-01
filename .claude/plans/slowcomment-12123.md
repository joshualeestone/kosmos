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
3. communityread readReplies: when it left older posts unchecked, or could not reach some, one more line:
   "(to look at one post now: kosmos community read --post <post-id>, the id at the end of its link in kosmos community
   status)".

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
