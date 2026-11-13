# guide-8484: the setup guide is adopted when it is already there, and a held name says how to free it (kosmos#8484)

Found while building #8466. Kosmos seeds one setup guide ("Josh", falling back to "Josh AI"), and the seeded flag
was the only thing saying one exists. The card lists five states that duplicate the guide or stop it for good.

## What finished looks like
On macOS and Linux (the logic is platform-free; the job look is create.hasJob):
- a guide Kosmos already made, under either name, is found before any create and never made a second time;
- a guide whose marker was never written is recognised only by its own newest birth line with the profile's id;
- no seeded flag is written for a guide with no startup job;
- a guide name held by a leftover (folder only, job only, removed list) gets a sentence saying how to free it, not
  "Try again in a moment".

## Change
- engine/setup-assistant.js
  - `existingGuide(shown, deps)`: the folder must exist; then the marker, or the NEWEST created/partial birth line for
    the machine name that is create.isAutoGuideBirth and whose id equals the profile id (then the marker is written).
    Returns { name, job }.
  - `seedSetupAssistant`: checks both names with existingGuide before any create. Found with a job: `{ seeded: true,
    adopted: true }`. Found without: no flag, no create, `guideWithoutJob` and a `because` sentence.
  - `heldSentence`: for create's three leftover refusals (folder only, job only, removed list), a sentence built from
    create's own words with "Pick another name" taken out. Returned as `because` on the seed's refusal.
  - `ensureGuide`: an adopted guide's flag names it with `adopted: true` and no provider; a guide without a job or a
    held name stops at the first model (no live check on the next); `because` is carried on the refusal.
  - Test seams `deps.hasJob` and `deps.birthLog` (tests only), passed from ensureGuide to the seed.
- engine/create.js: exports `isAutoGuideBirth`.
- server.js: the Settings ON reply passes `guide.because` when the refusal carries one; web/index.html already shows
  `made.because` for a `refused` state, so the page needs no change.

## Decided, and what was rejected
- State 3 (half-made) is worded, not adopted: every partial create rolls back and writes no profile, so a half-made
  guide comes only from a board that stopped mid-create, with no marker and no birth line, and nothing proves it is
  the guide's.
- State 4 (both names held) is not live on main: the seed moves on only on create's folder-and-job sentence, so
  names-taken means two folder-and-job holders and the screen text is true. It becomes false with #8466's Windows
  rule; worded by holder after that lands. No new guide state: the collector's list is fixed (chaoskosmos-site).
- Rejected: moving on to "Josh AI" past a leftover folder or job on macOS and Linux (a behaviour change not asked
  for; #8466 keeps "a folder present stops" on Windows).

## Weakest premise
The page sentence depends on create's refusal wording. The tests call the real create under dry run, so a change to
that wording turns them red.

## Tests
- engine/setup-assistant.adopt-8484.test.js (11): adopt by marker; flag record; adopt by birth line; newest line only
  (a person's later agent, a refused line after); id mismatch, no id, partial with no id; no job (no flag, one live
  check); fallback name; no folder; held folder and held job with real create; other refusals unchanged.
- server.asbrow-4405.test.js: Settings ON with a leftover josh folder replies refused with the sentence, no flag, no
  josh-ai.
- Controls: adoption off turns 7 of 8 red; the sentence off turns the 2 held tests red; the server pass-through off
  turns the end-to-end red.

#### Iteration 1 (sonnet)
- WARNING: a job look that FAILED (jobPresence 'unknown') read as "no job", so a working guide got "delete what was
  left of it". Fixed: the job is 'yes' / 'no' (proven) / 'unknown'; unknown makes nothing, advises nothing, and is
  looked at again next time. Test: unknown and a throwing look.
- WARNING: an adopted guide may never have had its post-create steps (the board can stop after the create).
  Fixed: finishAdoptedGuide runs refreshGuideGuards (what the board also runs at every start) and copies the picture
  only when the guide has none. Test: the guards file appears on adoption.
- WARNING: adoption waited behind the paid live model check. Fixed: ensureGuide asks adoptExisting first; a guide
  on disk is adopted, or stops the seed, with no live check. Tests assert zero checks.
- NITs fixed: the seed's docblock sits above the seed again; the two stop comments merged; the removed-list arm is
  now tested with the real create and a real removal. Its sentence also read as a comma splice and every arm
  repeated "which frees the name" after "To free it"; both fixed, and the Linux command form reads "To free it, run:".
