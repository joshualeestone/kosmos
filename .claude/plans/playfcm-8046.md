# playfcm-8046: the Play packet no longer says there is no Firebase SDK (kosmos#8046)

## Goal
docs/play-listing.md is the source Josh enters the Play data safety form from. Its crash-logs note says "no Android crash, analytics, Firebase, or telemetry SDK is present". Since the native push work, `android/app/build.gradle` bundles `com.google.firebase:firebase-messaging` (FCM only, no Analytics), so the sentence is false.

## Change
- docs/play-listing.md, Collection notes, Crash logs: say no crash, analytics or telemetry SDK is present; name Firebase Cloud Messaging as the one Firebase library, for notifications only; point at the Device or other IDs row, which already declares notification tokens; and say the privacy policy must name Google as the carrier of Android notifications before submission.

- Review round 1: the Firebase facts move out of the Crash logs bullet into their own collection note (what the app declares, the libraries it brings in, Firebase Installations' ID, what each notification carries); the permissions note says the merged manifest adds what firebase-messaging declares and that the form takes its permissions from the signed build; attestation 1 names Apple and Google for phone notifications; the Update checklist gets the privacy policy item for Google.

- Review round 2: the notification note lists every field the message carries, from `message()` and `notice_text()` in the coordinator; the merged-manifest permission is marked as reasoned.
- Review round 3: the Device or other IDs row names the Firebase installation ID and the token as created on the phone and sent to Google, so the collection note's cross-reference is true of the row; the unchecked sentence comparing the iPhone fields is removed.
- Review round 5: the Google privacy item moves below the live-form item and gates only the native app's submission, so the live form waits only on the item it waited on before; the Firebase lines say they apply from the native Android app on; the field list says data fields beside the token.
- Review round 6: the Firebase note tells the owner to read the full library list from the signed build; the native-app checklist item names the two places it changes.
- Review round 7: the Crash logs bullet says no telemetry SDK is declared, and names the event transport `firebase-messaging` brings in, marked reasoned; the Device or other IDs row names the same libraries as the collection note.

## Sources
- `android/app/build.gradle` lines 175 to 177: firebase-bom and firebase-messaging, with the comment "FCM only (no Analytics)".
- `coordinator/src/fcm.rs` `message()`, `coordinator/src/push.rs` `notice_text()`: the fields an Android notification carries.
- docs/play-listing.md, Device or other IDs row: "notification tokens are stored by coordinator/src/db.rs".

## Out of scope
The privacy page itself (the website repo, held for Josh), and every other packet answer.
