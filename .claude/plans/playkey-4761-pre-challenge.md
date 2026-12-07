---
pre_challenge: true
method: challenge-loop
branch: playkey-4761
diff_hash: e1e94e6494501c037b8181b5106d96a55416b4634c40e1bcb989096fd6f8cc4a
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T09:49:19Z
iterations: 20
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 20
**Converged:** Yes
**Total findings:** 50 (0 BLOCKERs, 49 WARNINGs, 0 CONVENTIONs, 1 NIT entry), counted from the iteration commits
**Fixed:** 50 | **Deferred:** 0 | **Asked (awaiting user):** 0

Counts are rebuilt from the iteration commit messages, one finding per distinct defect each one names;
iteration 20's wording nits are one entry. **Self-generated** was not recorded by a blame lookup on
this run, so it is written as not recorded rather than estimated.

Final validation (6j): run 2026-12-05T08:36:51Z to 09:49:14Z, VERDICT validation=0 audit=0, hash e1e94e649450. Pre-pr was SCOPED: the 64 standing guard files (no test file is chosen for any changed file), 487 tests, 486 pass, 0 fail, 1 skipped; CI is the full run.

Evidence the change rests on: the login site serves two fingerprints for io.kosmos.app, the upload key
and Play's app-signing key (read 2026-12-05 UTC); Google's statements:list agrees for the login site and,
as a STAND-IN for a person's own address, for the review account's address used on #2854 (both keys,
read 2026-12-05 UTC). Part (b) of the card's done line was therefore read on a stand-in, not the device
owner's address: that ruling is left to whoever closes the card.

### Per-Iteration Breakdown

Reviewer models alternated opus (odd iterations) and sonnet (even iterations).

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] docs/phone-push-go-live.md — still said the login site served the upload key only --> FIXED (e1df596377)
- [WARNING] README — said the template holds one certificate --> FIXED (e1df596377)
- [WARNING] README — the site check did not name its argument --> FIXED (e1df596377)
- [WARNING] plan — did not say why the device check is evidence for a person's own address --> FIXED (e1df596377)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — named a command in another repo this change did not run --> FIXED (0e65edfac4)
- [WARNING] README — measurement date not marked UTC --> FIXED (0e65edfac4)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] docs/phone-push-go-live.md — named a relay source path and constant not checked --> FIXED (9e5a899785)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — called a recommendation a check recorded on the card --> FIXED (62977d658d)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — device section said the full-screen open was never seen (10-13 Play check) --> FIXED (924f1015bf)
- [WARNING] README — per-upload comparison used shortened fingerprints --> FIXED (924f1015bf)
- [WARNING] docs/phone-push-go-live.md — line did not say what the file says now --> FIXED (924f1015bf)
- [WARNING] plan — did not separate the read half of the done line from the inferred half --> FIXED (924f1015bf)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — named a runbook step that does not exist --> FIXED (7c3691f013)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — by-eye curl instead of the tested --check-signing-key comparison --> FIXED (de3f4480b7)
- [WARNING] README — 10-13 result worded as measured, not as reported --> FIXED (de3f4480b7)
- [WARNING] print-signing-fingerprint.sh — header said the upload key does not matter --> FIXED (de3f4480b7)
- [WARNING] plan — reason for no template-vs-live test inaccurate --> FIXED (de3f4480b7)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — did not say where --check-signing-key lives or how to read the served file here --> FIXED (81f3dbdd28)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] docs/phone-push-go-live.md — heading said the deploy is pending --> FIXED (47b11d0e11)
- [WARNING] docs/phone-push-go-live.md — purchase bullet read as if checkout was checked --> FIXED (47b11d0e11)
- [WARNING] phone checklist — expected an address bar --> FIXED (47b11d0e11)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — tap-routing paragraph called the open unseen --> FIXED (a1a9238d58)
- [WARNING] phone checklist — step 3 --> FIXED (a1a9238d58)
- [WARNING] phone checklist — cable checks line --> FIXED (a1a9238d58)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] phone checklist — said both halves are in place for every tester --> FIXED (2d5389a4a3)
- [WARNING] README — called the separate site repo the login site's own repo --> FIXED (2d5389a4a3)
- [WARNING] README — a mismatch did not name a stale served list as a cause --> FIXED (2d5389a4a3)
- [WARNING] docs/phone-push-go-live.md — purchase bullet unclear on what was not checked --> FIXED (2d5389a4a3)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] phone checklist — said the updates are in place --> FIXED (481075b632)
- [WARNING] phone checklist — step 4, table and cable checks keyed off the wrong thing --> FIXED (481075b632)

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] phone checklist — a sideloaded upload-key copy showed the URL bar on 10-10; full screen is a Play result --> FIXED (4b3eb26290)
- [WARNING] README — full-screen open shown for a Play install only, from Open my Kosmos --> FIXED (4b3eb26290)
- [WARNING] README — 'site PR 214' readable as a kosmos number --> FIXED (4b3eb26290)

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] phone checklist — implied the key explains the 10-10 address bar --> FIXED (a42916c804)

#### Iteration 15
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] plan/README — part (b) inferred, not read --> FIXED (bcae557ee1: statements:list read)
- [WARNING] phone checklist — address-bar line not scoped to this test copy --> FIXED (bcae557ee1)
- [WARNING] phone checklist — 10-10 copy not called upload-key-signed --> FIXED (bcae557ee1)
- [WARNING] docs/phone-push-go-live.md — claim wider than the sign-in page --> FIXED (bcae557ee1)

#### Iteration 16
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] docs/phone-push-go-live.md — claimed a Play sign-in page seen full screen --> FIXED (c98fcd7bd5)
- [WARNING] README — 10-10 address served both keys and was linked, so the key is not the suspect --> FIXED (c98fcd7bd5)
- [WARNING] README — site PR wording --> FIXED (c98fcd7bd5)

#### Iteration 17
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] phone checklist — full-screen promise not scoped --> FIXED (02e0624b31)
- [WARNING] docs/phone-push-go-live.md — dropped main's hedge --> FIXED (02e0624b31)
- [WARNING] plan — part (b) read on a stand-in, not the owner's address --> FIXED (02e0624b31)

#### Iteration 18
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — per-address read not called a stand-in; owner's Mac release not recorded --> FIXED (dbb82b56bb)
- [WARNING] phone checklist — a sentence lost its object --> FIXED (dbb82b56bb)

#### Iteration 19
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** not recorded
- [WARNING] README — review account's address named in the public repo --> FIXED (7773fc22b5)
- [WARNING] README — upload key said to 'cover' a sideloaded APK --> FIXED (7773fc22b5)
- [WARNING] phone checklist — 'still an open question' ambiguous --> FIXED (7773fc22b5)

#### Iteration 20
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT entry
**Self-generated:** not recorded
- [NIT] wordings --> FIXED (0436506681)
**Converged** — no new actionable findings.

### NITs (non-blocking, across all iterations)
- [NIT] wordings (iteration 20)

### Strengths (across all iterations)
- The template now equals the served file, read live, not from memory
- Every claim about a device result says whether it was measured or reported, and on which install
- The open part of the done line is named as open, with who decides it
