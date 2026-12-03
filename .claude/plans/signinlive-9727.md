# signinlive-9727: a hand-run check of the iPhone sign-in against the real server, with no simulator (kosmos#9727)

## Why
The typed sign-in walk (`ios/tools/ui-signin.sh`) needs a simulator, and no simulator may start while the person who
runs this computer is at it. Build 83 needed proof that the app's sign-in conversation works against the real
Kosmos+ sign-in server today. Asked for 2026-12-03 12:45: "build that as a hand-run check".

## What finished looks like
One command, on a Mac, with no simulator: it sends what the app sends, reads each answer with the app's own code, and
prints PASS only when a real sign-in worked, a wrong token was refused and the app's sign-out ended the session.

## What it is
- `ios/tools/signin-live.sh`: the wrapper. Takes `--email`, `--totp <secrets-map target>`, `--code-cmd`, `--origin`.
  Compiles `ios/Kosmos/SignInLogic.swift` and `AccountLogic.swift` with the program below (`-Onone`).
- `ios/tools/signin-live/main.swift`: start, the emailed code (through the code fetcher), verify signed with a device
  key made for the run, the authenticator step, one question with the session, the same question with the token one
  character off (must be 401), the app's sign-out, and the session refused after it.

## What it proves, and what it does not
- Proves: the server accepts the app's request bodies and device proof, and the app's own reading of each answer
  ends signed in. It caught a wrongly filed authenticator on a test account in a minute, before simulator time was
  spent on it (2026-12-03 13:28).
- Does not prove: any screen, typing, or the keychain. `SignInClient.swift` needs UIKit, so the requests are rebuilt
  here in its shape (same paths, headers, no cookies, no redirects, 15 s). The User-Agent is this Mac program's.
- Never run by CI: it sends a real email and signs in to production with a test account.

## Decisions I made
- A sign-in that skips the authenticator is a FAIL. Rejected: accepting accounts with none. The script requires an
  authenticator target, and a skipped second step is the fault this check should catch.
- The control changes a middle character of the token's last part to another character that part already holds.
  Rejected: the first character (only tests the prefix) and the last (base64 padding bits can make it the same token).
- Sign-out must answer 2xx here, though the app also takes 401 as signed out: the session was just shown working.
- Messages say whose failure it is where that is known (the fetcher, the email, this Mac offline, a 429, a 5xx) and
  leave it open where it is not. Weakest premise: a refusal at verify or the second step is worded "the app's, unless
  the code was old or used", which still needs a person to run it once more to tell.

## Not done
- The fetcher's `anchor` call has no time limit; a signal ends it. The fetcher's own child programs are not stopped
  with it and end at their own deadline (up to about 3 minutes, read-only).
- A run stopped by a signal leaves its session signed in on the test account.
