# noticeenv-11156: the notice test passes when an agent runs it directly

Card: kosmos#11156 (claimed: raiden). `kosmos notice` refuses an agent session. The test copied the caller's environment
and kept `KOSMOS_AGENT_SESSION`, so `node --test cli.notice-7153.test.js` failed 6 of 6 from an agent's session.

## Finished means

- The file passes when run directly from an agent session, and failed there before.
- The cases that set the session, the token or an agent's pane on purpose still refuse.

## Change

`jobEnv()` in `cli.notice-7153.test.js` also removes `KOSMOS_AGENT_SESSION`. It already removed the token and the pane.
Test only: the product is right to refuse.

## Measured (2026-12-14, one agent session, the same command)

- main 0092b1bb1e: 0 pass, 6 fail. With the change: 6 pass, 0 fail.
- `tools/run-tests.sh` clears both variables (kosmos#5933), so the suite and CI never saw this.

## Other cli tests

150 `cli.*.test.js` files on main use `process.env` and do not name `KOSMOS_AGENT_SESSION`. All the cli test files were run
from a session that had it (240 files with the Windows CLI ones, main 0092b1bb1e merged with PR #11149) and only this one failed, so nothing else is changed.
Not measured: a session that also has `KOSMOS_AGENT_TOKEN`, which was unset for that run.
