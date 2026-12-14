# kosmos#8046 slice E1: a file in the native Android chat opens on the phone

Addresses #8046. Into `android-shell-8046`. Assigned by Liu Kang (m8667, 2026-12-07), from the 12-07 parity audit's
item 2 ("Attachments") and proposed slice E. E2 (sending a file) is a later PR.

## What finished looks like

1. A chat row carrying files (`attachments`, or the older single `attachment`) draws one card per file (name, and
   "PDF · 2.4 MB"-style meta), in the sender's bubble, instead of "A file. Open it on your computer's board".
2. Tapping a card fetches the file from the Mac through the chat's own session and hands it to an app on the phone
   that opens that type; a failed fetch says so on the card and a tap tries again.
3. Nothing the Mac sends can point the phone at another host or path, a sign-in page is never saved as the file, a
   web page, markup file or app package is never handed to another app (it keeps the computer line, see "Not ported"),
   and the app a file goes to is chosen by its saved name's extension (which comes from the sender's type only when the
   name has no extension the phone knows), never by the sender's type directly.

## Ported from the iPhone (ios/Kosmos on origin/main), per piece

| Android (new `board/ChatFiles.kt`, object ChatFiles) | iPhone |
|---|---|
| `Attachment` | `Board.Attachment` (BoardLogic.swift) |
| `parse(row)` | `Board.parseAttachments` |
| `attachmentId(url)` | `Board.attachmentId` |
| `isBoardPath(path)` | `Board.isBoardPath` |
| `fileWord`, `sizeText`, `attachmentMeta`, `incompleteWords` | `Board.fileWord`, `sizeText`, `attachmentMeta`, `incompleteWords` |
| `wordsShown(text, files)` | `Board.wordsShown` |
| `bareType(type)` | `Board.bareType` |
| `isWebDocument(name, type)` | `Board.isWebDocument` (by extension list and markup MIME types; Android has no UTType) |
| `savedName(name, type, lookup)` | `Board.savedName` (extension lookup injected: MimeTypeMap on the phone, a map in tests) |
| `fileAnswerAccepted(webDocument, contentType, disposition)` | `Board.fileAnswerAccepted` |
| `opensHere`, `isInstaller`, `intentType` | none: Android hands the file to another app where the iPhone shows it in Quick Look, so what may be handed over, and as what type, is decided here (review round 1) |
| `attachmentRequest(mac, path, cookie)` | `Board.attachmentRequest`, through `Board.macRequest` |
| `CardState` (READY, LOADING, FAILED), one fetch at a time | `FileCardState`, `FilesBubble.busy` (ChatFiles.swift) |

Drawing (new `chat/ChatFileCards.kt`): `FilesBubble`, `FileCard`, from ChatFiles.swift's `FilesBubble` / `FileCard`,
with the symbol per kind (`Board.fileSymbol`). Fetch and open (new `chat/ChatFileOpener.kt`): from
`BoardClient.fetchFile` and `closed`: saved under the app's cache, one folder per file id, handed over with
ACTION_VIEW through a FileProvider (read grant only).

## Touched in shared files (told to Sub-Zero, m8668)

- ChatLogic.kt: `Row.files` (new field, default empty), set in `parseRows`. Nothing else.
- ChatScreen.kt: `MessageRow`'s ATTACHMENT branch draws the cards (`FileCards`); one `files: ChatFileOpener?`
  parameter through `ChatScreen`, `Conversation` and `MessageRow` (null keeps the computer line).
- ChatHost.kt: passes the opener.
- res/xml/filepaths.xml: a `cache-path` for `chatfiles/` on the app's existing FileProvider (the manifest is unchanged).
- MainActivity.kt: one line in onSignedIn, beside ChatPollers.clear(), removing any kept file (ChatFileStore.forgetAll).

## Not ported in E1, and why

- A file whose saved name has no type this phone knows (after the type's own extension is added, as savedName does):
  it would go over as plain bytes, which an app could sniff into a page. Its card says to open it on the computer.
- XML-based types the iPhone treats as XML through UTType (a property list, say) are not all named here; that matters
  less on Android, which hands a file to another app rather than drawing it, and the rule above catches most.
- Certificates, credentials and Wi-Fi setups (crt, cer, der, pem, p12, pfx, p7b and their types): Android offers to
  install them, as it does an app package (round 7). A calendar (.ics) or contact card (.vcf) is still opened: the app
  that takes it shows it and asks before adding anything.
- App packages (apk and its kin): nothing on the iPhone can install a file, and Android would hand one to its
  installer. Their card says "Open it on your computer's board".
- Web pages and markup files (html, svg, xml, web archives): the iPhone draws them in its own locked viewer
  (WebFileView). Handing one to another Android app would let it load from elsewhere and run script. Their card says
  "Open it on your computer's board" until a locked viewer is ported.
- Thumbnails (the picture on an image or PDF card): a symbol stands in. Follow-up.
- Sending a file: E2.
- Device check: ChatFixtureActivity `--es show files` (debug build only) runs the real opener, store, FileProvider and
  viewer intent with only the fetch stood in for; ChatFileOpener's `fetchInstead` exists for it alone (default null,
  never set by the app). Raiden runs it on his test-account emulator.
- Copy on the words of a message that also carries files: Chat.copyText offers none for such a row today, as before
  this slice; the iPhone offers Copy on any message. Follow-up.
- Done here after Sub-Zero's #10388 landed (m8738): the reply line's gist for a message with only files names the first
  file, as the iPhone's Board.replyGist; "a file" only when none of a row's files could be read.

## Stricter than the iPhone, on purpose

- Only a 200 is the file (the iPhone takes any 2xx), and the answer must say it is a download (Content-Disposition:
  attachment), which the board's file route has said for every file since kosmos#389; the iPhone asks that only of a
  page. A page a gate or proxy sends with any type is then never saved as the file.
- The request goes only to the chat's own Mac over https: attachmentRequest makes none for a Mac address that is not
  https (review round 24), on top of Android refusing plain http from version 9 on (the app targets 36).

## Accepted costs

- Only the file opened last is kept on the phone. When the next one has been handed to its app, the earlier one is
  removed, so an app still showing it may lose it; a fetch that fails removes nothing (it writes into a staging folder first).
  A file fetched again that then finds no app is removed with its folder, so an app still showing the copy opened
  earlier from that same card may lose it too.
- Leaving the chat the moment a file has been handed over can skip clearing the earlier kept files; they go at the
  next open or the next sign-in.
- Leaving the app while a file downloads: Android 10 and later refuse to start another app from the background
  without a word, so the file is not handed over when it arrives; the card says it could not open it and a tap tries
  again (review round 26).
- Turning the phone mid-download starts the screen again, which ends the download: the card is back to tappable with
  nothing said, and the person taps again.
- A kept file sits in the app's cache under Android's default storage encryption; the iPhone writes it with complete
  file protection, which also locks it while the phone is locked after the first unlock.
- The kept file stays in the app's cache after the chat closes, until the next file is opened or the next sign-in
  (the iPhone removes its copy when Quick Look closes; Android does not say when the other app is done). The shell has
  no sign-out of its own yet: leaving an account is a new sign-in, which clears every kept file.
- The phone learns that no app opens a type only once the file has arrived (Android 11 and later hide which apps
  are installed), so the "no app" card downloads it again on a tap and says the same.
- A kept file's extension is lowercased (the iPhone keeps its case), so the type the app offers and the type the
  FileProvider reports always agree, on Android 7 to 9 too.

## Weakest part

Whether every phone has an app for the common types (PDF, Word, Excel). When none answers ACTION_VIEW the card says
so; measured only on an emulator image, not on a spread of phones.

## Validation

Unit tests for every ChatFiles function (each broken once on purpose to see its test fail); Gradle through
`tools/queued-heavy.sh`; a device check of the open path needs an emulator, which is Sub-Zero's and Raiden's to run.
Until it runs, the network and hand-over wiring (redirects not followed, the sign-in page refused on a live answer, the
cap mid-stream, the FileProvider resolving `chatfiles/<id>/<name>`) is reasoned from the code, not measured; the PR
says so.
