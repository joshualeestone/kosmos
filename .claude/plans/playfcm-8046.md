# playfcm-8046: the Play packet no longer says there is no Firebase SDK (kosmos#8046)

## Goal
docs/play-listing.md is the source Josh enters the Play data safety form from. Its crash-logs note says "no Android crash, analytics, Firebase, or telemetry SDK is present". Since the native push work, `android/app/build.gradle` bundles `com.google.firebase:firebase-messaging` (FCM only, no Analytics), so the sentence is false.

## Change
- docs/play-listing.md, Collection notes, Crash logs: say no crash, analytics or telemetry SDK is present; name Firebase Cloud Messaging as the one Firebase library, for notifications only; point at the Device or other IDs row, which already declares notification tokens; and say the privacy policy must name Google as the carrier of Android notifications before submission.

## Sources
- `android/app/build.gradle` lines 175 to 177: firebase-bom and firebase-messaging, with the comment "FCM only (no Analytics)".
- docs/play-listing.md, Device or other IDs row: "notification tokens are stored by coordinator/src/db.rs".

## Out of scope
The privacy page itself (the website repo, held for Josh), and every other packet answer.
