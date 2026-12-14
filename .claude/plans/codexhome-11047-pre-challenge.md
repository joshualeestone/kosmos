---
pre_challenge: passed
method: challenge-loop
branch: codexhome-11047
diff_hash: 97c22cdab16ff4c231898e75f61ebf7f4b441eb87ae93e35e5bb848c842d4ee1
validation: pre-pr
subdir_audit: n/a
timestamp: 2026-12-14T01:16:34Z
iterations: 5
converged: true
---

# kosmos#11047 challenge loop

Five blind rounds, alternating Opus 5.5 and Sonnet 5.5, the last a whole-branch read with no blocker or warning.

#### Iteration 1
Reviewer: Opus 5.5, blind. 88 + 130 tests, the filtered server test and the browser check run; poll cost measured (about 3.9 ms for 100 lone homes, cached 15 s). No blocker or warning. The card's decision (every agent, not the gate's prefix) judged sound.
- [NIT] The listing named homes plan() refuses (an unsafe name like -dash, a kept name). Fixed: listed only when unsafeToActOn is null and namedRecords is not kept; tests for both; mutants fail 1 each.
- [NIT] A settings row whose name also has a Codex home said "Only its settings are left". Fixed: codexToo, "Only its settings and Codex history are left", through server.js and the page; engine and browser arms; mutants fail 1 each.
- [NIT] Listing exclusions untested (removed, waiting, world). Fixed: each tested; the world arm runs inside the qa world, since the default-world arm was already refused as unsafe (the first version of the test let the no-world-filter mutant survive; the qa-world arm fails it).
- [NIT] Fingerprint untested for a home that appears after the dialog. Fixed: refused with nothing touched; control with the fresh plan deletes.
- [NIT] Kept step label "its settings and picture" when only a Codex home is kept. Declined: two existing tests pin the label, it is an internal step name never shown alone, and a shared-stored-name home only arises for old pre-lowercase names.
- [NIT] The kept case holds back a home keyed by a different raw name. Declined: the safe direction (nothing deleted), and only for old names that predate lowercase-only names.
- [NIT] strandedRefusal says "its settings are not left over" for a waiting name with only a home. Declined: a pending world start for a name that has nothing but a Codex home does not arise from any flow measured; the sentence is true in its main claim (nothing is offered).
- [NIT] On Linux the free-name loop checks files/ only, not info/. Declined here: true before this branch (the loop only narrows it); noted for a follow-up.
- [NIT] The card said no credential moves; a home from before the symlink change may hold a copied auth.json. Corrected on the card: it stays on the same user's disk, in the Trash.
- [NIT] No test of the partial sentence when the home is the record that would not move. Declined: the partial words are built from RECORD_KINDS and SINGULAR_RECORDS, both exercised; a stuck-move fixture needs a seam this module does not have for records.

#### Iteration 2
Reviewer: Sonnet 5.5, blind, whole branch. 91 tests and the filtered server test run; mutants on a scratch copy; poll cost measured (about 27 ms with 89 lone homes and 300 folders, cached 15 s).
- [WARNING] A Linux leftover with only its systemd unit sent its records (now including a Codex home, which can be gigabytes) for good, with the false reason "cannot go to the Trash", and asked for the typed name. Fixed: the unit is removed, not moved, so it no longer decides where records go (unitOnly); the plan says "Its startup job is removed. Its settings and Codex history go to the Trash...", the button "Remove its startup job and move ... to the Trash", no typing. The #7819 test that pinned the old sentence now asserts the Trash and keeps a for-good arm with a Trash that cannot take them (the sentence is now true there). Two stale comments that called the old sentence untrue were updated. Mutants: reverting unitOnly fails 2, dropping the sentence fails 2, the button fails 1.
- [WARNING] "Never on Windows" untested: both guards' mutants survived. Fixed: codexHomeOf exported for tests and asserted null on win32 with a Mac control (a win32 plan on a Mac stops at the Task Scheduler read before any record, so the guard is asserted where every Windows path goes through it); the listing on win32 asserted empty with a Mac control. The codexHomeOf mutant now fails 1. The listing's outer win32 check is a fast path (it skips the homes scan); with codexHomeOf null on win32 its mutant is equivalent in output.
- [NIT] Picture plus Codex history (two singular nouns) untested for "them". Fixed: tested; the kinds.length mutant fails 1.
- [NIT] Stuck-home partial path untested. Declined: the reviewer measured the sentence reads correctly with a read-only Trash; the partial words are built from the same RECORD_KINDS lists the tested paths use.
- [NIT] Kept by stored name although the home is keyed by raw name. Declined, as in round 1: the safe direction, old names only.

#### Iteration 3
Reviewer: Opus 5.5, blind, whole branch, focused on the Linux unit-only change. 94 tests, the filtered server test and the browser check run; every unit-only arm traced (Trash takes them, Trash cannot, kept, del partial, community tail, fingerprint flips to refuse an older dialog); toTrash and records.trash read nowhere outside the module (grep).
- [WARNING] kept is decided by the stored name, but a Codex home is filed by the exact name, so pear.11047 beside pear11047 kept a home nobody shares, said "shares it" falsely, and left it for the next pear.11047 (the leak this card closes). Fixed: namedRecords keeps the home only when a name sharing the stored name leads to the same home (compared without case: a Mac disk ignores it, and on Linux that errs to keeping); otherwise the home goes and settings and picture stay; plan offers a lone unshared home beside kept settings; the listing asks whether the home is taken. Tests: fig.11047 (home trashed, settings stay, both said; listed), Kiwi11047 beside a running kiwi11047 on a Linux plan (reaches the records past the exact-case running check; kept). The round-1 test that pinned pear.11047 as unlisted now asserts it listed. Mutants: the old rule fails 2, never keeping fails 1, the lone-kept refusal fails 1.
- [NIT] Unit-only finished sentence silent about records in the Trash. Fixed: "Nothing starts X any more, and its Codex history is in the Trash. The name is free."; control without records; mutant fails 1.
- [NIT] strandedRefusal named settings for a home-only name. Fixed: "so what Kosmos has stored for it is not left over"; the #7825 test updated (the browser check's canned answer asserts only "waiting to start").
- [NIT] codexToo untested through the route. Fixed: server arm with settings beside the home; dropping the field fails it.
- [NIT] Kept step label fixed text. Declined again: pinned by two older tests, never shown alone.
- [NIT] Picture plus home with no settings labelled "Only its Codex history is left". Declined: a picture with no profile is a name register.survey does not know, so the row's noun is the one thing it can name; the plan, opened from the row, names both before anything happens.

#### Iteration 4
Reviewer: Sonnet 5.5, blind, whole branch, focused on round 3's kept split. 97 tests run; every "kept settings plus a home that goes" combination traced (folder present, records-only, unit-only, partial, finished, fingerprint); running sharers keep the home on darwin and linux (over-keeping, the safe direction). No blocker or warning.
- [NIT] A unit-only leftover whose records go for good had the button "Remove its startup job". Fixed: "Remove its startup job and delete its settings", as a Windows task's; asserted in the #7819 test; mutant fails 1.
- [NIT] codexToo said even when the delete would keep the home. Fixed: set only when namedRecords takes the home; tested with a running same-home name on a Linux listing (row required to exist); mutant fails 1.
- [NIT] Kept step label fixed text. Declined (as rounds 1 and 3).
- [NIT] The records-only hint says nothing else is left while kept settings stay. Declined: the plan's loses line says they stay, and the hint is about what this name has that a delete would take.

#### Iteration 5
Reviewer: Opus 5.5, blind, FINAL whole-branch read. 98 tests, the filtered server test and every browser-check arm run; 14 mutants on a scratch copy, 12 killed (the two survivors are redundant guards, below); credential link never followed (rename moves the link, rmSync removes it); a home appearing after the dialog refuses through the fingerprint; the steps that act on the name (standing, tokens, retire, removal record) use the exact name, so a kept shared profile's owner is never touched; poll cost fine. No blocker or warning: converged.
- [NIT] The page's stale-read line says "check for leftover settings" though the list now carries lone Codex homes. Declined: the line is about the read failing, which is still a read of what is left; the rows themselves name the Codex history.
- [NIT] A records-only plan whose settings are kept for a sharing name says "nothing else of it is left" in its hint. Declined: only names from before lowercase-only names reach it, and the dialog's own list says "Its settings stay: ...".
- [NIT] Kept step label fixed text. Declined (rounds 1, 3, 4).
- [NIT] A lone-home row can be listed whose delete refuses, when a sharing profile records a folder outside the workers folder. Declined: needs both an old clashing spelling and a connected outside folder; the refusal is honest and touches nothing.
- [NIT] A Mac leftover with only its auto-start file and a Codex home: the button and result name only the file. Declined here: true before this branch for settings; the dialog's list names the Codex history before the click.
- [NIT] Two redundant guards (the listing's win32 check and its job-path check) let their mutants survive. Kept as defence in depth: codexHomeOf's own win32 guard and the survey's known set are what the tests pin.
