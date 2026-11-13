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
  - `existingGuide(shown, deps)`, a read: the folder must exist; then the marker, or the NEWEST created/partial birth
    line for the machine name that is create.isAutoGuideBirth and whose id equals the profile id. Returns
    { name, job: 'yes' | 'no' (proven) | 'unknown', byBirth }.
  - `adoptExisting(deps)`, both names: on the removed list, no adoption and no second guide (a sentence to put it
    back); job 'yes', adopted (and the marker written when it was known by its birth line); job 'no', no flag, no
    second guide, a sentence to clear it; job 'unknown', state 'unclear', nothing made and nothing advised.
  - `finishAdoptedGuide`: refreshGuideGuards (also run at every board start) and the picture only when there is none.
  - `seedSetupAssistant` asks adoptExisting before any create.
  - `heldSentence`: for create's leftover refusals (folder only; job only with no folder, both platform forms;
    removed list), a sentence without "Pick another name". The removed-list form names only deleting, since putting
    the agent back keeps the name taken. create's "removing it did not work. Pick another name for now." is left as it
    was (null): nothing here can free that name.
  - `ensureGuide` asks adoptExisting BEFORE the paid live model check; an adopted guide's flag names it with
    `adopted: true` and no provider. A held name, a removed guide, or an unchecked job stops at the first model.
    `because` is carried on the refusal.
  - Test seams `deps.jobPresence` and `deps.birthLog` (tests only).
- engine/create.js: exports `isAutoGuideBirth`.
- server.js: the Settings ON reply passes `guide.because` when the refusal carries one; web/index.html already shows
  `made.because` for a `refused` state, and its own sentence for `unclear`, so the page needs no change.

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
- engine/setup-assistant.adopt-8484.test.js (18): adopt by marker; flag record; adopt before any live check, guards
  re-applied; by birth line; newest line only; id mismatch, no id, partial; job proven gone; job unknown or unreadable
  (unclear, no advice); removed guide; fallback name; no folder; held folder, held job and removed list with the real
  create; the Linux command form; other refusals unchanged, including "Pick another name for now".
- server.asbrow-4405.test.js: Settings ON with a leftover josh folder replies refused with the sentence, no flag, no
  josh-ai.
- Controls: adoption off turns 7 of 8 red; the sentence off turns the held tests red; the server pass-through off
  turns the end-to-end red; the removed check off turns the removed-guide test red.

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

#### Iteration 2 (opus)
- WARNING: a removed guide (its plist stays on disk) with no flag was adopted and reported set up, then not found.
  Fixed: adoptExisting checks the removed list first; no adoption, no second guide, a sentence to put it back.
- WARNING: the job pattern also matched create's "removing it did not work. Pick another name for now.", which no
  rewrite fixes. Fixed: the pattern is the no-folder form only; that refusal keeps its old wording. Test added.
- WARNING: the removed-list sentence offered putting the agent back, which keeps the name taken. Fixed: its own
  sentence, deleting only.
- NITs fixed: an unchecked job answers 'unclear' (the page's could-not-tell sentence); the marker is written by
  adoptExisting only when it adopts; a test title. NIT left: existingGuide reads the whole birth log when a folder
  under a guide name has no marker, once a minute on the sweep; it is one file read and was judged cheap.
- CONVENTION fixed: this plan's Change and Tests now match the code.
- Found while fixing: a cleanup called remove.forget, which does not exist (the try swallowed it), so a removal
  leaked into later tests. The tests now clear the removed list in clean(). The same call sits in an older #7825 test
  (engine/delete-leftover.test.js); left alone, outside this branch.

#### Final validation 1 (after iteration 3 converged): 28925 tests, 2 failed, both guards on this branch
- [BLOCKER] final-validation: engine.reachable.test.js, heldSentenceForTests exported and reachable from nowhere.
  Fixed: excused as a test seam with its reason, as its neighbours are.
- [BLOCKER] final-validation: engine/windows-tests-1777.test.js, the new test file branched on a win32 host and
  nothing runs it on Windows. Fixed: the one Windows branch is now skipOnWin32 with the kosmos#8378 exception reason
  (what it checks exists on Windows; the arm is owed by kosmos#8466), and the file is in HOST_BRANCH_EXCLUDED.
  So this file does not run on Windows yet; its Windows arm comes with #8466.

#### Iteration 3 (sonnet)
- WARNING, DEFERRED: a removed guide with no flag is refused every sweep with no back-off, and "Put it back" might
  need the flag. Read: the refusal is a few file reads; "Show removed agents" lists it without the flag (the board
  hides the guide row only by the flag's name, guideMarkName), and once put back the next sweep adopts it.
- NIT: a literal em dash in a negative test assertion. NIT: the birth-log read (as iteration 2).

#### Iteration 4 (opus)
- WARNING: a removed-list check that failed counted as "removed", so a possibly healthy guide got "put it back"
  advice. Fixed: the removed state is yes / no / unknown from remove.removedNames (isRemoved reads an unreadable list
  as empty, which would have said "not removed"); unknown answers 'unclear' with no advice. Test with an unreadable
  list, and a control that it is unreadable.
- WARNING: the loop answered for the first name with any guide, so a broken Josh hid a working Josh AI. Fixed: both
  names are looked at, a healthy one is adopted first, and only then is the first name's answer given. Test, with a
  control.
- NITs fixed: ensureGuide's docblock names 'unclear' (worded by the page, not recorded by guidestate) and the new test
  seams; its adoption path returns finishAdoptedGuide's avatarCopied; the test spells the em dash as an escape; the sentences say
  "To free the name" (no "it" meaning two things).

#### Iteration 5 (sonnet)
- No BLOCKERs, WARNINGs or CONVENTIONs. NIT fixed: this plan had a literal em dash (written by a shell that expanded
  an escape). NITs left: the birth-log read and the dependence on create's wording, both named above.
- Converged.
