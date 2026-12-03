# App Privacy ("nutrition label") answers (#718)

Published by Josh in App Store Connect on 2026-11-24, by hand (Apple takes these only on its website, so they cannot be read
back here). What else has been entered is in `README.md`.

**Re-checked 2026-10-15 for #6262** (Mona Lisa), at origin/main 24e44896eb. The app's Swift sources still import
Apple frameworks only (Foundation, LocalAuthentication, Network, Security, SwiftUI, UIKit, UserNotifications,
WebKit; LocalAuthentication is for a Face ID lock that is built but switched off). There is no package manager, no third-party SDK and no analytics, so the table below stands. What changed
is in "Account deletion" (it now exists) and in the new section "What is not on this label".

**Re-checked 2026-12-03 against build 83 (c16fc92bbe), for Josh's yes.** The table stands, with these changes and
firm answers:
- **Still Apple frameworks only**, with no package manager and no third-party SDK, analytics, crash reporter or
  tracking. The framework list above is out of date (the app now also uses AuthenticationServices, AVFoundation,
  Charts, Combine, CryptoKit, ImageIO, Intents, Photos, PhotosUI, QuickLook, Speech and UniformTypeIdentifiers);
  none of them sends data to anyone.
- **Device ID** is now made by the app itself, not a sign-in page (the row below is corrected).
- **Diagnostics stay "not collected":** the app sends two reports, an automatic chat-scroll report and "Send what
  happened", but both go only to the person's own computer and carry versions, the phone model and counts, never
  message words (`ChatView.swift:1777-1801`, `:1903-1915`).
- **Dictation** uses Apple's speech recognition (on the phone where supported); nothing reaches us. Not declared.
- **Report message** opens the person's own Mail app with a pre-filled email to us: sent by the person, not
  collected by the app. Not declared.
- **The five UNSURE items, now firm:** (1) the push token stays under Device ID, linked, App Functionality
  (`PushBridgeLogic.swift:95-110`). (2) IP addresses in server logs: not declared; the app sends no location and
  nothing turns an IP into one. (3) How long data is kept: not on the label; the privacy policy's job. (4) Shared
  projects: room messages pass through Kosmos+ readable but, as far as the code shows, are not stored; "Other User
  Content" already covers them, and the privacy policy should say they pass through. (6) The phone sends no report
  itself; it can switch the computer's daily report on or off, and the computer sends it (see below).
- **The one choice only Josh can make: Kosmos Cloud.** A Kosmos Cloud machine is hosted by us, with backups in
  our account, so under Apple's test (could we get at it for longer than a request takes) its messages, photos and
  files count as collected, even though we do not look at them.
  - **Recommended, and true today:** declare them. The table below already does: Emails or Text Messages and Photos
    or Videos are added, and Other User Content is widened, each "collected, linked, App Functionality". One label
    covers every user, so these are declared for everyone.
  - **The alternative:** keep "not collected", which is only true after the product changes so that we cannot read
    a cloud machine. That is weeks of work on a separate card, and the label would wait for it.
- **Checked: the computer's daily product-feedback report (UNSURE 6).** It is sent by the computer by default, as
  free text written by the person's agent with names and keys removed, so it can describe what the person was doing.
  It changes no row of this label: this app does not send it (the phone only switches the setting), and Apple's
  label covers what this app collects. It belongs in the privacy policy, which must describe it as it is.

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

For every row: **linked to the person's identity: yes**, **used for tracking: no**.

| Apple data type | What it is here | Purpose to tick | Where it is kept |
|---|---|---|---|
| Contact Info > **Email Address** | The Kosmos+ sign-in identity; sign-in codes are emailed to it through Resend | App Functionality | `accounts.email` (kosmos-relay `coordinator/src/db.rs:179`); Resend receives it (`delivery.rs:381-436`) |
| Contact Info > **Phone Number** | Only if the person picks text-message two-factor sign-in (an authenticator app is the alternative); sent to Twilio Verify | App Functionality | `accounts.phone` (`db.rs:78,184`); Twilio (`second.rs:171-200`) |
| Identifiers > **User ID** | The account id, and the name in the person's `<name>.kosmosplus.com` address | App Functionality | `accounts` (`db.rs:98`) |
| Identifiers > **Device ID** | An id the app derives from a key it makes for each phone ("k1." and a hash, `SignInLogic.swift:95-99`), sent with the phone's name (`SignInClient.swift:29`), used to approve devices. The APNs push token and bundle id are stored with it | App Functionality | `devices` (`db.rs:213-221`), `apns_tokens` (`db.rs:307-314`) |
| Purchases > **Purchase History** | The account's Stripe customer id and billing standing, from the Kosmos+ subscription bought on the website. Nothing is bought in the app. Declared to match the canonical Google Play packet (`docs/play-listing.md`), which declares it too (Liu Kang, #3984) | App Functionality | `accounts` (`db.rs:108,187`) |
| User Content > **Emails or Text Messages** | The person's messages with their agents and in their rooms, for people whose computer is a Kosmos Cloud machine: it is hosted by us, with backups in our account | App Functionality | on the cloud machine and its backups |
| User Content > **Photos or Videos** | Photos and videos the person sends to an agent, for people whose computer is a Kosmos Cloud machine, as above | App Functionality | on the cloud machine and its backups |
| User Content > **Other User Content** | The names of agents and projects, carried in notification events and push text (e.g. "Leo needs you on Spring catalogue"); and, for people whose computer is a Kosmos Cloud machine, their files and agent conversations, as above | App Functionality | `notifications` (`db.rs:270-283`); payload shape `apns.rs:228-250` |

## Not collected (and why), so the reviewer's questions have answers

- **Messages, photos, videos, files, audio, when the person's computer is their own Mac or Windows PC.** (On a Kosmos Cloud machine they are declared above.) The camera and microphone
  permissions are there so a photo or video taken in the app can be sent to an
  agent; it goes to the person's own Mac, end to end encrypted (see above). Two
  Photos permissions: one lets the app save an image the person chooses into
  their own Photos (`NSPhotoLibraryAddUsageDescription`). The other shows their
  recent photos when they tap + (`NSPhotoLibraryUsageDescription`, kosmos#8045);
  only a photo they tap is read in full, and it goes the same way, to their own
  Mac, with its location left behind (a GIF goes as it is). Saying no leaves the system picker, which
  needs no permission.
- **Location.** None. The relay and web server logs keep IP addresses (see
  UNSURE 2), but nothing turns them into a location.
- **Contacts, health, fitness, financial info, browsing history, search history,
  sensitive info.** None found.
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
   (`federation_invites`, `db.rs:330-343`). The reviewer could not confirm that
   federated room messages are encrypted end to end
   (`crates/tunnel/src/fedroom.rs`). If they are readable on the server, "Other
   User Content" already covers them, but the privacy policy's wording would
   have to change.
5. **Privacy manifest. Settled (kosmos#7352, #8654).** `ios/Kosmos/PrivacyInfo.xcprivacy` exists (since 10-27) and is
   in the built app. It declares UserDefaults (reason CA92.1), the only required-reason API the app uses, and since
   #8654 the six data types in the table above, each linked, not tracking, for app functionality.
   `ios.privacy-manifest-7352.test.js` fails when a new required-reason API is used undeclared, or when the manifest and
   this table differ. Checked on a Release build on 11-17: the binary links none of the file-timestamp, boot-time or
   disk-space calls (`CACurrentMediaTime`, which the chat list uses, is not one of Apple's), and its one
   `creationDate` is a photo's date from the Photos library, not a file's. Xcode's
   privacy report itself was not run (it is a window in Xcode with no command-line form).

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
- **In the app (kosmos #9725, from the first build that carries it):** the last row of Settings, **Delete Account**, opens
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
the table above.
