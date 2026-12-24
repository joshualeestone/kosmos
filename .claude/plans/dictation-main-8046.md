# kosmos#8046 audit item 8, dictation half: speak a message into the Android chat's box

Addresses #8046. Now on main (rebuilt after Talk mode, see the takeover section); first written into `android-shell-8046`, branched off 4bc705b232. Assigned by Liu Kang (m8877, 2026-12-07): plan
first; code and the review loop locally while the 0.8.52 cut runs; Gradle and any emulator after it. The emoji half of
item 8 is Sub-Zero's (emoji-8046); both live in the composer, so the functions each of us touches are named below.

## Rebuilt on main (2026-12-15; Liu Kang m10071)

The Android shell reached main as one squashed commit (#11101), so #10460, which points at `android-shell-8046`, conflicts.
This branch is #10460's own diff (669d401b90..8d6761362e) put on main at 17632db712, nothing else. Conflicts were in
`ChatScreen.kt` only, where main had gained replies, the emoji panel and the box's cursor; both sides are kept.

Changed from #10460:
1. The open finding of the 12-10 blind read: while the search's "sent while searching" line was up, a microphone refusal was
   spoken but not drawn, so a tap seemed to do nothing. `ChatDictation.boxLine` now picks the line: a note, a press line,
   then whichever of the search's line and the microphone's is newer (`Dictation.refusedSinceSend`, cleared when a send
   starts). The old rule (the search's line first, review 9) stands for a refusal from before the send.
2. Two nits in the gap test: the exact calls, and a clock that moves so `endedAt` says when.

Then one blind read of the rebuilt commit 4be49f5f25 (Opus; no BLOCKER, 2 WARNINGs, 2 NITs):
3. WARNING, fixed: the second tap of a double tap on Send landed on the microphone that had just taken the arrow's place.
   A tap within 0.4 s of a send is ignored (`Dictation.takesTap`), as Send already does after Stop. The iPhone has the gap.
4. WARNING, fixed: the wiring in ChatScreen had no test. `ChatDictationScreenTest` draws the real screen: the line order
   through two sends, the double tap, the box changed under dictation, and Send's 0.4 s.
5. NIT, fixed: two quick taps before the first permission dialog asked twice, and the second answer read as refused for good.
6. NIT, accepted: with TalkBack on, choosing Reply while listening announces "Replying to ...", which the open
   microphone can hear. The iPhone does the same, and TalkBack is already reading the menu aloud by then.

Then one blind read of that fix commit 2ae3b9557e alone (Sonnet; no BLOCKER, 2 WARNINGs, 3 NITs):
7. WARNING, fixed: an answer to the permission dialog that came after the chat changed started or refused dictation in the
   new chat. The request now remembers who asked (`askedBy`, which also replaces the flag of 5).
8. WARNING, declined: a request that throws would leave that flag set. Nothing catches the throw, so the app ends there.
9. NITs: the double ask is now tested, and the double-tap test checks that the clock stood still; a tap ignored within
   0.4 s of a send stays silent.

Then Scorpion's outside read of 166320922a (no BLOCKER, 3 WARNINGs, 2 NITs), all fixed:
10. WARNING: nothing on screen said that the default speech service may send the words to its maker. A line of its own now
    does, for as long as that service has the microphone; it is drawn, never announced. `docs/play-listing.md` updated.
11. WARNING: a tap meant as Stop, just after listening ended by itself, started it again. `takesTap` waits 0.4 s there too.
12. WARNING: the background, leaving, another chat and a granted permission were untested on the screen. Four tests added.
13. NITs: a phone with only an on-device recognizer was told it has none; a comment named a label that does not change.

Scorpion's read of that fix (no BLOCKER, no WARNING, 1 NIT, fixed):
14. NIT: on a phone with only an on-device recognizer, its language error ended as "no speech recognition" when the
    fallback found no default service. It now says the first failure.

## The one-time question (Liu Kang m10128)

No sound goes to the phone's default speech service until the person has said yes once on this phone, since the line of
item 10 can only be read once listening has begun. `Dictation.begin` checks the stored yes at every start, the switch
from the on-device recognizer included: without it, listening stops, the words in the box stay, and the dialog asks.
"Use it" is stored (`DefaultServiceYes`) and opens no microphone, the next tap does; "Not now" stores nothing, so the
next tap asks again. The line stays, each time.
A phone is not asked while its on-device recognizer works. A passing failure of it before a word is heard (busy, or a
server error) brings the question too; after a yes, the same failure switches to the default service, with the line.
Accepted when this was written: turning the phone closed the question unanswered. Since kosmos#11678 a rotation no
longer recreates the screen (see Accepted costs). The yes is the phone's, not the
account's: after a sign-out, another person signing in on this phone is not asked, but sees the line.
Scorpion read 166320922a..f579827144 (no BLOCKER, no WARNING); the two notes above are from that read.

Android suite on the rebuild, two runs after the question was added:
- d2f9562853: red, 7 of 1112, all in ChatDictationScreenTest. Robolectric's phone has an on-device recognizer by default,
  so those tests took that path and looked for the question and the line, which rightly were not there. Tests only.
- d8a127f2db: green, 1113 tests, 0 failures, 0 errors, 0 skipped. Those tests now say the phone has none, and a new one
  covers a phone that has one. All 17 red controls (each wiring taken out in turn) went red in that run.

The caret cost below is closed: main's box puts the cursor at the end on any change from outside.

Finished for this branch: the diff against main is dictation's own lines; the whole Android suite is green, and the new test goes red
with the fix taken out; one blind read of the rebuilt diff; a PR against main, its head sent to Liu Kang. It is not
handed on for merge: no Play release carries RECORD_AUDIO before Josh says yes.

## What finished looks like

1. In a chat, the box has a microphone at its trailing end while there is nothing to send. A tap asks for the
   microphone the first time, then types what the person says into the box live, after whatever was already there
   (one space between). The button is a red stop while listening; a tap stops, and the last words still land.
2. Every way it cannot listen says why under the box, in the person's words, and TalkBack hears the same line: the
   microphone refused (once, or for good), no speech service on the phone, the language not supported, the service
   busy or unreachable. Saying nothing is not a refusal.
3. Typing, an emoji, leaving the chat, another account or the app going to the background stops dictation at once,
   and no late result ever writes over what the person typed. Send is not offered while dictating, and is refused
   ("Stop dictating first.") while the last words land; a tap within 0.4 s after does nothing, silently, as the iPhone.

## What the iPhone does (ios/Kosmos on origin/main), per piece

| iPhone | What it decides | Android (new) |
|---|---|---|
| `ComposerExtras.dictated(base:heard:)` (ComposerLogic.swift) | heard words go after the box's text at the press, one space between unless it ends in white space; nothing heard leaves it | `ChatDictation.dictated` |
| `ComposerExtras.Mic` + `micLine` | ready, listening, denied, restricted, unavailable, unsupported, and the line for each | `ChatDictation.Mic` + `micLine` (Android words: "this phone", "Settings, Apps, Kosmos") |
| `micLabel(listening:)`, `micHint` | "Dictate a message" / "Stop dictating"; "Types what you say into the box" | same words, as the button's `contentDescription` and `onClickLabel` |
| `showsSend(text:files:dictating:)` | the send arrow takes the microphone's place once there is something to send, never while dictating | `ChatDictation.showsSend` |
| `sendSettle` + `sendTakes` | a tap on Send within 0.4 s of dictation ending is refused (it appears where Stop was) | `ChatDictation.sendTakes` |
| `dictationOverridden(current:lastWritten:)` | anyone else changing the box stops dictation | `ChatDictation.overridden` |
| `Board.sendStopDictating`, `dmSendBlocked(... dictating, finishing)` | "Stop dictating first." while busy | `Chat` send refusal gains the same line |
| `Dictation` class (ComposerExtras.swift) | permission, start, partial results, stop vs finish (last words up to 2 s), generation guard, interruptions, reset on leave | `chat/Dictation.kt` class `Dictation` over `android.speech.SpeechRecognizer` |
| `ComposerMicButton` | grey mic / red stop / dots while finishing (not pressable) | in `Composer` |

## The Android equivalent

- **Recognizer.** `SpeechRecognizer` (main thread only), with `EXTRA_PARTIAL_RESULTS`. On Android 12 and later,
  `createOnDeviceSpeechRecognizer` when `isOnDeviceRecognitionAvailable` (the iPhone's `requiresOnDeviceRecognition`:
  what is said stays on the phone where it can); if it fails before a word with a language, server or client error,
  the default service once (ChatDictation.triesDefaultService), since Android cannot say before listening whether
  this language's model is on the phone. No `EXTRA_PREFER_OFFLINE` (it fails rather than going online; review 1).
  `isRecognitionAvailable` false: checked before the permission is asked, its own lasting line (NO_SERVICE; review 5). Each partial result rewrites the box as `dictated(base, heard)`,
  but first checks the box still holds what dictation last wrote (`overridden`), and stops instead of writing if not.
- **Stop vs finish.** A tap while listening calls `stopListening()` (the last words still arrive in `onResults`);
  the button shows the finishing dots, not pressable, for at most 2 s, then `destroy()`. Send, leaving, another
  account, the box changed, the background: `cancel()` + `destroy()` at once (what was heard stays in the box).
- **Generation.** Every start takes a number; a callback from an older recognizer, or one arriving after a stop,
  writes nothing (the iPhone's review 1).
- **Errors** (the RecognitionListener `onError` codes):
  - `ERROR_NO_MATCH`, `ERROR_SPEECH_TIMEOUT`: nothing was said; ends quietly (the iPhone's 1110 and 203).
  - `ERROR_INSUFFICIENT_PERMISSIONS`: denied.
  - `ERROR_LANGUAGE_NOT_SUPPORTED`, `ERROR_LANGUAGE_UNAVAILABLE` (Android 12+): unsupported.
  - `ERROR_NETWORK`, `ERROR_NETWORK_TIMEOUT`, `ERROR_SERVER`, `ERROR_SERVER_DISCONNECTED`, `ERROR_RECOGNIZER_BUSY`,
    `ERROR_TOO_MANY_REQUESTS`, `ERROR_CLIENT`, `ERROR_AUDIO`: unavailable, said, only when nothing was heard while
    listening (the iPhone's review 3 and 4); after words were heard, or after a stop by hand, it just ends.
- **Interruptions.** The app leaving the screen (ON_STOP, the lifecycle ChatHost already watches) stops dictation
  and says so. A phone call or another app taking the microphone reaches the recognizer as `ERROR_AUDIO` or
  `ERROR_RECOGNIZER_BUSY`, which end it with the unavailable line. Android has no audio session to save and put back,
  so the iPhone's `savedSession` has no counterpart.
- **Package visibility.** On Android 11 and later `isRecognitionAvailable` sees no service unless the manifest
  declares `<queries><intent><action android:name="android.speech.RecognitionService"/></intent></queries>`.

## The microphone permission and its refusal paths

`RECORD_AUDIO` is a runtime permission. The first tap asks, through `rememberLauncherForActivityResult(RequestPermission)`:

1. **Granted:** dictation starts at once from the same tap (no second tap), unless TalkBack is on: it reads the
   button again as the dialog closes, which the open microphone would type, so the next tap starts (review 4).
2. **Refused once:** the line "Kosmos is not allowed to use the microphone. Tap the microphone to be asked again."
   The next tap asks again.
3. **Refused for good** (the system no longer shows the dialog: refused twice, or "Don't allow" on Android 11 and
   later): the request returns false with `shouldShowRequestPermissionRationale` false. The line then says "Kosmos is
   not allowed to use the microphone. You can allow it in Settings, Apps, Kosmos, Permissions." A dialog closed without
   an answer reads the same, so the next tap asks again; only when that ask also comes back refused with no dialog
   does the tap open the app's settings page (`ACTION_APPLICATION_DETAILS_SETTINGS`; review 1). The rationale is read only after a request
   has answered (ChatDictation.afterAsking), so no saved "asked before" flag is needed.
4. **Back from Settings with it allowed:** the refusal line goes on ON_START when the permission now reads granted
   (the iPhone's `.active` case); never otherwise, so the refusal just given is not wiped.
5. **"Only this time"** (Android 11+): granted for this visit; the next visit asks again, handled as case 1 or 2.
6. **Restricted** (a work profile or a device policy that blocks the microphone): the recognizer reports
   `ERROR_INSUFFICIENT_PERMISSIONS` with the permission granted; the line is the restricted one, "This phone does not
   allow dictation here." A call holding the microphone arrives as `ERROR_AUDIO` ("not available right now"). The
   microphone switch off (Android 12+) is NOT measured: it may instead give silent audio and the system's own
   "Unblock microphone?" sheet, ending as no match, which says only "Stopped dictating" (review 7). Device check;
   if so, a follow-up reads the switch where the platform allows.

## What TalkBack hears

- The button: "Dictate a message", double tap to "type what you say into the box"; while listening the label stays
  and the action becomes "stop dictating" (a changed label on the focused button would be spoken into the open
  microphone; review 3); while the last words land it is disabled with the same label (review 5).
- No spoken "Listening": TalkBack through the speaker would be heard by the open microphone and typed into the box
  (the iPhone's review 2).
- "Stopped dictating" is said when it ends by itself, when the box changed under it, and after a stop by hand once the
  microphone is let go (never while it still drains; review 4); not on leaving, which says its own things.
- A TalkBack user gets no spoken confirmation that it is listening: anything said then would be typed. The PR says so.
- Every refusal line is drawn under the box and announced once each time it is given (the iPhone says a refusal every
  time, not only when the state changes); not also a live region, so it is not read twice.
- The words typed into the box are not announced as they arrive (TalkBack reads the box when the person moves to it).

## Functions I touch (told to Sub-Zero and Kano)

- NEW `board/ChatDictation.kt`, object `ChatDictation`: the pure decisions above (JVM-tested, as LogicTests/composer).
- NEW `chat/Dictation.kt`, class `Dictation`: the recognizer, the permission request, the lifecycle.
- `ChatScreen.kt`, **`Composer` only**: its trailing slot (the microphone when `showsSend` is false, the arrow when
  true; the arrow already sits there today), its note line also showing `micLine`, and two new parameters
  (built as one, `mic: DictationTap`; the box-changed hook is a `LaunchedEffect(draft)` in ChatScreen's body, not a
  Composer parameter). I do not touch Composer's text field itself, where Sub-Zero's cursor work
  is, nor the inside of the box where his emoji button goes.
- `ChatScreen.kt`, **`ChatScreen`'s body**: one `remember { Dictation(...) }`, its stop on send and its reset on
  leave, passed to Composer. Kano's search state lives in the same body; mine is separate lines.
- `ChatHost.kt`: one argument, `chatKey = poller`, so dictation is one per Mac and session (review 3).
- `AndroidManifest.xml`: `RECORD_AUDIO`, the microphone marked not required (`uses-feature ... required="false"`, so
  Play does not hide the app from devices with none), and the `<queries>` block.
- Not touched: TopBar, Conversation, MessageRow, ChatPoller.

## Decision needed (raised with Liu Kang, not blocking the code)

Adding `RECORD_AUDIO` is the app's first microphone permission. It shows in the Play listing's permissions and needs
the Play Console's data-safety answers updated before the release that carries it (audio is processed on the device or
by the phone's own speech service; Kosmos never stores or sends it). The alternative with no permission, handing off
to the system's `RecognizerIntent.ACTION_RECOGNIZE_SPEECH` screen, puts a separate full-screen dialog over the chat and
gives no live words in the box, which is not the iPhone's behaviour. **I plan the in-box recognizer with the
permission** and would change my mind if the person prefers no new permission over parity.

## Accepted costs

- Where the audio goes (review 6): the phone's own recognizer first; when it fails before a word, the default
  service, which may use the phone maker's servers, now said on screen while it listens (item 10; the iPhone also reaches Apple's
  servers where on-device is unsupported). Rejected: offline only, which made dictation fail outright on phones
  without the language pack (review 1). The PR body says so, for the Play data-safety answers (Josh's call).
- A change that recreates the screen stops dictation and says so; the words heard stay in the box. Since kosmos#11678
  the activity handles a rotation, a resize, a fold and a light/dark switch in place (`configChanges` in the
  manifest), so those no longer recreate it and dictation is expected to carry on through them, as on the iPhone; that
  is reasoned from the manifest, not measured (takeover review 3). A language change still recreates the screen.
- A refusal given while another line is under the box (a press line, a note) is announced but not drawn, since the
  press line outranks it (review 3).
- The microphone is offered only while the box is empty, as the iPhone: no dictating to add after typed words.

- The caret after dictated words (review 3) is closed, as said above: main's box puts the cursor at the end on any
  change from outside. No caret test on a dictation write was added.

- Android's speech service ends a session on a pause in speech (the iPhone keeps listening until stopped). The words
  stay in the box and "Stopped dictating" is said. The microphone does not come back then: with words in the box
  the Send arrow takes its place (the line above), so a second breath means sending first or clearing the box.
  Keeping the microphone beside Send on Android would break iPhone parity; not decided here (takeover review 1).
- "Use it" on the question opens no microphone; the next tap does. Nothing on screen says so (takeover review 1).
  It is on the device-check list below.
- Back from the background, dictation does not start again by itself (as the iPhone).
- On a phone whose own recognizer lacks the language, every tap tries it first and then switches to the default
  service (after the yes): the failure comes back at once, so it costs a moment, not a wrong result. Not remembered
  between taps (takeover review 5).

## Device-check list

- A plain run: tap the microphone, allow, speak, stop; the words land; Send sends them.
- After "Use it" on the question: whether the person knows to tap again (nothing says so), and the dialog's bars
  in light and dark (it is now a BasicAlertDialog, for kosmos#11678's SheetBarsFollowTheMode).
- Refuse once, then refuse for good; close the dialog without answering once; back from Settings with it allowed.
- With TalkBack on: whether the button's change to "Stop dictating" is spoken through the speaker as the microphone
  opens and typed into the box (review 1). If it is, hold the recognizer's start until TalkBack has finished.
- A phone with no on-device recognizer, and one whose language model is missing (the fallback to the default service).
- The permission launcher: granted starts from the same tap; refused once; refused for good then Settings.
- To the background while listening and while finishing; back with the permission now granted.
- Send while finishing ("Stop dictating first.") and a quick tap right after the arrow appears (refused).
- Typing straight after dictating: the caret is at the end.
- With TalkBack: the button keeps "Dictate a message" through listening and finishing (only the click label changes);
  a grant from the dialog clears a refusal line and waits for the next tap.
- A phone with no speech service: the line says so before any permission is asked.
- The fallback to the default service after the phone's own recognizer fails: that it does not come back busy.
- The microphone switch off (Android 12+): what the person sees and hears.
- Locking the screen, and going to the background, with the microphone open: Android's microphone dot goes out at once.
- Turning Talk on while dictating: dictation stops, the words stay, the microphone button goes until Talk is off.
- Turning the phone while dictating: expected to keep listening, with the question still open if it was (not yet seen).
- Refused for good, leave and come back: the first tap asks (Android answers at once), the next opens Settings.

## Weakest part

Speech services differ by phone: some have no on-device recognizer, some (without Google's app) no service at all,
and error codes vary between services. The error mapping is reasoned from the platform's documentation until an
emulator with a speech service has been tried; a Play image has one, and it can be run only after the cut.

## Validation

JVM tests for every `ChatDictation` decision (each broken once on purpose); the `Dictation` class behind an injected
recognizer factory so its generation, override, finish and refusal paths run as JVM tests too; Gradle through
`tools/queued-heavy.sh` after the cut; a device check on an emulator with a speech service (Raiden's or Sub-Zero's),
test account only. The review loop stops at 8 rounds unless a BLOCKER is still open (Splinter's rule).

## Takeover by Sub-Zero, 2026-12-24 (Liu Kang m11458)

Johnny is held behind a permission prompt only Josh can answer, so Sub-Zero carries the branch to the merge pool.

- Josh said yes to the microphone on 2026-12-23 16:34 (#8046, comment 8011478641). versionCode 7 went to Play internal
  testing without RECORD_AUDIO, so the microphone goes in the next build. The "not handed on for merge" line above is
  out of date from here on.
- Rebased onto main (2934 commits). Only `docs/play-listing.md` conflicted: main had rewritten the same lines. Main's
  text was kept at each step and the dictation lines written again on top in one commit, so the earlier commits of
  this branch no longer carry their play-listing part.
- Data safety now answers Voice or sound recordings as **shared** (and the top-level sharing question names Android
  dictation), matching Pete's Play answers packet (#8046, comment 8030481671). The earlier text left it for the owner.
- Order: April's #11696 (Talk mode) merges first; both add RECORD_AUDIO to the manifest. After it lands this branch is
  rebased again so the manifest has one RECORD_AUDIO line, not two.
- #11696 merged at 05:18 CST on 12-24 (11:18Z). This branch was then rebuilt on main as one commit (the branch before it is
  kept as dictation-main-8046-pre-talk-backup at fe8f901bb3), because both rewrote Send in ChatScreen. What it
  reconciles (takeover review 3):
  - One RECORD_AUDIO line, one `<queries>` (Talk's, which also names the voice Talk reads with), the
    microphone-not-required feature kept, and one manifest comment naming both uses: Talk listens on-device only,
    dictation may fall back to the phone's default service.
  - docs/play-listing.md names Talk mode beside dictation; its audio stays on the phone, so the shared answer is
    still for dictation alone.
  - Send: the Composer's tap keeps dictation's two gates and then calls Talk's `sendTyped`, the one send path;
    `mic.dictation.sending()` moved into `sendTyped`, so a message Talk sends also counts as a send.
  - One listener at a time: the dictation microphone is not offered while Talk is on, and turning Talk on first
    resets dictation (stop, no open question, no refusal line), in the Talk button's own tap before Talk opens its recognizer (the fresh reader after the cap: an effect alone runs a frame late), with an effect on Talk's on state as a backstop for any other way Talk starts (takeover review 8). Not covered by a screen test: an open warning, on the device-check list. Talk writing into the box would stop dictation
    anyway (the box changed). Not covered by a test yet; on the device-check list.
  - Error 8 (busy) from the phone's own recognizer still switches to the default service after a yes. With Talk
    and dictation never listening together, Talk is not a cause of it (takeover review 7).

Finished for the takeover: rebased onto main after #11696 with one RECORD_AUDIO line; the doc says shared; the PR body
cites Josh's yes with no needs-decision label; review loop within 8 rounds plus one fresh reader; a fresh CI against
current main green, Android unit tests included; the head posted for Baron and sent to Liu Kang. No upload, no AAB.

Weakest part of the takeover: I did not write this code. The review loop and the green suite are the evidence I have
for it; the device behaviour of a real speech service is still unseen, as the section above says.
