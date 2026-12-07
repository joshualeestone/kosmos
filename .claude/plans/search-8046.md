# search-8046: search in the conversation (kosmos#8046 audit item 7)

Branch off android-shell-8046; one PR into it (Liu merges side branches).

## Done when
- A magnifier in the chat's top bar opens a search row; the conversation then shows only the loaded rows the words match
  (the iPhone's Board.chatFilter rule: the agent's name keeps its rows, any row by its text, any case, trimmed).
- No earlier page loads while the row is open; phone-sent bubbles hide while searching; "Nothing here matches ..." shows
  when loaded rows exist and none match; a message sent while searching gets the iPhone's line under the box.
- Ending a search (cross, Back, or leaving an empty field) brings the whole conversation back at the newest message.
- The iPhone's LogicTests vectors pass on Android (ChatSearchTest), plus the view rules.

## What
- board/ChatSearch.kt (new): searching, filter, view, nothingMatches and the words.
- chat/ChatSearchBar.kt (new): SearchButton (drawn magnifier) and ChatSearchBar.
- chat/ChatScreen.kt: ChatScreen's body (search state, bar under TopBar, Conversation fed ChatSearch.view, NoMatch,
  the sent-while-searching line) and TopBar (onSearch + SearchButton). MessageRow and ChatHost untouched. Conversation
  gains one parameter after C2 part 1 (#10388) landed: `loaded` (ChatSearch.Loaded), for reply lines while searching.

## Decisions
- The filter is applied to the state handed to Conversation, not inside it: Conversation's scrolling logic stays as is,
  and the two open PRs in Conversation did not conflict. Rejected then: a `searching` param through Conversation.
  After #10388 landed, one parameter was needed after all: its reply lines read the rows Conversation is handed, so
  `loaded` (every loaded row, olderLeft as the normal view counts it, and whether words are typed) lets a reply's line
  find its original in the whole conversation and hides none while searching (ChatView's headFor and hiddenHeads).
  Agreed with Sub-Zero (m8790).
- The live ask guard: filtering can drop the live question and make an older one the last ask, which would draw the
  Mac's buttons and "answer here" under the wrong words. When the words drop it, every ask left is drawn as answered and
  `waiting` is passed false. The iPhone does not guard this; Android's choicesFor gives buttons to the last ask only,
  so without the guard it would be wrong here.
- An ask on an earlier page is never made the live one: search folds the pages into the rows, so buttons and the
  asking line are drawn only on the row the normal view (the latest read alone) would draw them on.
- The asking line ("answer here") is drawn while searching only when the words keep the live ask, the newest ask of
  any kind, and every person row after it; otherwise it could sit under a question already answered.
- The "sent while searching" line shows once the words go out (ChatSearch.sending inside Chat.submit's send: never when
  too long or held for a press) and goes again if the send fails, throws, or this screen's wait is cancelled. Accepted:
  after a rotation it can stay for a send that later fails (the saved value outlives the cancelled wait).
- Accepted, as the iPhone: while searching, a phone send that fails is hidden with its not-sent line and Try again; it
  shows again when the search ends. The magnifier is hidden until a conversation is read.
- The list is keyed on the matched words (ChatSearch.needle), so starting, ending or editing a search opens a new list
  at the newest match: an edit changes which rows are newest, which the list's follow would read as a new message (a
  false capsule). ChatView settles at the end on start and end. Opening the empty row does not remount.
- Back puts the search away before it closes the chat (Android's own convention).

## Weakest part
- Keying the list remounts Conversation: its rememberSaveable place keys on chatOpening, so a restored place could
  reapply. Measured on device that ending a search lands at the newest message.
- Reply lines while searching are tested (ChatSearchTest, with controls), not checked on a device: the evidence predates
  them.

## Tests
- ChatSearchTest: the iPhone's vectors, the view (pages and latest read as one, no earlier page, no sends), the live ask
  guard with a naive control, deny-only No, nothingMatches.
