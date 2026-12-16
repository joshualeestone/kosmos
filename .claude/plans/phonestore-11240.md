# phonestore-11240: Settings says where to get the phone app (kosmos#11240)

## Done when
Settings > Notifications > Phone notifications says the Kosmos app is in the App Store and Google Play, links to both,
and still says notifications need the app on the phone. No sentence there says the app is in testing.

## Decisions
- "Get the Kosmos app from the App Store or Google Play. Until it is on your phone, notifications will not reach your phone."
  Both listings were read on 2026-12-16: Apple's lookup answers for id 6824041543, and Google Play answers 200 for
  io.kosmos.app where a made-up id answers 404. Josh said on 12-12 that both apps are out (#10934).
- The two addresses come from the page's existing constants through plusStoresPaint, so each is written once.
- The links use .xlink, the page's style for an outside link in a paragraph. Without it they were the browser's dark
  blue, which cannot be read in dark mode (seen in the first pictures).
- The paragraph's id changes from phone-notify-testing to phone-notify-app, since it no longer speaks of testing.
- Inside the iPhone app (html.kapptabs) the sentence is hidden, as the store badges already are: the person has the app,
  and Apple's rules (App Review 2.3.10) keep another platform's name out of an iOS app. Found by review 1. The Android
  app does not mark the pages a computer serves, so it still shows the sentence there; harmless, and the same as the badges.
- Rejected: store badges. The Kosmos+ pane has them, and an App Store badge already sits in the corner of this screen.
- Weakest premise: that everyone can get both listings. A country where one is not sold would see a store page saying so.
