# playkey-4761: the repo's assetlinks template lists Play's app-signing key (kosmos#4761)

## Finished looks like
- android/tools/assetlinks.template.json equals what the login site serves today (both keys).
- android/README.md names Play's key and says to compare it in full after each upload (the release runbook's step).

## What was live
Measured 2026-12-05 02:5xZ: the login site's assetlinks.json (200, application/json, no redirect) lists the upload key
21:4A:...:78:E8 and Play's app-signing key 80:F5:...:68:D8, and Google's statements:list for the site returns both.
The device check passed on 2026-10-13 (a Play install opened its own board full screen, measured on a phone,
recorded on the card). Only the repo still listed the upload key alone, so rebuilding the file from the template would
drop Play's key and bring the URL bar back for every Play install.

## Decision
Content change only: the template gains Play's fingerprint, the README names it. Rejected: a test comparing the
template with the live file (network in a unit test). Nothing compares the template with the served file
automatically; the site repo's check compares a pasted Play value with the login site.

Weakest part: the per-address half is measured on ONE address (the review account's, named on #2854), not on every
Mac: a person's address lists Play's key only once their Mac runs a release carrying it.

Also updated: docs/phone-push-go-live.md, which still said the site served the upload key only.

## For whoever closes #4761
Part (a) of the done line, full screen on a device, is the 2026-10-13 check on a Play-installed copy. Part (b) was read
on a STAND-IN address, not the device owner's: on 2026-12-05 03:40Z Google's public statements:list for the
review account's address (the one #2854's 10-10 run used) returns both fingerprints for io.kosmos.app, the upload key and
Play's key (its assetlinks.json answers 200, application/json). The device owner's own address was not read; doing
that, or ruling the stand-in enough, is the closer's call.
