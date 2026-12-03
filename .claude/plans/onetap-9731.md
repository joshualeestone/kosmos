# onetap-9731: one-tap Allow on the board (kosmos#9731 option 1)

Josh 12-02 16:53: "one tap, no code". Each computer shows "Your new iPhone signed in with your email and phone.
Allow?" and one tap allows it. Remote Allow from another computer (0.8.42) still works. Auto-allow on Kosmos+'s word
is NOT built. Design: kosmos#9731 comment 7368811835.

## Done when
- A phone or browser row whose snapshot says `phone_confirmed: true` reads "Your new <kind> signed in with your email
  and phone. Allow?", shows no code and speaks none, and Allow is ready.
- Its Allow sends the same body as today (shown_code included). Review 1: a phone's code never reached the tunnel;
  shown_code is read only by the remote-Allow stale-sheet guard (server.js remoteAllowCheck), which stays, worded for
  a card with no code (allow_code_changed / allow_no_code keep their codes, new sentences).
- Without the mark (an older tunnel or Kosmos+, an email-only or authenticator sign-in) the card is today's.
- A device already turned away (denied_at, review 7), a computer joining, a former computer (code_wait), a code check and a cloud machine never take the one-tap card,
  whatever the row says. The sentence uses fixed words (iPhone / browser / device), never the device's own name.

## Pieces
- engine/remote.js pendingDevices: `phone_confirmed`, a JSON true on a phone or browser row only; cleared for a cloud
  row and a minted computer: row.
- web/index.html askRows render: `oneTap`; the sentence; no askcodebig; no code in Allow's spoken name;
- A refusal on a one-tap card (a tunnel code_* tag, or the remote Allow's allow_code_changed / allow_no_code by tag) reads "This request changed. Look at it again, then press Allow if it is yours.", and the list is read again (on any card: deliberate, the row has changed).
  Review 10: both stale-sheet tags, since the server words them from its own newer row; while Allow is held the
  sentence does not ask for it.
- Writer: kosmos-relay phoneok-9731 (Kosmos+ records it at signin/second and on a phone enrolment; the tunnel carries
  it into pending.json). Until that ships, nothing here changes on screen.

## Weakest premises
- The mark is Kosmos+'s word, and it drops the eye check of a code derived from the device id (match_code), not a key
  proof. That eye check was the ONLY check of a phone's code at a computer: nothing mechanical checked it. The tap on
  the person's own computer is still what admits anyone. Josh accepted this for option 1.
- Review 4: "iPhone" in the sentence is the device's own name matched exactly, the same trust card 9670 already gives
  it; the vouching part (email and phone) is Kosmos+'s mark, not the name. A tunnel code_changed may still hold Allow
  for up to a minute (holdAllow), as on the ordinary card.
- Review 9: "turned away" (denied_at) is each computer's own record, so a device refused on one computer can still
  show the one-tap card on another until that one refuses it too. A phone browser that is not named exactly "iPhone"
  reads "Your new device".
- Deferred (review 1 and 5 NITs): the re-ask line and Not me on a one-tap card still give the email-password advice; the phone was used too.
- Under the board-v2 marker phone rows are not offered at all (typed-code Allow, kosmos#6590). Nothing writes the
  marker outside tests today; when it ships, the one-tap must move to that flow (follow-up).

## Not here
- The phone's own words while it waits (Mona's SignInView / SignInLogic): told separately.
- Option 2 (computers vouching), after this.
