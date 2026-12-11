# reviewnotes-9728: listing.md's App Review notes match the approved build 89 notes

Card: kosmos#9728 (App Store Connect: update the App Review notes for account deletion).

## Finished looks like
The "Notes for App Review" paste section of ios/store/listing.md is, byte for byte (plus one
final newline), the notes App Review read for version 1.0, build 89, as read back from the App
Store Connect API on 2026-12-11. The intro lines above it no longer say the notes are behind the
store or that password sign-in has not shipped. No credential, demo login or contact is in the file.

## Decision
The card asked for the store notes to be written FROM the file. By 12-11 the version is
READY_FOR_SALE and its notes are newer and truer than the file (password sign-in steps, the demo
Mac, the account screen, the deletion line). Writing the old file into the store is now impossible
for that version and would be wrong for the next one. So the file is brought up to the store.
Rejected: leaving the file stale (the next submission, written from it, drops the password steps
App Review signs in with). Weakest premise: that nobody edits the notes in App Store Connect again
before the next submission; the intro asks for any such edit to be copied back here.

## Check
The API read was saved to a scratch file and not kept; re-read it with
/Users/agent1/work/workers/angel/asc-reviewnotes.js (GET only, writes notes-<version>-<build>.txt).
awk from the first paste line to EOF, cmp against the API read plus a newline: equal. Control:
one appended line makes cmp fail. ios/store/check-listing.sh: PASS.
