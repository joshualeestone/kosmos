# seedname-988: one test name per seed, and a before-the-cut seed check (kosmos-relay#988)

Splinter, 2026-12-11 01:34: yes to the kseed fix, but count first; add seeds before the change if it is tight; a
release must never wait a week for a certificate, and when all seeds are full it says so in plain words before the
cut, not at the promote. Merge after 0.8.57 is out.

## Why
Let's Encrypt allows 50 NEW certificates a week for the whole registered domain kosmosplus.com, shared by every
customer (letsencrypt.org/docs/rate-limits, updated 2026-08-05). A renewal (the exact same set of names as an earlier
certificate) is exempt from the 50, and counts instead against that name's own 5 a week. `tools/plus-signin-fresh.js`
registered a seed with no Kosmos+ address as `kseed-<build sha8>-<seed6>`: a new name for every build, so every
release gate run took one of the 50. On the live coordinator journal, 12-05 to 12-11, 13 of the 32 first-time names
were kseed names.

## The count Splinter asked for (live journal, last 7 days to 2026-12-11 07:40Z)
- Release gate certificates: 21. kgate1-9053 4, kgate2-9053 4 (seeds that own an address), and 13 kseed names: the
  demoops seed (`-2bd70a`) 6, cloudwalk1030b (`-741ca8`) 2, test-b (`-68c942`) 1, and 4 in the old pre-#9993 format.
- Under one name per seed, demoops alone (6) would have passed its 5.
- The runbook's three seeds (cloudwalk1030b, gate1, gate2) times 4 is 12, against 21 runs: TIGHT.
- So the seed list must grow BEFORE this merges: at least 6 seeds (24 a week); 8 for reruns (32). That list lives in
  the cut runbook (Josh-Brain Runbooks/mortals-staging-cut-wrapper.md), not in this repo.

## Change
1. `tools/plus-signin-fresh.js throwawayName`: `kseed-<seed6>`, one name per seed for every build. The build argument
   stays (callers unchanged) and is unused. The ledger's per-seed count of 5 a week is now exactly the per-name limit.
   Residual, stated in the comment: a run whose retire failed leaves the name in use, and that seed's next run is
   refused at register until it is retired, as a seed that owns an address always has been.
2. `tools/lib/plus-seed-ledger.js status`: each seed's certificates in the last 7 days.
3. `tools/plus-signin-auto.sh --seeds-only`: run before a cut, with the same --seed list. It answers which seed the
   next run takes (exit 0), or that every seed is used up and when the next frees (exit 2, the existing sentence). No
   pointer, no download, no board, no mailbox, no ledger row, no record.

## Tests
- `tools.plus-signin-2036.test.js`: the pinned name is `kseed-0177ae`; a second build of one seed now gets the SAME
  name (the old assertion inverted). Mutant: put the build sha back in the name: red.
- `tools.plus-signin-auto-9018.test.js`: two new tests for --seeds-only (one seed free; all used up, with no board
  started). Mutant: disable the --seeds-only branch: the free-seed test goes red.
- Both files: 49 of 49 pass, 0 skipped.

## Not done
- The seed list itself (adding seeds) is an operations change to the runbook, done after Splinter names the accounts.
- The shared name pool ledger for hand-made walks (test-name.sh) is a separate change.

## Review round 1 (opus)
- WARNING: one name per seed turns a leftover registration (a run whose retire did not finish, the board-only remove
  of kosmos#6389) into a FAIL on every later build of that seed, which refuses the promote. Fixed: the coordinator's
  "already in use by a computer on this account" for a seed's own throwaway name is setup (exit 2, nothing recorded,
  an earlier record stands), naming the name to retire or another seed to use. A seed that owns its address refused
  that way is still a FAIL (control). A retry under a second name was rejected: whether the board accepts a second
  register after a refused one is not measured.
- WARNING: --seeds-only reads this computer's ledger. Fixed: the usage says to run it on the computer that runs the gate.
- NITs taken: no "seed for this run" line in --seeds-only; counts printed before the all-used-up stop too; the
  used-up test asserts no mailbox, download, record or ledger change; pick and status share one counting helper.
- NIT left: --seeds-only ignores --pointer and the other run flags (harmless).
- Both files: 50 of 50. Mutants on the new match and on its owned-address guard: red.

## Review round 2 (sonnet)
- WARNING: the setup answer for a still-held name needs THIS run's forget to pass; a run whose forget also fails is a
  FAIL, as for the rate limit. Kept that way on purpose (a failed forget may leave a computer registered, which is
  what a FAIL is for). Now guarded: a test arm where the forget is kept expects exit 1 and a failed forget step; the
  mutant that drops the forget condition goes red.
- NITs left: --seeds-only prints status and then picks in two reads (a write between them could make them disagree;
  harmless); --seeds-only ignores run flags; throwawayName keeps an unused build argument so callers need not change.

## Review round 3 (opus)
- WARNING: the still-held match read only "a computer"; the coordinator has also said "a Mac" (kosmos#4645, and
  engine/remote.js explainStranded reads both). Fixed: both wordings; a test arm for "a Mac"; the mutant back to
  "computer" only goes red.
- WARNING: the two merge conditions (after 0.8.57; seeds grown to 6 first) live only here. Fixed in how the PR is
  opened: as a DRAFT, its body naming both conditions, so no merge-on-green takes it early. Splinter or Baron marks
  it ready.
- WARNING: --seeds-only cannot see a seed whose name is still registered. Stated in its usage, with what the run
  then does (setup, naming the name to retire). Recording such a seed as unusable in the ledger was not done: there
  is no signal for when it becomes usable again, so the ledger would guess.
- NIT taken: the comment's count now says what was measured (13 in the 7 days to 12-11), not "the busiest week".
- NIT taken, correcting the reasoning above: the ledger already capped each seed at 5 runs a week on this computer
  before this change, so per-machine capacity is unchanged. The 21 runs came from seeds outside the runbook's three
  (demoops, test-b) and other runs. The case for growing the list is that those extra seeds were used for a reason
  (runs outside the three-seed budget), and they belong in the counted list rather than outside it.
- NITs left: the unused build argument (the "new build, same name" test arm uses it); a comment about
  explainStranded's rewrite (a sandboxed throwaway board never holds a half identity).
- Both files: 50 of 50.

## Review round 4 (sonnet): converged
- WARNING, DEFERRED as already verified: confirm the still-held wording against the real coordinator. Checked:
  kosmos-relay origin/main coordinator/src/signin.rs:1235 and :3014 both say "is already in use by a computer on this
  account", and the connector relays it behind crates/tunnel/src/words.rs REFUSED_PREFIX ("Kosmos+ refused this
  computer: "). A test here cannot pin text that lives in the relay repo.
- NITs left: an `&&` chain where an `if` reads better; the --seeds-only usage block's place in the header; the two
  ledger reads; the unused build argument.
- No new BLOCKER, WARNING or CONVENTION: converged after 4 rounds (opus, sonnet, opus, sonnet).
