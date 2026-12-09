# kosmos#10611 slice 1: the Mac app's own notices for project posts, needs-you items and ready work

## Finished looks like
In the Mac app, when the board decides to push a `posted` (project room post), `needs_you` or `ready` notification to
the phone, the Mac app also posts its OWN notice for it (title "<agent> posted" / "needs you" / "has work ready for
you", never the words), and a click opens that project's room (posted), that agent's conversation (needs_you, ready),
in Kosmos. Josh can then turn off "Allow notifications from iPhone" for Kosmos on his Mac and lose no notice.
Slice 2 (not this PR): the phone holds back those pushes while a Mac in use showed them (as `replied` does), which
must not break the coordinator's deferred needs-you email (#7794).

## Measured facts (12-09)
- native-app/main.swift already accepts kinds replied, needs_you, posted, ready (`macNoticeVerbs`) and any session
  string up to 200 characters with no control characters; the click hands that string back to the page's
  `kosmosOpenFromNotice`. So NO Mac app release is needed: board + page only, which reach a laptop by board update.
- The page raises notices only on dmUnread rises (`macNoticeRises`, kind replied).
- The board's push decision is `engine/phonenotify.js` `happened(event)`: kind, route, project level (#7210 mutes),
  the person's phone switch and sub-switches, Kosmos+ live, a per-class cooldown. Sites: server.js `posted` (room post
  by an agent), `needs_you` (agent asks, crash loop, stuck), `ready` (task built).
- Josh's laptop app reports its notices "not allowed by macOS (denied)" since 12-09 03:01 CST: he must allow them for
  any Mac notice to show (#9827's Settings button).

## Design
1. Board: `phonenotify` keeps a short in-memory list of the pushes it decided to send (posted, needs_you, ready),
   recorded at the point the phone send is committed (after every gate and the cooldown), each `{ id, kind, agent,
   session, projectId, at }`, never words. Kept 10 minutes, at most 50.
2. Board: the status poll the page already reads carries that list (`macNotices`), only to a request from the Mac app?
   Decide in build: the list holds names and ids only, the same as the poll's agents, so it can go to every poll.
3. Page: `macNoticeTell` also walks `macNotices`: the first reading after a load only records ids; each later new id
   posts {kind, session: target, agent, open, ring}. Target: posted -> "project:<projectId>"; needs_you and ready ->
   the agent's session. `open` true when that room / conversation is the one on screen.
4. Page: `kosmosOpenFromNotice(target)` opens the project room for "project:<id>", else the agent as today.

## Weakest premise
That recording at the phone-send point is the right rule for the Mac. A person with no phone set up (or phone notices
off) gets no Mac notice for projects. Acceptable for slice 1 (Josh has a phone); a Mac-only rule is a later call.

## Tests
Board: the list records exactly the pushes sent (a muted project's post is absent, a cooled-down room post is absent),
expires, carries no words. Page: first poll records only; a new id posts once with the right kind and target; a
project target opens the room. Each guard perturbed.
