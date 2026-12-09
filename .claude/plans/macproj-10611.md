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
   recorded once the phone send passes every gate in happened() and the cooldown (a send held for the icon number
   or a Mac checks some gates again and can still drop the push; the Mac notice then shows alone, accepted), each `{ id, kind, agent,
   session, projectId, at }`, never words. Kept 10 minutes, at most 50.
2. Board: the status poll the page already reads carries that list (`macNotices`). Only the Mac app's own poll gets it (?macnotice= and the page's own fetch), added to the
   status body's text after the sibling filter. Names and ids only.
3. Page: `macNoticeTell` also walks `macNotices`: the first reading after a load only records ids; each later new id
   posts {kind, session: target, agent, open, ring}. Target: posted -> "project:<projectId>"; needs_you ->
   "needs:<session>", ready -> "ready:<session>" (round 1). `open` true when that room / conversation is on screen.
4. Page: `kosmosOpenFromNotice(target)` opens the project room for "project:<id>", else the agent as today.

## Weakest premise
That recording at the phone-send point is the right rule for the Mac. A person with no phone set up (or phone notices
off) gets no Mac notice for projects. Acceptable for slice 1 (Josh has a phone); a Mac-only rule is a later call.

## Tests
Board: the list records exactly the pushes sent (a muted project's post is absent, a cooled-down room post is absent),
expires, carries no words. Page: first poll records only; a new id posts once with the right kind and target; a
project target opens the room. Each guard perturbed.

## Review round 1 decisions (2026-12-09)
- Targets are one prefix per kind: project:<id>, needs:<session>, ready:<session>. A shared agent: prefix let an agent's
  ready notice replace its needs-you notice (the app names a notice by its target).
- Sound: needs-you and ready ring under the Sounds switch and Do Not Disturb (nothing in the page rings for them). A post
  rings unless the page's own pop rings it (corrected in round 7, below).
- The board names some needs-you pushes by its file key (store.safeKey); the page matches a roster name by that key too.
- Each target part is cut to 190 characters, inside the app's 200.
- Browser-check: a commit trailer, not a new check. Everything added runs only through the Mac app's notice bridge
  (window.webkit.messageHandlers.kosmosNotify), which the test browser does not have. The node tests lift the page's
  own functions. Weakest premise: they stand in for openProject and showTab, so a broken room opener would not show
  there; it would show in the existing project-room browser checks, which call openProject the same way.
- Accepted: the first list after a page load can come one poll late (the app's state answer), so a push in those
  seconds is recorded without a notice.

## Review round 2 decisions
- "On screen" for a project is the room itself (PJ_VIEW 'one'); its settings or a task page is not the room.
- Deferred: a needs-you and a direct message from one agent both showing. A needs-you comes from the agent's status
  report, not a message, so it does not raise the unread count; two notices appear only when the agent also sends a
  message, which the phone shows as two pushes too.

## Review round 4 decisions
- The same id twice in one list is one notice.
- A click for a project this page does not know reads the projects once more and retries on the next poll, then drops.

## Review round 5 decisions
- Settings copy: the switch's label and hint now name project posts, needs-you and ready work, and say a click opens
  the conversation or project. Reversible wording, my call.
- The unknown-project retry waits for its own projects read to land (held.read), not any earlier read.
- Not changed: two roster names equal under the board's file key open whichever comes first (no real fleet has two).

## Review round 6 decisions
- Settings hint states once that the project, needs-you and ready notices come only while the phone gets Kosmos's
  notifications (they are the board's phone pushes); pinned by a test.
- A needs-you or ready push's project is recorded from levelProjectId when it names no projectId.

## Review round 7 decisions
- Round 1's sound premise was wrong: the page's new-post pop runs only while its projects poll does (window showing and
  projects panel showing). A post's notice is now silent only then, for a room at "all" that is not the open one.
- "On screen" for a room no longer needs the Projects tab: in the side-by-side layout the room shows beside the agents.
- Settings no longer promises "each rings once"; it says sounds follow the Sounds switch.
- A second click while the extra projects read is out keeps waiting for it. Board and page both cut ids at 190.
- Not changed: a newer projects read superseding the extra one can let the retry run a poll early (60 s expiry bounds it).

## Review round 8 decisions
- A room is on screen only while its own view (#pj-one-view) shows: a side-by-side takeover (Settings, Tasks, an agent)
  hides it. Round 7's change had dropped the tab test without this.
- The post sound mirrors all four of the projects poll's pauses (window, panel, adding a project, confirming a removal).
- A click asked again before the projects load keeps the first click's time, as the agent arm does.

## Perturbations measured (each guard broken by hand, the named test file then run; every one went red)
- 12-09 15:1x, first commit: board record removed, replied kept too, page-own-fetch check removed, record moved before
  the gates (server.macproj-10611.test.js); bare session target, first reading telling (native-app.macproj-10611).
- 12-09 15:47, after round 8 (native-app.macproj-10611.test.js): the open-room term in the post sound, the room view
  check, the adding pause, the per-kind prefix, the duplicate-id skip, the file-key match, the wait for its own read.

## Review round 9: accepted, not changed
- A post that rang through the Mac notice while Projects was hidden can pop again in the page when Projects next loads
  (ringNewMessages sees the same rise). A first projects read that fails leaves a held project click to expire at 60 s.

## Review round 10 decisions
- A project's own sound switch silences that project's needs-you and ready sounds too, not only its posts.
- Deferred: a push older than 10 minutes when the page next reads (a Mac asleep) shows no notice; the phone had it and
  it is stale by then. A repeated id after expiry: no sender reuses one within 10 minutes.
- Deferred (same as round 2): Sec-Fetch-Site can be sent by a local agent by hand; the list is names and ids only, the
  same posture as /api/mac-notice/shown.
