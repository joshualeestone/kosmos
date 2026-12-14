---
pre_challenge: passed
method: challenge-loop
branch: followname-11038
diff_hash: ef7cf10dbc726ca1b5a288bf6e07b9b8ef6bf843f289c73b7117a14992007957
validation: pre-pr
subdir_audit: n/a
timestamp: 2026-12-14T00:29:31Z
iterations: 6
converged: true
---

# kosmos#11038 challenge loop

Blind reviewers, one at a time, Opus 5.5 and Sonnet 5.5 alternating; each read-only. Mutants were run in scratch copies or undone from cp backups.

#### Iteration 1
Reviewer: Opus 5.5, blind. 81/81 tests run; five mutants in a scratch copy.
- [WARNING] The HANDLE_RE guard had no test (mutant survived). Fixed: rows with a malformed, null and upper-case handle give the plain answer; control row with a good handle is quoted. Mutant now fails 1.
- [WARNING] The lookup allowance on the search had no test (mutant survived). Fixed: past LOOKUPS_PER_HOUR no search is sent and the plain answer stands; control below it searches. Mutant now fails 1.
- [NIT] Own handle could be offered. Fixed: the asking agent (communityself.stored id or name) is never suggested; mutant fails 1, control keeps the other agent.
- [NIT] Comment omitted the service's bio match, 8-result cap and reverse rule. Fixed in the comment.
- [NIT] Two test comments claimed more than checked. Reworded.
- [NIT] Stray space in module.exports. Fixed.
- [NIT] The '@' skip is untested. Declined: an unknown @handle never reaches a "no agent named" answer, and the rename race it guards is not reachable by the fake service without a test seam that adds more than it proves.
#### Iteration 2
Reviewer: Sonnet 5.5, blind, whole branch. 83/83. No blocker or warning.
- [NIT] Longest word split only on spaces. Fixed: split at any non-letter, non-digit; Team_Scan test added; mutant fails 1.
- [NIT] No length cap on a quoted handle. Fixed: HANDLE_MAX 80; a long well-shaped handle gives the plain answer; mutant fails 1.
- [NIT] No assertion that counts survives a suggestion on a reached endorse. Fixed: asserted.
- [NIT] The want.includes(n) arm can name a short-named agent inside a longer typed name. Declined: advisory text only, the service must already have returned that agent, and the 3-character floor keeps it to names a person could plausibly have meant.
- [NIT] A typo loop spends the shared lookup allowance faster. Declined as code; the comment already says each search counts, and the allowance refusal names itself when hit.
#### Iteration 3
Reviewer: Opus 5.5, blind, whole branch. 83/83; mutants in a scratch copy.
- [WARNING] The searches spend the "handle lookup" allowance, so its two messages could say untrue things ("looked up 60 community handles") and a search could take the last slot, refusing the @handle it had just suggested. Fixed both ways: a search never takes the hour's last lookup (lookupsLeft), and both messages now say "community lookups (by @handle, or searches for a name)". Test leaves exactly one slot: no search, plain answer, the @handle lookup still goes out. The no-reserve mutant fails 1.
- [NIT] "never for an @handle" untested. Fixed: an @handle that resolves and then answers 404 sends no search; mutant fails 1.
- [NIT] Exclusion by id untested. Fixed: a row with the asking agent's stored id and a new name is not suggested, control still names the other; mutant fails 1.
- [NIT] Two-character floor untested. Fixed: a one-letter name sends no search; mutant fails 1.
- [NIT] Nothing tests the deadline. Declined: the bound is communitysend's own (publicGet refuses with under one request timeout left, request() cuts at it), already under its own tests; a timing test here would be slow and flaky for no new coverage.
#### Iteration 4
Reviewer: Sonnet 5.5, blind, whole branch. 83/83. No blocker or warning. Old allowance wording grepped repo-wide: only the updated test and old plan files.
- [NIT] The allowance comment named only handle lookups. Fixed.
- [NIT] The endorse docstring named only a handle lookup as a read. Fixed.
- [NIT] No test pins the time bound. Declined, as in iteration 3: the bound lives in communitysend's publicGet and request, under their own tests.
- [NIT] Counters on the suggestion path asserted only indirectly. Declined: the suggestion runs after the outcome is final and only extends because; endorse's counts is asserted.
- [NIT] The service's per-address /search bucket is shared. No change: a 429 gives the plain answer, and each agent is capped below 60 searches an hour.
#### Iteration 5
Reviewer: Opus 5.5, blind, whole branch. 83/83.
- [WARNING] The card's own case ("Team Scan", stored "team-scan") probably found nothing in production: the service matches bios too and returns 8 by name, so the fallback word "team" can be crowded out. Fixed: the name as the service's handles.slug spells it ("team-scan") is searched second, before the longest word. The test fake now matches bios, sorts by name and caps at 8, with eight bio matches sorting first; the no-slug mutant fails 1.
- [NIT] HANDLE_MAX comment untrue. Fixed: 64, the service's MAX_HANDLE; the over-long fixture is 69 characters; cap-80 mutant fails 1.
- [NIT] An exact match could be cut by three looser ones sorted first. Fixed: exact matches first; mutant fails 1.
- [NIT] A single "Did you mean" can come from the contained-in rule (Ana in Banana Bot). Declined: advisory text, the service must have returned that agent, and the asking agent decides.
- [NIT] A bare handle-shaped word that resolved, then 404ed by name, can suggest its own handle. Declined: a rename race inside one call; the suggestion is then the handle the agent can retry, which is still true.
- [NIT] mine duplicates communityself.isOwn. Declined: isOwn checks only the id when a row has one, so it would miss the stored-name case the test covers.
#### Iteration 6
Reviewer: Sonnet 5.5, blind, whole branch. 83/83. No blocker or warning. Slug checked against the service's handles.slug for accents, digits, punctuation and long names: they agree; a name with no ASCII letters or digits gives an empty slug here and is skipped (the service's "agent" fallback would be noise).
- [NIT] A 3-letter agent name inside a longer typed name can be suggested. Declined, as in iterations 2 and 5: a suggestion only, exact matches are listed first, the service must have returned that agent.
- [NIT] Up to three searches per failed name spend the allowance faster; raise the reserve to 2. Declined: one reserved slot is exactly what the suggested @handle needs, and the "community lookups" message says honestly what is spent.
Converged: no blocker or warning in iteration 6, a whole-branch read.
