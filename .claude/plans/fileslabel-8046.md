# fileslabel-8046: TalkBack says who and when on a message with files (kosmos#8046, the bubble read's follow-up)

Base: android-shell-8046 at f5af530cba (filemenu #10492 merged); rebased 2026-12-09 onto 4ef8187ad7 (see Decisions). Cleared with Johnny Cage (m9089): nothing of his open.

## The iPhone, measured from source

- ChatView.swift (the `.attachment` row, about line 1898): `FilesBubble(..., spoken: filesSpoken(row, head:, mine:))`.
- `filesSpoken` (ChatView.swift about 2290) is the reply head's words, then
  `Board.filesRowSpoken(who: "You" or the agent's name, at:, text: wordsShown, count:, notSent:)`, then for the
  person's own failed row ". " and the failed line's reason.
- `filesRowSpoken` (BoardLogic.swift 2581): `who[, time]: [words, ]N file(s)[, not sent lowercased]`.
- FilesBubble sets that as the label of an `.accessibilityElement(children: .contain)` container. The words inside
  are hidden from VoiceOver when a label is set, and each card stays its own button ("name, meta", value Opening or
  Could not open it) with Reply, the reactions and "Message actions" as actions.

## Android today

- MessageRow's files branch: the reply head line (its own stop), the words Bubble with `menuActions(actions)` and no
  label, so TalkBack reads only the words; then one FileCard each, cleared and set to "name, meta" with the
  menu's actions; then reaction pills, the time line and the not-sent line, each read on its own.
- Nobody hears who sent the files or when, unless they find the time line under the cards.

## What finished looks like

1. A message with words and files: TalkBack reads its words bubble as "Dana, 3:14 AM: <words>, 2 files" (or "You, ..."),
   once, and the time line under the cards is not read again.
2. A message with files alone (no words drawn): the first card is read as "Dana, 3:14 AM: 2 files. <name>, <meta>";
   the others as before.
3. Every card keeps its customActions (Reply, the reactions, Copy text stays on the words) and its tap; the words
   bubble keeps menuActions in Chat.filesWordsOrder. A not-sent row says it, as the iPhone does.
4. Unit tests for the label pass, Gradle is green through queued-heavy, and the device read (TalkBack 15 on the AVD,
   5600 or 5590, no sign-in, the debug fixture) shows the label heard once and the actions still offered.

## Decisions

- **Where the label lives: on the words bubble when there are words, else on the first card.** Android has no
  focusable container that holds a label and keeps its children as separate stops. Rejected:
  - A label on the row's Column: as a node with a description TalkBack makes it a stop of its own, before the cards,
    holding no actions. That is an extra swipe that does nothing, and the iPhone's container is not a stop.
  - Merging the row into one element: the cards would stop being their own buttons, and each card's Open would be lost.
  - The label on every card: the who and when would be heard N times.
  What would change my mind: if TalkBack on the device reads the words bubble's label and then the words again, or if a
  heard first-card prefix proves too long. Then the files-alone case gets its own small label line instead.
- **The words in the label are the words shown** (ChatFiles.wordsShown), as the iPhone's `text: Board.wordsShown`.
- **Count, not names**, as the iPhone: each card says its own name.
- **The reply head stays its own stop**, as it does on Android's text rows (#10443); the iPhone puts it in the label.
  Same choice the bubble read made, kept for consistency.
- **The not-sent words and their reason are said once, in the label.** Android's files row draws `notSent: because` as a
  line under the cards; the label says "<not sent, lowercased>. <because>" and that line is cleared from TalkBack, as the
  iPhone hides its line under a files bubble. Rejected: keeping the line readable and dropping notSent from the label
  (the iPhone's label says it), and copying the iPhone's failedLine(newestMine), which Android's files row does not draw.
- **The reason is said as Android's line draws it** (`because`, for any row that has notSent). The iPhone adds a reason
  only on the person's own failed rows, through Board.sentence with a fallback. Android's line under the cards draws
  `because` raw for every not-sent row and is now cleared, so the label says what that line said. Would change my mind
  if Android's files row ever draws the failed line (FailedLineView); then the label takes that line's words.
- **Words of only spaces draw no bubble and are not read** (isNotBlank), where the iPhone tests isEmpty: an empty bubble
  was a stop with nothing in it (Johnny's filemenu review NIT).
- **The time line is cleared from TalkBack** (`clearAndSetSemantics { }`), as the text row's, since the label says it.
- **Words that end in a stop take no comma after them, and a blank reason is not said** (review 5). The iPhone joins
  words with ", " whatever they end in ("Done., 2 files"). Rejected: keeping that for parity, since the stutter is
  heard and the change is one line. The first card's join (Chat.fileCardSpoken) uses the same rule. Would change my
  mind if the iPhone's label is changed another way; then both should match it.
- **No Compose semantics test for where the label goes** (review 6 WARNING, deferred). The app's unit tests have no
  Compose UI test harness, and adding one is a dependency change outside this card. The wiring (label on the bubble
  when there are words, else on card 0; the two lines under the cards cleared) is checked by the TalkBack device read
  (done-when 4) on both fixture cases. Would change my mind: a Compose test harness landing on the shell.
- **CopyMenu builds card actions only for file cards** (`atPress`). A text row has no cards and dropped them anyway
  (Johnny's other filemenu review NIT). Rejected: a separate flag, since atPress already marks the files row and is its
  only caller. Would change my mind if a second caller with cards but no press anchor appears.

- **After the rebase onto 4ef8187ad7 (tables, waypill, tablelinks merged), 2026-12-09.** Three calls:
  1. The files row's words go through `ChatMarkdown.messageSpoken` (slice H), the same reader the bubble's own label
     now uses, so a table above the cards is read by its rows, not pipe by pipe. Rejected: keeping the old spans join,
     which would read a table's pipes on a files row only.
  2. CopyMenu keeps both changes: the table's one links action after the menu's own (tablelinks), and card actions
     only when `atPress`.
  3. The Compose wiring test deferred in review 6 is now written (`ChatFilesLabelTest`), because tablelinks brought
     Compose's test rule over Robolectric to the shell, which is what this plan said would change my mind.
- **Post-rebase review, round 1 (WARNING, measured, not reproduced; changed anyway):** the reviewer read that a files
  row whose words hold a table sets its label on the bubble from outside while the table bubble sets its own, so the
  rows would be said twice. `ChatFilesLabelTest` measured the node before any change: one description, the files label
  (the later write replaces, it does not add). The files row now hands its label to Bubble (`spoken =`) as the text row
  does, so it does not rest on which write wins. Negative control: with Bubble's table path made to ignore `spoken`,
  exactly the table test fails (no node says who), so the test sees this path. A NIT deferred: words ending in a colon
  get a comma after it ("Here you go:, 1 file"); TalkBack reads it as one pause.

- **Post-rebase review, round 2 (2 WARNINGs, 1 CONVENTION, fixed):** the Compose test's time-line check could not
  tell a cleared line from one never drawn, and nothing tested the not-sent line on screen. The two lines under the
  cards now carry a test tag inside their cleared semantics (TalkBack is still given nothing for them), and the test
  checks each is drawn and silent, plus a not-sent row whose reason is said once, in the label. The files-only case
  asserts the exact first-card description. Negative control: with both lines left readable, exactly the three tests
  that check them fail. Two NITs fixed: words ending in a colon, semicolon or comma take no comma after them, and blank
  not-sent words are not said. Deferred: lowercasing the whole not-sent phrase (the iPhone's parity).

- **Post-rebase review, round 3 (no BLOCKER or WARNING; 1 CONVENTION fixed):** the test-tag constants had split
  `wordsShown` from its KDoc; moved above it. Tests added from its NITs: a files-only row that did not send says it and
  why on the first card, once; the agent's lead card keeps the reactions and Reply. Measured on the way: the person's own
  unsent files row offers no actions on its cards, as its menu offers none (no Reply or reactions on an unsent message),
  so that is the menu's rule, not a loss. Deferred NITs: full-width stops (。！？) not counted as a stop (Latin only, as
  the iPhone); tag constants in the board package (one place beside wordsShown is easier to find than a test-only copy).

- **Post-rebase review, round 4 (no BLOCKER or WARNING; converged):** its one CONVENTION (tag constants in the board
  package) is round 3's, deferred above. NITs deferred: a colon inside closing quotes, or a reason ending in a colon,
  gets a comma or stop after it (rare; TalkBack reads it as one pause); the reason is said as the Mac sends it, not
  sentence-cased (decided earlier, Android's line draws it so); the iPhone's join still says "Done., 1 file", which is a
  follow-up for the iPhone, not this card.

## Weakest part

That TalkBack reads a Compose Text node with a contentDescription once and does not also read its text. The bubble read
(#10443) heard exactly that on the text bubble, but this bubble also carries menuActions; the device read has to show it.

Device read, 2026-12-09 at 5cfc7d5175 (android/evidence/fileslabel-8046): the label is on the focused node in both
fixture cases, nothing between the label and the cards is a stop, and the time line under the cards is not a stop.
Speech itself was NOT captured this time ("Copy last spoken phrase" did not come up, and TalkBack logs no speech), so
"heard once" rests on the node's description plus the bubble read's heard result for the same Text shape, not on a
phrase heard here. The cards' Actions list was not opened on the device. PARTLY RESOLVED.
Would change my mind: a heard phrase that carries the words twice; then the Text's own semantics are cleared and the
label set on its parent.
