# linkpreview-8046: link previews under chat messages and room posts on Android (kosmos#8046, audit item 1)

## Why

Liu Kang's #8046 audit (comment 7519292371, slice 1): the Mac already attaches a `preview` to chat rows and room posts
(server.js withPreviews), and the iPhone draws it as a card under the message (kosmos#7864). Android has none of it:
no parse, no card, no picture, no spoken words. Liu Kang assigned it (m9079): own branch off 465aa69bf5, local only.

## What the iPhone does (origin/main, the reference)

- Parse (BoardLogic.swift parseLinkPreview): an http(s) address with a host; at least a title, words or a picture; the
  title falls back to the address, the site to the host (with its port); words capped (site 120, title 300, words
  500); the picture only as the Mac's own `/api/unfurl/image?url=` board path. Chat rows (BoardLogic) and room posts
  (BoardRoom, posts only, never an outside row).
- Card (ChatView.swift LinkPreviewCard): the site line (the site, then the real host after a middle dot when they
  differ, ignoring case and www.), the title (2 lines), the words (3 lines), then the picture at the card's width,
  min(width x 0.52, 220) tall, cropped; card fill, 14 corner, hairline edge; the whole card opens the address.
- Picture (BoardClient.swift loadPreviewImage): fetched through the Mac (never the site), decoded at most 900 px on its
  longer side, once per run, the newest 12 kept, re-fetched when drawn again after being dropped; dropped on a memory
  warning and when the chat closes; an answer that lands after the chat changed is not kept.
- Spoken (linkPreviewSpoken): "Link: title, host" (the host only when it differs from the title), then the words cut at
  160 with an ellipsis; the host is the address's own, never the page's site name.

## What changes (android/ only)

1. board/LinkPreview.kt (pure, unit-tested): `Preview` and `parse`, `host`, `siteLine`, `spoken`, `imageRequest`
   (https Mac, the unfurl prefix, ChatFiles.isBoardPath), `sampleSize` for a 900 px longer side, and `Pictures`, the
   cap-12 newest-kept store with its asked set and a generation that a drop moves.
2. Chat.Row and Rooms.Row gain `preview`, parsed from the row (room: post rows only). An address with a character
   outside RFC 3986 (a backslash, a space, a control character) gets no card, as Swift's URL refuses it: a browser could
   open a different host from the one the card names.
3. chat/LinkPreviewCard.kt: the card, drawn under the bubble in the chat (on a row with files too, under its words)
   and under a post in the room; opens the address
   with the same opener the bubble's links use; its own TalkBack stop with the spoken words, Button role.
4. A picture loader per open chat (as ChatFileOpener: the Mac, its cookie, the chat's scope, so its pictures go when
   the chat closes) and one per Mac for the rooms, dropped whenever the open room changes or closes, another tab is
   shown or a board page covers it (roomPicturesKey; unlike the iPhone's room, which keeps them behind another tab, so
   a room and a chat opened from it never hold two stores; the app going to the background is left to the memory signal),
   using UrlBoardNet.fetchBytes with a size cap, decoding off the main thread; both dropped on the phone's memory
   signal (LinkPreview.dropsOnTrim: from Android 14 only BACKGROUND and UI_HIDDEN are sent, and UI_HIDDEN alone keeps
   them). At most 3 are fetched and decoded at once per store, and a fetch whose card left the screen while it waited
   its turn is skipped (asked again when a card is drawn); a picture is decoded at no less than 900 px on its longer
   side and then fitted to exactly 900, as the iPhone's thumbnail decode; a photo is turned upright by its EXIF orientation, as the
   iPhone's decoder does. The newest 12 are kept, never one whose card is on screen; a passing failure is retried at most 3 times,
   3, 6 and 9 s apart, while the card stays on screen; a refusal, an oversize or undecodable picture settles.
5. TalkBack: the card is its own stop, one button named in the iPhone's spoken words (as Android's file cards are their
   own stops); the bubble's words stay who, when and the text, so nothing is read twice. In a room the post stays one
   stop and the card sits outside it.

## Rejected

- Fetching the picture from the site: the iPhone never does, and the Mac's unfurl route exists for exactly this.
- Folding the card into the bubble's one TalkBack stop: Android's file cards are already their own stops (slice E1);
  one stop per card keeps the link activatable.
- A disk cache: the iPhone keeps nothing on disk.

## Known differences from the iPhone, stated

- An address with any character outside RFC 3986, a non-ASCII host or path included, gets no card here (the iPhone may
  draw one): the price of never naming one host while opening another. The Mac normally sends a normalised address.
- On a row with files, the card is drawn only under words that say more than the file names (the bubble's own rule).
- A room's pictures are dropped once on the room's first showing too (the drop effect's first run), and a drop lets a
  card ask again while an earlier request is on its way: at most one extra request, its answer thrown away.
- Untested on the JVM, stated: the Compose re-ask keys (a retry while the card stays on screen) and the chat's store
  ending with its scope; the store's rules and the loader are tested, the wiring is read.

## Weakest premise

That the card is right without a device check: it is checked by unit tests and reading only, since no emulator runs
for this slice. (Checked, not assumed: room pages pass through the same server.js withPreviews as chat rows, at
server.js:28697 and :28704 on origin/main ba0cf85d98, so a room post carries `preview` in the chat's shape, and
Kosmos's own and outside rows never carry one.)

## After the rebase onto 2304331920 (waypill, tablelinks, fileslabel, pullrefresh merged)
- 13 of 16 commits applied unchanged. Three were merged by hand in ChatScreen.kt: the Conversation and MessageRow
  calls now carry previews beside onPull and onOpenBoard; the file row's card moved into fileslabel's new layout, still
  under the words, now inside that row's one long-press menu (a long press on the card opens the message menu there,
  as on its file cards; on a text row the card stays outside the menu, as the iPhone).
- previews is passed before files on the MessageRow call so ChatWayThroughTest's pinned call shape holds.
- Review round 9 (on the rebased total diff): the newest card's picture landing after its row did not follow the
  chat down; the follow key now carries it (LinkPreview.newestPictureKept).
- Stated, not changed (round 9 nits): a card coming back on screen in the gap before a skipped fetch is cleared waits
  for the next retry tick or scroll; retry counts are not reset when a picture loads; a way-through ATTACHMENT row
  whose files the board does not name draws no words and so no card (a gap on the base, not from this slice).
