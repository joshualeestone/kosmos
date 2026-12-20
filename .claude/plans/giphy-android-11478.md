# kosmos#11478, Android half: /giphy in the composers

Josh typed `/giphy test` in a phone chat on 2026-12-18 at 11:49, and it went out as plain text. GIF search went live on desktop at 11:30 (#10648). The iPhone half belongs to PigeonPete; this branch is the Android half (Liu Kang m10992).

## Done when
- In an Android agent chat or project room, `/giphy <words>` opens a preview above the composer that only this phone shows. The preview has "Only you can see this", the GIF, "Powered by GIPHY", and Send, Shuffle and Cancel buttons. Only Send posts the GIF.
- No words, too many words, and search unavailable each show the desktop's own sentence. Search, the picture and the copy all go through the board (`/api/gifs/search`, `/api/gifs/image`, `/api/<agent|project>/<name>/gif`), so the phone never contacts GIPHY.
- The sent GIF is an ordinary message or post that carries the board's copy (`attachments: [id]`), as on desktop.

## Shared choices with iPhone
These are written on the card (issue comment 7848825668) so PigeonPete can match them or say where iPhone differs:
- Both composers.
- The desktop's words, verbatim, except `Gifs.roomBusy`: the desktop says nothing when a room post is already out, and Android guards that path with its own line.
- The command counts only as the exact first word, in any case.
- With no words or too many words, the box keeps what was typed.
- Shuffle wraps to the first result after offset 49.
- The preview stays on the phone. It goes on Cancel, on leaving the conversation, or when a second /giphy replaces it.
- The preview shows GIPHY's creator as "by <user>" when GIPHY names one, and Send carries `user` to the copy, so the posted line credits them as the desktop's does (the board checks the name again with `userOf`).
- When the screen is made again (a rotation), the open preview comes back for the same words (`KeepGifPreview`), with a fresh search: /giphy already cleared the box, so it is not lost. A copy on its way at that moment is cut off, like the desktop's when its tab closes.
- No GIPHY logo until #10798 is served.

## Design
- `board/GifsLogic.kt` (`Gifs`) holds every decision, and all of it is unit-tested:
  - `command` and `typed` recognise the command. There is no regex, because ICU and the JVM disagree on flags (see #10249).
  - The three request builders. The picture request accepts only the board's own `/api/gifs/image?url=` address.
  - Answer readers for search, copy and picture bytes. A picture must be labelled `image/gif` and start with the GIF magic bytes.
  - The `Preview` state: `answered`, `pictured` and `shuffleOffset` mirror `gifPreviewOpen` in web/index.html.
- `board/GifPreview.kt` (`GifPreviewer`) runs those steps for one composer: open, shuffle, cancel, close and send. It runs on the screen's scope. Cancel waits while a copy is on its way. A copy already made is sent once, never copied twice.
  - Send asks the composer whether it took the GIF, at the tap. If a post is in the air, or the composer says no, the preview stays with its copy, so a GIF is never dropped silently.
  - The chat answers through `ChatPoller.queue`, which is `send` split so the bubble stands synchronously. The room answers from its live box, then starts `submit` undispatched.
  - The preview is per screen: leaving the conversation drops it. A rotation brings it back (`KeepGifPreview`, above).
- `chat/GifPreviewCard.kt` draws the preview.
  - Android 9 and later decode with ImageDecoder, so the GIF moves. "Remove animations" holds it on the first frame.
  - Android 7 and 8 show the first frame, decoded with BitmapFactory.
  - The line under the buttons is a polite live region, so TalkBack reads it.
  - Android Back cancels the preview before it closes the chat or the room.
- The chat send gets `attachments`.
  - `Chat.sendRequest` and `Pending` carry them, and Try again sends them again.
  - The board's `resolveForMessage` does not use up an id, so sending the same id again is safe.
- The room post gets `attachments` too.
  - `Rooms.postRequest`, `RoomsPoller.post` and `submit` carry them.
  - When a GIF post does not go, its line is never handed back into the box: the words are the board's line for the GIF, not words the person typed.
  - When the post is refused, the box line ends "To send a GIF again, type /giphy again.", which is the desktop's verdict. An unsure post gets no ending, since it may be in the room already.
- Hosts: `ChatHost` and `RoomsHost` each make one previewer per conversation, through the same cookie and `UrlBoardNet` the link-preview pictures use.

## Not in this branch
- Drawing a received GIF inline in a bubble. Android shows attachments as file cards today, and that is unchanged.
- The GIPHY logo (#10798).
- The reply strip: a GIF sent while replying carries no reply_to. The desktop's GIF send also carries none.
- A copy already made and then not sent (Shuffle, Cancel or a second /giphy after "Still sending") stays stored on the Mac with nothing pointing at it until the unsent sweep removes it, after about a week (kosmos#11488). The desktop does the same.
- If the app goes away while a GIF post is on its way, the room says the plain "may not have gone" line without the /giphy-again tail, as a typed post does on that path.

## Tests
`GifsTest` covers the command and its lines, each route (and that nothing names GIPHY), the answer readers, Shuffle's walk, and the preview against a scripted board. The scripted runs cover search, picture, failure, nothing found, unavailable, Shuffle, Cancel, replace, Send, a refused copy, a send in the air, and cancel while copying. It also covers the chat's and the room's attachment sends.
