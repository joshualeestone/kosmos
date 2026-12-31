# winlag-nostate-note: the no-state note about Windows says what the alarm does

Follow-up to #12044 (Addresses #12038), from Liu Kang's post-cap review of 3031810186 (NIT).

## What was wrong

When the state file can be read but not saved (a read-only folder), gather() still reads winBehind,
so a lag already on record keeps its clock and can alarm as windows-behind. The once-a-day no-state
post said Windows alarms only when more than 1 version behind, which contradicts that.

## Decided

Change the words, not the behaviour. Keeping a recorded lag's clock errs toward alarming, which is the
alarm's rule everywhere else; skipping the read would make a real 48 h lag go quiet because a folder
turned read-only. The note now says a Windows lag not already on record alarms only when more than 1
version behind, and the comment in gather() says the same.

Rejected: skipping readState() when stateProblem() reports (the reviewer's first option). It silences a
lag that is on record, and calling stateProblem() from gather() would make --check write a probe file.

Weakest part: with an unsavable state, a Windows catch-up cannot clear winBehind, so a later lag reuses
the old time and alarms at once with large hours. That errs toward alarming and the post already names
the state problem. Would change my mind: the release owner preferring silence over a stale clock.

## Validation

`node --test tools.gap-alarm.test.js` by name (34 of 34); the new test fails on the old code (control
run: "the note still claims every lag loses its clock"). Full suite and review loop before the PR,
which opens after #12044 merges.
