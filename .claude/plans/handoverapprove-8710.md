# handoverapprove-8710: the admin approves a hand-over on their own computer (kosmos#8710 slice 5b-2)

## Why

A hand-over (a member leaves; their agents move to whoever takes over) starts in the console, but it moves nothing until
one of the company's admins signs the start with the admin key that lives on their own Mac (kosmos#8764, #8819). The
signing code exists (engine/handoversign.js) and nothing on the board uses it. This slice is the screen that does.

## Pieces

- `engine/handoverapprove.js`
  - `pending({org})` asks the coordinator's POST /v1/mac/org/handover/pending (kosmos-relay handoverpending-8710) and
    keeps only rows that are what the route promises (id shape, this org, two different accounts, 1 to 50 distinct agent
    names). A 404 (the hand-over switch is off there, or an older coordinator) is an empty list, not a failure.
  - `approve(shown, {org, signing, appDir})` reads the list again, refuses if the entry is gone or differs in any part
    (people, or agents in number or order), then calls handoversign.review and approveAndSend with this Mac's admin key
    (adminkey.signingOpts). It answers only with its own fixed sentences: a thrown error's words are never passed on
    (a review refusal, a missing key helper and a cancelled Touch ID each have their own sentence, sorted by the
    `code` handoversign now puts on those refusals, never by their words; anything else is "Kosmos+ did not take the
    approval"). When Kosmos+ answers that an admin already signed it, that is its word only (handoversign review 1):
    said as "Kosmos+ says", not counted as approved, and the hand-over stays listed.
  - One approval at a time on this computer (server.js HANDOVER_APPROVING), so Touch ID never asks twice.
- `server.js` `/api/org/handovers`
  - GET: the screen only (isViaScreen). `{key:false, list:[]}` with nothing asked of Kosmos+ unless this computer holds
    this company's admin key.
  - POST `{approve:{id,from,to,agents}}`: the screen only, and in REMOTE_STEP_UP_EXACT, so a remote session signs in
    again first, as making the admin key does.
- `web/index.html`: the section under Your company (#plus-org-handovers), read at most once a minute while the view
  shows a company, and again after an approval. Every string set as text. One approval at a time.
- `docs/browser-checks/mobile-shots.js`: two screens for the design shots.

## Rejected

- Approving from the console in a browser. The admin key cannot leave the Mac, so the approval has to be on the Mac.
- Showing the section to every company member with "ask an admin". A member can do nothing with it, and the
  coordinator answers a member's Mac with an empty list anyway.
- Trusting the screen's copy of the entry. The board reads the list again, and handoversign checks the signed bytes
  against the entry, so a stale or edited screen cannot get anything else signed.

## Weakest premise

The email addresses are the coordinator's word, and nothing on this Mac can check them. The signed bytes name account
ids, and the help text says the addresses are what Kosmos+ says.

## Tests

- `engine/handoverapprove-8710.test.js`: the route and body; 404 versus other failures; malformed rows dropped; signs
  exactly the entry shown; nothing signed when the entry is gone or differs; no key, nothing asked; refusals,
  cancelled Touch ID, already approved; an answer that does not say it was kept is not called approved. Control: making
  the agents check order-blind turns "agents reordered" red.
- `docs/browser-checks/render-handover-approve-8710.js`: Chromium and WebKit at 1280 and 390, real clicks.

## Review round 6
- The list and an approval answer this computer's own screen only: a same-site read from a page on another of the
  account's computers is refused (isSiblingRead), because the list carries other people's emails.
- An older coordinator reads as an empty list only because the tunnel prints the refusal's status (kosmos#5744). The
  tunnel ships in the same app as this board, so that holds; a tunnel without it would show "could not be asked".
