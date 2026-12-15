# Kosmos for Android

> **The app this module builds now is the native shell (#8046).** `MainActivity` is the launcher: a native (Jetpack
> Compose) shell with native screens (the Agents list, the chat, Projects) and the board's other pages in one WebView
> inside it, the same hybrid the iPhone app ships. It keeps the app's identity, signing and Play listing. The Trusted Web
> Activity described below (`KosmosLauncherActivity`) is still in the manifest but is no longer the launcher or the
> https deep-link target; the sections about it describe how the app worked before #8046 and the parts still shared
> (the address rule, `OpenAddressActivity`, the icons, assetlinks). The plan and its decisions are in
> `.claude/plans/android-shell-8046.md`.
>
> The Play policy reasoning in the next paragraphs (a TWA is not a "repackaged website") was written for the TWA. The
> native shell rests instead on its native screens and native sign-in, as the iPhone app does; that reasoning has not
> been re-checked against Play's policy for this build.

## Before #8046: the Trusted Web Activity

This was the Android store shell for Kosmos: a **Trusted Web Activity
(TWA)**, a thin, Google-blessed native app that opens Kosmos full-screen with no
browser chrome, starting at the Kosmos+ sign-in page (`login.kosmosplus.com`). Almost all of it
comes from `androidbrowserhelper` (a launcher activity and a notification
delegation service) plus a few configuration values. The app code is
`KosmosLauncherActivity`, `OpenAddressActivity`, the address rule (`AddressChoice`) and
`HandoffNonce`, which open the person's own board full
screen after sign-in (see "Opening your own Kosmos" below).

The reasoning for *why a TWA* (rather than a from-scratch native client or a
naive WebView wrapper) lives in the mobile plan on
[issue #718](https://github.com/joshualeestone/kosmos/issues/718).

### What it was, in one paragraph

The board already runs on a phone browser and is already an installable PWA
(`web/manifest.webmanifest` + the PWA head in `web/index.html`). A TWA takes
that PWA and makes it a real Play-store app. Google supports this path
explicitly, so it does not hit the "just a repackaged website" rejection that a
plain WebView wrapper would. Android reaches the store on the PWA alone; iOS
cannot (that needs a separate native shell, deferred until Xcode exists).

## Layout

```
android/
├── settings.gradle, build.gradle, gradle.properties   Gradle project
├── gradlew, gradlew.bat, gradle/wrapper/              Gradle 8.13 wrapper (real jar)
├── gradle/gradle-daemon-jvm.properties                pins the daemon to JDK 21
├── app/
│   ├── build.gradle                                   AGP 8.13.0, compile/target SDK 36
│   └── src/main/
│       ├── AndroidManifest.xml                        LauncherActivity + push delegation
│       ├── res/mipmap-anydpi-v26/                     adaptive + round launcher icons
│       ├── res/drawable*/                              K foreground, splash + push icon
│       ├── res/xml/filepaths.xml                       shares the TWA splash with Chrome
│       ├── res/values*/                               light/dark system-bar + splash colours
│       └── res/values/strings.xml                     ← the ONLY file to edit to repoint
│                                                        (origin: login.kosmosplus.com)
└── tools/
    ├── assetlinks.template.json                       host this at the front-door origin
    └── print-signing-fingerprint.sh                   prints a keystore's SHA-256 for that file
```

## Android shell appearance

Android 8 and later use an adaptive launcher icon: a brand-gold background and
the transparent K mark held entirely inside Android's 66dp safe zone. The same
mark is supplied as the Android 13 monochrome layer, so themed icons use the
person's wallpaper palette instead of falling back to the legacy square PNG.
The legacy density PNGs remain the fallback for Android 7.

## Load failure recovery

`KosmosLauncherActivity` keeps the Android Browser Helper TWA launch path, including its quality checks, and adds two native recovery doors. A launch with no active internet network opens `LoadErrorActivity` before Chrome can paint its own offline page. A top-level navigation that Chrome reports as failed opens the same activity from the Custom Tabs callback. Retry clears the failed task and starts a fresh TWA launch, so restoring connectivity is enough to continue.

The recovery screen is an Android layout rather than a WebView. Its light and dark colours follow the shell theme and its Retry action is 48dp tall.

The launch activity supplies the same gold and K as both its native window
background and androidbrowserhelper's TWA splash metadata. This covers the
native handoff and Chrome's TWA startup without a white frame between them.
Android 12 and later also use the platform splash-screen attributes.
The private `FileProvider` exposes only the generated `twa_splash/` file to
Chrome, which Android Browser Helper requires to transfer the splash bitmap.

The status and navigation bars match the board tokens: `#faf9f7` in light mode
and `#0c0d0f` in dark mode. Both the activity theme and the TWA metadata read
qualified activity colours. The TWA dark metadata uses separate, explicit dark
resource IDs so Chrome receives `#0c0d0f` instead of reusing the light metadata
ID. The navy page content does not change between the evidence panels. The mode
proof is the Android-controlled top and bottom bars switching from the light
theme surface with dark controls to the near-black surface with light controls.

## Native Agents tab (kosmos#8046)

The Agents tab draws the agent list natively, over the board WebView, ported from the iPhone app. Its rules are in `board/AgentsLogic.kt` (pure, unit-tested), its read loop in `board/AgentsPoller.kt`, and its wiring in `agents/AgentsHost.kt`.

- **Reading.** While the list is on screen and the app is in front, it reads the Mac's `/api/status` every 5 s. It stops when the tab is hidden, the board's web chat or another board page the person opened is over it, or the app goes to the background. It reads on under the hand-back, and under the native chat, as the iPhone's list does, so the chat's agent stays current; a session that ends under the native chat is left to the chat's own hand-back (guarded by `AgentsTabTest.aGoodReadUnderTheHandBackBringsTheListBack`, `AgentsTabTest.aGoodReadNeverClosesAChatThePersonOpened`, `AgentsTabTest.theListReadsOnUnderTheNativeChatAndKeepsItsAgentCurrent` and `AgentsPollerTest.theHandBackReadsOnAndTheListComesBack`).
- **The session.** The Mac's gate session (`__Host-kosmos_tunnel_session`) is read from the WebView's cookie jar, where the sign-in put it. The list is drawn only once that Mac has answered with a list, so the gate's own sign-in page is never covered.
- **Hand-back.** When the session ends (a 401 past a 15 s grace, or the gate's sign-in page where the list should be), the tab hands back to the board page: the Mac is loaded afresh over the tabs, and the person signs in there. The tab keeps reading underneath, and once the Mac answers with a list again the board page is taken down and the list comes back by itself. A chat the person opened from the list is never taken down this way: under the native chat the chat's own reads find the end and hand back to the agent's web chat.
- **Back.** Android Back closes a board page opened over the list (an agent's chat, or the hand-back) and returns to the list. Elsewhere Back behaves as before.

Not yet verified on a device: the cookie read, the chat link opening the right agent, the lifecycle stop, Back, picture decoding, and the picture fetch's size cap (both the Content-Length check and the cut-off part way through the download). The full list and the reasoning are in `.claude/plans/agents-8046.md`.

The 5 MB cap on an answer's body (`UrlBoardNet.send`) applies to every `send` caller, sign-in and the Macs list included, not only `/api/status`.

## Native Projects tab (kosmos#8046)

The Projects tab draws the project list and one project's room natively, over the board WebView, ported from the iPhone app (ProjectsView, RoomView, BoardRoom). Its rules are in `board/RoomsLogic.kt` (pure, unit-tested in `RoomsLogicTest`), its read loops in `board/RoomsPoller.kt` (`RoomsPollerTest`), and its wiring in `rooms/RoomsHost.kt` and `rooms/RoomsScreen.kt`.

- **Reading.** While the tab is up, the app is in front and the board page is not open over it, it reads the Mac's `/api/projects` every 5 s, and, while a room is open, that room's newest page beside it. A post wakes the room's one read loop rather than reading beside it. Earlier messages are read by the room's own cursor when the person reaches the top. A post deleted on the board, or one it now hides, leaves the open room at the next read when it is on the newest page (the last 50 rows); one further up, on an earlier page already loaded, stays until the room is opened again (kosmos#10664). If that one is the post the earlier messages are read from, the Mac refuses the place (400) and the app reads on from the next row it shows, at most 5 times a pull (kosmos#11154).
- **Seen.** An open room tells the Mac it was read (`POST /api/project/<id>/seen`, as the iPhone and the board do) after its first read and again whenever a newer post arrives, which clears its unread count everywhere.
- **The session.** The same gate session as the Agents tab, from the WebView's cookie jar. The list is drawn only once the Mac has answered with one.
- **Hand-back.** As on the Agents tab: 401s under a list already shown end the session only after a 15 s grace (the room has the same grace); the gate's sign-in page ends it at once. Then the board page is loaded afresh under the tab, and the list comes back by itself once the Mac answers with one again.
- **Board.** The Board button (on the list and in a room) opens the board's own Projects page over the tab, for what this screen does not do (making a project, the archive). Archived projects open there too, never as a live room. Close, Back or a tab press takes it down.
- **Back.** Back closes the board page first, then the room. Pressing Projects while in a room goes back to the list.
- **Posting.** Each room keeps its own unsent words and its own box line. Words that did not go, or could not be told, come back into the box if it is still empty; a draft is never posted to another computer.

Not yet verified on a device: the list over the real gate, the keyboard, gesture Back, dark mode, reaching the earlier page, a room's ended session, TalkBack reading of a post, and a cold start onto Projects. The full list and the reasoning are in `.claude/plans/rooms-8046.md`.

## Native chat (kosmos#8046 slice 3)

One agent's conversation, drawn natively and ported from the iPhone's chat. Its rules are in `board/ChatLogic.kt` (pure, unit-tested in `ChatLogicTest`), its read loop and sends in `board/ChatPoller.kt` (`ChatPollerTest`, against a scripted Mac), and its screen and wiring in `chat/ChatScreen.kt` and `chat/ChatHost.kt`.

- **Reading.** While the chat is open and the app is in front, it reads `/api/agent/<name>/thread` every 5 s: the newest 30 first, then the whole window at once, then with the conversation's ETag (a 304 keeps the conversation and clears a shown failure). It stops in the background and reads again on return, marking the chat seen (`/seen`) after the first read the Mac answers in each opening (again on the next read if the Mac did not take it), and after each read that brings a newer message from the agent, only while the chat is on screen, since a seen also acks the needs-you emails (the iPhone gates this on the unread count, which this chat does not read).
- **Sending.** A sent message shows at once, faded until the Mac has it, and settles into the row the Mac kept. One that failed says so and can be tried again; one that got no answer is read for before it is sent again, so one the Mac did take is not sent twice. If that read gets no answer either, it is sent anyway, as on the iPhone (BoardClient.retry), so a flaky connection can still duplicate it.
- **Signed out.** A 401, or the gate's sign-in page where JSON should be, stops the reads and hands back to the board page, which signs in again, as the Agents list does.
- **Answering a question.** A question the Mac says can be answered now (`asking`, `asked`, presence not off) shows its options as buttons in the agent's bubble, and a press types the option's digit through the same request as the iPhone's (`Chat.pressRequest`). A lasting choice needs a second press within 15 s. After a press that may have gone, the same question's buttons stay off for 6 s. The buttons are off while a typed send or a Try again is in the air, and a send or Try again waits while a press is ("Still sending your choice"). A refusal, or a press that may have gone, is said above the box in the danger colour. No thread read, no buttons: a refused or unanswered read, or opening the chat again (which also drops an armed choice; a rotation does not, kosmos#10334), takes them away until a read brings them back. Unit-tested in `ChatChoicesTest`. With no gate session, or an ended one, a press hands back to sign in, as a read does here (the iPhone shows it as a refusal). A live permission draws the iPhone's card (slice A2, `ChatChoices.swift`'s PermissionCard): what it wants to do, Allow and Deny at equal weight, and Show details with the reason, the detail and the other options; a permission too long to show (`denyOnly`) draws only its Deny, with the press saying so. Buttons, a card or a Deny are drawn on the live ask's row only (`Chat.choicesFor`), since the Mac puts `permission` on every unreported question row while a card is live. A question or permission with no buttons says where to answer while the agent waits on it (`Chat.askingNow`): "Answer it on your computer" for a permission, "Reply here or on your computer" for a question until the person has replied. Tested in `ChatPermissionsTest`.
- **Earlier messages** (slice B, the iPhone's kosmos#7016 part 3). Once the open has settled at the newest message, the top of the chat on screen loads the page before it (`GET /api/agent/<s>/thread/older?before=<n>`, 200 rows, counted from the oldest message so a send cannot shift a page), with "Loading earlier messages..." over the top. The first message on screen stays where it was as the page lands (`requestScrollToItem` from the layout before it); that stops a fling still running at that moment, as the place is kept over the momentum. A page that is not exactly the range asked for means the conversation moved: the pages start again once, after a read of the thread as it is, then fail. A failure says why at the top with Try again, and nothing loads by itself until it is pressed. Rows that leave the latest window while the chat is open are kept from the previous read (`Chat.carryDropped`) or fetched (`fillGap`). A conversation that gets shorter under the pages (a delete elsewhere) starts them again at the next read, and a reader deep in them loses their place (a page read just after such a delete can show one message twice or miss one until then); a delete that lands in the same read as a new message is not seen until the chat is opened again (the iPhone has the same gap). Opening the chat again starts with none; a rotation keeps them and the reader's place, a reader at or one line short of the newest being followed back to it (kosmos#10334: the opening's id, saved with the screen, tells a recreation from an opening, and the screen's saved place is keyed on the poller's opening id, so the process starting again opens at the newest message). The gap fill runs beside the read loop, so no Try again or press waits on it. Tested in `ChatEarlierTest` and `ChatAnchorTest`; the debug fixture's `--es show earlier` pages a fake conversation (android/evidence/older-8046).
- **Copy text** (slice C, the iPhone's kosmos#7419 sheet, Copy only). A long press on any message the Mac has kept with words, the person's or the agent's, opens a menu with Copy text (one menu at a time, closing if its message leaves the screen or is replaced, unlike the iPhone's sheet; a press that stops a fling opens none; on Android 12 and earlier a short "Copied" follows), which copies the message's text as the Mac holds it (Markdown marks included, as the iPhone). A tap opens nothing, and TalkBack reaches Copy text as an action of the message (a custom action; the bubble offers no long-click action, so a service that looks only for one finds none). A Kosmos line, a way-through line (a message with files is one on Android until it draws files) and a question or permission card have no menu. On the agent's own messages the menu also has Reply and the quick reactions (slice C2, below); Delete is a later slice. Both message menus are drawn in the chat's own colours (android/evidence/copy-8046).
- **What a reply answers** (slice C2 part 1, the iPhone's kosmos#7083 header). A message that answers another has a line over its bubble: who and the first line of what it answers ("Dana: Here are the drafts", the agent's own leading name dropped, cut at 80 code points, two lines at most), or "Original message is further back" when it is older than the messages loaded and older ones are left out, or "Original message unavailable". A reply right under its original, or under another reply to it, has no line on screen, as on the board (dmReplyAdjacency); TalkBack still hears it. TalkBack reads "Answers Dana: ..." as its own stop just before the bubble (the iPhone puts it in the bubble's own label; here the bubble keeps its links and Copy text). A message with files and no words reads "a file" until Android parses file names (slice E). Replying and the strip are the next bullet; reactions are part 3. Tested in `ChatReplyHeadTest`; the debug fixture's `--es show replies` draws each case (android/evidence/answers-8046).
- **Replying** (slice C2 part 2, kosmos#7083). A long press on one of the agent's own messages (never a question, a permission prompt, another sender's or the person's) offers Reply above Copy text, and TalkBack has it as an action on the message. Reply puts a strip over the box, "Replying to Dana: <first line>" with an x (Stop replying), and the box takes the words next; TalkBack announces the strip as it appears and says it again whenever it reaches the box. The strip is kept across a rotation, and goes when the message is sent or when that message is no longer shown. The message goes with reply_to (the original's time, as the board sends it), and its bubble draws the line the kept row will (left out right under its original). A send that does not go puts the words and the strip back. When the Mac refuses a reply because its original is gone (or the conversation is not kept on that computer), the bubble offers Send as a new message, which sends the same words without reply_to; the Mac's "Press x" is left out of its reason there. Reactions are the next bullet. Tested in `ChatReplyTest`; the debug fixture's `--es show replying` (android/evidence/reply-8046).
- **Reactions** (slice C2 part 3, kosmos#7083). A message's reactions show as pills under it, each with its count past one, the person's own in their bubble colour (with an edge where it can be tapped); on the agent's own messages a tap on a pill takes the person's off or adds theirs, elsewhere they are plain words. The long press menu on the agent's messages starts with the iPhone's seven quick reactions (the person's own marked; a tap toggles it), and TalkBack has "React with" each one not yet theirs and "Remove your" each that is. The Mac's answer repaints that one message at once; a refusal is said above the box, and the next reaction that goes clears it. One toggle of a pill at a time. A message with files (drawn as file cards, slice E1) shows its pills under the cards, and a tap on one toggles it on the agent's own; the quick reactions in a long-press menu wait for the file rows' menu (E1's follow-up, with Reply and Copy text). More (the board's whole list) is under Emoji below. Tested in `ChatReactTest`; the debug fixture's `--es show reactions` (android/evidence/react-8046).
- **Status and the working line** (slice D, items 5 and 6 of the #8046 audit). Under the agent's name the header shows the word the iPhone's DM header shows (`Agents.toneWord`): amber when the agent asks, red when it needs the person (never a red Idle or Working), grey otherwise; once the chat has stopped answering, the plain status word in grey, since it is no longer current. While the agent works, "Dana is working" with the app's dots sits at the foot of the conversation, drawn over room the list always keeps there (as the iPhone's WorkingStrip), so its coming and going moves no message, and the end tests and the follow to the newest message measure above that room. The dots are the app's dots drawn in Compose (`SweepRing`), so a drag that starts on them still scrolls the list under them, and they are sized by the app's text size like the words. The working line is part of the conversation, so it is not drawn over the loading or failure screen before a conversation has been read. An agent gone from the list shows its name only. The header's star and profile are a later slice (Android reads no stars and has no profile page yet). Rules unit-tested in `AgentsLogicTest`; the debug fixture's `--es status working|asked|needs|idle|stopped` and `--ez lost true` draw each case, and `--es show tall` a newest message taller than the screen (android/evidence/header-8046).
- **Emoji** (audit item 8, the iPhone's kosmos#7268 emoji button). A face inside the message box (44 dp; TalkBack: "Add an emoji", double-tap to show emoji in place of the keyboard) opens the board's 80 (PJ_EMOJI, the same list in the same order, checked against web/index.html by `ChatEmojiTest`) in a panel where the keyboard was (216 dp, at most 40% of the screen's height, a bottom navigation bar under it), eight to a row at one size whatever the text size. A pick goes in at the cursor, replacing a selection (kept as the panel opens) and never splitting a surrogate pair (`ChatEmoji.insert` and `pickAt`, the board's pjEmojiInsert); two quick picks are two picks; after a rotation a pick goes at the end. The keyboard symbol in the face's place, or a tap in the box, closes it and brings the keyboard back; Back closes the panel before it closes the chat; it stays open through a rotation and is closed in a new opening of the chat. More, last in the reactions menu's quick row (a face with a plus; TalkBack "More reactions", also an action on the bubble), opens a sheet, "Reactions" and Done over the same 80, the person's own marked ("Remove your"); a pick toggles it and closes the sheet, as the iPhone's. More lowers the keyboard first; an open emoji panel stays open under the sheet, its place in the box kept. android/evidence/emoji-8046 (the panel) and android/evidence/more-8046 (More).
- **One thread.** The poller, `ChatPollers` and `ChatDrafts` are used from the main thread only; their plain maps rely on it.
- **Kept per Mac and agent.** Conversations, phone-sent messages and drafts are kept for the app's process (`ChatPollers`, `ChatDrafts`), so a rotation loses nothing (the earlier pages and the reader's place included, as below). A native sign-in calls both `clear()`s (`BoardApp.onSignedIn`), as a sign-in may be another account.
- **Opened from the list.** A tapped agent row opens the chat over the Agents list (`Agents.rowTapped`), and an open chat comes back after a rotation (`Agents.chatRestored`). The debug-only `ChatFixtureActivity` (`src/debug`) still draws it over fixed rows for screenshots (`android/evidence/chat-8046`).
- **No notification for the chat on screen** (slice F, the iPhone's PushBridge.showsBanner). While a chat shows with the app in front, a native push that is that agent's reply or needs-you, from that Mac, draws nothing (`PushLogic.shows`). "Shows" is coarse, as on the iPhone: the activity started, so with the notification shade or a dialog over the chat its notices are still dropped; a locked screen clears it only through the activity's stop (reasoned, not measured); another agent, the same agent on another Mac, a ready and a room post still show, and so does everything once the chat closes or the app goes to the background. Tested in `PushLogicTest`, `PushNoticesTest` (the service's own path) and `ChatOnScreenTest` (the chat composed under Robolectric). **Never seen against a real push:** no build receives one until the app has its Firebase file (google-services.json).

## Browser warmup

Before Android Browser Helper launches the TWA, `KosmosLauncherActivity` binds to the browser's Custom Tabs service and calls `warmup` (#4109). Browser Helper 2.5.0 binds only as part of its own launch, and on current Chrome it skips `warmup` altogether (`ChromeLegacyUtils.supportsLaunchWithoutWarmup`). The early bind is skipped offline, when no browser supports Custom Tabs, and whenever the activity is recreated: Browser Helper finishes without launching if the browser was already launched, and a recreation before that launches without the early bind. It is unbound in `onDestroy`.

It does not call `mayLaunchUrl`. A speculative load belongs to the Custom Tabs session that asked for it, and Browser Helper launches on its own session, so a preload from this session is not used. The launch session must not preload either: the launch URL carries a fresh handoff nonce in its fragment (#2854), and a page preloaded without it would open without the nonce.

The before and after measurements, and the harness that took them, are in `evidence/cct-warmup-4109/`.

## Build toolchain (already installed on this box)

raiden installed the Android SDK; a fresh shell has these exported (in
`~/.zshrc`):

```
JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home
ANDROID_SDK_ROOT=/opt/homebrew/share/android-commandlinetools
PATH += platform-tools
```

Installed: cmdline-tools, platform-tools 37.0.1 (`adb`), build-tools 35.0.0 and 36.0.0
(AGP 8.13 selects 36.0.0 for compileSdk 36), platforms android-35 and android-36
(compileSdk is 36; android-35 and build-tools 35.0.0 are kept, since whether anything
still needs them is unverified; dropping them is a separate future change, not #5700,
which retained them).
There is **no system Gradle and no Android Studio** by design, which is why this
project ships the Gradle wrapper.

## Build status: verified green (with a JDK 21), and the JDK-26 catch

**This skeleton builds, and the JDK requirement is pinned in the repo so a fresh
clone builds too.** `./gradlew :app:assembleDebug` produces a signed debug APK
(`app/build/outputs/apk/debug/app-debug.apk`, `io.kosmos.app` v0.1.3,
compileSdk 36). No `JAVA_HOME` juggling is needed at the command line.

**Why the pin is necessary.** This box's system-default JDK is OpenJDK 26, and
Gradle cannot build on it: it starts, but its Groovy build-script compiler
cannot read JDK-26 bytecode and dies with `Unsupported class file major version
70` (70 == Java 26). Current Gradle/AGP top out around JDK 21-23. This module has
only a little Java (`KosmosLauncherActivity`, `OpenAddressActivity`, `AddressChoice`,
`HandoffNonce`, compiled for Java 17
by the same daemon JDK), so the JDK that matters is the one **Gradle itself** runs
on.

**How it is pinned.** `gradle/gradle-daemon-jvm.properties` declares
`toolchainVersion=21`, so Gradle runs its daemon on JDK 21 even when launched
from the default JDK 26. `gradle.properties` then registers where this box's
JDK 21 lives (`org.gradle.java.installations.paths`) so the daemon criteria
resolve without a system symlink. Verified: `./gradlew :app:assembleDebug`
launched under the default JDK 26 builds green, because the daemon runs on 21.

**Per-machine note / portability.** The `org.gradle.java.installations.paths`
line in `gradle.properties` is the single machine-specific piece: it points at
this box's keg-only JDK 21 (`brew install openjdk@21`, which does not disturb
the default 26). The `toolchainVersion=21` criteria are machine-independent, but
Gradle 8.13's daemon criteria do **not** auto-download a JDK, so a JDK 21 must be
*present* on whatever machine runs the build:

- **Another dev machine:** repoint or remove the `installations.paths` line and
  let Gradle auto-detect an installed JDK 21, or install one.
- **CI:** a runner without a JDK 21 on that literal path will fail the daemon
  criteria. Provision JDK 21 on the runner (most CI Java actions do this) and,
  if its path differs, set `org.gradle.java.installations.paths` in the runner's
  own `~/.gradle/gradle.properties` or via `-Dorg.gradle.java.installations.paths=`.
  This is why the committed line is a per-box convenience, not a portable pin.

Android CI runs in `.github/workflows/android.yml`: on every push/PR touching
`android/**` it provisions JDK 21 (via `actions/setup-java`, which sets the
`JAVA_HOME` the daemon-JVM criteria auto-detect) and, on every run, builds
`:app:assembleDebug` and an unsigned `:app:assembleRelease`, then runs the JVM unit
tests and fails unless every suite on its must-run list reported with no failure.
A further `:app:assembleRelease` step signs only when the upload-keystore secrets
are present, and stays inert otherwise. CI does not carry the Firebase settings
(Push, below), so a release signed in CI has no native push and says so on the run.

## Release signing (upload keystore)

`app/build.gradle` wires a **release** `signingConfig` to the Play **upload**
keystore. No key material or password lives in git — the build reads them at build
time from environment variables, and the keystore file itself lives under
`~/.config/secrets/` (mode 600), filed via `/add-secret`, never committed (also
covered by `android/.gitignore`'s `*.jks` / `*.keystore` / `*.p12` / `*.pfx` rules).

The build reads four env vars: `KOSMOS_UPLOAD_KEYSTORE` (path to the keystore),
`KOSMOS_UPLOAD_STORE_PASSWORD`, `KOSMOS_UPLOAD_KEY_PASSWORD`, and
`KOSMOS_UPLOAD_KEY_ALIAS` (optional; defaults to `kosmos-upload`). **If
`KOSMOS_UPLOAD_KEYSTORE` is unset the release build
stays unsigned** rather than failing to configure, so a fresh clone or a CI runner
without the keystore still builds; `assembleDebug` is never affected.

**Set the keystore and both passwords together, or not at all.** If
`KOSMOS_UPLOAD_KEYSTORE` is set but a password variable is missing (a partial env
— e.g. you resolved the keystore path but forgot the `eval` of the signing
credential), the release build **stays unsigned and prints a `WARN`** naming the
missing variable, rather than signing with a null password and failing later with
an opaque packaging error. So a release APK that came out unsigned when you meant
to sign it means the env was incomplete — check the warning, resolve the
`kosmos-android-upload-signing` credential, and rebuild.

On this box the material is in the agent secrets map under two targets — resolve
them straight into the environment (values never touch the command line):

```
# keystore path (file-path credential) + store/key passwords + alias (env credential)
export KOSMOS_UPLOAD_KEYSTORE="$(secrets-map.sh path kosmos-android-upload-keystore)"
eval "$(secrets-map.sh env kosmos-android-upload-signing)"
./gradlew :app:assembleRelease          # produces a signed release APK
```

Verify the signature with `apksigner` from build-tools:

```
$ANDROID_SDK_ROOT/build-tools/35.0.0/apksigner verify --print-certs \
  app/build/outputs/apk/release/app-release.apk
```

**Provisioning elsewhere.** The keystore is intentionally not in the repo. On
**another developer machine** provision it out-of-band and set the same four env
vars this section uses (`KOSMOS_UPLOAD_KEYSTORE` as a file path, plus the two
passwords and the alias). In **GitHub Actions CI** the shape differs, because a
secret is text and cannot be a binary file path: `.github/workflows/android.yml`
expects `KOSMOS_UPLOAD_KEYSTORE_BASE64` (the `.jks` base64-encoded),
`KOSMOS_UPLOAD_STORE_PASSWORD`, `KOSMOS_UPLOAD_KEY_PASSWORD`, and
`KOSMOS_UPLOAD_KEY_ALIAS` as repo secrets, and the workflow decodes the blob to a
runner-local file and points `KOSMOS_UPLOAD_KEYSTORE` at it. Provisioning those
secrets is a repo-admin decision and is not yet done. The upload key is `RSA-4096`,
alias `kosmos-upload`, valid to 2054. With **Play App Signing** this upload key is
resettable by Google if ever lost; it is the upload key, not the distributed
app-signing key.

## The origin and Digital Asset Links

The app opens the Kosmos+ coordinator, `https://login.kosmosplus.com/`: the one
fixed front-door origin picked on #2854 (Liu Kang, 2026-09-24). It is the page
every user already signs in on, and it already serves the push vapid key and the
subscribe route. The origin lives in `app/src/main/res/values/strings.xml`
(`launchUrl`, `hostName`, and the `site` inside `assetStatements`) and nowhere
else in this module.

For the app to open that page full-screen (no URL bar), the coordinator must serve
`https://login.kosmosplus.com/.well-known/assetlinks.json`. The exact content is
`tools/assetlinks.template.json`: package `io.kosmos.app` and the SHA-256 of each
certificate that may sign an installed copy (below). Serving rules Chrome enforces: HTTPS
with a valid certificate, a 200 with **no redirect**, `Content-Type:
application/json`, and no auth.

Which fingerprints go in that list:

- **The upload key** (`21:4A:61:...:78:E8`, #3447) is listed for any APK built here with
  `assembleRelease`, for example one sideloaded for testing.
- **The Play app-signing key** (`80:F5:EA:EB:...:68:D8`, #4761). With Play App
  Signing, Play re-signs the app, so a Play install is signed by Google's key, not
  ours; without that fingerprint in the list every Play install shows a URL bar.
  Read it from Play Console, App integrity, App signing key certificate. After each
  Play upload, check it in full against what the login site serves: the separate site
  repo's Android release runbook has a `tools/android-publish.sh --check-signing-key
  <SHA-256>` step for this (the site repo's PR 214, recorded on #4761), and
  `docs/phone-push-go-live.md` "Artifact checks" shows the same file by hand. A mismatch
  means Play rotated the key, the wrong certificate was copied, or the login site serves
  an older list; stop the rollout in every case.
  The same two keys must be on a person's own address too, which their Mac's
  connector serves, so a new key reaches people only with a Mac release.
- Never the debug key in production: it is per-machine and public.

Re-measure a fingerprint rather than copying it:

```
tools/print-signing-fingerprint.sh            # debug key
KEYSTORE_PASS=... tools/print-signing-fingerprint.sh <release.keystore> <alias>
$ANDROID_SDK_ROOT/build-tools/35.0.0/apksigner verify --print-certs <apk>
```

**Confirm `applicationId` before the first Play upload.** `io.kosmos.app` in
`app/build.gradle` was chosen to mirror the old placeholder origin. It becomes the
permanent Play identity at the first upload and cannot change afterwards.

## Opening your own Kosmos (#2854)

The app starts at the front door, `login.kosmosplus.com`, and nothing per-user is
built into it. But each person's board lives on their own address,
`<name>.kosmosplus.com`, and a TWA trusts only the origin it was launched with, so
following a link there from the sign-in page would show Chrome's URL bar.

So the sign-in page hands the address to the app instead. When it runs inside this
app and the person taps "Open my Kosmos", it gets its usual short-lived handoff token
and navigates to an `intent://` link for this package (scheme `kosmos-open`, extras
`address`, `addresses`, `kst`, `nonce`, and `agent` after a notification tap).
`OpenAddressActivity` receives it and launches a new
TWA at `https://<name>.kosmosplus.com/#kst=<token>` with
`setAdditionalTrustedOrigins` listing that address (and the account's other valid
addresses). Chrome then verifies each one against its own
`/.well-known/assetlinks.json`, which every Mac serves since kosmos-relay #161.

After a notification tap (#4171) the page also passes `agent`, the session id of the agent the
notification was about, and the app opens the board's agent deep link instead,
`https://<name>.kosmosplus.com/?tab=detail&agent=<session>#kst=<token>`, the same link web push and
the iOS app open. The app checks the session against the same rule as `web/sw.js` `TAP_SESSION`
(`^[a-z0-9][a-z0-9_-]{0,63}$`). One that fails is dropped and the board home opens: a bad agent
never refuses the address. To try it by hand, add `--es agent <session>` to the `am start` below.

Any web page or app can fire that intent, so the app binds it to its own launch:
`KosmosLauncherActivity` puts a fresh per-launch nonce in the sign-in page's launch
URL (`#kosmos-app=<hex>`), the page sends it back, and only a matching nonce opens the
address as a TWA; any other choice opens in a plain Custom Tab. Adding the address as a
trusted origin would not be enough: Chrome verifies a TWA's launch address against its
own `assetlinks.json`, and every Mac's vouches for this app. The page hands off only
when it holds a nonce, so an older app keeps the web behaviour.
`AddressChoice` also checks every host with the same
one-label rule as the iOS app and the board's `sw.js`: exactly one RFC 1123 label
directly under the coordinator's domain, ASCII only, no punycode, never the
coordinator itself. A chosen address that fails, or is not among the account's
addresses, or comes with a malformed token, is ignored and the sign-in page stays as it was. The rule
is plain Java with JVM tests: `./gradlew :app:testDebugUnitTest`.

The nonce is replaced whenever the launcher starts the sign-in page again (a relaunch,
or a link to the sign-in page opened while the app is running). A sign-in page that was
already open then holds the old one, and its next open is a Custom Tab. That fails
safe, but nothing says so on screen.

If Chrome refuses to follow the `intent://` link, the page notices it is still on
screen after a moment, says so, and the next tap opens the address in the browser view
with the URL bar.

**Reported from a device on 2026-10-13** (a Play-installed copy, relayed on #4761):
"Open my Kosmos" opened the board full screen with no URL bar. Not separately measured:
`statements:list` for the phone owner's own address, and which release their Mac ran (not
recorded). A stand-in, not the phone owner's address: Google's `statements:list` for the
review account's address used on #2854 lists both keys (read 2026-12-05 UTC). An
upload-key-signed copy showed the URL bar on an emulator on 2026-10-10 (#2854), although
that address served both keys and Google reported it linked; the cause was not isolated,
so a full-screen open is shown for a Play install only.

**Not yet seen on a device:**
- What Back does from the board, and whether repeated opens stack boards in the task.
- Turning the phone while the board is opening opens it once, not twice.
- An open without this app's nonce (for example `adb shell am start -a
  android.intent.action.VIEW -d 'kosmos-open://open' --es address <name>.kosmosplus.com
  --es addresses <name>.kosmosplus.com --es kst x`) shows a Custom Tab with the URL bar.
- Launching the app at another host (`adb shell am start -n io.kosmos.app/.KosmosLauncherActivity
  -a android.intent.action.VIEW -d https://<name>.kosmosplus.com/`) opens the sign-in page, not
  that address; so does `-d http://login.kosmosplus.com/`.
- A refused open (the `kosmos-open` command above with `--es address evil.example.com`) does
  nothing, and the sign-in page's next "Open my Kosmos" still goes full screen.

## Performance measurements

Before emulator or physical-phone timing runs, require a quiet machine with `bash
tools/heavy-gate.sh --twice --quiet-box --except-cwd <measurement-worktree>`. The
opt-in `--quiet-box` check includes full validation suites, which ordinary heavy-gate
mode intentionally allows to overlap. Without it, another suite can consume the host
CPU and spoil browser-startup, paint, and jank measurements without making the gate
read busy.

## Push

### Native push (#8046)

The native app registers this phone with Firebase Cloud Messaging and gives the
token to the coordinator (`push/FirebasePush.kt`); `push/KosmosMessagingService.kt`
shows what arrives, and a tap opens the app itself. The Firebase app's settings are
read at build time from the `google-services.json` named by the environment variable
`KOSMOS_FIREBASE_CONFIG` (filed as a secret, never committed; `app/build.gradle`).
With the variable unset a debug build still succeeds and has no native push; a
release build fails instead, unless `-PkosmosNoPush` says that is meant. CI does not
set the variable, so its release builds pass that flag.

### Web push (notification delegation, the earlier app)

The rest of this section describes the web push the browser-based app used, kept
for the delegation that is still declared. The sign-in page's https link filter
(`autoVerify`) is gone from the manifest, so a web-push tap on the sign-in address
now opens in Chrome, not in this app; what follows about #174 is history.

Web push itself is the coordinator's, not anything in this module: the
coordinator's service worker (`/sw.js`) receives it and shows the notification.
What this module adds is **notification delegation**: `AndroidManifest.xml`
declares androidbrowserhelper's `DelegationService` and
`NotificationPermissionRequestActivity`. With them, Chrome hands web notifications
from the verified origin to this app, so they appear under **Kosmos's** name and
status-bar icon (`res/drawable-<density>/ic_notification.png`) and use the app's own
notification permission on Android 13+. Without them they would show as Chrome
notifications. Delegation itself needs no app code.

The icon must stay a bitmap, one PNG per density: androidx.browser hands it to the
browser through `BitmapFactory.decodeResource`, which returns null for a vector, and
Chrome then shows its own icon (#4151). `IconResourceTest` fails on a vector, and
`evidence/notif-icon-4151/make-icons.py` regenerates the PNGs.

**Seen on the emulator, not yet on a phone.** On the API 35 Moto AVD a real web
push through a local coordinator was posted by `io.kosmos.app` with the Kosmos icon
(#4151; `evidence/notif-icon-4151/`). No push has been shown on a physical phone yet,
and delegation needs the coordinator to serve `assetlinks.json` (above).

**Where a tap goes.** Today the coordinator's `sw.js` opens the person's own Mac,
`https://<mac-name>.kosmosplus.com/?tab=detail&agent=<session>`, in a browser window with a URL
bar, because Chrome owns the tap: `notificationclick` runs in Chrome and calls
`clients.openWindow`, which carries none of this app's nonce, so the address opens in plain Chrome
(#4140). Measured on the API 35 Moto emulator on 2026-09-27. kosmos-relay #174 (merged, live with
the next coordinator deploy and, for its Mac half, the next Mac release) sends the tap through this
app instead: the sign-in page opens in the app, and "Open my Kosmos" hands the address and agent to
`OpenAddressActivity`, which should open it full screen. The URL it opens is measured (#4171;
`evidence/tap-agent-4171/`); a plain "Open my Kosmos" (no notification tap) was reported full screen
from a Play-installed copy on 2026-10-13 (#4761).
