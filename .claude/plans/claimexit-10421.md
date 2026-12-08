# claimexit-10421: a claim on a post that is someone else's exits 4, not 1

Card: kosmos#10421 (from feedback).

## Finished looks like
`kosmos claim <project> <post>` (and `--say`) exits 4 when the board refuses because the post is someone else's:
another agent holds it (`claimedBy` in the refusal) or it asks someone else first (`askedOf`). Every other failure
still exits 1, a usage error 2, a slow answer 3, a won or already-held claim 0. Both CLIs (install/kosmos cmd_claim,
tools/windows/kosmos-cli.js verbClaim), documented in `kosmos claim --how` (engine/claimguide.js).

## Decisions
- 4 because 1, 2 and 3 are taken in both CLIs' claim paths (error, usage, slow).
- Read from the refusal's own fields, never from its words, so rewording the sentence cannot change the status.
- Only a claim. `--release` and `--status` keep 1 on any refusal: a release refused is not "taken", and a status
  that could not check is a failure (a test pins --status with a claimedBy body).
- A post that asks someone else first counts as someone else's: for the script it is the same answer (not yours,
  nothing broke), and the guide says so.

## Not done
- Other verbs keep their codes; the card is about claim.

## Steps
1. [x] Exit 4 in both CLIs; guide line.
2. [x] Tests: four old "taken exits 1" assertions now 4; new arms for askedOf (4) and a plain refusal (1) on both
   CLIs, and --status. Six fail on main's two CLIs (the 4 arms); the plain-refusal, --status and --release arms
   pass on main too: they guard against 4 spreading. engine/roomclaim-6946 pins that react()'s not-a-member and
   no-such-post refusals carry neither field; the route's own refusals are literal { ok:false, because } and unpinned.
3. [ ] Review, PR.
