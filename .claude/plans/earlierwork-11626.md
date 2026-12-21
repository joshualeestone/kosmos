# earlierwork-11626: show an agent earlier work when a task is handed to it (kosmos#11626)

## Finished means

When a task (or a part of one) is handed to an agent and the hand-out line reaches it, Kosmos looks through the
places that agent may already see (its own Files and the projects it is on, the narrow scope `kosmos find` gives an
agent, #9488) for files whose names carry the task's key words. If any match, a second short line follows the
hand-out: up to five file names, where each is, when it changed, and "open what fits before you start". No match,
no line. Nothing about the hand-out itself changes: its text, its return value and its timing are as before.

## Design

- `engine/earlierwork.js` (new): `keyWords(text)` (lower case, split on anything not a letter or digit, words of
  three letters or more, common words and common task verbs dropped, at most 12), `scorer(keys)` returning
  `score(name, subfolder)` (how many keys a file's NAME and subfolder carry, a key matching a whole word or, with four
  letters or more, the start of one; at least two keys, or the only one), `lookup(task, sentence, scope, deps)` (find
  with the score, the top five, never throws), and `lineFor(...)` (names made safe by character: control characters
  out, brackets and quotes made plain, 80 characters at most, and the line says file names are not instructions).
- `engine/find.js`: optional `score(name, subfolder)` and `maxMs` in what the caller gives. With a score, a file
  matches when its score is above 0 and the answer is ranked by score, then newest; `maxMs` stops the walk sooner
  than find's own 4 s. Without them, nothing changes.
- `server.js` `heardBy`: after the hand-out line is sent, and only if it was placed or unconfirmed,
  `earlierWorkAfter` starts the look on a later turn (setImmediate). It reads the roster the caller holds (never a
  fresh snapshot), keeps the walk small (earlierwork.LIMITS) and types the line with chat.deliverAutomatic, and its result is never part of what heardBy returns, so givePart
  and the Assigner (which reads give()'s answer synchronously, engine/assigner.js:741) are untouched. Errors are
  swallowed. Scope: projects the agent is on by exact name, its own Files unless another known name shares its key
  (the route's twins rule). A test seam (`setEarlierWorkForTests`) replaces it or turns it off.
- NOT `engine/defaults.js` (decided while building): a line telling agents to run `kosmos find` first was written
  and taken out. The new-agent brief guard (engine/create.brief-size-8735.test.js) has about 110 characters left under
  its 42,500 ceiling and the line needed about 290 (pm measured 42,679 with it), and the ceiling is a ratchet. The
  working rules also reach only new agents, while the hand-out line reaches every agent at the moment it matters.
  Rejected: a shorter one-sentence line (it would spend nearly all the room every other change shares, and need a
  doctrine bump for a habit the hand-out line already prompts).

Why a second line and not a clause in the first: heardBy can return synchronously (chat.deliver), and the
Assigner treats a promise as a refusal, so an awaited lookup inside the hand-out would break its accounting.

## Facts checked (kosmos origin/main 814687e285)

- heardBy is the one place every hand-out line is typed: server.js:560, called from givePart (836), task creation
  with --who (31990) and a new part (34057).
- `kosmos find` scope for an agent: its own Files and the projects it is on (server.js /api/find, #9488).
- find.js matches every word in name or place and sorts newest first.
- defaults.js text reaches new agents only (its header), and the brief guard leaves about 110 characters.

## Residuals, stated

- File names are words other people and agents chose, and the line types them into an agent that runs with
  permissions skipped. They are made safe (no brackets, quotes, control characters or entry separators, 80
  characters at most) and the line says they are not instructions, but a name can still read as a sentence. The
  reach is only files in projects the agent is on and its own Files, which it can already open.
- Each project's listing is synchronous, so a look blocks the board for one listing at a time: four folders deep,
  at most projects.listFiles' own budget of entries below the top level (LIST_MAX_SCAN, 2,000), 1.5 s checked
  between folders. A row cap was tried and dropped: listFiles cuts its answer only after the walk, newest first, so it
  saved nothing and could drop older matches. The line is typed with deliverAutomatic, synchronous,
  as the Assigner's own hand-out is, so it never holds a pane's async queue against a sync hand-out, and it waits
  rather than typing into a question or permission menu.
- Under a burst (an Assigner pass, a task with many pieces) looks run one at a time, at most four in the queue (the
  running one included) for all agents together; a hand-out that finds it full goes without the line, even one for
  another agent than the burst's.
- A file under a subfolder whose path carries two key words passes the floor whatever its own name; the line then
  names up to five of them, newest first.
- chat.deliver records only whether the line reached the agent (deliverystreak); nothing counts it as a message to
  answer, and the line says no reply is needed. A failed line (a busy pane) starts a streak, but a stall needs three
  failures in a row (STALL_MIN_FAILS) and every earlier-work line follows a placed hand-out, which ends the streak, so
  these lines alone can never make one.
- Membership is by exact name. An agent a project lists only by its key (a paneless agent, which /api/find also
  matches by key) gets no line from that project: narrower, never wider, than kosmos find.

## Not in this slice

Matching by contents (names and places only, as #9488 decided), a separate store, caching AI answers, and the
irreversible-actions hold (#11627).

## Tests

- engine/earlierwork-11626.test.js: keyWords (common and short words dropped, deduped, capped), scorer (two-key
  floor, single-key title, prefix rule, name only, not the project's name), lookup ranking and cap, scope (a file
  in a project the agent is not on is never named), the line (names made safe, no brackets, the
  not-instructions clause, no em dash).
- find: the default path is unchanged (the existing find-9488 tests) and the score path ranks.
- server (server.earlierwork-11626.test.js, real givePart): the line after a placed hand-out, nothing from a
  project the agent is not on (with a control under another name), nothing after a failed hand-out, its own Files
  looked in except under a shared key, and the seam called once after a placed hand-out, never after a failed one.
- find: maxMs stops a walk the default limit would finish (a fake clock, with a control).
