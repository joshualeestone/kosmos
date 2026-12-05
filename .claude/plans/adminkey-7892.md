# adminkey-7892: make this Mac's admin key from Settings (kosmos#7892 slice 1)

## Goal
A company admin makes this Mac's Secure Enclave admin key from the app, with a person at the screen, and gets the
seed-roster entry and read-aloud code the console gives a passkey admin, so the operator can seed it (#8194's ceremony).

## Slices (card comment 7425173441)
1. Make the key (this branch).
2. Approve waiting enrolments (enrolsign.adminQueue, approveAndSend), with the round-8 WARNINGs in the wording.
3. Invite a Mac from the app (keepJoinCode, the code shown for the admin to hand over).
4. The member's side: enter the join code (startAndSign).

## This slice
- engine/adminkey.js: make (presence key through enrolsign.helperPath, own key file name per attempt, owner-only
  record), read (refuses a link, bad JSON, wrong shape, a key file name outside its folder), view (the console's
  firstAdminEntry shape and code), signingOpts (for slice 2).
- server.js: GET/POST /api/org/adminkey, screen only, company only, this company's key only; POST in
  REMOTE_STEP_UP_EXACT.
- web/index.html: the block in #plus-org-in, plusAdminKeyMaybe / Show / Make, Copy entry through copyTextOrdered.
- engine/enrolsign.js: codesFile read store.root(), which does not exist; now store.ROOT.

## Tests
- engine/adminkey-7892.test.js (12): the console's first-admin vector codes; presence asked; entry shape; record mode;
  key file holds the entry's key; refusals before any helper run; one key per computer; concurrent make; no helper;
  helper failure says no path and does not block a retry; damaged and linked records; key file name outside its folder.
- server.adminkey-7892.test.js (9): screen vs agent token, family / other company / no company with a control, a damaged
  record, POST refusals, and the default data root for both adminkey and enrolsign (red on the old enrolsign line).
- web.adminkey-7892.test.js (5): the page's bookkeeping, lifted and run with a fetch answered by hand: a read's line
  cleared by a later read, a press's line kept, a read from before a press dropped, a press that ends after the view
  left writes nothing, a press with no offer sends nothing. Mutating each guard turns it red.
- Perturbations: four mutations of adminkey.js each turned the engine suite red (presence default, key-file check,
  busy guard, entry fingerprint field).

## Review loop decisions
- Admin email: only once remote.enrolled() (the email step writes it before its code is checked), trimmed and ASCII
  lowercased as the coordinator's normalize_email does.
- GET says why no key is offered: damaged record, another company's key, a missing key file, or sign-in not finished.
- No copy or comment says making the key shows a prompt: kosmos-se create passes no LAContext, so .userPresence
  governs USE of the key, and a prompt at creation is unmeasured (gate 6). The copy says approving asks for Touch ID.
- A GET whose enrolment cannot be read answers no key and no line: the block lives inside the company view, which reads
  the same enrolment record, so there is no company view for a line to appear in.
- The key is this computer's, not the signed-in person's: a later sign-in by someone else in the same company still
  shows the kept key. Setting it aside is slice 2's.
- POST is in REMOTE_STEP_UP_EXACT, not REMOTE_STEP_UP_OUTLIVES: it hands a remote window nothing it can carry away (the
  entry is public, seeding is the operator's ceremony) and every signature needs a person at this Mac.
- Deferred to slice 2: setting aside a key (another company's, a damaged record, a missing file) with its own confirm;
  cleaning up a key file left when its record could not be saved.

## Not claimed
- A real presence key made in the app with a person at the screen (gate 6, a person's check).
- Design shots of the block (offer, made) were taken with docs/browser-checks/mobile-shots.js; they show it, they do not
  test its behaviour.
