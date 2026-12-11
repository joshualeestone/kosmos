# Own rooms sealed from the first share (kosmos-relay#998, part one)

## What finished looks like

A project shared between a person's own computers is sealed end to end from the first code: the computer that
shares it makes the room's key before it records the room, every own code it hands out is the sealed kind
(version 2), and a computer only reads or posts there once it is let in and holds the key. A project shared
that way before this change gets no more codes into its old room: it says so once, in its own room, and its
settings offer Share it again, which moves it to a NEW sealed room. An older Kosmos never ends up in a sealed
room unsealed without anybody seeing it.

## Decided (Splinter, on the card)

- Part one now. Part two (moving old rooms without the person) NOT now: old rooms get one honest line and the
  way to share again. Part two only if the count of accounts with such rooms is above about ten.
- Words: never more than "cannot read your messages". The relay still sees which computer posts, when, and how
  much; inviting another person still sends the project's name and description.

## Changes

- `engine/federation.js`
  - `ownCode` makes the room key first (`makeRoomKey`), then records the owner link with `selfShared`,
    `sealedOwn` and `sealed`; a failed link write puts the room state back as it was.
  - The first key is numbered by the time in seconds, so a key made again after this computer lost its record
    is always newer than any key the others hold, and they ask again (`fedseats` own rejoin).
  - Versions 1 and 3 (unsealed rooms) are no longer made, and `verify` refuses them as "made by an older
    Kosmos". An earlier accepted version 2 check no longer needs protecting from a later unsealed one.
  - `ownCodeRefusal` keeps `sealed-waiting` only for rooms sealed for guests (a key made there would be one
    the guests do not hold), and adds `before-sealing`
    (owner of a room shared before this change) and `before-sealing-other` (a computer that joined one).
  - `ownCode(..., { again: true })` on `before-sealing`: a new ref and a new key; the old room's state is
    forgotten here. Copies on other computers stay where they are, with their line.
  - `beforeSealingUntold` / `markToldBeforeSealing`: the once-only room line.
- `server.js`: the own-code route says why and takes `again`; on a share again this computer's seat leaves the
  old room. Joins by own code are always sealed. The once-only line is written at start, before the seats.
- `web/index.html`: Share it again on the project's settings, shown only for `before-sealing`; the section's
  hint no longer says the project cannot also be shared with people (a sealed own room can be), and promises
  nothing about sealing, since an old project's settings show it too.

## Tests

- `engine/federation-ownsealed-998.test.js` (new): a copy of the pre-#4658 reader cannot read any code this
  Kosmos makes (first share, share again, forwarded), with a control that it reads version 1; a share again
  makes a new room with its own key; a failed share again leaves link and room state as they were (fails
  with the restore removed); the once-only line goes to old own rooms only, once.
- `engine/federation-owncode-4649.test.js`, `server.federation-3311.test.js`: rewritten for sealed-only codes.
- `engine/fedseats-rotation-5191.test.js`: `makeRoomKey` and `ownCode` are listed as room-state writers, with
  why neither is a rotation.
- `docs/browser-checks/render-owncode-4649.js`: the old-room line and Share it again, Chromium and WebKit.

## Before the PR

- Wire proof: done, iteration 5 below. Cases not run here are recorded on the card.
- The count of accounts with old own rooms: read (on the card); part two stays unbuilt.

## Weakest premise

That every computer which can read a version 2 code also refuses to post before it holds the key. That has been
true since #4658's sealed own join; the copied old reader covers only the Kosmos before it.

#### Iteration 0

Plan written before review.

#### Iteration 1

Blind review (opus): no blocker, nine points, all taken:
- A computer waiting in an old room by a version 3 code was read as sealed; now it is `before-sealing-other`.
- An owner room with outside guests from before invites were sealed now gets `guests-before-sealing`: no
  key under the guests and no share again that would leave them behind.
- The settings hint no longer promises sealing on every project; the room line names the two presses
  (Add your other computer, then Share it again).
- The share-again note says only that this computer left the old room.
- The once-only line skips a link that is not the project's own (`fedseats.linkFor`) and marks only a line
  that was written (`tellBeforeSealing`, tested with stubs).
- Share it again stays on screen after a network failure; reset re-enables it.
- New tests: the share again stops the old seat, the waiting version 3 case, the guest-room refusal, and
  the stale-link and unwritten-line cases. The stop test and the waiting case each fail with their fix
  removed.

Known and kept: a crash between the key write and the link write on a share again leaves a new key
beside the old link; no code goes out (still `before-sealing`), and the next share again replaces it. A
key made by an own code before any guest means the owner's room no longer gets the first-guest sealed line,
which is right: it was sealed already.

#### Iteration 2

Blind review (sonnet): no blocker. Taken:
- A sealed guest room whose guests are seated but whose key this computer lost is refused again
  (`sealed-waiting`): a new key made there is one the guests do not hold. Test, fails with the check removed.
- The old-code refusal says what to press after updating (Add your other computer), on the page and in the engine.
- A test pins that a room sealed by its first invite (seal stashed before the owner link is written) makes a
  code; it fails when `ownCodeSealed` loses its `isSealedRef` arm.
- The plan's hint line now matches the code.

Known and kept: two cases about old rooms, recorded on the card with why.

#### Iteration 3

Blind review (opus), runtime path traced with probes: first code, owner seated alone, joiner let in and
given the key, rotation after. No blocker. Taken:
- A guest room whose room record was lost read as never invited and got a new key under its guests. Now
  any sign of guests (the ref's seal, `guestsSealed` which every sealing invite now writes on the link, a link
  sealed without an own share, seated peers) keeps `sealed-waiting` when this computer has no key. This puts
  back main's behaviour for a guest room with no guest in yet. Test fails with the check removed.
- Share again words now say the new code makes a new copy on the other computers, and to remove the old one.
- The start-up line skips a project that no longer exists.
- `fitsSealed` measures with the largest epoch, since a first key is numbered by the time.
- Comments corrected: the clock assumption in `makeRoomKey`, and `sendRotates` sending a first own key.

Kept: a share again drops posts the old seat still held, silently (fedseats.stop); the owner's held-post line
for a lost own key names invites. Both are rare and worded elsewhere.

#### Iteration 4

Blind review (sonnet), every owner link state traced: no blocker. Taken: each sign of guests (`guestsSealed`,
seated peers) now has a test of its own on an own-first room, with a control that has neither; the
sealed-waiting words no longer say "again". Kept: an own-first room with an unredeemed guest invite and a lost
key waits for a guest, as main does for every guest-sealed room.

#### Iteration 5: the wire proof

`tools/fed-own-e2e.js` now takes a third computer of the same account (D), allowed on the account and never let
into the room, and seats a raw connector as D in the room (step 6w). It records every line the relay hands it.
The harness searches those lines, and every base64 or base64url run in them decoded twice, for each posted text
and for each half of it.

- Sealed run (this branch, local coordinator and relay built from relay main): 65/65. D sat in the same room,
  received 5 sealed envelopes for 4 posts, and found none of the posted texts. A's first post did not reach B
  before B was let in; B's post was held, then arrived after the let-in; A's next post arrived on B.
- Control (the same harness on current main, `FEDPROOF_EXPECT_PLAIN=1`): the listener must find every posted
  text there, which shows it can see a text that is on the wire. Result: 65/65, all 4 posted texts found.

Step 4c waits 615 s before B signs in: a computer answers one new computer every 600 s (`ANSWER_EVERY_SECS` in
the tunnel's pairing, a bound on code guessing), and a new computer always asks the account's oldest one. The
watchdog is 32 minutes for that.

#### Iteration 6

Blind review (opus), the whole branch, last round: no blocker. Taken:
- The listener's control counted every `"ct"`, and key frames carry one too: it now counts only post envelopes
  (`{v, epoch, nonce, ct}`, no `t`). Rerun: 65/65, 4 post envelopes for 4 posts, none of the texts found.
- The held post now carries a random part, like the others, so its halves cannot match the run id alone.
- The listener leaves after step 6w, so the later seat counts see only A and B.
- The note reads "so our relay can read its messages".
