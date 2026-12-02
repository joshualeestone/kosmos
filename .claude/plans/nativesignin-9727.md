# kosmos#9727: iPhone sign-in fully native, and no account made on the iPhone

Branch nativesignin-9727. Stacked on #9715 (iossignup-9615) and #9723 (setupcomputer-9615), which do not merge
on their own: Josh decided 12-02 15:53 that the iPhone app makes no account. This PR replaces both.

## Done when (Josh's walk notes on #9727, and his 15:53 decision)
1. Sign-in screen: no blue links. Left an outlined pill ("Sign in with password" only in App Review's window,
   "Use a passkey" when Kosmos+ offers passkeys, else empty), right "New to Kosmos?". One height.
2. "New to Kosmos?" is one native screen: set Kosmos up on a computer first, an email field, "Email me the steps"
   (POST /v1/setup-email, kosmos#9732), then "Check your email" with Sign in, Send again and Back. No account,
   no price, no link out.
3. No web view anywhere in sign-in. A company's first sign-in asks for the terms on a native step.
4. Back on every step, pinned top left, never Close. After a session was issued, Back lets go of it.
5. Signed out always shows the native sign-in; the Agents tab's signed-out state is unreachable.
6. Light and dark phone shots on the card before merge.
7. Six-digit codes are six large boxes over one oneTimeCode field; paste and autofill fill all six.

## Done
- SignInLogic: Step.newHere and .stepsSent; .web removed; .companyTerms; Back mapping; typedCode; otherWay.
- SignUpLogic: setup-email request and answers (202, 400, 429 with optional retry_after_secs, else unreachable);
  native sign-up and the item-8 storefront screen removed.
- SignInView: the row, the six boxes, the pinned Back inset, New to Kosmos?, Check your email, company terms.
- ContentView, AgentsView, PushNotificationManager: signed out always returns to native sign-in.
- Logic tests (main, signup) and UI tests (TextSetup, BoardHandoff).

## Release order
kosmos#9732 (relay /v1/setup-email) must be served on prod before this build ships, or "Email me the steps"
says Kosmos+ could not be reached.
