# kosmos#9817: a Muse conversation Meta will not continue

## What happened

On Josh's board, 2026-12-03, a Meta Muse agent went dark for nearly five hours. After a Muse sign-in at 08:16, Meta
refused every turn of the agent's existing conversation with:

    API error 400: reasoning encrypted_content was not issued to this caller

A Muse conversation sends its past sealed reasoning back with every turn, and Meta takes it only from the sign-in that
received it. New conversations worked. Kosmos said only "Kosmos could not run Muse Code just now" in the agent's own
window, the card read Idle, and nobody was told.

## The four parts, and the order built

1. **Meta's reason is passed through** (`engine/muserun.js`). `sealedRefusal` reads the run's own failure words, else
   stderr, in the order the quota refusal uses. The sentence says what it means and quotes only Meta's own words and a
   request id matched by a strict pattern. The turn's result carries `refused: 'sealed'` (a quota: `'quota'`).
2. **The card stops reading Idle** (`engine/musefront.js`, `bin/agy-report-bridge.js`, `engine/selfreport.js`).
   A failed turn's reason rides on its idle report. From the second failed turn in a row the front reports an automatic
   provider block, `provider api (turns_failing)`. It reports idle again only after a turn that completed, and that
   idle clears the block. A turn the person stopped counts as neither.
3. **"Start a new conversation"**.
   - A sealed refusal is reported at the first turn, as its own kind, `provider api (conversation_refused)`, and kept
     beside the session id (`.kosmos/muse-refused`, for that session only) so a restart does not read Idle over it.
   - `musefront.setSessionAside` renames `.kosmos/muse-session` to `muse-session.aside-<time>`. Never deleted.
   - `POST /api/agent/<name>/restart` with `{ newConversation: true }` does that inside the restart, after the
     restart's own checks. Refused for an agent that is not a Muse agent.
   - The card carries `conversationRefused: true` (only for the automatic report). The agent's page shows one sentence
     and the button, which opens the shared restart confirm in a new-conversation form (no handoff offered).
4. **A warning before a Muse sign-in** (`web/index.html` `museSigninWarning`). The sign-in step names the Muse agents
   on this computer and says Meta may refuse to go on with their conversations.

Order chosen: 1 first because it alone would have ended the five hours in one message; 4 last because it needs 3's
remedy to point at.

## Decisions

- **Sealed blocks at the first turn, other failures at the second.** Meta's answer is final for that conversation, so
  a second turn adds nothing. Any other failure may be a blip, and the card asks for two.
- **The block ends at the front's own idle.** The front sends idle after a turn that completed, or when it has just
  started with no refusal kept for its conversation. That idle clears the block whatever lay under it (review 1: over
  an earlier question the block stayed for good, and the button with it). Accepted: a plain restart of an agent whose
  turns fail for another reason reads Idle again until two more turns fail.
- **Only a completed turn ends a refusal.** A refused conversation that next fails another way is still reported as
  refused, and the kept record is dropped on any completed turn.
- **The kept record is never quoted.** It sits in the agent's own folder, so only Meta's sentence and a request id,
  matched by pattern, are read back from it.
- **Set aside, never delete.** As was done by hand on the board where it happened.
- **No handoff in the new-conversation confirm.** The agent cannot run a turn, so it cannot write one.
- **The warning says "may", and covers two causes.** Two things fit the timeline: a new sign-in on the same computer,
  or the same Meta account signing in on a second computer (the fleet computer signed in for the first time at 08:18
  to 08:23, between the report's 08:16 sign-in and the first refusal at 08:29). Which it was is not settled.
- **Not built: resetting every Muse agent after a sign-in.** If a sign-in with the same account does not break a
  conversation, resetting would lose ones that work. The remedy is offered per agent, on Meta's own refusal.
- **Not built: dropping the sealed reasoning on resume.** Unmeasured, and not measurable here (below).

## Not measured, said plainly

- **Meta's real output for this refusal.** The wording is the one line quoted in the report. Muse's whole store on
  the fleet computer was created at 08:18 that day, so no conversation there predates its sign-in, and making one
  would take a new sign-in, which could break every Muse conversation there. Which stream the 400 arrives on, and
  where the request id sits, are assumptions. A wording this misses leaves the old generic sentence, and the card
  still turns blocked on the second failed turn (part 2 does not depend on the wording).
- **The real restart.** The route is tested through the real board with the restart itself stubbed; the page through
  a page check with the route stubbed. No Muse agent was restarted.
- **Which sign-in causes it.** A discriminating test (a throwaway conversation on computer A, a sign-in on B only,
  one more turn on A) waits until it cannot break a live conversation.

## Left

- A new conversation starts blank. A note telling the agent its earlier conversation was set aside, and where, is not
  written.
- **Windows gets only part 1.** A Windows Muse agent runs through `engine/win32codexsup.js` and `engine/win32muse.js`,
  which never run the front or its reporter, so the card is not told and no button is offered there (review 3 found my
  earlier sentence here, that parts 1 to 3 apply on Windows, to be false). Filed as kosmos#9820. Until then the sign-in
  warning on Windows promises only that the agent's reply says so. Nothing here was run on Windows.

## Review round 1 (what it found that the tests had not)

The bridge's `main()` dropped the new event before any request, so nothing of parts 2 and 3 reached the board. Every
test called `reportFor` directly. `bridges.board-proof-1765.test.js` now runs the bridge as a process with it.

## Review round 2

No blocker. Fixed: failures that happened while another message waited were never reported, so a stop after them
left the card on Working; the bridge process test now reads the report it sends; the request id survives a restart;
the offer stays away after a new conversation is started until the card has moved on once. Removed: my own check for
`newConversation` with `writeJob`, which an older check always answers first.

Accepted, as above: a question the agent had open when its turns began to fail is gone when the block clears.

## Review round 3

One MAJOR: the Windows claim above was false (corrected, kosmos#9820 filed, the warning's words differ on Windows).
Fixed besides:
- **A second press is refused by the server.** The route sets a conversation aside only when the front kept a refusal
  for the conversation saved now. The page-level hold added in round 2 is gone: it could not see another tab or a
  reload, and could hide the offer for good.
- **A stop while turns are failing always says so again.** A report is best effort, so "already said" could not be known.
- **More shapes of Meta's sentence are recognised**: the field's dotted name, backticks, colour codes, a sentence
  wrapped over two lines, a retry notice; and stderr is read whatever the run's own words were. Still unmeasured.

## The first full validation was red, on four repo guards, none of them run before it

The move-count guard for `musefront.js` (the set-aside is a second deliberate rename), a test that built cards by hand,
a test file without `tmpscope`, and the recorded agent card (the new card field). All four are fixed. I should have
run the guards that name a touched file before queueing forty minutes of validation.

## Review round 4

One MAJOR, and it was my own round-3 change: reading stderr whatever the run's own words were, and counting retry
notices, could mark a turn that failed for another reason as refused for good, and so offer to set a working
conversation aside. Undone and narrowed:
- stderr is read only when the run's own failure words are absent or only a status ("API error 400", "Bad Request");
  a run that names another cause is never overridden. On stderr a retry notice does not count and the sentence must
  come with Meta's status in front. A wrapped sentence is read from two adjacent lines only.
- The page's offer needs the kept record: if the refusal could not be kept, the card is blocked with Meta's reason
  but as an ordinary failing run, so no button is shown that the board would then refuse.
- A conversation already set aside whose restart did not take can be restarted by a second press.
- A usage limit no longer counts as a failing turn (the card would have stayed blocked after the limit reset).
- A kept record without Meta's sentence is no record.

Left, as NITs: the card's blocked line says the fact twice ("It cannot go on with this conversation ...: Meta would
not continue this conversation ..."); `setSessionAside`'s own refusal sentences are no longer reachable through the
route and are worded for a developer.

Safe direction of every narrowing: a wording that is missed leaves the generic sentence and an ordinary failing
run at the second turn, never a wrong "refused for good".

## Review round 5: nothing above MINOR, the reviewer would merge

Fixed all the same: on stderr the status must open the line (a line that quotes the whole sentence, as an echoed
prompt would, is not Meta's answer); two more status-only wordings let stderr be read; while a conversation is
refused the card keeps Meta's reason whatever the newest turn failed on. The loop ends here, at five rounds.

## The second full validation was red on one guard

`web.win32-board-copy.test.js`: the page compares against win32 in exactly one place, and the warning's Windows wording
had added a second. The warning now takes a boolean from `onWindows()`. Before queueing again I ran every page unit
test, not only those naming a function I touched.

## Design review (Mona Lisa, 2026-12-03), four rulings, all applied

1. The notice's button is on its own line under the sentence at every width, and the sentence that repeated it is cut.
2. The confirm is one paragraph that names the agent one way. The shared second paragraph, the in-flight sentence and
   the list are not shown in this form: the conversation cannot go on either way.
3. The confirm's way out reads "Not now" in this form, since nothing is running to leave.
4. The sign-in warning is a little shorter. Her question, several Muse agents: one is named, two are both named, more
   are counted ("Ada and 3 other agents have").

## The pull request's first CI run was red, on an iPhone parity pin

`ios.board-parity-7084.test.js` runs the iPhone agentinfo suite, which pins the page line that labels the Restart
button word for word. I had rewritten that line to carry the new-conversation label. The local validation helper does
not run that suite, and I had skipped the iPhone tests because the change touches no ios/ file. The pinned line is
back as it was; the new label is set on the line after it. For any change to the page I now run `ios.*.test.js` too.
