# signout-8046: a Kosmos+ page's sign-out ends the app's session (kosmos#10662, part of #8046)

Side branch on bridge-8046 (e03f46d9c6), side PR into android-shell-8046 after bridge-8046, merged by Liu Kang
(m9425, m9428). Rebased onto android-shell-8046 371286c82e once bridge-8046 merged as #10674 (shellfix as #10669).

## Finished when
- On a device (5590 or 5600, test account only): sign in, sign out on the board's Settings (View account, Sign out),
  then reload and relaunch: still signed out.
- Unit tests: the store is cleared, push is stopped, and nothing writes the token back after a sign-out.

## What (the iPhone's PushNotificationManager.take, ContentView signedOut / onAbandoned)
- signin/AppSession.kt: a page sign-out (Sign out, a 401, Delete account: each posts a null token) of a session the app
  holds stops push for it (FirebasePush.stop: unregister, then delete the token), clears the sealed store, clears what is
  kept for the account (chats, drafts, fetched files, the Macs' WebView cookies) and remembers the session as forgotten
  for this launch. A page sign-in as another account is kept as the native sign-in keeps one; the same session does
  nothing; a forgotten session is refused, so the page's restore() cannot hand it back.
- MainActivity: the bridge's messages go to AppSession; a sign-out sets the held session to none, so the native sign-in
  shows. The board's start scripts carry the forgotten sessions (the existing forget script).

## Decisions
- Ported as the iPhone has it: no new server call (the page ends the session on Kosmos+ itself).
- Cookies: the iPhone deletes its kept Mac session; on Android that session is the WebView's cookie, so all WebView
  cookies go (nothing else the app needs lives there: the Kosmos+ session is in the store and the page's own storage).

## Weakest part
The forgotten list lives for this launch only, as on the iPhone: after a relaunch a page that still held the old session
could offer it again. The page removes its own copy before it posts the sign-out, so this needs the page to have failed
that step.

## What would change my mind
A device run where relaunch shows the board signed in, or where the page's sign-out arrives before its own storage is
cleared.
