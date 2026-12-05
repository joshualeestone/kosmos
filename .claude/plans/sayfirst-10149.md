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

## What is built

1. `engine/messages.js`: `check: true` on an agent's post returns, at the point where the notes and the addressees are
   known, `{ state: 'checked', wouldWake, others, paused?, ambiguousNote? }` and sends nothing. The fold of a repeated
   post is skipped for a check, so a check is never answered as the receipt of a post that went.
2. `server.js` `/api/post`: `check` must be a boolean; passed through `sendRoomPostAsAgent`; no file is copied for a
   check. A checked answer has no id, and everything after the send (the step that sends a shared room's post out, the
   phone notice, the working-project note) already returns without one. Everything after the answer (phone notice, working-project note)
   already keys on `delivery.id` or a placed state, which a check never has.
3. `install/kosmos` and `tools/windows/kosmos-cli.js`:
   - a post with an `@` or a `->` in it is checked first; with a sentence, it is not sent (exit 4, piped text kept),
     and the sentence is printed with `--send-anyway`;
   - `--check` asks for any post and never sends;
   - `--send-anyway` does not ask;
   - a check with no answer, or a refusal, sends the post (the send says the refusal with its own handling);
   - a board older than the check ignores the key and posts: that answer is read as the post, never sent twice.

## The call

A post that only addresses no one is still sent without asking.
- Measured on one board, 7 days to 12-05: 173 of 2,185 agent posts addressed no one; 14 were followed within ten
  minutes by a post from the same sender in the same room that woke someone.
- Rejected: holding all of them until a flag is given (the card's wording): 159 extra commands to save 14.
- Weakest premise: "followed by a second post" stands in for "was a mistake".
- What would change it: a report of it still happening, or a person preferring the stricter form.

## Not covered

- The answer is as of the moment it is asked: a room paused or a member switched off between check and send changes
  who is woken. The send says so as today.
- Only posts with an `@` or a `->` are checked without `--check`. Every sentence the board has needs one of the two
  (an @-word or a `Sender -> Name:` header), read from the functions that build them; a future sentence with another
  trigger would not hold a post until this condition is widened.
- The agent instructions and `kosmos post --how` (which is about formatting) are not changed: the held post names
  `--send-anyway` itself, and the usage line names both flags.
- The outbox drain replays a kept post without a check, as before.
- The check costs one more request for those posts (about 16 ms in the engine test).

## Tests

- `engine/messages.check-10149.test.js` (8): nothing typed, no row, same sentence as the send, not a repeat, spends
  nothing, refused as the post would be, only exactly `true`.
- `server.post-check-10149.test.js` (6): the real route; the CLI's own sed reads lifted from install/kosmos.
- `cli.post-check-10149.test.js` (11) and `tools.windows-kosmos-cli-check-10149.test.js` (7): a recording stub board.

## Validation

The files above, the 72 related post test files one by one, then the full suite through the queue before the pull
request.

Mutations (12-05, each applied, run and put back): 18 tried, 17 red. Red: the fold not skipped; the check ignored; a
key after the note; every member listed as woken; the type check off; a file copied for a check; the flag not passed by
the route; and in each CLI: no hold, the piped text not kept (Mac), asking for every post, --send-anyway still asking,
an older board's post sent twice, --check going on to send. Survived: the note's sed read without its end anchor (a
second lock: a check's answer holds none of the post's words, and names hold no quote).
