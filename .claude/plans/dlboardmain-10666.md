# dlboardmain-10666: a board page's download works in the Android app, on main

Finished means: kosmos#10666's fix (PR #10671, built 12-10 and checked on a device that day) is on main, where the
Android app is now built from.

Why a new branch: #10671 was opened against the Android shell branch (android-shell-8046). That branch reached main on
12-14 as one squashed commit (#11101, from #10683) without #10671, so #10671 can no longer reach main by merging where
it points. This branch carries the same change, applied to origin/main.

What it is (unchanged from #10671, whose plan is .claude/plans/dlboard-10666-20261210-0244.md on that branch):
- MainActivity: the board WebView gets a DownloadListener that hands the download to BoardDownloader, and the listener
  is cleared when the WebView is released.
- shell/BoardDownloader.kt: fetches the file through the computer's session, saves it with the chat files' store, and
  hands it to an app on the phone (the same hand-over a chat attachment uses).
- shell/BoardDownloadLogic.kt: the plain rules (which URLs, which name, which lines) with BoardDownloadLogicTest.
- chat/ChatFileOpener.kt: the hand-over moves into ChatFileHandOver so both callers share it; one comment that said the
  app has only one opener at a time is shortened, since a board download is now a second caller.

The patch applied to main without conflicts. Every name it uses exists on main (checked: coordinatorHost, context,
ChatFileStore, ChatFiles, CardState, PhoneMime). Compiling and the unit tests are left to Android CI (android.yml):
nothing Android is built on this Mac.

Weakest premise: the device check on 12-10 was of the shell branch's app. Main's app has changed since (the
"Your computer" error page, tab colours), none of it in the code this touches, so the device result is reasoned to
carry over, not measured again.

Changed from #10671 (review round 1): the whole-account export (/api/export/download, kosmos#10088, which reached
main after #10671 was written) is no longer fetched in the app. Reasoned from server.js, not measured: the WebView's own
request starts the export before the app sees the download, and the server answers a second request with 429 while one
runs, so the app's fetch would fail. The zip is also usually past the phone's 100 MB limit. A link to it now says
"This download can't be opened in the app." The route test now requires the fetched and skipped routes together to be
exactly server.js's six. Rejected: retrying on 429 (unmeasured timing, and the size limit refuses most exports anyway).

Added in review on this branch (none of it run on a device; the 12-10 device check was of #10671 as it was):
- Round 2: a file that arrived while the app was off screen (Android 10 and later refuse to open another app from the
  background) says "The file was not opened because Kosmos was in the background. Tap the download again." instead of
  "That file could not be downloaded." BoardDownload.failedSaid takes whether it was fetched and whether the app is on
  screen; the test covers the combinations.
- Round 3: a download is tied to the session it started under. A Kosmos+ page signing in as another account keeps the
  board (and its scope) alive, so the scope alone did not stop it; now the file is neither placed nor handed over
  once the session differs, as a chat file already is (ChatFileFetch.into's account check).
- Round 3: .github/workflows/android.yml also runs on a change to server.js, since BoardDownloadLogicTest reads its
  download routes; otherwise a server route change would turn the Android build red on somebody else's PR later.

- Round 5: a file that arrived with the app on screen but could not be handed over says "The file downloaded but
  could not be opened." instead of that it could not be downloaded.

Accepted, as for a chat file: the download runs in the board host's own scope, so recreating the activity (a rotation
or a theme change; the manifest declares no configChanges) ends it with no line, and the person taps the link again.
A chat file's open (ChatFileOpen.run) behaves the same on cancel. Likewise a session change mid-download (a Kosmos+
page signing in as another account) drops the file with no line: the person has just changed accounts.
- Round 6: the on-screen answer the line is chosen by is the one ChatFileOpen.run acted on, read once before the
  hand-over, not read again after it. Rejected: a process-wide scope, which would need its
own session and lifecycle checks to stay safe.

Unchanged from #10671 and worth knowing: one download at a time ("Still downloading the last file."), and the size and
type refusals are asked of the saved name before anything is fetched.

Not tested here, deliberately: BoardDownloader.start itself (one at a time, the session tie, which line is said). It
needs an Android Context and CookieManager, so a JVM test is out of reach without building here; what it passes to,
ChatFileOpen.run, has its own tests (ChatFileOpenTest). A device walk of the main build is what checks the wiring.

#10671 is closed in favour of this PR once it opens.
