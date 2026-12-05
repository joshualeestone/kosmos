# gatesignin-10086: the promote's agent check says which Claude account it used, and holds on a fallback account's first-run question (kosmos#10086)

The 0.8.48 promote on 2026-12-05 was refused on the cut machine by `tools/staging-agent-online-check.sh` with "the
CLAUDE agent did not come online ... DO NOT PROMOTE". The build was fine. The machine's default Claude sign-in had
ended that morning, the next account's login had ended too (skipped, kosmos#9079), and on the third account Claude
Code asked a first-run question that is not the trust prompt. The check waited the whole window and called it a
broken build: exit 1, the class nothing can force. Nothing in its output said that the machine's usual sign-in was
gone, or which account the agent had been made on.

## Scope: items 1 and 2 of the card
Item 3 (the cut's pre-flight prints the sign-in dates) waits for the reader on branch `signindates-9977`
(kosmos#9977, PigeonPete) and is a later slice that calls it.

## Change (tools/staging-agent-online-check.sh)
1. **The usual account.** While it reads `GET /api/accounts`, the parser remembers the Claude account the check
   usually runs on: the default row, or with no row marked default the first signed-in Claude row listed (narrowed
   in review round 5). When the agent is
   made on another account, it prints one more line, `fellback <usual dir> <why>`. Why is either the #9079 skip
   reason ("its login has ended", "the board marks it rejected") or, for a row the board does not read as signed
   in, "the board reads it as not signed in (state S, badge B)", with S and B cut to letters, digits, `_` and `-`.
2. **Said twice.** `ACCOUNT_NOTE` is said at the top (`[anthropic] ...`) and again on its own line before the
   verdict. With a fallback: "SIGN-IN: this machine's usual Claude account (X) was not used: WHY. The Claude agent
   is made on Y instead." Without one: "The Claude agent is made on Y." A cannot-tell verdict after a fallback adds
   "This machine's usual Claude account was not used (X: WHY). Sign it in again and run the check again, or check
   by hand."
3. **Exit class.** At the end of the window, a `needs_you` that is not the trust prompt and not a usage limit
   returned 1. For the Claude arm on a fallback account it now returns 2 (cannot-tell: a HOLD a hand check can
   pass). On the usual account it still returns 1.

## What does not change
- The trust prompt (reason code `trust_prompt`, or the older board's words) is a refusal on any account, inside
  the window as before. So is `auth_failed`, and so is a create the board refuses for sign-in.
- The #9079 rules: a default row is never skipped; a row is never skipped on what a create answers; when every
  Claude row is marked dead the first is tested anyway.
- The OpenAI arm, the exit codes' meaning, and `promote-channel.sh` (it reads the exit code, not the words).

## The call, and what it costs
On a machine whose usual sign-in is gone, a build that really did bring in a new first-run question now HOLDS
where it used to refuse. A hold still does not promote: it needs `--force --hand-check` with what was checked. What
is lost is only that this one case can now be forced; what is gained is that a lapsed sign-in can no longer end a
release with a verdict about the build that nobody measured.

**Rejected:** making every non-trust first-run question cannot-tell (it would soften the gate on the usual
account, where the question IS evidence about the build); falling back silently and trusting the result (today's
failure); refusing to run at all when the usual account is gone (a passing fallback run is still good evidence
that a fresh agent comes online).

**Weakest premise:** "the default row, or the first listed" is the account the check usually runs on. That is
read from the board's row order and the 70 earlier runs on Mortals, not from a contract. When a tmux server pins
`CLAUDE_CONFIG_DIR` the default row is read from that folder (PigeonPete, #9977 review 2); the board's own row
still carries `isDefault`, which is all this change reads.

## Review round 1 (opus)
- WARNING: the hold is triggered by what the board under test says about the usual account. Kept, and now said in
  the code beside the hold: a build that wrongly reads the usual account as not signed in AND brings in a new
  first-run question is held where it was refused. Before this change that same build, without the question, already
  passed on the other account; the hold adds one forceable case, it does not open a pass.
- WARNING: with the default out and every other Claude account skipped, the first skipped one is tested anyway and
  no fallback was reported, so the sign-in was never named. Fixed: the parser counts that row as the one the agent
  is made on (rows compared by position, not by folder text). Decided: a first-run question there holds like any
  other fallback; a create the board refuses there for sign-in stays a refusal (the #9079 rule), now with the
  SIGN-IN sentence beside it. Three cases added.
- WARNING: the header's exit list, the comment above the hold and the CANNOT-TELL sentence did not know the new
  case. Fixed.
- NITs: a missing badge now reads "not given", not "none" (fixed). Not changed: when a signed-in account is listed
  before a signed-in default the check uses the first, as it always has, and does not say the default is another.

## Review round 2 (sonnet)
- WARNING: a signed-in account listed before a signed-in default is used and the note did not say the default was
  another (round 1 had it as a NIT). Fixed: the note names the default; nothing else changes there, a first-run
  question stays a refusal. Two cases.
- WARNING (the round 1 trade-off again): no change; the PR body says the refusal is weaker on a fallback account.
- CONVENTION: docs/staging-channel.md did not know the rule. Fixed.
- NITs fixed from both rounds: no account line when there is no Claude account (a case), "was not used" instead of
  "sign-in is gone" at the verdict, the test header's list. Kept: the account line is said twice on a pass too.

## Review round 3 (opus)
- WARNING: with no row marked default, the first row's reading decides whether the hold applies. Kept (the same
  board decides it for a marked default too, so narrowing to a marked row would not remove the cost) and now said
  in docs/staging-channel.md.
- NITs fixed: the doc says when the SIGN-IN line appears and why a default listed later is not a fallback; a comment
  at the hold says the same; the promote's HOLD line names the new cause; this plan's wording and case count.

## Review round 4 (sonnet)
- WARNING: an agent that stays stopped on a fallback account still refuses, though its cause can be the account
  too. Left at 1 on purpose and now said in the doc, with a control case: the change covers the one case seen
  (0.8.48), and widening a hold to "never came online" is the gate's main refusal.
- NIT fixed: DEFAULT_LATER starts empty.

## Review round 5 (opus)
- WARNING: nothing tested that the hold is the Claude arm's only. Added: an OpenAI first-run question on a fallback
  machine stays PARTIAL (3); with the guard removed that case goes red.
- WARNING (round 3's again, so the rule moved instead of the words): with no row marked default, a first row that
  is simply not signed in made every later first-run question a hold. Narrowed: without a default mark the usual
  account is the first signed-in row, so only a #9079 skip of it is a fallback. A control case pins it.

## Tests (tools/test-staging-agent-online-check.sh)
A new account fixture `claude-default-out` (the default row at state none, badge signed_out; a signed-in
secondary; OpenAI), and nine cases at first (fifteen after review rounds 1 and 2, listed in those sections):
- the default signed out, agent online: exit 0 and the SIGN-IN sentence at the top;
- a first-run question on the fallback account: exit 2, the fallback words, no FAIL verdict;
- the same: the verdict names the sign-in;
- the same on a board that sends reason codes: exit 2;
- a #9079-skipped first row (no default row) counts as the usual account too: exit 2 with its reason;
- controls: the trust prompt on a fallback account is exit 1; an auth failure there is exit 1; a first-run question
  on the usual account stays exit 1 with no fallback words; with the usual account in use the check names it and
  says no SIGN-IN line.

Whole file before review: 110 pass, 0 fail (101 before, 9 new). After round 5 the file has 19 new cases; the
review sections name them, and the count that ran last is in the proof file. Mutants, each run against the nine cases: the fallback hold
removed (4 red), the parser never reporting a fallback (5 red), the hold widened to every account (1 red, the
usual-account control), the account sentence not said (3 red). The unchanged script as control: 9 pass.
