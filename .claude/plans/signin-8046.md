# signin-8046: Android native sign-in screens (kosmos#8046), the rest of the spec

Branch off android-shell-8046 at 2237ee456a (screens 1 to 4, 9, 11 and 13 were built there). Merges into
android-shell-8046 by PR, like push-8046. Spec: docs/design/android-signin-8046/spec.md on androidsignin-8046.

## Done when
- Screens 5 to 7 (second step's code, authenticator setup, texts and the mobile number) work from the reducer, with
  the iPhone's words and refusal rules, and are pinned by unit tests.
- No sign-in answer reaches a web page: Screen.Web is gone, each case is said on the email step.
- A company's own sign-in opens in a Custom Tab (only Kosmos+'s own begin path), its return is spent at verify, and a
  first company sign-in agrees the terms on screen 8 and sends the version.
- App Review's password pill shows only while the review door is open.
- The gold dots sit behind every step; pills wrap instead of cutting a label.
- Back is one pure function, pinned.
- The full Android unit suite passes and the debug app assembles.

## Not in this branch (recorded on kosmos#8046)
- The App Link that brings the company page back (manifest + MainActivity, the shell owner's files), with companyReturns = true and configChanges.
- Screen 10 (two or more computers): needs a native board connection to each computer.
- Passkeys: androidx.credentials (build.gradle) and get_login_creds in the relay's assetlinks.

## Weakest premise
No screen has run on a phone (no emulator while Josh is active): layout is reasoned, not seen.
