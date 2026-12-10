# claimrun-10651: claim a run of the person's posts at once (kosmos#10651)

## Finished means
An agent claims three back-to-back posts with one command, `kosmos claim <project> m3,m4,m5`, and answers all three in
one post, `kosmos post --in-reply-to m3,m4,m5 <project>`; each original shows as answered and leaves the open-question
list. Both CLIs behave the same.

## Measured before building
- Answering several in one post already works (kosmos#9422): `--in-reply-to m12,m15` stores replyTo plus alsoAnswers,
  up to 20 ids, same room; `answeredIds` reads both, so each cited post leaves `kosmos room --unanswered`
  (server.multicite-9422.test.js). Nothing to build there.
- Claiming took exactly one id (`_no_more_words claim 2`, `tooManyWords`). That is the gap.

## The call
A comma list in the post-id place. Each id goes through the existing one-post claim (a subshell in bash, a recursive
verbClaim on Windows) with its lines marked [mN], so every case the one-post path handles reads the same. One refused
post never stops the others (as `kosmos task close` with several). Exit 0 all yours, 4 when the only refusals are
someone else's, else the first other failure's. Several won prints the one-post answer command. Under --say the posts are
claimed first and the announcement is posted once, only if one is won.

Rejected: a server-side list on /api/react (a second claim path to keep in step with the first, for no gain: the board
answers each post separately anyway); --say citing the posts as answered (a "taking these" line is not an answer, and
the one-post --say does not cite either); a range form m12-m14 (ids are not dense per room, so a range could take a post
nobody meant).

Weakest premise: that the ids an agent types are the run it means. The command claims exactly what it is given; it does
not look for "the person's latest unclaimed posts".

## Iterations
