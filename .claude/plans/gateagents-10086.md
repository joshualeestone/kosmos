# gateagents-10086: the release gate's Claude agent runs on the account the board's own agents use

Card: kosmos#10086, item 3 (items 1 and 2 merged as PR #10108).

## Why

Three promotes in a row (0.8.48, 0.8.50, 0.8.51) held on Mortals at the agent-online check. Mortals' usual Claude
account read not signed in, the next listed account's login had ended, and the agent was made on a third account
that Claude Code had never run on. It sat 180 s on a first-run question and the gate read that as cannot-tell.
All seven of Mortals' own agents run on a fourth account that is signed in and past its first-run questions; the
gate never tried it.

## The change

`tools/staging-agent-online-check.sh`:
- reads `/api/status` once before the accounts, and counts the Claude account folders the board's agents run on
  (`account.dir` on each row; a row whose account names a provider, a vendor or Qwen agent, is left out)
- when the usual Claude account (the default row, or the first signed-in one when none is marked default) cannot be
  used, the agent is made on the usable Claude account most of those agents run on; with none, the first usable as
  before
- never used while the usual account can be used: the #9079 rule (the default is tested as it is) is unchanged
- the SIGN-IN note names it: "It is the account N of this board's own agents run on"

## Tests

`tools/test-staging-agent-online-check.sh`, ten cases: usual out with agents on another account; a 2-to-1 split; usual
out with no account named; usual signed in (no change); agents on a vendor folder (not counted); agents on a dead
account and on the usual account itself (not followed); stopped agents and a left-over gate agent (not counted); a
first status read answering 503; a usable Claude row plus an unknown one (read once).

## Weakest premise

That the board's agents' account is past Claude Code's first-run questions (only idle or working agents are counted, so a stopped or stuck agent does not vote). It is true on Mortals (they run there
every day), and a new account with agents on it has answered them by construction; a board with no agents falls
back to the old choice.

- [x] change and tests
- [x] round 1 (opus): BLOCKER fixed, a usable Claude row sets seen again (#10207's re-read had read every Claude row as unusable), test with --reject; status read used only on HTTP 200; dead-account case also rejects the agents note; note wording; awk comment back beside acct_field
- [x] round 2 (sonnet): the status read moved after the accounts answer 200, on the first read only (a silent board is told at once); only idle or working agents count; tests for a 2-to-1 split, stopped agents and a 503 whose body would count; comment wording
- [x] round 3 (opus): no WARNING; plan test list and premise fixed; left-over verify2129- gate agents not counted (test, mutant red); a test for agents on the usual account itself; comment wording; indent
- [ ] challenge loop
