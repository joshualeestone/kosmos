# default56-9793: the Claude default moves from Sonnet 5 to Sonnet 5.6 (kosmos#9793)

Stacked on models56-9793 (which adds the 5.6 rows). The call, its rejected options and its weakest premise
are on kosmos#9793 (comment 8264941082).

## Change
- engine/create.js: `default: true` moves from `sonnet` (claude-sonnet-5) to `sonnet56` (claude-sonnet-5-6).
  The "everyday choice" wording moves with it. defaultModelKeyFor now answers 'sonnet56'.
- Tests: every assertion that named the old default (create.test.js, server.agent-import-1652.test.js,
  server.test.js) now names Sonnet 5.6, and the #9793 picker test asserts Sonnet 5.6 IS the default and Opus
  5.6 is not.

## Scope
- Offered the default: new agents, imports, teams, an agent switched onto Claude (pre-selected, the person
  confirms), and a found agent a company policy moves (discover.js; the row names the model). A running or
  restarted agent keeps the model written into its job: no start path falls back to the default (review R1
  traced plannedModelOfJob, the Windows restore, setModel and policyAllows).
- Refusal paths unchanged: a policy or account that cannot run it is handled as for any other model.

## Proof
- The 33 test files that name the default or Sonnet 5: 1189 tests, 0 fail, 26 skipped (Windows-only skips).
- Mutation: the same files against the flip with the OLD assertions failed 10 (measured before the test edits).
- Probe: `claude -p --model claude-sonnet-5-6` answered on this computer's account (2026-12-31).
