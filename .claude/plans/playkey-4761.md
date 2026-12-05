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

Weakest part: the per-address half (a person's own address, served by their Mac's connector) is evidenced by the
10-13 device check, not by a statements:list read of an address (this computer has no Kosmos+ connection). That check
is direct evidence, though: "Open my Kosmos" opens the person's own address, and a Play-signed copy can open it full
screen only if that address lists Play's key.

Also updated: docs/phone-push-go-live.md, which still said the site served the upload key only.

## For whoever closes #4761
Part (a) of the done line, full screen on a device, is the 2026-10-13 check on a Play-installed copy. Part (b),
`statements:list` for a person's own address, was not read: it is inferred from (a), since Chrome opens a runtime-added
origin full screen only when that origin's assetlinks verify.
