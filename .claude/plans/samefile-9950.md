# kosmos#9950: an agent about to write a project file another agent wrote minutes ago is told so

**Posture:** production

## Goal
Two agents on one project each wrote the same output file minutes apart, each believing it was doing the work, and
neither was told. Main already tells the FIRST writer (kosmos#7989: a room note and, at its next prompt, its own copy).
The agent doing the second write is told nothing. This tells it, at the write.

## Done when
1. `POST /api/undo/keep?as=hook` (the report hook's existing call just before an Edit, Write, MultiEdit or
   NotebookEdit) answers with the hook's PreToolUse JSON (`hookSpecificOutput.additionalContext`) when the file is in a
   project folder, the last agent recorded writing it is a different agent, that record is at most 10 minutes old, and
   the file's modification time shows that write landed. Otherwise an empty body. Without `as=hook` the JSON answer is
   unchanged, so the Codex, Gemini, Grok and Antigravity bridges are untouched.
2. `kosmos keep-copy <file> <cwd> <sid> --hook` prints that JSON and nothing else (only a body starting
   `{"hookSpecificOutput":`), and still exits 0 always.
3. The report hook passes `--hook` and prints what the CLI printed, on PreToolUse, for the four editing tools only.
4. On a throwaway board: agent A writes a project file, agent B's keep call for the same file minutes later gets the
   notice naming A; B's second edit of the same file does not (the record is now B's); A's own repeat edit does not.

## Design
- **Same call, no new request.** The hook already waits (3 s cap) on keep-copy before every edit. The notice is worked
  out in the route BEFORE the answer and BEFORE noteWrite (which runs after the answer, in setImmediate), so it reads
  the previous writer, not this one.
- **engine/filewriters.js `recentOther(file, who)`**: resolves the path once within its own call (noteWrite, after the
  answer, resolves it again for its own record), finds the deepest project, reads its record entry.
  Names the other agent only when it is a session name (SESSION_NAME_RE, as ownerNotice), differs from `who`, was
  recorded at most RECENT_OTHER_MS (10 min) ago, and `writerOf` agrees with the file's mtime (the record is made before
  an edit; one the person refused never landed and must not be reported as a write).
- **Members only.** The keep route takes any agent's token, so the notice is given only to an agent on the project
  (onProject), or any agent could ask who writes another project's files. (Any keep call still moves the record to its
  caller, as on main.)
- **Session names, not display names**, as the owner notices do: it is what `kosmos msg` takes, and it is never free
  text a person or agent typed.
- **The writer is resolved once** and shared with noteWrite (memoised), so the lookup is not paid twice.
- **Self-throttling**: once B writes, the record is B's, so B's next edits say nothing. A ping-pong between two agents
  says it each time, which is the case to say it in.
- **Older CLI / board**: `--hook` is a 4th positional argument, which an older CLI ignores. An older board ignores
  `as=hook` and answers JSON, which the CLI's prefix check drops.

## Cost before the answer, measured
With `as=hook` the writer can now be looked up before the hook gets its answer (only when another agent's entry for the
file is recent). Measured 2026-12-05 on this Mac's real data (34 agents), `undo.agentFor` cold: 75 ms on the first call
of a fresh process (module loading included), then 25-28 ms; warm (its 60 s cache): 0.03 ms. While the undo switch is
on, `undo.keep` already calls it before the answer on main, so the cache is warm and nothing is added. The hook's cap
is 3 s.

Every as=hook call on a project file also reads the project's record before the answer (on main only after it). A
record at its 2000-entry cap (216 KB) measured 0.76 ms min, 0.88 median, 1.22 max for the whole recentOther, 20 runs.

## Known false negatives (the quiet direction, on purpose)
- The earlier write is confirmed by the file's modification time (writerOf's window). If something else changes the
  file after it (a formatter, a person, a program Kosmos does not see), the time no longer matches and nothing is said.
- A writer Kosmos cannot name (no token, no session it knows) is told nothing, and is not recorded either.
- Two writes inside the same agent's REWRITE_MS are one write to the record, as before.
- A write that waited more than WRITE_WINDOW_MS (2 min) on a person's approval lands outside writerOf's window, so
  the next writer is not told about it. Widening the window to RECENT_OTHER_MS would catch it and widen the false
  positive below by the same amount; not done. Would change my mind: agents on prompts being the usual case.

## Known false positive (accepted)
writerOf confirms only that the file changed inside the recorded writer's window (2 min after its record, 2 s
before), not that the change was that agent's. A person or a formatter changing the file inside that window would be
reported as the recorded agent's write. It is the same heuristic main already uses to show who last changed a project
file (annotate, `kosmos project who`), and the notice asks the writer to read the file and check, never to undo
anything. Would change my mind: a real case of an agent misled by it.

## Rejected
- A new route or a second request per edit: one more round trip on every edit for a rare case.
- Refusing or pausing the write (a lock): the card asks for a signal, and 7989 settled "a notice, not a lock".
- Telling a writer Kosmos cannot name (a person's own Claude): nothing to compare against, noteWrite records nothing.
- Windows in this change: engine/kosmos-report-hook.js cancels the keep answer unread on purpose (kosmos#8014: a body
  left unread crashed node on exit, and a stalled body must not hold an edit). Reading it needs its own bounded read and
  its own spawn tests; filed as kosmos#9976.

## Which Claude Code accepts it
Measured in the binaries, not the docs: every Claude Code build on this Mac (2.1.331, 2.1.332, 2.1.334, 2.1.335,
2.1.336, 2.1.337) has `additionalContext` among the optional fields of its PreToolUse hook output schema, beside
permissionDecision. Earlier builds, and what one would do with the field, were not measured. The JSON carries no
permissionDecision, so it asks for no change to whether the edit goes ahead.

## Weakest part, named
Claude Code puts a PreToolUse additionalContext "alongside the tool result", per its hooks docs: the model reads it
after the write has gone through, not before. That meets the card's "before or as it writes" but it cannot stop the
overwrite, only make sure the agent knows at once that it just replaced another agent's recent work and whose. If a
real stop-before is wanted, it would be a permissionDecision of ask, which puts a prompt in front of the person; I
rejected that as noise for a heuristic. Would change my mind: the person saying the overwrite itself must be stopped.

## Tested
- engine/filewriters-recentother-9950.test.js (11): told who and when; own file quiet; record moves to the second
  writer; the 10-minute edge both sides and a future record; an edit that never landed, and one changed later; no writer,
  outside a project, bad paths; the writer looked up only when needed; a non-session name never quoted; the minutes; a
  non-member is told nothing; an agent that has left is not named.
- server.samefile-9950.test.js (6), the real server: second writer gets the PreToolUse JSON on one line, first does not,
  the record moves; the no-token (session lookup) path; a non-member gets an empty body, and an as=hook call still keeps
  the undo copy; without as=hook the JSON answer keeps its shape; outside a project quiet; and the real
  `install/kosmos keep-copy ... --hook` against it prints the notice for the second agent only (the card's done-when on a
  throwaway board, at the board and CLI level).
- report-hook-keepcopy-5153.test.js (9, 4 new): the hook passes --hook, prints the CLI's PreToolUse line alone, and
  prints nothing for no output, a JSON of another shape, or another event's JSON, with jq and without.
- Controls, rerun on these sets: with origin/main's filewriters.js, server.js, install/kosmos and the hook put back,
  the tests fail 11/11, 5/6 and 5/9 (the passes are say-nothing cases). Each membership line removed alone fails its
  own test(s) (non-member: 2; departed agent: 1).
- Neighbours, 40 files (filewriters, filenotices, undo, tokenwriter, filewho, refused-retry, exit-code-mapping, every
  report-hook and engine/kosmos-report-hook test, and this change's own): 638/638, exit 0, after review round 6. Audits (reachable, coupling, fixture-discipline, no-name-refs,
  tmpscope): 111/111.
- Not done: a real Claude Code session receiving the line. A one-off `claude -p` on this shared box fires every
  installed hook (a past slip overwrote a colleague's registry row), so the delivery rests on the documented
  PreToolUse additionalContext contract, the same field the hook already uses for SessionStart and UserPromptSubmit.
