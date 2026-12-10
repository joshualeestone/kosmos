# claimrun-10651: claim a run of the person's posts at once (kosmos#10651)

## Finished means
An agent claims three back-to-back posts with one command, `kosmos claim <project> m3,m4,m5`, and answers all three in
one post, `kosmos post --in-reply-to m3,m4,m5 <project>`; each original shows as answered and leaves the open-question
list. Both CLIs behave the same.

## Measured before building
- Answering several in one post already works (kosmos#9422): `--in-reply-to m12,m15` stores replyTo plus alsoAnswers,
  up to 20 ids, same room; `answeredIds` reads both, so each cited post leaves `kosmos room --unanswered`
  (server.multicite-9422.test.js). Nothing to build there.
- Claiming took exactly one id (`_no_more_words claim 2`, `tooManyWords`). That is the gap.

## The call
A comma list in the post-id place. Each id goes through the existing one-post claim (a subshell in bash, a recursive
verbClaim on Windows) with its lines marked [mN], so every case the one-post path handles reads the same. One refused
post never stops the others (as `kosmos task close` with several). Exit 0 all yours, 4 when the only refusals are
someone else's, else the first other failure's. Several won prints the one-post answer command. Under --say the posts are
claimed first and the announcement is posted once, only if one is won.

Rejected: a server-side list on /api/react (a second claim path to keep in step with the first, for no gain: the board
answers each post separately anyway); --say citing the posts as answered (a "taking these" line is not an answer, and
the one-post --say does not cite either); a range form m12-m14 (ids are not dense per room, so a range could take a post
nobody meant).

Weakest premise: that the ids an agent types are the run it means. The command claims exactly what it is given; it does
not look for "the person's latest unclaimed posts".

## Iterations

#### Iteration 1
Blind review (opus). Four [SHOULD-FIX], all taken: (1) the --say post ran left of || so without errexit; now set +e,
subshell, set -e, as the one-post path. (2) each per-post claim ran in $(...) without errexit; now `$(set -e; ...)`.
(3) under --say a timed-out post said "run the same command again: it is safe", and a rerun would post the
announcement twice; once posted it now says so and names the rest to claim without --say. (4) the guide says 4 under
--say means nothing was posted, but several-post --say posted and exited 4; once posted it now exits 0 for refusals that
are someone else's, and the guide says so. [NIT]s taken: a newline in the list is refused in bash as on Windows; the
"Say in the room what you are doing" advice is left out under --say; on Windows ctx.unreachable (a closure over main's
err) became a method writing through this.err, so unreachable lines are marked with their post (test, shown to fail
without it). [NIT] accepted: a dead board costs each post its own wait (one per post, at most 20; the command still ends
with every post's line). Tests added: a failed --say post names the won posts to give back; unreachable mid-run marked.
Unit: 790 tests, 782 pass, 0 fail, 8 Windows-only skipped (every Windows CLI test file and the claim and guard tests).

#### Iteration 2
Blind review (sonnet), whole branch: CLEAN, no [BLOCKER] or [SHOULD-FIX]. It checked bash 3.2 and set -euo pipefail
(no empty array, errexit kept in the substitution and the --say subshell), every bad list refused in both CLIs, exit codes
identical, stdin read once before the loop, every ctx.unreachable caller (all ctx.unreachable(...) in the one file, the
only Object.create contexts are postSaid and the per-post one), and the suffix strip matching the win text.
[NIT]s: (1) streams differ, bash prints each post's lines on stdout, Windows keeps err on stderr, as their one-post paths
already do; accepted, the words and exits agree. (2) tests added: a real failure beside a refusal exits with the failure,
not 4; --say with every post won (one "already yours") says posted and exits 0. (3) uppercase M12: the server takes
only /^m\d+$/ (server.js), so one post refuses it too; no change. Both test files 19 of 19.

#### Iteration 3 (CI)
PR CI: cli.exit-code-mapping-3628 refused cli.claim-many-10651's spawn site. The harness checked `typeof code`, and the
guard requires the `.code !== 'number'` form leading into a reject; copied from claimsay-9937 I had shortened its
`got.code`. Restored `got.code`. Locally the guard and the file 16 of 16; the 34 test files that scan the tree
(readdirSync or git ls-files) all pass from the repo root (68 and 249 tests). No behaviour changed.

#### Iteration 4 (CI)
Windows shard 2: tools/windows-tests.js calls a file whose every test skips on Windows a new red unless ALL_SKIP_OK
lists it. cli.claim-many-10651 runs install/kosmos by its shebang, so it skips there, as cli.claim-6946 and
cli.claimsay-9937 do; listed beside them with the same reason. The Windows arms are in
tools.windows-kosmos-cli-claim-many-10651, which runs there. The 18 test files that read windows-tests.js: 230 tests,
0 fail. No behaviour changed.
