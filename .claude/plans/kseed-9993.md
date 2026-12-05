# kseed-9993: a no-address seed's throwaway name is per build and per seed

## What happened (measured)
- 12-04 20:12:16 CST: the 0.8.47 first-sign-in gate, run with a seed that owns no Kosmos+ address, registered a computer
  named kseed-d4ed386b and retired it 30 s later (live coordinator, read by Ice Cream Kitty, read-only).
- 12-04 22:03 CST: my gate run on the same build with a different no-address seed asked for the same name and was refused
  "409: that name is taken". The coordinator holds a retired name a day against any OTHER account
  (signin.rs, `free = mine || now - at >= RETIRED_NAME_GRACE_SECS`) and gives it back at once to its own.
- So #9993 as filed ("a retired name frees only after a day, the page says free again") was a misdiagnosis: the
  owner gets its retired name back at once. The real defect was the gate tool's shared per-build name.

## Shape (decided)
- `throwawayName(sha256, seed)` in tools/plus-signin-fresh.js: `kseed-<sha8>-<first 6 hex of sha256(lowercased,
  trimmed seed)>`. 21 characters of [a-z0-9-], inside the coordinator's 3 to 32 rule.
- Two seeds of one build never collide. One seed rerunning one build takes its own retired name back (same account).
- Rejected: a random suffix per run (a seed rerunning a build would then spend a new certificate name each time, and
  a retry could not be told from a new seed); keeping the shared name and only explaining the 409 (leaves the trap).
- Rejected: changing the coordinator's grace (it is right: it keeps a stranger off a retired name).
- Weakest premise: that 6 hex characters are enough. The seeds are the fleet's own test aliases (tens, not
  thousands), so a collision needs two of them to share 24 bits of hash.

## Separate slice, kosmos-relay (not this branch)
- retirecopy-9993 (local, 27843bead): the retire prompt and the retired row now say the name is free for this account
  at once and for anyone else after a day. Pushed in a later relay turn.

## Tests
- tools.plus-signin-2036.test.js: the e2e arm pins `kseed-aaaaaaaa-0177ae`; a new arm checks per seed, per build,
  case and spaces, and the name rule. 30 of 30. tools.plus-signin-auto-9018.test.js 17 of 17.
- Mutant: restoring the shared name turns one test red (29 pass, 1 fail).

## Review rounds
### Round 1 (Sonnet, blind): no BLOCKER, no WARNING, five NITs
- NIT (accepted): cite where the coordinator gives a retired name back at once to its owner; the comment now names
  kosmos-relay signin.rs and the expression.
- NIT (accepted): the name is public (a hostname, in certificate logs); the comment says so.
- NIT (accepted as documentation): an uppercase sha would break the name rule; pointerFields already refuses any sha
  that is not lowercase hex (line 78), now said in the comment.
- NIT (declined): a finish run with a second seed. The pinned register name covers the wiring, and the unit arm covers
  two seeds; a second e2e arm would test the same lines again.
- NIT (declined, stated): two seeds differing only in case share a name; emails are case-insensitive in practice.
No BLOCKER, so round 2 is the final whole-branch read (review rule 4).
### Round 2 (Opus, blind, whole branch, the final read): no BLOCKER, one WARNING, four NITs, all fixed
- WARNING (fixed, older than this branch but made likelier by it): a register refused by a certificate limit told the
  operator "another seed carries on now". The tool cannot tell one name's limit from the whole domain's, and per-seed
  names spend more of the domain's. The message now says it cannot tell which, and that the domain's limit would refuse
  another seed too. Test asserts the new sentence.
- NIT (fixed): the ledger said every run gets a new name; one seed rerunning one build reuses its own.
- NIT (fixed): the name-rule loop could not fail (length is fixed, only the seed varied); it now varies the sha across
  every hex digit and says the length is fixed by construction.
- NIT (fixed): "two seeds never meet" is now "in practice never meet" (24 bits).
- NIT (no change): the case and spaces assertion re-checks a trim start() already does; kept as a pin of the helper.
Loop ends here: no BLOCKER at the whole-branch read (review rules 1 and 4). Every finding of both rounds is fixed or
declined with its reason above; the proof records converged: false, since round 2 was not clean.
