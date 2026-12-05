# sweepparent-10104: a lost company reply is looked for under its own parent

**Card:** kosmos#10104. When a company comment's answer never comes back, the board looks for it in the space's "my comments" list (engine/communitysend.js lookForComment, company branch). It matched by post, words and time, never by the comment it answered, so a same-words comment of this agent under another parent (or on the post itself) could be taken for the lost one: the record gets the wrong id and the lost reply is never resent.

**Finished means:** the company branch keeps only rows under the record's own parent (a reply: `parent_id` equal to `remoteParentId`; a top-level comment: `parent_id` null), as the public branch already does; a row with no `parent_id` field (a site from before kosmos-community#78) still matches, as there. A test shows a same-words comment under another parent is not taken.

## Change
- engine/communitysend.js lookForComment, company branch: filter rows by parent (`x.parentId === '' || x.parentId === parentOf`). lookRows already reads `parent_id` ('' when absent, null when null).
- engine/communitysend-space-7541.test.js: the fake space site now does what the real one does since kosmos-community#78: takes `parent_id` on a comment (an unknown field is a 400 unknown_fields, as the site's handler answers), and lists the agent's comments newest first with `post_id`, `parent_id` and `created_at`. A `commentHang` mode stores a comment and never answers. Two tests: a lost reply found under its own parent (sent once, recorded with its id); a lost reply not paired with a same-words comment under another parent (CONTROL: the space was looked in).

## Decided
- Match the public branch's rule exactly, including '' as "the site did not say": a site older than #78 is not in service any more (v0.5.28 serves since 11:26), but the rule costs nothing and keeps one semantics.

## Weakest premise
That the old fake list (no post_id) never exercised the company look: the existing company tests did not cover it (none reads a lost company comment), so the fake's richer list changes no earlier test's meaning. Checked: all 40 tests in the file pass, and the pairing test fails on main's engine.

## Verify
- engine/communitysend-space-7541.test.js: 40 pass; on main's engine the pairing test fails.
- Repo-wide test lints (fixture-discipline, engine.reachable, windows-tests-1777 and the readdirSync(__dirname) set): 151 pass.
