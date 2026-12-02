# kosmos#9615 (b) slice 2: "Set up your computer" (Mona Lisa, 2026-12-01)

Branch setupcomputer-9615, on iossignup-9615 (slice 1, c532c56bbc). Branch only, no PR (Splinter 12:56; after the
0.8.41 pin, and after slice 1). Card item 6.

## Agreed with Angel (m8139 -> m8140, 12:58)
- One screen for sign-up and sign-in: the Allow step with no computer (`.allow(matchCode: nil, hasComputer: false)`).
  hasComputer comes from the sign-in answer's `addresses`, which is kosmos-relay `open_addresses`: every computer the
  account has registered (`macs_for_account`, no last_seen filter) minus those held. Measured in signin.rs/db.rs on
  relay origin/main: an asleep or offline computer stays listed, so "Set up your computer" is never said to someone
  who already has one (Angel's condition for one screen).
- Link: https://installkosmos.com/#install (both downloads; never /setup, the raw script; never a Mac-only .pkg).
- Weakest premise (Angel's): the install page's top bar links Kosmos+, which sells. One hop, nothing about buying in
  the app. If App Review objects, the fix is a plain download page on the site (Angel's), not this screen.
- "this iPhone can reach them" holds because a new account gets full access; commented beside the string.

## Done when
A person with a new account (or any account with no computer) sees what a computer is for, can send the install link
to it from the phone, and the screen moves on to the Allow code by itself when the computer registers. Nothing on it
sells.

## Built
- SignUpLogic.swift: the words (setupTitle, setupWhat(email:), sendLink, sendLinkMessage, setupWaiting; setupMovesOn merged into setupWaiting in round 3)
  and installURL.
- SignInView.swift: the no-computer branch of `.allow` shows them, a ShareLink for the install link, the waiting dots.
  Moving on is watchAllow's existing one-way switch (pending + a computer -> the Allow code). "Continue to the app" stays.
- SignInUITests.swift: its no-computer detector reads the new title.

## Proven
- run-signup.sh 115/115. Two broken copies fail: the old screen (3 checks) and a selling word (2 checks).

## Angel's review (m8153, 13:10): approved, no blocker or warning
- Nit taken: setupWhat trims whitespace AND newlines (a pasted address ending in a newline is still named).
- Her question, answered from the code (reasoned, not yet run): "moves on by itself" holds only while the app is
  alive. A fresh launch with a stored session opens the tabs, not this screen (ContentView.startsSignedOut is
  `SessionKeychain.live.load() == nil`). The no-computer state then shows on the Account page only, in its older
  words (Account.noComputerHead/How) with no link. The session does not run out meanwhile (365 days, relay
  config.rs SESSION, per Angel). So the Account page's no-computer block now carries the same share link
  (account-send-link), its own element beside the combined text. The simulator run after 18:00 should confirm the
  fresh-launch path. Proven: run-signup 117/117 (a copy without the link fails), run-account 163/163, the app builds.

## Not yet
- A UI check (DEBUG sample `nomac`): written (TextSetupUITests.testNoComputerYetSaysWhatToDoAndSharesTheLink), queued to run 12-02.
- A live run on a throwaway coordinator: a new account sees this, a computer signs in, the screen moves on.

## Review round 1 (12-02)
- The screen says where to sign in on the computer (Settings, then Kosmos+), as the Account page does: the screen moves
  on only once the computer signs in. "Moves on by itself when your computer signs in", not "is ready".
- Decided: the link stays installkosmos.com/#install (both downloads). Rejected: a separate page with no top bar, not
  built yet. Weakest premise: the site's top bar links Kosmos+; if App Review objects, the fix is a plain download page,
  and the same holds for slice 1's Terms links. Recorded on the card.
- Decided: the product's own name is not a selling word (the list checks prices, plans, purchases); written beside it.

## Review round 2 (12-02)
- "open Kosmos, go to Settings, then Kosmos+", as the Account page says it: "Settings" alone reads as the computer's.
- The wait has its own words ("Waiting for your computer to sign in"), not the Allow step's "Waiting for your computer";
  the UI test tells the two apart. "This screen moves on by itself when it does."
- Decided: the share-sheet check keeps its Copy fallback (the system sheet's element names differ by iOS version); the
  comment says when it stops proving anything. Weakest premise: a Copy control added to this screen later.

## Review round 3 (12-02)
- "Open Kosmos there (install it first if it isn't on it yet)", as the Account page puts it: a person making an account on
  the phone may already have Kosmos on the computer. The link button stays, for those who do not.
- "Then allow this iPhone there", naming the step that follows. The wait is one footnote with its promise.
- Known gap, not built: open_addresses leaves out held computers (signed in, waiting for an Allow, relay HELD_MAC). An
  existing account whose every computer is held signs in to this screen and is told to open Kosmos and sign in, which
  it has done. A new account has no computer, so sign-up never meets it. The fix would need the relay to say "held".
- Still reasoned, not measured: that a computer's sign-in turns this screen into the Allow code (the live run on a
  throwaway coordinator, as before).

## Review round 4 (12-02)
- The sentence follows the Account page's order: install only if missing, then open Kosmos, Settings, Kosmos+, sign in,
  after that allow this iPhone. The share text says "your computer" (it may be sent to oneself).
- The Account-page check reads only the no-computer branch (its `if` to the next `} else if`), not a fixed window.
- The held-computer gap is now on the card, not only here. Decided: the title stays "Set up your computer" (a held
  computer is rare and is waiting for an Allow from an existing device, which the sign-in cannot see).

## Review round 5 (12-02)
- The sentence now has the Account page's order and words ("On it, open Kosmos, go to Settings, then Kosmos+, and sign
  in with <email>. If Kosmos isn't on it yet, install it there first."); round 4's note claimed that order wrongly.
  "allow this iPhone" is dropped: the screen it moves on to says so itself.
- The Account page's comment said no download link is shown in the apps (CAN_LINK_OUT, signin.html). The share link is
  a deliberate exception, written beside that rule now: it sends the page to the computer, nothing opens on the phone.
- Decided: "This screen moves on by itself." stays. Weakest premise: it is reasoned from watchAllow, not measured;
  the card closes only after the live check on a throwaway coordinator, which would catch it.

## Review round 6 (12-02)
- Not changed, read: a full stop after the email could join the address when copied. The line is a plain Text (line(),
  no textSelection, a String so no link detection), so it can be neither copied nor tapped; the Account page's
  sentence is the same. The share-sheet fallback was decided in round 2.

## Review round 7 (12-02)
- Both phone sentences (this screen and the Account page's) now say "choose Sign in, and use <email>": the computer's
  Settings > Kosmos+ leads with "Join Kosmos+", which asks for a card (web/index.html 20805-20810), and sign-in is the
  smaller "Already have Kosmos+? Sign in". "On the computer you want to reach", as the Account page says it.
- The held-computer gap reaches the Account page's link too (sayNoComputer counts held rows as none); on the card.
- The UI test and "moves on by itself" stay as recorded (queued run; live check before the card closes).

## Review round 8 (12-02, the last of eight)
- The Account page's comment no longer claims the web page's words: the phone adds "choose Sign in", which the relay's
  signin.html #no-addr does not say yet. On the card as a relay follow-up.
- Kept, as decided before: the sentence order (the Account page's), the full stop after the email (round 6), the
  share-sheet check (round 2), the substring selling list (a false red is loud), "Send the link to your computer".
- Read, not changed: SweepDots is hidden from VoiceOver (SweepDots.swift:52), so the wait is read once.
