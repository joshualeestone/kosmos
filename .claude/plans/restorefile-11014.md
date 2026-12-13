# restorefile-11014: a restored chat never offers a file that is not there (kosmos#11014)

The third condition of Splinter's 2026-12-11 ruling on #7404 (personal backup stays off until all three hold). Conditions
1 and 2 are #10783 (Mona Lisa) and #10780 (April).

## Where things stood
#10780 already marks a room post's file `gone` ("backup" when its record came back without it, "removed" when neither
is there) in the room route, and the page's card (pjAttachmentCard) says so and is not a link. Five gaps were left:
- the iPhone ignored the mark: its card was still a button that tried to open the file, and failed;
- an agent's direct conversation was never marked, because withPresence looked only in the project store;
- an agent's conversation inside a project (GET /api/project/<id>/thread/<agent>) was never marked either, though its
  files are in the project store;
- the project's Documents view ("From this conversation") drew every room file as a link and never read the mark.
- `kosmos inbox` (GET /api/inbox) named a missing DM file to the agent as if it could be fetched.

## What
- engine/attachments.js withPresence takes an optional scope; 'agent' reads the agent's direct-message store (owner =
  the agent's name, as resolveForMessage does). No scope is the project store, so the room's call is unchanged.
- engine/attachments.js rowWithPresence marks a whole row's files. server.js dmServeRows uses it, so the thread route
  and its older-page route both carry `gone`; the project member-thread route uses it against the project store. (The
  room route keeps its own field-by-field form, which #10780's tests pin.)
- The Documents view lists a marked file by name with the room card's words, as a span, not a link. The page draws both with pjAttachmentCard
  (dmRow, pjMsg), so it needs no change.
- iPhone: Board.Attachment.gone (only "backup" or "removed" count), goneWords (the board's words), attachmentMeta adds
  them; FileCard for such a file has no button trait, value or hint and shows no picture, its words replace whatever an
  earlier tap left, the room's per-file actions skip it, the post's Files label says it, and both openFile guards
  refuse it. The card is not disabled: that would also take the message's own VoiceOver actions, which hang on its
  cards; a tap on it does nothing.
- GET /api/inbox marks its rows the same way, after the slice, and names a gone file "(not in the backup)" or
  "(no longer here)" in place of "(incomplete)".

## Tests
- server.dm-file-gone-11014.test.js: the real DM thread route, held (CONTROL) / backup / removed; withPresence's scope;
  the project member-thread route; `kosmos inbox`'s text names each file with its own words (the held one plainly).
- ios/LogicTests/main.swift: gone read and said for both words; no field and odd values are not gone.
- docs/browser-checks/render-dmfile-gone-11014.js: a throwaway board, the real page, with a click control that opens a
  held file's preview; and the Documents view's conversation list (file://, the room answer stubbed).
- Mutants: the iPhone ignoring gone (2 logic checks fail); the server not marking DMs (the route test and 6 browser
  arms fail); the inbox not marking its rows (its test fails).

## Not done here
- GET /api/messages (every agent's rows, read by no screen) is left unmarked.
- The iPhone UI is not run here (Splinter 12-13: no simulator on the fleet Mac while Josh uses Kosmos); the logic
  tests cover the parse and the words, and CI's hosted Macs run the UI jobs.
- A file named only in a message's text (a path, not an attachment) is not checked: that is a link the person can
  see is a path. The Documents view's folder half lists the folder as it is now.

## Weakest premise
That a DM's files live in the agent store keyed by the agent's name. resolveForMessage(body, 'agent', name) is the
only writer found; if an agent is renamed, its old files are under the old name and read as removed, which says
"no longer here" rather than offering a broken open, so it fails toward honest.
