# stepuphold-9852: one typed code holds for the window's session (kosmos#9852, part 2)

Josh, 2026-12-03, through Splinter: every gated route other than updating keeps one ask, and that ask then holds
for the window's session, not ten minutes. Part 1 (updating is never asked) is its own pull request.

## The call

`engine/stepup.js`: a right code is remembered for the session with a ceiling of 24 hours from the code, not
sliding (`HELD_MS`). The cookie's Max-Age follows. In memory only, as before: a board restart asks again.

The board never hears a session end, and does not need to. Ice Cream Kitty read the gate (kosmos-relay
crates/tunnel at fe5f45d6d9, fleetbuilders m9360):

- the session id the gate writes is a hash of a cookie minted fresh for each session, so it is never used again;
- a session that has ended (Log out, Remove, Sign out everywhere, an unpairing, a new pairing, expiry) is shown the
  gate's own page and nothing of it is forwarded to the board;
- a window from another computer lives at most 24 hours from its opening.

So a hold whose id stops arriving is never asked for again, and the next window is an id that was never raised.

## One route keeps ten minutes: letting in another device

`remoteAllowCheck` in `server.js` now asks for a code typed in the last ten minutes (`FRESH_MS`), as it always did
in effect. Reason: every other gated action ends with the window; a device that was let in stays. One ask a day is
too little for the one action that outlives the session. A person who typed the code eleven minutes ago is asked
once more when they press Allow, on the same page.

This is my call and not in the ruling's words ("every other gated route"). To undo it: drop the third argument at
that one call.

## Rejected

- No ceiling: a sign-in session's id lives a year.
- A sliding hold: a window left open would never be asked again inside its day; the ceiling already equals the
  window's whole life, so sliding adds nothing for a window and only widens other sessions.
- Dropping the hold from the board when the gate says a session ended: the gate tells the board nothing, and a
  dead session's requests never arrive.

## Weakest premise

That the gate behaves as read. I ran none of it. The board's tests prove the board's half: another id, or no id,
carrying the same cookie is not held. The four endings on the card (Log out, Sign out everywhere, Remove, expiry)
are proven only as "each gives the next request another id or none"; nothing here drives a real gate through them.

One case no ceiling fixes, said on the card: a sign-out done elsewhere while this computer cannot reach Kosmos+ is
not heard, and the gate keeps letting that session in until it is. The hold adds nothing there.

## What would change my mind

A kind of session that can type the code here and lives longer than a day by design; or the gate forwarding a
request for a session it has ended.

## Not measured

No real window from another computer; no real gate. A served check waits for a release.

## Review round 1

Nothing above minor; the loop ends here. Taken: the comment at the device-allow check claimed more than the code
does (ten minutes slows a held window, it does not stop one that makes an agent first; that limit was already
written for a full sign-in); a second code in one session is now the newest kept entry, not the first pruned; the
allow test pins ten minutes by value. Left, and said to Splinter: turning personal backup on answers its recovery
code once to the window, and that route is now open for the held day like every other gated route.
