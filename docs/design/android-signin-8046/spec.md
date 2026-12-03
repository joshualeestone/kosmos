# Android native sign-in: design spec (kosmos#8046)

Design only. This is what the Android app's sign-in looks like and says, screen by screen, so it is built to this
rather than invented. It is the iPhone sign-in of kosmos#9727 (Josh, 12-02 15:53) and the two-computer Allow of
kosmos#9670, done the Android way in Material 3 with the Kosmos colours.

Mocks: `shots/<screen>--light.png` and `--dark.png` (Pixel 9, 412 x 915 dp), drawn from `mocks.py`
(`python3 mocks.py > mocks.html`, then `shoot.js`). The type in the mocks is a stand-in; on the phone it is the
system font (Roboto).

## What changes from the branch today (android-shell-8046, NativeSignInScreen.kt)

| Today | This spec |
|---|---|
| A white card in the middle of a cream screen | No card: the screen itself, title left-aligned, as on the iPhone |
| Gold filled button | Ink filled pill (white in dark); gold stays the accent (the dots, the Try again of an unreachable board) |
| "Use a different email" as a gold text link | Every action is a pill: filled for the main one, outlined for the rest. No text links. |
| One plain code field | Six boxes over one field (below) |
| Light only | Light and dark, following the phone's setting |
| Back is the system back only | A top app bar with the back arrow on every step after the first, and the system back does the same. Never a close X. |
| Fallbacks go to the coordinator's web page (`onWeb`) | No web page. Each fallback is a native answer (screen 14 and the table at the end) |
| No "New to Kosmos?" | Screens 3 and 4 |

## The whole look

- **Colours** (the iPhone's Palette pairs, light / dark):
  ground `#faf9f7` / `#0c0d0f`; surface (code boxes, list card) `#ffffff` / `#17191c`; ink `#14161a` / `#f5f5f4`;
  secondary text `#4a4f57` / `#a9adb3`; footnote ink at 61% / 49%; lines `#e3e1dc` / `#2a2d31`; field outline
  `#cfcac0` / `#3a3e44`; error `#b3261e` / `#ff8c82`; gold dots `#d6a62e` / `#e3b341`; the Allowed tick `#2f57c4` /
  `#9ab6ff`. Map them into a Material 3 `ColorScheme` (light and dark) so no default purple or blue can show through:
  `primary` = ink, `onPrimary` = ground, `outline` = field outline, `surface` = surface, `error` = error.
- **The ground** carries the same scattered gold dots as the iPhone sign-in, faint, behind everything.
- **Title**: 30 sp, semi-bold, left-aligned. **Body**: 16 sp in secondary ink. **Footnote**: 13 sp.
- **Buttons**: Material 3 `Button` (filled) and `OutlinedButton`, full width, 48 dp tall, the default fully rounded
  shape. Two side by side share the row equally. A label that wraps keeps both the same height.
- **Fields**: Material 3 `OutlinedTextField` with a floating label; the focused outline is ink, 2 dp; an error turns
  the outline and label to error colour, with the sentence as `supportingText` under the field.
- **Loading**: the Kosmos dots (`SweepDots`), never a Material progress spinner.
- **Content** sits in the vertical middle on short steps, and starts under the app bar on steps that bring the keyboard
  up (codes), so the keyboard never covers the main button (`imePadding`).
- **Back**: a `TopAppBar` with only the navigation icon (arrow back, content description "Back"), no title. Screen 1
  has no bar: there is nothing behind it. The system back and predictive back go to the same step the arrow does.

## Screens

**1. Sign in to Kosmos+** (`01-sign-in`). Opens whenever the app has no session; a sign-out lands here too. There is
no signed-out board behind it.
- "Sign in to Kosmos+" / "Use the email address of your Kosmos+ account. We will send you a six-digit code."
- Email field, keyboard type email, IME action Send. Filled: **Send code**.
- Under it, one row of two outlined pills: left **Use a passkey** (Credential Manager; only when Kosmos+ offers
  passkeys) or **Sign in with a password** (only while App Review's window is open), right **New to Kosmos?**. With
  no left pill, the left half stays empty and New to Kosmos? keeps the right half (`14-unreachable`), so it never
  jumps when one appears.
- When Kosmos+ names a company for the address: a third outlined pill under the row, **Sign in with your company's
  account**, which opens the company's page in a Custom Tab (the system's browser sheet, like the iPhone's system
  sheet; not a WebView in the app).

**2. Check your email, the code** (`02-code`). "We sent a six-digit code to **ada@example.com.**"
- **Six boxes** (58 dp tall, 12 dp corners, 8 dp apart, monospace 26 sp semi-bold) drawn over **one** text field:
  a `BasicTextField` whose `decorationBox` draws the six boxes from its value. So a paste of the whole code fills all
  six, Gboard's copied-code suggestion fills all six, backspace walks back, and TalkBack reads one field, "Six-digit
  code". Keyboard type number. Keep only the first six digits of whatever arrives ("Your code: 482 913" becomes
  482913). The box the next digit goes in has the 2 dp ink outline. The field is focused when the step opens, so
  the keyboard is up without a tap.
- Filled **Sign in**; outlined **Send the code again** (then "Sent again." under the address, announced to TalkBack);
  the footnote "No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a
  Kosmos+ account."; outlined **New to Kosmos?**.
- Back returns to screen 1 with the address kept.

**3. New to Kosmos?** (`03-new-here`). Nothing is created on the phone.
- "New to Kosmos?" / "Kosmos runs your agents on a computer, so you set it up there first. Type your email address
  and we will send you the steps."
- Email field (filled in from screen 1 if typed there). Filled: **Email me the steps** (POST /v1/setup-email).

**4. Check your email, steps sent** (`04-steps-sent`).
- "We sent the steps to **ada@example.com.**" / "Open the email on your computer and follow it there. Then come back
  here and sign in."
- Filled **Sign in** (to screen 1, address kept); outlined **Send again**; footnote "No email yet? Check the address
  for a typo, and look in spam."
- A 429 from either send turns both send pills off for its `retry_after_secs`.

**5. Second step, the code** (`05-second-code`). "Type the code" / "Type the six-digit code we texted to ••• 0123. It
is good for ten minutes." (The authenticator version names the app instead.) The same six boxes; filled **Confirm**;
outlined **Use a different number** (texts only).

**6. Set up a second step** (`06-second-setup`). The copy is the iPhone's (`SignIn.setupWords`). Filled **Set up an
authenticator app**; outlined **Use text messages instead** when offered. "Add your key" follows: outlined **Add to
my authenticator app** (opens the `otpauth:` link), the key in monospace groups with an outlined **Copy** pill, then
the six boxes.

**7. Your mobile number** (`07-phone`). Phone field, keyboard type phone; filled **Text me a code**. A refusal from
Kosmos+ shows as the field's error ("The number needs the country code, like +12145551234."). The phone keyboard must
never cover Text me a code.

**8. Agree to the terms** (`08-company-terms`). Only when a company's sign-in needs the account made first. A Material
3 `Checkbox` with "I agree to the Terms of Service and Privacy Policy." The two names are underlined ink and open in a
Custom Tab. Filled **Continue**. Tapping Continue unticked says "Tick the box to agree to the Terms of Service and
Privacy Policy." under it.

**9. Allow this phone on your computer, one computer** (`09-allow-one`). The match code first, monospace 34 sp bold
with 4 dp letter spacing, read by TalkBack digit by digit; then "On Studio" when the computer is named; then "Your
computer is asking whether to let this phone in. Allow it there if it shows this code."; the dots with "Waiting for
your computer"; outlined **Continue to the app**.

**10. Allow this phone, two or more computers** (`10-allow-two`, kosmos#9670). An outlined phone icon, "Allow this
phone", the code, "Each computer asks once. Press Allow on it if it shows this code.", then a list on a surface card,
one row per computer (60 dp, divider between):
- leading: the dots while it is asking, a filled tick when allowed, an X when it said no, a computer outline otherwise
- name (16 sp semi-bold), and under it the state: "Press Allow on Attic." while asking, otherwise "Allowed",
  "Offline, ask later", "Not answering, ask later", "Skipped" or "Said no"
- trailing, only while asking: a plain ink **Skip** button with a 48 dp touch target ("Skip Attic" to TalkBack); the only unboxed button, as on the iPhone, because it sits inside a row
- under the list: filled **Continue** once one has allowed (**Done** when every one has answered); while none has,
  outlined **Continue to the app**; when all are done and none allowed, "None of your computers has allowed this
  phone yet. You can ask them again later in Settings, Kosmos+." with filled **Ask again**.

**11. Set up your computer, no computer yet** (`11-set-up-computer`). The iPhone's copy with the person's address in
it. Filled **Send the link to your computer**, which opens the **Android share sheet** (`12-share-link`,
`Intent.ACTION_SEND`, text "Install Kosmos on your computer" and installkosmos.com). Then the dots with "Waiting for
your computer to sign in. This screen moves on by itself.", and outlined **Continue to the app**.

**13. Your computer said no** (`13-said-no`). The iPhone's two versions (said no; asking again, with the dots).
Outlined **Use a different email**. No Continue that leads to a web page.

**14. Errors on a step** (`14-unreachable`). Every refusal shows on the step it belongs to, as the field's error or a
line in error colour under the main button, never a new page. The words are the iPhone's (`SignIn.*` in
`ios/Kosmos/SignInLogic.swift`), with "iPhone" read as "phone" and the App Store as Google Play.

## The fallbacks, each answered natively

| Today (web page) | Here |
|---|---|
| A company sign-in needs the terms | Screen 8, then the company's Custom Tab again |
| Second step not set up | Screens 6 and 7 |
| The device key is refused or not kept | Screen 1 with its error: "...Send a new code to try again." / "This phone could not keep its sign-in key. Check that it has a screen lock set, restart it, then try again." |
| An answer this version does not know | Screen 1 with "Kosmos+ answered in a way this version of Kosmos does not know. Update Kosmos from Google Play, then try again." |
| A company with no sign-in page | Screen 1 with "Your company's sign-in page could not open on this phone. Try again in a minute." |

## Decided (my call, overturnable)

- **Ink pills, not gold.** The iPhone sign-in Josh approved uses ink pills (white in dark) with gold kept for the dots
  and the board's one gold action. The two apps look the same that way. Rejected: keeping the branch's gold filled
  button. **Weakest premise:** Josh may want Android's buttons gold; it is one colour in the scheme.
- **No card.** The iPhone screens sit on the ground, not in a card; same here.
- **Custom Tab for a company's own page** is the system's, like the iPhone's sheet, so it is not the "no web view"
  the card forbids. Rejected: a WebView in the app (that is the web view the ruling removes).
- **Dark follows the phone**, as on the iPhone. The branch is light only today.
- **The six boxes are one field**, never six fields: six fields break paste, the keyboard's code suggestion and
  TalkBack.

## Not in this spec

Building it, push, and anything after sign-in (all on kosmos#8046). The words "Kosmos+" and the screen order follow
the iPhone; when the iPhone copy changes, this file should follow it.
