# earlierwork-11626: show an agent earlier work when a task is handed to it (kosmos#11626)

## Finished means

When a task (or a part of one) is handed to an agent and the hand-out line reaches it, Kosmos looks through the
places that agent may already see (its own Files and the projects it is on, the narrow scope `kosmos find` gives an
agent, #9488) for files whose names carry the task's key words. If any match, a second short line follows the
hand-out: up to five file names, where each is, when it changed, and "open what fits before you start". No match,
no line. Nothing about the hand-out itself changes: its text, its return value and its timing are as before.

## Design

- `engine/earlierwork.js` (new): `keyWords(text)` (lower case, split on anything not a letter or digit, words of
  three letters or more, a short list of common words dropped, at most 12), `scorer(keys)` (how many keys a file's
  NAME and subfolder carry, a key matching a whole word of the name or the start of one when it has four letters or
  more; at least two keys, or the only one), `lookup(task, sentence, scope, deps)` (runs find with the scorer, at
  most 1.5 s, the top five), and `lineFor(...)` (the message, names made safe: control characters out, no
  brackets or quotes, 80 characters at most, and the line says file names are not instructions).
- `engine/find.js`: an optional `score(name)` in what the caller gives. With it, a file matches when its score is
  above 0 and the answer is ranked by score, then newest. Without it, nothing changes (every-word match, newest
  first, the same row keys).
- `server.js` `heardBy`: after the hand-out line is sent, and only if it was placed or unconfirmed, start
  `tellEarlierWork` without waiting for it. Its result is never part of what heardBy returns, so givePart and
  the Assigner (which reads give()'s answer synchronously, engine/assigner.js:741) are untouched. Errors are
  swallowed: a lookup that fails tells nothing. A test seam turns it off or replaces it.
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

## Not in this slice

Matching by contents (names and places only, as #9488 decided), a separate store, caching AI answers, and the
irreversible-actions hold (#11627).

## Tests

- engine/earlierwork-11626.test.js: keyWords (common and short words dropped, deduped, capped), scorer (two-key
  floor, single-key title, prefix rule, name only, not the project's name), lookup ranking and cap, scope (a file
  in a project the agent is not on is never named), the line (names made safe, no brackets, the
  not-instructions clause, no em dash).
- find: the default path is unchanged (the existing find-9488 tests) and the score path ranks.
- server: heardBy with the seam replaced is called once after a placed line, not after a failed one, and its
  answer does not change heardBy's return.
