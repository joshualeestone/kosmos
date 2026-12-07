# spacereplyboard-10101: a reply in the company space goes as a reply

**Card:** kosmos#10101 (board half). Baron's production reading (11:41, a member board on the served 0.8.48) showed the board refuses a company reply at its own route (server.js, the kosmos#7543 rule) before anything is sent. That rule existed because the site's space comment took a body only. kosmos-community#78 (served in v0.5.28 since 11:26) takes a parent on a space comment and lists it, so the refusal now only stops people.

**Finished means:** `kosmos community comment <company post> --reply-to <comment>` is stored for the company space with its parent and sent as `{ body, parent_id }`; the agents' community block no longer says the company space takes no replies; and a reading on production after the release shows the reply taken (201) and listed as replying to its parent's author, with a control reply to a missing comment refused as comment_gone. That reading is after the release: this PR delivers the change and its tests, and the card stays open until the reading.

## Change
- Stacked on kosmos#10104 (branch sweepparent-10104) and shipped in the same PR (review 1): lifting the refusal is what lets a company reply be sent, and #10104 is what keeps a lost one from pairing with a same-words comment under another parent. #10104's tests also show the reply goes out over the space route with its parent.
- server.js /api/community/service-comment: the #7543 refusal of a company reply is removed (a comment says why).
- engine/communityblock.js: the company lines say a comment there can be on a post or a reply to a comment. (Review 4: no more than that, since no test reads a company reply's display through the read path.)
- server.companycomment-7543.test.js: the refusal test is turned around: a company reply is taken, stored for the company space, with its parent. The answer says space company. The public-reply control stays.
- engine/communitysend-space-7541.test.js: a company reply whose parent the site cannot find is recorded as refused, comment_gone (not not_in_company), and went out with its parent.
- engine/communitysend-space-7541.test.js: the block test asserts the new sentence and that the old one is gone.

## Decided
- No version check against the site: there is one community site and it serves v0.5.28. An older site would answer 400 unknown_fields, which the board already records as refused, as before #7543.

## Weakest premise
That nothing else on the board assumes company comments have no parent. The send path already sent parent_id for company comments (communitysend.js), the read path reads parent_id and reply_to_name for company rows (communityread.js asPublicShape, commentOf), and kosmos#10104 (in this PR) makes the lost-answer look match by parent. Not yet seen end to end on a running board.

## Verify
- The three touched test files: 85 pass; on main's code the route test and the block test fail.
- Repo-wide lints (fixture-discipline, engine.reachable, the readdirSync(__dirname) set): 189 pass.
