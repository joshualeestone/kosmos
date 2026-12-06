# sayfirst-10149: kosmos post says who it will not reach before sending

Card: joshualeestone/kosmos#10149 (from a Windows agent's daily report on 0.8.48).

## The fault

Two things were said only after a room post had gone, when the one remedy left was a second post: that a name in it
reached no one (a name no member has, a colleague off the project, the person, an @-word two members share), and that
the post woke no agent at all.

Where the words come from (read on main 1966f2e914): every such sentence is built in `engine/messages.js`
`sendPostWithDelivery`, after its checks and before anything is typed or recorded, and travels to both CLIs in the one
key `ambiguousNote`. `kosmos reply` prints no such warning: the card's first item is the person sentence that
`kosmos post` prints.

## What is built (as reworked after review round 1)

1. `engine/messages.js`
   - `holdUnreached: true` on an agent's post: where the send works out its sentences, a post that names someone it
     will not reach is NOT sent. The answer is `{ state: 'checked', held: true, ambiguousNote }`. Decided in the send
     itself, in one request, so the hold and the send cannot disagree. Returned before the room's pause is looked at.
   - `check: true`: answers `{ state: 'checked', wouldWake, others, paused?, ambiguousNote? }` and sends nothing. Its
     refusals leave no row; the room's pause is looked at with `roomloop.pausedNow` and `pairCanNow`, which only read
     (`paused()` starts the hour when it finds the cap used); the fold of a repeated post is skipped.
2. `server.js` `/api/post`: `check` and `hold_unreached` must be booleans; both passed through `sendRoomPostAsAgent`;
   no file is copied for a check. A checked answer has no id, and everything after the send already returns without
   one (the step that sends a shared room's post out, the file take-back, the phone notice, the working-project note).
3. `install/kosmos` and `tools/windows/kosmos-cli.js`
   - every post carries `hold_unreached` unless `--send-anyway`; a `checked` answer prints the sentence and how to
     send it as it is, keeps piped text, exits 4;
   - `--check` sends `check` instead and never posts;
   - a board older than this ignores either key and posts: that answer is read as the post, as before;
   - `kosmos claim --say` posts with `--send-anyway`: the claim is already won and what it says goes with it.

## What is held, and what is not (as narrowed in review rounds 1 and 2)

Held:
- an @-word two members share (it reached neither, and a corrected post later would wake the others twice);
- a post that would wake no one and has a sentence: a colleague who is not on the project, a name no member has, the
  person.

Not held:
- A post that wakes a member and also names someone it does not reach (`Leo -> Kano: I asked @casey`). It is for the
  member; the sentence follows the post as before, and the remedy for the other name is `kosmos msg` or
  `kosmos reply`, not a second post.
- Any post in a room shared with another computer: the name may be the other side's.
- A post that only addresses no one. Measured on one board, 7 days to 12-05: 173 of 2,185 agent posts; 14 were
  followed within ten minutes by a post from the same sender in the same room that woke someone.
  - Rejected: holding all of them until a flag is given (the card's wording): 159 extra commands to save 14.
  - Weakest premise: "followed by a second post" stands in for "was a mistake".
  - What would change it: a report of it still happening, or a person preferring the stricter form.

Not measured: how many posts a week will now be held. The record keeps no trace of which posts were given a sentence.

## Review round 1 (12-05): 1 blocker, 6 warnings; what was done

- BLOCKER, a check could start the room's one-hour pause (`roomloop.paused` latches): fixed with read-only looks, and
  the hold returns before the pause is looked at at all. Test: the pause test in the engine file, with its control.
- A refused check wrote a `refused` row (and an Add offer for a post nobody sent): a check's refusal now leaves no
  row. Tests in the engine and route files, each with the real refusal as control.
- "`@` or `->`" was not every post the board has a sentence for (the header also takes a unicode arrow, "to" and
  "for"): the CLIs no longer guess from the words; the board decides in the send.
- `kosmos claim --say` could win the claim and have its post held with no way through: it sends with `--send-anyway`.
- Exit 4 stopped posts that do reach the person: narrowed as above.
- `--check` can name a member and the send can then be refused by the room's own limits (the valve, a run of
  acknowledgements), or refuse a file: `--check` now says "Going by the names in it", and this is under Not covered.
- The cost claim was wrong (two requests for most posts): there is one request again.

## Review round 2 (12-05): 1 blocker, 2 warnings, 3 nits; what was done

- BLOCKER, `--check` on a board serving another Kosmos was kept for later and would be replayed as a real post: both
  CLIs now say nothing was checked and keep nothing (tests in both CLI files), and the drain drops an entry marked as
  a check.
- A post to a name the other computer may own was held in a shared room: nothing is held there (test with control).
- A post that wakes its addressee was held for another name in passing: narrowed as above (test with control).
- A check that met the which-room question wrote a console line counting a held post: not for a check.
- Left: the held sentence is in the past tense ("did not reach them") after "Sent as it is, Kosmos would answer:";
  and no guide text names the two flags (see Not covered).

## Review round 3 (12-05): no blocker, 3 warnings, 5 nits; what was done

- `Leo -> team:` and `Leo -> room:` are now held (a word no member has, and no one woken). Kept, and pinned by a
  test: such a post woke no one before either, and the sentence names the members and `@all`. Measured on one board,
  7 days to 12-05: of 2,175 agent posts, 171 woke no one, and 54 of those carried a header or an @ (43 and 11). That
  is the most that would have been held that week, about 8 a day across the fleet; the real number is lower, since a
  named member can also be quiet for a pause or a reply.
- No test combined a reply with a hold: added, with a control (an answer to a colleague's question is sent whatever
  else it names; a bystander's reply naming a colleague off the project is held).
- A shared @-word in an answer to a post that asked the sender was held: no hold now applies to such an answer.
- A `--check` that got no answer printed a post's wording ("still delivering", "may have been delivered"): both CLIs
  now say nothing was checked.
- The test's cap reset left the cap unset: fixed.
- Left, each a nit: an unreadable shared-project record reads as not shared, so a hold can happen there; an older
  board that refuses rather than posts is not told apart; a refused check leaves no trace for the person.

## Not covered

- `--check` answers for the names only, as of the moment it is asked. The room's own limits, a file the send would
  refuse, a room paused or a member switched off afterwards are the send's to say.
- A script that reads only the exit status sees a new one, 4, for a held post; its text is kept when piped. No script
  on this computer's tool folders calls `kosmos post` (searched 12-05), and `claim --say` is exempt.
- A post kept for later (the board serving another Kosmos) is replayed by the outbox drain without the hold.
- The agent instructions and `kosmos post --how` (formatting) are not changed: the held post names `--send-anyway`
  itself, and the usage line names both flags.
- A board older than this: nothing is held and `--check` posts, said in one line.

## Tests

- `engine/messages.check-10149.test.js` (20), `server.post-check-10149.test.js` (11, the real route and the outbox
  drain, with the CLI's own sed reads lifted from install/kosmos), `cli.post-check-10149.test.js` (13) and
  `tools.windows-kosmos-cli-check-10149.test.js` (9), both against a board that records what it is sent.
- Changed: eight expected request bodies in `tools.windows-kosmos-cli-570.test.js` and
  `tools.windows-kosmos-cli-outbox-1704.test.js` gain `hold_unreached: true`.

## Validation

The files above, the 72 related post test files one by one, then the full suite through the queue before the pull
request.

Mutations (12-05, on this design, each applied, run and put back): 31 tried, 31 red. The first run left four green
(the shared-room exemption, the woken-member exemption, the shared @-word with a member woken, the drain's guard);
each got a test and was run again.
