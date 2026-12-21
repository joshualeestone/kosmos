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

#10671 is closed in favour of this PR once it opens.
