# privacylabel-own: the own-computers room exception in ios/store/privacy-label.md

Reported by PigeonPete for Splinter, 12-11 12:32.

## Finished looks like
- "Not collected" says: the phone's trip to the person's Mac stays end to end encrypted; a project shared only between the person's own computers is not sealed end to end on its way between them (Kosmos says so in the room); the relay passes those messages on and stores nothing; so they are not collected by Apple's test, and only the wording changes, not the ticks.
- Open item 4 (federated room messages) is settled to match.

## Decided
- Cite the code for every claim: server.js:30210, engine/fedseats.js:1068, engine/federation.js (sealed, sealedOwn), kosmos-relay crates/relay/src/federation.rs and serve.rs read at 37809e72b8.
- The Kosmos Cloud question (Emails or Text Messages, Photos or Videos, Audio Data, Name) is a separate decision on Josh's App Store page; not in this change.

## Verified
- ios.privacy-manifest-7352.test.js: 7/7.
