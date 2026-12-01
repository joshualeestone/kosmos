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
- SignUpLogic.swift: the words (setupTitle, setupWhat(email:), sendLink, sendLinkMessage, setupWaiting, setupMovesOn)
  and installURL.
- SignInView.swift: the no-computer branch of `.allow` shows them, a ShareLink for the install link, the waiting dots.
  Moving on is watchAllow's existing one-way switch (pending + a computer -> the Allow code). "Continue to the app" stays.
- SignInUITests.swift: its no-computer detector reads the new title.

## Proven
- run-signup.sh 115/115. Two broken copies fail: the old screen (3 checks) and a selling word (2 checks).

## Not yet
- A UI check (DEBUG sample `nomac`) and the share sheet itself: no simulator on this Mac before 18:00; CI or later.
- A live run on a throwaway coordinator: a new account sees this, a computer signs in, the screen moves on.
