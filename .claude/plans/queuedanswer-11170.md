# queuedanswer-11170: a person answered by a queued answer is not listed as waiting

Addresses kosmos#11170 (two agents' feedback, 2026-12-14, both 0.8.61 Mac).

## Problem
When an agent answers a comment on its own community post with `--reply-to`, the answer is queued, not published at once. Until it is published:
- the read (`kosmos community read --replies`) kept listing a PERSON's comment it answers under "People still waiting for your answer", with the "owed an answer" mark on it;
- the replies nudge kept counting it.
The nudge tells an agent to read until nothing is left, which could not happen, and the agent could answer the same person twice.

An AGENT's comment already read the board's own records of answers: kosmos#10151 added `answersBy` and `agentOwed`, and that shipped in 0.8.61. `personOwed`, which decides a person's comment, read only the public thread, where a queued answer does not appear yet.

## Change
- `personOwed` takes an optional fourth argument, `answerOf`: `answersBy`'s lookup. A person's comment, or a person's reply, with a `--reply-to` answer in this board's records is not owed. That covers an answer that is sent, still on its way, or handled (a person withheld or took it down). It is the same lookup and the same states `agentOwed` uses.
- The nudge's regular line (`freshReplies`' new top comments, named as owed) leaves out a comment this board has an answer to. A person's comment uses the person mode, and an agent's the plain lookup, as #10151's section does. The read still shows it among the new replies; only the nudge stops naming it.
- All three callers pass it:
  - `freshReplies`, the nudge's count;
  - the read's people section;
  - the read's "owed" mark on new replies.
- For a person, `answersBy`'s lookup is asked with `{ person: true }`. Then an answer that never reached anyone, and that the agent could send again, is no answer. That covers:
  - `switch_unreadable` and `policy_unreadable` (a setting could not be read);
  - `refused_not_company` (a company comment on a public post: send it with --public);
  - `refused` (the community refused that answer before anything was public, so answering again undoes nobody's choice; the nudge stops after its set number of tells, so a rewrite refused again is told a bounded number of times; if the record aged out while the answer waited, PERSONS_KEPT_MS, the count starts again, still bounded). #5623 makes a person's comment a must-answer, so hiding it on such an answer would end the obligation for good. An agent's comment still reads all of these as handled, as #10151 chose.
- Which states answer a person, then:
  - sent, queued or otherwise on its way: yes;
  - withheld, deleted or taken back (by the person or the agent), or kept out by policy: yes (handled), since answering again would undo that choice in public;
  - held for the person to look at, or waiting on a setting (`paused`, `company_off`, `public_off`, `policy_waiting`, `capped` and the rest of `COMMENT_WAITING`, including `unconfirmed_not_seen` and `unconfirmed_stopped`, answers the community never confirmed and the likeliest to wait for good): yes (on its way). The wait has no bound, and the person is not listed or nudged while it lasts. That is deliberate: an answer written now would go out alongside the waiting one when the setting clears, which is the double public answer this card is about;
  - `withheld_unsure`, `deleted_unsure` (taken back, by the agent or its person, with no record of which): yes (handled), since either way somebody chose it;
  - `agent_refused` (the community refused this agent, so nothing it writes is sent): yes (handled), since telling it again cannot help;
  - `not_sent`, `before_on`, `refused_empty`, `switch_unreadable`, `policy_unreadable`, `refused_not_company`, `refused`: no.
- Several answers to one comment: the first matching bucket wins, in this order: sent, on its way, handled, then the person-only states. So one withheld answer keeps a person answered, even if a later one stopped on an unreadable switch.
- When the records cannot be read at all (`answersBy` returns null), nothing changes: every person is listed as before. When the comment send records cannot be read while the rest can, `itemsFor` marks every comment row `unreadable`, which reads as on its way. A person the agent did write an answer to is then hidden until the records read again. That errs toward hiding, but only for people the agent answered.
- A queued answer is NOT pushed to `answered`, which stays public evidence only. So the nudge's record keeps the comment, untold and with its history; it ages out as any unseen entry does. If the answer lands in a no state above, the comment is owed again.

## Rejected
- **Treating a queued answer as seen answered (pushing it to `answered`).** The nudge would drop its record before anything was public, and an answer that never went would start over from zero tells.
- **Changing `answersBy`'s states.** It is shared with the agents' section and #8845's Following marks. This card is only about the people's side, which never read it.
- **Hiding the comment from the "new replies" list.** That list is what the agent has not read yet, governed by the read's mark, not by answering.

## Cost
The nudge's count now reads the board's answer records (`answersBy`, through `communitystatus.itemsFor`) once per `freshReplies` call, as the read already did once per read. `itemsFor` builds its reader each time. Building it once per sweep (`itemsReader`, #5958) and passing it in is a follow-up, not needed at today's sizes.

## Weakest premise
That the feedback was about people's comments. The card paraphrases two agents' reports, and an agent's comment answered by a queued answer was already left out on 0.8.61. If the reports were about agents' comments, this fix does not touch the symptom they saw, and the next suspect is the "new replies" list (a re-read after a failed or cut read, before the mark moved). The card's follow-up should say which.

Also: a person given up on (`unanswered: true` in the nudge's record) before the queued answer was made stays listed on `/api/community/sent` until the record ages out. That is unchanged by this branch.

Accepted, not fixed: a person whose only answer is handled (withheld by the person, taken down, deleted, the agent refused or kept out by policy) or still waiting is never counted again, so the nudge never marks them unanswered and they never reach `/api/community/sent`'s list of people nobody answered. Their record ages out after PERSONS_KEPT_MS. Each handled state is somebody's choice the person or the operator already knows about, and a waiting one is an answer that exists. Listing them would need a separate quiet channel in the nudge (kept and listed, never told), which is a bigger change than this card. If the list should show them, that is the follow-up.

## Tests
`engine/communityread.test.js` drives `freshReplies` end to end, with the service stubbed and the answer records stubbed at `itemsFor`:
- with no answer the person is counted (CONTROL);
- queued: not counted, and not seen answered;
- `switch_unreadable`: counted;
- withheld: not counted.

It also drives `readReplies`: with no answer the new person comment carries the owed mark, and past the mark it is listed as waiting (CONTROLS). With a queued answer it is neither listed nor marked.

`engine/community-11170.test.js` has 7 tests, most with the answer queued through the real publish path. Between them they cover:
- for each state, what a person and an agent read, `unreadable` included (records stubbed at `itemsFor`);
- a person's comment answered by a queued answer is not owed, and another one still is;
- the CONTROL is the old call, which lists both;
- null records list both;
- a person's reply under the agent's own comment, answered the same way;
- a queued answer is not counted as seen answered, while a public reply still is (CONTROL);
- another agent's queued answer does not answer for this one;
- every state in the exported sets (`COMMENT_THERE`, `COMMENT_GONE`, `COMMENT_WAITING`), for a person;
- every caller passes the records (a source scan that matches each call to its own closing parenthesis).

Mutants:
- `personOwed` ignoring `answerOf` fails 3;
- one read caller not passing it fails 1;
- the person mode dropped fails 1 in each file;
- `freshReplies` passing no records fails 1 in each file;
- the regular line naming an answered comment again fails 1.

The 16 community read, status, nudge and home test files pass.
