# emoji-8046: the emoji picker (kosmos#8046 audit item 8, emoji half)

Taken with Liu Kang (m8764): the composer's emoji button and panel, and More in the reactions menu. Dictation, the other
half of item 8, stays open for someone else. Off android-shell-8046; More is added once react-8046 (slice C2 part 3)
has landed there, by a rebase, in this same PR. Touch list sent to Kano (search) and Johnny (files) before writing:
neither is in Composer; Kano and I agreed the search field taking focus closes the panel and my Back is composed after
his, wired by whichever of us rebases second.

## Finished means

1. The face in the box opens the board's 80 (the same list and order as web/index.html's PJ_EMOJI, checked by a JVM
   test) in the keyboard's place; a pick goes in at the cursor (selection replaced, a surrogate pair never split, two
   quick picks two; ChatEmoji.insert and pickAt tested); the keyboard symbol or a tap in the box closes it with the
   keyboard back; Back closes it first; seen on the emulator, light, dark, 1.5x, rotated (also with a 3-button bar).
2. More at the end of the reactions menu's quick row opens the same 80, the person's own marked, a pick toggling it
   (after part 3 lands: this branch is rebased onto it and More added before its PR opens; More's label is the
   existing Chat.moreAction).

## Decisions

- Ported from ios/Kosmos/ComposerLogic.swift (emoji, insert), ComposerExtras.swift (ComposerEmojiButton, EmojiPanel)
  and ChatView.swift (emojiOpen, the button's action, composerFocused closing it), and the board's pjEmojiInsert.
- The cursor counts UTF-16 units, as the board and Compose do (the iPhone counts Characters; the text comes out the
  same). A bare cursor inside an emoji goes in before it; a selection edge inside one takes it whole.
- The draft stays the screen's String (ChatDrafts); the composer keeps the cursor beside it, put at the end when the
  words change from outside (a send, a restore); the composer takes the new words over then, so an old place
  never returns with old words. A pick reads the box's words now (currentDraft), not the composition's.
- The glyphs keep one size whatever the text size (28 dp, the iPhone's fixed 28 pt), so eight fit a row; each cell is a
  44 dp target (44 dp wide at 360 dp and wider) named by the emoji itself, the panel announced as "Pick an emoji" (paneTitle).
- The face and the keyboard symbol are drawn (the app has no icon set), in the secondary grey (the palette has no
  tertiary; secondary reads better on the box).
- The panel's open state is kept through a rotation and keyed on the chat's opening, so a new opening starts closed.

- A selection is remembered when the panel opens (the box losing focus collapses it), so a pick replaces it; after a
  pick the remembered place is the cursor after the glyph. The box's own edits are compared with the words now
  (currentDraft), never with the composition's draft, so a quick type-and-delete is never lost.

Closing the panel by Back leaves the keyboard down (as Back does to a keyboard); the keyboard symbol and a tap in the
box bring it back. The cursor and a kept selection are not kept through a rotation (the box's cursor never was): a pick
after one goes at the end. Whatever closes the panel, the kept selection goes with it (one effect on emojiOpen).

Landscape on a phone leaves little room for the conversation with the panel open (216 dp plus the navigation bar, the box and the header),
as on the iPhone; seen in the rotated shot.

While the keyboard is still animating down after the panel opens, the screen's keyboard padding and the 216 dp panel
both take room, so the conversation is squeezed for a moment before it settles (the same jump as below).

The box is a little taller (44 dp with one line, from 41) and narrower (the face sits in it) in every chat. Its
note line and "blocked" clear when its words change, no longer when only the cursor moves.

Weakest part: the keyboard coming back after the panel closes is asked a frame later; on a slow phone it may lag, and
the panel's 216 dp is the iPhone's height, not the keyboard's, so the chat shifts as one replaces the other. Would change
my mind: seeing the jump on a device, which would argue for sizing the panel to the last keyboard height.

## Verified

- Gradle `testDebugUnitTest assembleDebug` through tools/queued-heavy.sh: 770/0 at 08f01571d9 (ChatEmojiTest 9).
- Emulator at 08f01571d9 (android/evidence/emoji-8046): every pick lands where expected (the end, a moved cursor, a
  selection replaced), the keyboard goes when the panel opens and comes back after, Back closes the panel and not the
  chat, light, dark, 1.5x, rotated and rotated with a 3-button bar; FATAL 0.
