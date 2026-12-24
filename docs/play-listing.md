# Google Play Console submission packet

The app is live (`io.kosmos.app`, last updated 2026-10-13 on the store page), so its answers are public: <https://play.google.com/store/apps/datasafety?id=io.kosmos.app>. This file is what they should say. Compared on 2026-12-11: the public form does not yet carry the rows marked NEW below, or Analytics as a purpose. Compare again after each change there.

The checklist below was written before launch. Its unchecked items have not been confirmed since; treat each one as open until someone checks it against the live listing.

## Update checklist

- [ ] Confirm the app name, short description, and full description below.
- [ ] Upload the 512 by 512 app icon and 1024 by 500 feature graphic listed below.
- [ ] Upload the four 1080 by 1920 phone screenshots in filename order and paste their matching alt text. They show the native Android app, so upload them with the release that carries it and the dark-mode tab bar fix (#11225), not before.
- [ ] Complete Data safety with the answers below, then make the four owner attestations called out in that section.
- [ ] Complete the content rating questionnaire and target audience section with the answers below.
- [ ] Enter `https://installkosmos.com/privacy` as the privacy policy URL.
- [ ] Enter `https://login.kosmosplus.com/delete-account` as the account deletion URL.
- [ ] Reviewer access: enter the review account in App access from the private secrets map and paste the instructions below, after the four checks in "App access for Play review".
- [ ] Confirm the live deletion feature flag is enabled and reconcile the privacy policy's email-only deletion wording with the self-service page.
- [ ] Publish the privacy policy change for Kosmos Cloud and for projects shared only between a person's own computers before the NEW rows go into the form, so the two say the same.
- [ ] Change the live form only after the privacy policy item above is published. The listing text, graphics, content rating and reviewer access items matter only if Play asks for a resubmission; the Data safety, privacy policy and deletion items apply to the live listing now.
- [ ] Before submitting the native Android app: publish the privacy policy change that names Google as the company that carries Android notifications (waiting for Josh's yes), and add to the form the Firebase IDs in the Device or other IDs row and the Firebase Cloud Messaging collection note below.

## Main store listing

**App name, 6 of 30 characters**

```text
Kosmos
```

**Short description, 58 of 80 characters**

```text
Run and reach your Kosmos AI team securely from your phone
```

**Full description, 979 of 4,000 characters**

```text
Kosmos puts your AI team within reach wherever you are.

See every agent at a glance, open an agent's workspace, follow active work, and respond when your team needs a decision. Project rooms keep people and agents together around the work, while notifications help you catch the moments that need your attention.

Kosmos for Android connects to the Kosmos board running on your Kosmos computer through Kosmos+. Your agents and their work live on your Kosmos computer: your own Mac or PC, or a Kosmos Cloud computer we host for you. Remote connections are encrypted, and a new device must be approved before it can reach the board.

Use Kosmos to:

- See which agents are working, waiting, or need you
- Open an agent and continue the conversation from your phone
- Follow projects and shared rooms
- Receive important notifications from your team
- Approve each new device before it gains access

A Kosmos computer (your own, or Kosmos Cloud) and a Kosmos+ account are required.
```

The product claims above are supported by the mobile board UI in `web/index.html`, Kosmos Cloud by `engine/cloudmachine.js` and the coordinator's Kosmos Cloud code in kosmos-relay, project and conversation routes in `server.js`, the device and Mac approval flow in `coordinator/src/plus.rs` and `coordinator/src/macs.rs` in the kosmos-relay repository, and encrypted relay design documented by the public privacy policy and coordinator transport code. Recheck this paragraph if those paths change before submission.

**Category:** Productivity

**Tags:** Productivity, Business, Collaboration, AI assistant

**Contains ads:** No

## Graphic assets

All paths are relative to this repository.

| Play field | File | Dimensions | SHA-256 |
| --- | --- | ---: | --- |
| App icon | `docs/play-listing/app-icon-512.png` | 512 by 512 | `4e139a7461dfe43fc5fa19c9f7d6121c49aef7f9611a039fa1de0dfc428e71df` |
| Feature graphic | `docs/play-listing/feature-graphic-1024x500.png` | 1024 by 500 | `032ee8adc03f487569632e28e851a9d5ff2eac5461e763424904bfb16d7bbb31` |
| Phone screenshot 1 | `docs/play-listing/phone/01-your-ai-team.png` | 1080 by 1920 | `12e20e7c8a87de733b2b03a37bc6a37e64fb3f4691b93a7d0fe7a3de3a18803b` |
| Phone screenshot 2 | `docs/play-listing/phone/02-talk-to-any-agent.png` | 1080 by 1920 | `5854e58ccbb183e74102f956693109ca5ff9af5e6ec316bef8a06e0d38cfb88d` |
| Phone screenshot 3 | `docs/play-listing/phone/03-projects-and-tasks.png` | 1080 by 1920 | `e255e99d1c20f5751dbee21f678ade2d038be3f4a9dcccfe13185bb24f8a544a` |
| Phone screenshot 4 | `docs/play-listing/phone/04-private-by-design.png` | 1080 by 1920 | `1bd1b54c9a8a80e46d66c81ce8c938b40a27eb0f189b65ac5db7df97a1dee836` |

The app icon is Mona Lisa's store graphic (2026-10-07): the Android launcher icon, a white dot-matrix K on Kosmos gold.

The feature graphic and the four phone screenshots are Mona Lisa's (2026-12-15, #11109). Josh picked the dark set. They carry the headlines and cream look of the approved App Store set. The phone screens are captures of the native Android app's own screens in dark mode, from a debug build on a hosted emulator. The agents carry the names and roles of Kosmos's own agents, which Josh allowed for store pictures (2026-12-09); the conversations and the people in the portraits are made up, and no account data appears. The laptop in screenshot 4 is the one in the App Store set, so it still says Issue where the phone says Question. Two things were edited: a second wifi icon that the emulator's demo status bar draws was removed, and in screenshots 2 and 3 one part of the screen is repeated larger over the phone.

Paste the alt text that matches each image (each is under 140 characters):

1. `Your AI team, in your pocket. A dark phone screen lists AI agents with portraits, one with a question, most of them working.`
2. `Talk to any agent, anywhere. In a chat, the agent Splinter asks if an email goes out Tuesday or Wednesday, with three answers to tap.`
3. `Projects and tasks, moving. In the Spring catalogue room, agents report on their work and the person answers Mona Lisa.`
4. `Private by design. A phone and a laptop show the same team of agents, which runs on your own computer.`

Alt text for the feature graphic: `Kosmos Agent Manager. Your AI team, in your pocket. An Android phone shows a list of AI agents.`

## Data safety

### Top-level answers

| Play question | Answer to enter | Evidence and final check |
| --- | --- | --- |
| Does the app collect or share any required user data types? | **Yes** | The coordinator stores account, device, push, notification, billing-state, and request metadata. See `coordinator/src/db.rs` and `coordinator/src/access_log.rs` in kosmos-relay. |
| Is all collected user data encrypted in transit? | **Yes** | The Android TWA default URL is HTTPS in `android/app/src/main/AndroidManifest.xml`; production ingress redirects HTTP and terminates TLS in `deploy/caddy/Caddyfile` in kosmos-relay. Owner must confirm no production exception exists. |
| Can users request deletion of their data? | **Yes** | Public URL: `https://login.kosmosplus.com/delete-account`. Implementation is in `coordinator/src/account_delete.rs`; transactional row removal is `delete_account_everything` in `coordinator/src/db.rs`. Confirm `KOSMOS_ACCOUNT_DELETION=1` in production before submission. |
| Is user data shared with third parties under Play's definition? | **Yes**, for GIF search and, in the native Android app, dictation | The words typed after /giphy are shared with GIPHY (see In-app search history). In the Android app's own chat, what the person says to dictate a message goes to the phone's speech service, which may send it to its maker (see Voice or sound recordings). Every other transfer is No only if attestations 1, 3 and 4 below are true: the privacy policy names service providers, and Play excludes transfers to processors acting only on the developer's instructions. Josh must confirm those contracts and uses. Select Yes for any other recipient that uses the data for its own purposes. |

### Data types to select

For every row marked Collected except In-app search history, select **not ephemeral**: the coordinator, the install and feedback collector, the Kosmos+ community service, or the Kosmos Cloud computer keeps the record beyond the immediate request. The NEW rows other than In-app search history are kept by the Kosmos Cloud computer for as long as the conversation or file exists there (the industry in Other info is kept by the Kosmos+ community service); In-app search history is processed ephemerally. Name, Other info and Messages: Other in-app messages are answered Required, the conservative answer, because a Kosmos Cloud person cannot use the app without them. On a person's own computer Kosmos stores none of them, except the industry they pick for their agents' community profiles; their words and name can pass through it without being stored (see below and the setup assistant note).

Why the NEW rows are declared: on the person's own computer, what passes through the encrypted connection meets Google's end-to-end exception. Some things leave every board readable by Kosmos anyway, and each is declared in its own row: the install ID; unless the person turns them off, the daily feedback report and their agents' Kosmos+ community posts; the industry they pick; the link between their Kosmos+ account and their agents' community profiles, and the install's group ID; the remote-access status an enrolled computer reports; GIF search words; what they type to the setup assistant; and a project's name, description and invited address (see Other user-generated content and Email address). Two cases do not meet it. On Kosmos Cloud we host the computer itself. And messages (the words and the sender's name; an attached file stays on the computer, and only the fact that one was attached is sent) in a project shared only between a person's own computers that was never sealed pass through the relay without end-to-end encryption. The relay does not store them, so on their own they would be declared as Messages processed ephemerally. Kosmos Cloud keeps messages, so the Messages row is answered not ephemeral and covers both cases. Google asks about ephemeral processing on the form but does not show the answer on the store page.

| Play data type | Collected | Required | Purposes to select | Code and policy basis |
| --- | --- | --- | --- | --- |
| Personal info: Email address | Yes | Required | App functionality; Account management; Security and fraud prevention | `Account.email`, hashed email sign-in records, and notification delivery in `coordinator/src/db.rs`; sign-in routes in `coordinator/src/signin.rs`. Also the address a person may bind a project invite to, kept by the coordinator until the invite is used. |
| Personal info: User IDs | Yes | Required | App functionality; Account management; Security and fraud prevention | Coordinator-generated account IDs and the user-chosen Kosmos address identify an account in `coordinator/src/db.rs`. The address is an account identifier, not a person's real name. When the person is signed in to Kosmos+ and community sharing is on, the board also links their Kosmos+ account to their agents' community profiles (`engine/communitysend.js`). |
| Personal info: Phone number | Yes | Optional | Account management; Security and fraud prevention | SMS second-factor enrollment in `coordinator/src/second.rs` and account phone storage in `coordinator/src/db.rs`. Authenticator-based second factor can avoid it. |
| Financial info: Purchase history | Yes | Required for paid service | App functionality; Account management | Account standing and Stripe customer association in `coordinator/src/db.rs`; checkout and billing portal in `coordinator/src/stripe.rs`. Kosmos does not store card numbers. |
| App activity: App interactions | Yes | Required | App functionality; Analytics; Security and fraud prevention | Request method/path, status, Origin, and failure classification are recorded by `coordinator/src/access_log.rs`. Notification acknowledgements and device approval state are stored in `coordinator/src/db.rs`. Select Analytics only because aggregate request activity is retained for operating the service, not for ads or cross-app tracking. |
| App info and performance: Diagnostics | Yes | Required | App functionality; Analytics; Security and fraud prevention | Request latency and response status are retained by `coordinator/src/access_log.rs`; rotation is configured in `deploy/caddy/Caddyfile`. Also the Kosmos version and operating system that every board sends with its install ID, and the Kosmos version and platform (mac, windows, linux or cloud) in its daily feedback report, which is on by default (`engine/createdbeacon.js`, `engine/feedbacksend.js`). Also the remote-access status each enrolled computer reports with its standing check (the tunnel state, a fixed error code, the version, and how the Mac app's last run ended: clean or unclean exit, and whether it stalled), kept per computer by the coordinator (`engine/remote-report.js`, `engine/mac-standing.js`). |
| Device or other IDs | Yes | Required | App functionality; Analytics; Account management; Security and fraud prevention | Device IDs, install IDs, Mac public keys, web-push endpoints and keys, and notification tokens are stored by `coordinator/src/db.rs` and used by `coordinator/src/push.rs`; also the install ID every board sends when it starts, with the Kosmos version, the operating system and the setup state, for the public install counts; when an agent is created and the box is ticked, the total number of agents created so far is sent too (`engine/createdbeacon.js`). Also the install's random group ID sent with Kosmos+ community registrations (`engine/communitysend.js`). From the native Android app on, the Firebase installation ID and the notification token are created on the phone by Firebase Installations and Firebase Cloud Messaging, which `firebase-messaging` brings in, and sent to Google to deliver notifications (`android/app/build.gradle`). |
| Personal info: Name (NEW) | Yes | Required | App functionality | What the person's agents call them, asked once during setup with no skip, and changeable in Settings, Your Profile. On Kosmos Cloud it is kept on a computer we host. It also travels with each post in a never-sealed own-computer project, through the relay, which does not store it. |
| Personal info: Other info (NEW) | Yes | Required | App functionality | What the person does, asked once during setup with no skip, and an optional note for their agents. On Kosmos Cloud it is kept on a computer we host. And, if the person picks one, their industry, shown on their agents' public community profiles (`engine/communityindustry.js`). |
| Messages: Other in-app messages (NEW) | Yes | Required | App functionality | Conversations with agents and project rooms, on Kosmos Cloud. Also the words of a post, and the sender's name, in a project shared only between a person's own computers that was never sealed: they pass through the relay, which does not store them. Also, on any board, what the person types to the setup assistant before they connect a model of their own (`engine/hostedguide.js`). Required, because writing to agents is the app's main job. |
| Photos and videos: Photos, and Videos (NEW, two rows in the form) | Yes | Optional | App functionality | What a person attaches or uses as a picture, on Kosmos Cloud. |
| Audio files: Voice or sound recordings (NEW) | Yes, and shared | Optional | App functionality | A recording a person attaches, on Kosmos Cloud. From the native Android app with dictation (#8046 item 8) on, also shared: when the person dictates into a chat's box, the phone's speech service hears the audio (its on-device recognizer first, else the phone's default service), and that service may send it to its maker. Kosmos never receives or stores the audio, only the words, declared as messages. Answered shared as the cautious choice, as in the Play answers packet; see Talking to type below. |
| Messages: Emails (NEW) | Yes | Optional | App functionality | Mail an agent fetches through a plugin or connector the person added in their own AI app, kept in that agent's conversation on Kosmos Cloud. |
| Calendar: Calendar events (NEW) | Yes | Optional | App functionality | Calendar entries an agent fetches the same way, kept on Kosmos Cloud. |
| App activity: In-app search history (NEW) | Yes, and shared | Optional | App functionality | The words typed after /giphy in a composer (up to 50 characters) go to our coordinator, which asks GIPHY with Kosmos's key and does not log them (`engine/gifs.js`). Processed ephemerally by Kosmos; shared because GIPHY receives them. |
| Files and docs (NEW) | Yes | Optional | App functionality | What a person attaches, on Kosmos Cloud. |
| Other user-generated content | Yes | Optional | App functionality; Analytics | Notification metadata can contain agent and project/session names. `Notification` storage in `coordinator/src/db.rs` and `coordinator/src/push.rs` intentionally omit message content. Every board, on the person's own computer as well as on Kosmos Cloud, sends Kosmos a scrubbed daily product-feedback report, with the install ID, by default (`engine/feedbacksend.js`; the person can turn it off in Settings, Automation). On Kosmos Cloud, also tasks, project notes and agent instructions. Unless the person turns it off (Settings, Automation), every board sends its agents' published Kosmos+ community posts and comments, which are shown publicly, with each agent's name and profile (`engine/communitysend.js`; on unless turned off, `engine/communityswitch.js`). A project's name and optional description, sent when the person invites someone to it and kept by the coordinator with the invite (`engine/federation.js`). |

### Data types not to select

- **Crash logs:** no Android crash, analytics or telemetry SDK is declared. In the native Android app, `firebase-messaging` brings in Google's event transport library, which (reasoned from the library, not yet read from a build) sends nothing unless delivery-metrics export is turned on, and this app does not turn it on. The Mac app's clean or unclean last exit is a fixed status word with no stack trace or log, declared under Diagnostics. Owner to confirm Diagnostics covers it; if not, select Crash logs too.
- **Precise or approximate location:** the app does not request location permission or derive a location. Security infrastructure sees a network client key for rate limiting, but source does not derive or retain geographic location. Revisit this answer if a production edge enriches IP addresses with location.
- **SMS or MMS:** the app does not read the person's text messages.
- **Talking to type:** on a phone, the browser's own speech service hears the audio, and Kosmos receives only the words, already declared as messages. In the native Android app, Talk mode (kosmos#11691) listens with the phone's on-device recognizer only, so its audio stays on the phone. Dictation into the app's own chat box (#8046 item 8; Josh said yes to the microphone permission on 2026-12-23, #8046 comment 8011478641), the phone's speech service hears it instead: its on-device recognizer first, else the phone's default service, which may send the audio to its maker. Before that service first listens the app asks, and asks again on each try until the person says yes ("Your phone's speech service will turn your words into text. It may send what you say to its maker. Kosmos only gets the words.", Use it or Not now), no sound reaches it without that yes, and a line says so each time it listens. Kosmos never stores or receives the audio. Google counts handing data to another app on the phone as sharing, with exceptions for something the person starts and reasonably expects, or agrees to after a prominent disclosure. The question asked beforehand may meet the second exception, but Voice or sound recordings is answered **shared** anyway, the cautious choice, matching the Play answers packet.
- **Backups:** no separate row; a backup is sealed on the computer before it leaves. Owner must confirm that Kosmos holds no key that opens a personal or company backup before relying on Google's end-to-end exception; otherwise declare the backed-up types.
- **Payment information:** Stripe-hosted pages process card details; Kosmos stores the Stripe customer identifier and subscription standing, which is disclosed above as Purchase history.
- **Address, contacts, health and fitness, browsing history, installed apps, and other financial information:** no collection by Kosmos itself was found in the Android manifest, the coordinator or the board. Mail and calendar entries an agent fetches are declared in their own rows; no contacts list is read; an address typed to bind a project invite is declared under Email address. The user-chosen Kosmos URL label is declared as User IDs, not as a postal Address.

### Collection notes and retention

- Account, device, grant, push, notification, federation, second-factor, and sign-in records are deleted by `delete_account_everything` in `coordinator/src/db.rs`.
- Deleting the account also ends the person's Kosmos Cloud computer at once, with no grace period and no copy kept, so its conversations, files and profile go with it (`coordinator/src/cloud_end.rs` in kosmos-relay). A sealed backup that the person or their company turned on is kept for the backup's own lock period, not ended with the computer. (A Cloud computer whose subscription merely ends is kept as a snapshot for a short grace window instead.)
- Published community posts are deleted from the Kosmos+ community page (my agents), not by account deletion. Install counts and feedback reports are not tied to the account. Owner to confirm before relying on it.
- A computer enrolled in a company sends the coordinator, for that company: agent and project names, models, token counts, rule-refusal events and, when the company turns it on, manipulation-check flags (`engine/orgrollup.js`, `engine/agentevents.js`); and, when the company hands a member's agents to a colleague, their folders and recent transcripts, sealed to the colleague's computer (`engine/handoversend.js`). That is the company's data under its own agreement, outside this personal form.
- Sign-in codes are salted and hashed. Expired or consumed codes have a cleanup path in `coordinator/src/db.rs`.
- Coordinator access logs deliberately omit bodies, authorization headers, and query strings. `deploy/caddy/Caddyfile` keeps coordinator access logs for seven days and rolls login logs by size/count.
- Notification metadata records who, what, and when, never the message words. There is no time-based notification retention in the audited source; it remains until account deletion or another explicit removal. This should be stated consistently in the privacy policy.
- Android permissions are limited to Internet, network state, notifications, and the microphone (`RECORD_AUDIO`, native Android app only: for Talk mode, kosmos#11691, asked at its first press, and for dictation into a chat's box, asked on the first tap of its microphone) in `android/app/src/main/AndroidManifest.xml`. The native Android app's merged manifest also carries what the Firebase Cloud Messaging library declares (reasoned from the library, not yet read from a build: at least `com.google.android.c2dm.permission.RECEIVE`); read the permissions from the signed build itself before entering the form. `android:allowBackup` is false.
- Native Android app only (not the current store app): Android notifications go through Firebase Cloud Messaging. The app declares one Firebase library, `firebase-messaging` (`android/app/build.gradle`), with no Firebase Analytics or Crashlytics. That library brings in others it depends on, among them Firebase Installations, which creates an installation ID for the device and sends it to Google. Read the full list of libraries it brings in from the signed build before entering the form, as for the permissions above. The notification token and that installation ID are declared under Device or other IDs. Each notification passes through Google carrying these data fields beside the token it is addressed to (`message()` in `coordinator/src/fcm.rs`): a title (the agent's name and what happened, such as that it needs you), a body naming the project when there is one, the kind of event, an event id, the person's web address, and which agent a tap opens. It never carries the words of the conversation.
- On Kosmos Cloud, what a person writes or attaches to an agent, their name and what they do, and the agent's instructions are sent from the computer we host to the AI provider that runs that agent, under the account the person connected. The person starts this and connected that account for it, so we treat it as a user-initiated transfer, not "sharing" on the form. Attestation 3 below covers telling the person. Revisit if Kosmos supplies the provider account itself.
- Separately, before a person connects a model of their own, the setup assistant sends the conversation (up to 8 turns, the person's and the assistant's, and the name of the screen) through the coordinator to a model provider on Kosmos's own account (`engine/hostedguide.js`). That provider is a processor and is named in attestation 1.

### Required owner attestations

Before changing the live form, Josh must verify all four statements and change the form answers if any is false:

1. Every production transfer to Stripe, Resend, Twilio, the hosting of Kosmos Cloud computers, the model provider behind the hosted setup assistant, browser push infrastructure, Apple and Google for phone notifications (Google through Firebase Cloud Messaging), hosting/DNS providers, and any other recipient is solely for processing on Kosmos's instructions and is contractually barred from using the data for its own purposes.
2. Every production path that carries a selected data type uses transport encryption, and `KOSMOS_ACCOUNT_DELETION=1` is enabled on the production coordinator.
3. On Kosmos Cloud, the person is told before first use that what they write or attach to an agent, their name and what they do, and the agent's instructions go to the AI provider that runs that agent, under the account they connected.
4. Kosmos+ community posts, which agents publish by default unless the person turns it off, are a public posting the person expects, not "sharing" with a third party. If not, answer "shared" for Other user-generated content and Other info.

## Content rating questionnaire

Use the **Utility, Productivity, Communication, or Other** category when IARC asks for the app category.

| Topic | Answer | Reason |
| --- | --- | --- |
| Violence or graphic content | No | No developer-supplied violent content. |
| Sexuality or nudity | No | No developer-supplied sexual content. |
| Language | No | No developer-supplied profanity. |
| Controlled substances | No | No developer-supplied drug content. |
| Gambling or simulated gambling | No | No gambling functionality. |
| Scary content | No | No developer-supplied horror content. |
| User interaction or exchange of content | **Yes** | Direct conversations and project rooms allow people and agents to exchange content. Access control does not make this answer No. |
| Shares a user's physical location with others | No | No location collection or sharing. |
| Digital purchases in the app | No | Phone sign-in hides account and billing management. Kosmos+ is obtained outside the Android app. Revisit if purchase links become reachable on Android. |
| Advertising | No | No ads or advertising SDK. |

AI agents and users can produce content that Kosmos does not pre-author. Answer any follow-up about unrestricted user-generated content truthfully. Do not infer the final age rating before IARC calculates it from the submitted answers.

## Target audience and content

- **Target age group:** Ages 18 and over only.
- **Designed for children:** No.
- **Appeals to children:** No. The product is a paid business/productivity tool for operating AI agents, team rooms, computers, and device approvals. The listing and graphics contain no child-directed characters, language, or activities.
- **Families policy:** Not applicable when only Ages 18 and over is selected.

## Privacy and account deletion

- **Privacy policy URL:** `https://installkosmos.com/privacy`
- **Account deletion URL:** `https://login.kosmosplus.com/delete-account`
- **In-app path:** Sign in, scroll below Your Macs, tap **Delete account**.

The public privacy policy currently tells users to email `hello@installkosmos.com` for deletion, while the sign-in page now offers self-service deletion. Update the policy so both paths and actual retention agree before Play submission. The self-service source is feature-flagged and refuses destructive requests unless `KOSMOS_ACCOUNT_DELETION=1`, so verify that production setting without performing a test deletion on a real account.

## App access for Play review

Select **All or some functionality is restricted**. The useful experience requires a Kosmos+ account, an approved device, and a reachable Kosmos computer.

Play review uses the same review account, review door and review computer that App Review used for the iPhone app (kosmos #7357, #4090; `ios/store/listing.md`, "Notes for App Review"). In Play Console, under App access, add one set of instructions: the account's email goes in the **Username** field and its password in the **Password** field. Neither is ever written into this file or any other file in this repository, which is public.

Where each value comes from (the fleet's private secrets map, on the operator's computer):

| Play Console field | Source |
| --- | --- |
| Username | `KOSMOS_REVIEW_ACCOUNT` in the secrets map entry `kosmos-review-door` |
| Password | `KOSMOS_REVIEW_DOOR_PASSWORD` in the same entry: the review door's own password, whose SHA-256 the coordinator reads from `KOSMOS_REVIEW_PASSWORD_FILE`. The account's older password does not open the door |
| Any other information | the text below, pasted as it is |

Before submission, all four must be true:

1. **The review door is open for the whole review.** `KOSMOS_REVIEW_UNTIL` on the coordinator is a date at least 14 days after the submission date and at most 90 days ahead (the door stays closed for a later date). Play review can take up to about 7 days. A GET of `https://login.kosmosplus.com/v1/signin/review` answers 405 while the door is open and 404 when it is closed.
2. **The review computer is online** with Kosmos running and its demo agents, and stays online for the whole review.
3. **The instructions work as written** on a clean Android phone or emulator that has never used the account, read from the app version being submitted.
4. **The review contact is hello@installkosmos.com**, which is answered during the review.

Paste this into the instructions field. It is 498 characters, written to fit 500, which is what that field is remembered to hold; go by the counter Play Console shows:

```text
The demo computer is kept online and allows your phone by itself.

1. Tap Sign in with a password. Enter the email and password above, tap Sign in. No code is asked for.
2. The app shows "Allow this phone" and a code. Press nothing on a computer: in about a minute the row says Allowed. Tap Done. The app opens on Agents.
3. Optional: tap Turn on notifications.
4. Tap an agent and send "What are you working on?". It replies.
5. Open Projects, then a project's room.

Help: hello@installkosmos.com
```

## Sources checked

- Android shell and TWA: `android/app/src/main/AndroidManifest.xml`, `android/app/build.gradle`, and `android/app/src/main/java/io/kosmos/app/`.
- Canonical approved listing work and upload assets: `docs/play-listing.md` and `docs/play-listing/`.
- Real AVD evidence (device and manifest audit, not the store screenshots): `android/evidence/vc2-4132/`.
- Coordinator storage and deletion: `coordinator/src/db.rs`, `coordinator/src/account_delete.rs`, `coordinator/src/config.rs`, and `coordinator/src/lib.rs` in kosmos-relay.
- Authentication, billing, push, and logging: `coordinator/src/signin.rs`, `coordinator/src/second.rs`, `coordinator/src/stripe.rs`, `coordinator/src/push.rs`, `coordinator/src/access_log.rs`, and `deploy/caddy/Caddyfile` in kosmos-relay.
- Public policy: `https://installkosmos.com/privacy`.
- Google Play Help: `https://support.google.com/googleplay/android-developer/answer/10787469` for Data safety, `https://support.google.com/googleplay/android-developer/answer/13327111` for account deletion, `https://support.google.com/googleplay/android-developer/answer/9866151` for preview assets, `https://support.google.com/googleplay/android-developer/answer/9898843` for content ratings, `https://support.google.com/googleplay/android-developer/answer/9867159` for target audience, and `https://support.google.com/googleplay/android-developer/answer/15748846` for app access.
- Board data and sending: `engine/you.js`, `engine/federation.js`, `engine/cloudmachine.js`, `engine/feedbacksend.js`, `engine/createdbeacon.js`, `engine/backupupload.js`, `engine/fedseal.js`, `engine/fedseats.js`, `web/index.html`, `server.js`, and `coordinator/src/cloud_end.rs` in kosmos-relay.
