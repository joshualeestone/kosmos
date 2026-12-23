# App Privacy ("nutrition label") answers (#718)

Published by Josh in App Store Connect on 2026-11-24, by hand (Apple takes these only on its website, so they cannot be read
back here). What else has been entered is in `README.md`.

**Not yet published (decided by Josh 12-23 10:13, kosmos#11677):** the Search History row (not linked) and the four rows
and one widened row for Kosmos Cloud people below. App Store Connect must be updated to match before the 1.1 build carrying
them is submitted: the exact answers are in "Entering the 1.1 changes in App Store Connect" at the end.

**Re-checked 2026-10-15 for #6262** (Mona Lisa), at origin/main 24e44896eb. The app's Swift sources still import
Apple frameworks only (Foundation, LocalAuthentication, Network, Security, SwiftUI, UIKit, UserNotifications,
WebKit; LocalAuthentication is for a Face ID lock that is built but switched off). There is no package manager, no third-party SDK and no analytics, so the table below stands. What changed
is in "Account deletion" (it now exists) and in the new section "What is not on this label".

**What this is based on.** These answers come from reading the code, not from
the policy page. The sources were `ios/Kosmos/*.swift` in this repo at `9dec76140`,
the board's `web/index.html`, and kosmos-relay `origin/main` at `1ff95bde6`
(the coordinator, sign-in page, relay and deploy files). All were read on
2026-09-25. Every "yes" below cites where the data is stored. Items marked
**UNSURE** need Josh's ruling, or a check that the code alone cannot give.

**Apple's test.** Data is "collected" when it leaves the phone in a way that
lets us or a partner get at it for longer than it takes to answer the request.
Data sent to the person's own Mac over the end-to-end encrypted relay is **not**
collected. The relay passes the encrypted bytes through and holds no
certificate for any customer's name (kosmos-relay
`crates/relay/src/serve.rs:1-13`). This includes messages, files, photos and
agent conversations.

## The short answer

| Question in App Store Connect | Answer |
|---|---|
| Do you or your partners collect data from this app? | **Yes** |
| Is any of it used to track people (across other companies' apps or sites)? | **No** |
| Third-party SDKs in the app | **None** (the app imports only Apple frameworks) |
| Advertising identifier (IDFA), App Tracking Transparency | **Not used** |

## Data types to declare

For every row: **used for tracking: no**. Whether a row is **linked to the person's identity** is its own column: every
row is linked except Search History (Josh, 12-23).

Rows marked **Kosmos Cloud** are collected only for a person whose Kosmos computer is the Kosmos Cloud computer we host:
there the conversations, pictures, recordings and files are kept on that computer, for as long as the conversation
exists (until the person deletes it or the account, which ends the computer at once). For a person on their own Mac
they stay on that Mac, end to end encrypted, and are not collected. The Google Play packet declares the same rows
(`docs/play-listing.md`, the NEW rows).

| Apple data type | Linked to the person | What it is here | Purpose to tick | Where it is kept |
|---|---|---|---|---|
| Contact Info > **Email Address** | Yes | The Kosmos+ sign-in identity; sign-in codes are emailed to it through Resend | App Functionality | `accounts.email` (kosmos-relay `coordinator/src/db.rs:179`); Resend receives it (`delivery.rs:381-436`) |
| Contact Info > **Phone Number** | Yes | Only if the person picks text-message two-factor sign-in (an authenticator app is the alternative); sent to Twilio Verify | App Functionality | `accounts.phone` (`db.rs:78,184`); Twilio (`second.rs:171-200`) |
| Identifiers > **User ID** | Yes | The account id, and the name in the person's `<name>.kosmosplus.com` address | App Functionality | `accounts` (`db.rs:98`) |
| Identifiers > **Device ID** | Yes | A random id the sign-in page makes for each phone or browser, used to approve devices. The APNs push token and bundle id are stored with it | App Functionality | `devices` (`db.rs:213-221`), `apns_tokens` (`db.rs:307-314`) |
| Purchases > **Purchase History** | Yes | The account's Stripe customer id and billing standing, from the Kosmos+ subscription bought on the website. Nothing is bought in the app. Declared to match the canonical Google Play packet (`docs/play-listing.md`), which declares it too (Liu Kang, #3984) | App Functionality | `accounts` (`db.rs:108,187`) |
| User Content > **Other User Content** | Yes | The names of agents and projects, carried in notification events and push text (e.g. "Leo needs you on Spring catalogue"). No message text is included. Kosmos Cloud: also the files a person attaches, their tasks, project notes and agent instructions, what they tell their agents about themselves (what they do, a note for their agents), and calendar entries an agent fetches through a plugin or connector the person added. The industry a person picks is kept by the Kosmos+ community service whatever their computer | App Functionality | `notifications` (`db.rs:270-283`); payload shape `apns.rs:228-250`. Kosmos Cloud: the computer we host; ends with the account |
| Contact Info > **Name** | Yes | Kosmos Cloud: what the person's agents call them, asked once during setup and changeable in Settings, Your Profile | App Functionality | The Kosmos Cloud computer we host (the board's profile); ends with the account |
| User Content > **Emails or Text Messages** | Yes | Kosmos Cloud: the person's conversations with their agents and their project rooms, and mail an agent fetches through a plugin or connector the person added. Also, on any computer, what the person types to the setup assistant on the board page this app shows, before they connect a model of their own: it goes through our coordinator to a model provider on Kosmos's account (UNSURE 9) | App Functionality | The Kosmos Cloud computer we host (the board's conversations); ends with the account |
| User Content > **Photos or Videos** | Yes | Kosmos Cloud: a picture or video the person attaches or uses as a picture | App Functionality | The Kosmos Cloud computer we host; ends with the account |
| User Content > **Audio Data** | Yes | Kosmos Cloud: a recording the person attaches | App Functionality | The Kosmos Cloud computer we host; ends with the account |
| Search History > **Search History** | No | The words typed after /giphy (up to 50 characters). Our coordinator passes them to GIPHY with our key and keeps none of them; GIPHY receives them. A GIF that is sent carries its words in the message, like any typed text. Declared to match the Google Play packet's In-app search history (`docs/play-listing.md`) | App Functionality | Not kept by our coordinator (kosmos-relay `coordinator/src/gifs.rs`); a sent GIF's words stay in the message |

How the Search History words travel (`/giphy`, 1.1, kosmos#10648, #11478). The phone sends the words to the
person's computer (their own Mac, or the Kosmos Cloud computer we host for them), which sends them on to our
coordinator, which adds our GIPHY key and asks GIPHY for one result at rating G (kosmos-relay
`coordinator/src/gifs.rs`, read at 02068bb34c). The coordinator logs and stores no search words (its header says so; the words travel in the request body, which
nothing logs, and its access log never records the query string or the body, `access_log.rs`). A GIF that is sent puts its words in the
message text (`engine/gifs.js` `messageText`), which is kept wherever messages are. GIPHY receives the words from our server, with
no id for the person, so the row is not linked (Josh, 12-23: UNSURE 7). The person's computer fetches the picture from GIPHY's media host and passes it to the phone
(`ios/Kosmos/ComposerLogic.swift`, the board's `/api/gifs/image`), so the phone never contacts GIPHY.

## Not collected (and why), so the reviewer's questions have answers

- **Messages, photos, videos, files, audio.** The camera and microphone
  permissions are there so a photo or video taken in the app can be sent to an
  agent, and the microphone also for dictation and Talk mode (below); what is
  sent goes to the person's own Mac, end to end encrypted (see above). For Kosmos Cloud people they are collected: see the Kosmos Cloud rows above. Two
  Photos permissions: one lets the app save an image the person chooses into
  their own Photos (`NSPhotoLibraryAddUsageDescription`). The other shows their
  recent photos when they tap + (`NSPhotoLibraryUsageDescription`, kosmos#8045);
  only a photo they tap is read in full, and it goes the same way, to their own
  Mac, with its location left behind (a GIF goes as it is). Saying no leaves the system picker, which
  needs no permission.
- **Messages in a project shared only between the person's own computers.**
  The phone's trip to the person's own Mac stays end to end encrypted. The one
  exception is the next leg: once on the Mac, a message in a project shared only
  between the person's own computers is not sealed end to end on its way to
  their other computers, and Kosmos says so in the room itself (`server.js:30210`, "Messages
  in this room are not sealed end to end"; `engine/fedseats.js:1068` for the
  computer that joins). A room that had an outside person first stays sealed, and
  the person's computers join it sealed (`engine/federation.js`: `sealed`,
  `sealedOwn`). The relay only passes such a message on to the other computers in
  the room: it is held in a bounded in-memory queue per connection while it is
  delivered; the fan-out module has no store and writes nothing to disk, and a
  message it cannot deliver is dropped and counted; the relay's log carries only
  the room, the member and counts (kosmos-relay `crates/relay/src/federation.rs`
  and `crates/relay/src/serve.rs`, read at 37809e72b8). Kept no longer than it takes to deliver, it is not
  collected by Apple's test; the sentence changes, not the ticks.
- **Talk mode and dictation (1.1, kosmos#11644, re-checked 12-22 for kosmos#11677).** Talk mode works only where the
  phone can turn speech into words on the phone itself (`Talk.swift` refuses to start otherwise). Plain dictation
  uses Apple's speech recognition, which can be Apple's servers when the phone has no on-device model; that is
  Apple's service, not ours or a partner's. Either way only words are produced, never a recording: dictation puts them in the message box, Talk mode
  sends them after its countdown, and a sent message goes where any other message goes (the person's own Mac, or the Kosmos Cloud computer, where it is collected: see the Kosmos Cloud rows above). Neither sends
  audio to us.
- **Location.** None. The relay and web server logs keep IP addresses (see
  UNSURE 2), but nothing turns them into a location.
- **Contacts, health, fitness, financial info, browsing history,
  sensitive info.** None found. (Search history is declared above.)
- **Purchases made in the app.** None: nothing can be bought in the app
  (`CAN_BUY_HERE` is false, kosmos-relay `signin.html:930-969`), and Stripe is
  used on the website only. The website subscription's record is declared above
  as Purchase History.
- **Diagnostics (crash data, performance).** There is no crash reporter or
  analytics SDK. The app's `NSLog` lines stay in the phone's own log.
- **Face ID.** A Face ID lock is built but switched off in this build (`requireBiometricUnlock = false`). If it is
  switched on, iOS checks the face on the phone and the app only learns yes or no; nothing is read or sent
  (`BiometricAuth.swift`).
- **Usage data, product interaction, advertising.** None. No analytics exist in the app,
  the sign-in page, the board or the coordinator (searched for Plausible,
  PostHog, Google Analytics, Sentry, Mixpanel, Segment, Amplitude, Hotjar and
  Datadog).

## UNSURE: Josh to rule, or someone to check

1. **The APNs push token as "Device ID".** Apple has no separate row for push
   tokens. Declaring it under Device ID is the common, cautious reading.
2. **IP addresses and user agents in server logs.** The coordinator's request
   log keeps the client IP (`access_log.rs:45-97`). The relay logs the IP and
   host of each connection (`serve.rs:432-441`). Caddy's access logs on
   login.kosmosplus.com very likely keep the IP and user agent too, but that is
   Caddy's default behaviour, not something the repo states. Apple has no IP
   category. Most apps leave this undeclared unless the IP is turned into a
   location, and nothing here does that. How long journald keeps logs is set on
   the host and is not in the repo.
3. **How long data is kept.** The label does not ask this, but the privacy
   policy should say it. Accounts, devices and Macs are kept until deleted.
   The notification event table has no retention at all ("stores every event
   and has no retention, so it only grows", `db.rs:125`).
4. **Federated projects.** When projects are shared between two accounts, the
   project name and description are stored on the coordinator
   (`federation_invites`, `db.rs:330-343`). Room messages: settled 12-11 (PigeonPete's report, read against the code). A room
   with an outside person is sealed end to end; a room shared only between the
   person's own computers is not, and the relay passes its messages on without
   storing them (see "Not collected" above). Neither is collected.
5. **Privacy manifest. Settled (kosmos#7352, #8654).** `ios/Kosmos/PrivacyInfo.xcprivacy` exists (since 10-27) and is
   in the built app. It declares UserDefaults (reason CA92.1), the only required-reason API the app uses, and since
   #8654 the data types in the table above, each linked except Search History (its Linked column), not tracking, for app
   functionality.
   `ios.privacy-manifest-7352.test.js` fails when a new required-reason API is used undeclared, or when the manifest and
   this table differ. Checked on a Release build on 11-17: the binary links none of the file-timestamp, boot-time or
   disk-space calls (`CACurrentMediaTime`, which the chat list uses, is not one of Apple's), and its one
   `creationDate` is a photo's date from the Photos library, not a file's. Xcode's
   privacy report itself was not run (it is a window in Xcode with no command-line form).
6. Telemetry: see "UNSURE 6, for Josh" in the section on the computer's own reports, below.
7. **GIF search words as Search History (1.1, kosmos#11677). Decided by Josh, 12-23 10:13: not linked.** Our
   coordinator keeps none of them; GIPHY, a partner, receives them with no id for the person. The cautious reading of
   Apple's rules counts that as collected, so the row is declared, not linked, App Functionality, as the Google Play
   packet already declares it (In-app search history, shared with GIPHY, processed ephemerally, `docs/play-listing.md`).
   `PrivacyInfo.xcprivacy` says the same (`NSPrivacyCollectedDataTypeLinked` false), and
   `ios.privacy-manifest-7352.test.js` reads the table's Linked column, so the two cannot drift apart. Rejected: linked,
   on the ground that the person's computer fetches the chosen picture from GIPHY's media host soon after, from their
   own address. That fetch carries no account, and GIPHY is not told who searched.
8. **Kosmos Cloud people (found 12-22, kosmos#11677; older than 1.1). Decided by Josh, 12-23 10:13: declared.** A
   Kosmos Cloud person's messages, files and recordings are kept on a computer we host for as long as the conversation
   exists. The label now says so, in the rows marked Kosmos Cloud above, matching the Google Play packet's NEW rows.
   Weakest point: Apple has no type for agent chat, so conversations are declared as Emails or Text Messages (Apple's
   closest; Play's equivalent is Messages: Other in-app messages). Other User Content would also be defensible; what
   matters is that they are declared.
9. **The setup assistant (found 12-23 in review, kosmos#11677). Measured: declared, no new answer to enter.** The
   Google Play packet declares what a person types to the setup assistant on any board (Messages: Other in-app
   messages): until they connect a model of their own, the board sends up to 8 turns and the screen's name through our
   coordinator to a model provider on Kosmos's account (`engine/hostedguide.js`). Measured 12-23 from the served code
   (origin/main `web/index.html`): this app shows the board's own page in its web view (the Today board and pages it
   opens there, `ContentView.swift` `webBoard`), and the bubble is offered there too. `asbShows` has no phone, remote or
   app rule, `/api/setup-guide/hosted` has no remote guard, and the page's only phone-width rule for it widens the
   panel (the same scan finds the page's other phone-width hiding rules, so it could see one). So the app can collect
   it, and it is declared in the Emails or Text Messages row above, whose answers (linked, App Functionality) were
   already ticked: only that row's wording names it. Splinter, 12-23 10:36: not a question for Josh, since the answers
   are the same either way.

## What is not on this label: the computer's own reports (Josh, 09-14)

Josh's 09-14 telemetry ruling covers three reports: the install ping, the agent-created ping and the daily report.
**All three are sent by the Kosmos app on the person's computer (Mac or Windows PC), not by this iPhone app.** The
phone only shows that computer's board through the relay. Nothing in `ios/Kosmos/*.swift` sends a report of its
own (searched for beacon, telemetry and analytics; none). Apple's label covers what *this app* collects, so they do
not belong here. They belong in the privacy policy, which names all three (read live on 2026-10-15: the install's
random ID with its version and operating system, how many agents an install has made, and the daily report).
**UNSURE 6, for Josh:** a reviewer may ask whether using the phone makes the computer send more. It does not: the
pings count installs and agents created, and the daily report is the computer's.

## Account deletion (Guideline 5.1.1(v))

**It exists now, and it can be started inside the app.** kosmos #3868 shipped it end to end, and it has been on in
production since late September (the card is ready-to-test).
- **In the app (kosmos #9725, shipped in build 89, the 1.0 release, per kosmos #9728):** the last row of Settings, **Delete Account**, opens
  login.kosmosplus.com/delete-account in Safari (an emailed code, then the second step when one is set up). The
  app itself deletes nothing.
- **Anywhere:** login.kosmosplus.com/delete-account answered 200 on 2026-10-15 ("Delete your Kosmos+ account?"). It
  confirms with an emailed code.
- **The privacy policy** names that address as the self-serve route (read live on 2026-10-15). The email route
  (hello@installkosmos.com) is kept as the alternative.

This is the answer for App Review's account-deletion question. The label itself asks nothing about deletion.

## The privacy policy

The first draft of this file listed what installkosmos.com/privacy was missing.
That was fixed under kosmos #3869: read on 2026-09-26, the page covers the
Kosmos+ account, device approvals, iPhone notification tokens, notification
records, server logs, and Resend, Twilio and Apple as processors, in line with
the table above. Read again on 2026-12-22 (kosmos#11677): it also names GIF search, that the /giphy words go
through our server to GIPHY, and that GIPHY sees our server, not the person.

## Entering the 1.1 changes in App Store Connect (decided 12-23, kosmos#11677)

Apple takes these only on its website (App Store Connect, the app, App Privacy, Edit), so whoever submits 1.1 enters
them by hand before submitting, and then publishes the label. **First:** the public privacy policy must already say
that a Kosmos Cloud person's conversations and files are kept on a computer we host (the Google Play checklist,
`docs/play-listing.md`, has the same step unticked); if it does not, that change goes first, so the label and the
policy say the same. Every row: used for tracking **No**, purpose **App
Functionality** only.

| Data type to tick | Linked to the person | New or changed |
|---|---|---|
| Search History > Search History | **No** | New |
| Contact Info > Name | Yes | New (Kosmos Cloud) |
| User Content > Emails or Text Messages | Yes | New (Kosmos Cloud, and the setup assistant on any computer) |
| User Content > Photos or Videos | Yes | New (Kosmos Cloud) |
| User Content > Audio Data | Yes | New (Kosmos Cloud) |
| User Content > Other User Content | Yes | Already declared; unchanged answers |

Unchanged and still declared: Email Address, Phone Number, User ID, Device ID, Purchase History (all linked, App
Functionality). Nothing is used for tracking. The privacy manifest in the build declares the same eleven types with
the same Linked answers.

