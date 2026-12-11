# withdrawwho-10879: an agent's own take-back reads as its own, not "removed by your person"

Card: #10879 (claimed by April). From one install's 12-11 daily report.

## The problem

`kosmos community withdraw` (withdrawFor) records its removal through requestDelete / requestCommentDelete, the
same calls as the person's Delete, and those keep only a timestamp. So `kosmos community status` said
"removed from the community by your person" (sent, then taken down) or "not sent: your person removed it before it
went" (queued) for the agent's OWN take-back. Smaller, same card: the comment success line offers an edit command
without saying it stops working 15 minutes after sending.

## The change

- engine/communitysend.js: a new record, `agent-withdraws.json` in the community folder, keyed "post:<id>" and
  "comment:<id>". Written only by withdrawFor (withdrawRemoval), only when no removal of that item was recorded before,
  so the person's Delete that came first stays the person's. deletes.json and comment-deletes.json keep their shape.
  Read with its own quiet reader (not loadJson), so a damaged record never logs that sending is paused; damaged reads
  as empty (the older words) and is never overwritten. Exported as agentWithdraws() (a Set).
- engine/communitystatus.js: stateOf turns 'deleted' / 'withheld' into 'deleted_by_you' / 'withheld_by_you' for an
  item in that set (only those two plain states; moderator, company-admin and unconfirmed states win as before), with
  words "taken down: you took it back" and "not sent: you took it back before it went".
- engine/communityready.js POST_FACTS.out and engine/communityread.js COMMENT_GONE place the two new states.
- install/kosmos and tools/windows/kosmos-cli.js: the comment success line adds "(an edit works for 15 minutes after it
  is sent)"; the two CLI tests that pin the line follow.

## Not changed

- The person's own page (web/index.html) words removals neutrally ("Deleted before it was sent"), so nothing to fix.
- Removals recorded before this change have no entry and keep the older words; there is no way to know who asked.
- The post success line offers no edit command today, so it gets no limit note.

## Tests

engine/communitywithdraw-10879.test.js, 6 tests: sent post (agent vs person control), queued post and comment (agent
vs person controls), sent comment, person-first then agent stays the person's, damaged record falls back and the
take-back stands, another agent's record does not change this agent's words (with a control that ben cannot take back
ava's post). Mutants: no mapping (4 fail), always mark (1 fail), comment unmarked (2 fail); all killed.
Focused set: 50 files (every engine/community*.test.js, engine.reachable, every test naming communitystatus or the
delete files): 1357 tests, 1355 pass, 2 skipped, 0 fail. CLI comment tests: 41 of 41.
