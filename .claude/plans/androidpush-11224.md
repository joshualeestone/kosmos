# androidpush-11224: a page sign-in registers the phone for push (kosmos#11224)

## What is true on main
Both gaps on the card closed with the native shell (bb3566cd43, #10662 and #10663): a Kosmos+ page's sign-in reaches
FirebasePush.start, and its sign-out reaches FirebasePush.stop. No app code changes here.

## What changes
- `PageSignInPushTest`: the page's message through the app's own bridge, session and push lane to a registration, and a
  sign-out to an unregistration. Nothing covered that chain, or the lines that start and stop push.
- `android.yml`: the new suite is in the list that must have run.

## Weakest premise
Three lines of the app's wiring are repeated in the test rather than run, and their source text is pinned: the two that
start and stop push here, the one that takes the page's message in SessionScriptsWiringTest.

## Not covered
A real push on a phone: it needs the Firebase settings file (#8046).
