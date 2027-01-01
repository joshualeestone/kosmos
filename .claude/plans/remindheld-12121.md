# remindheld-12121: Windows reminders never fired (kosmos#12121)

## What happened
On a Windows board (0.8.85) three `kosmos remind` reminders stayed pending with tries 0 for up to 8.5 hours while the
agent was idle. A one-minute reminder on a Mac board on 0.8.85 fired on time, so the sweep itself works.

The agent's card held a Kosmos-written `blocked` on `provider api (authentication_failed)`. Under it lay an older
`provider api (rate_limit)` block from 12-29, when the account ran out of usage. A Claude agent's end-of-turn idle clears
its sign-in block (kosmos#11433), but first it reads the line under the block, and a blocked line there counts as another
wait, so both were kept for three days. While the card read blocked, the reminder sweep held every reminder, and it logs
nothing when it holds one, so nothing said why. Clearing the block by hand made the overdue reminder fire within a minute.

## Change
1. `engine/selfreport.js`: a Claude agent's automatic usage-limit block directly under its automatic sign-in block no
   longer keeps it. Any other line under it still does.
2. `engine/reminders.js` `heldLines` + `heldFor`, wired in `server.js`: a due reminder the sweep holds is logged with its
   reason, once per reason, and again only on a change, at most once per 10 minutes. The last reason is kept in memory.
3. `server.js` GET /api/remind adds `held: { because, since }` to a due, pending reminder the sweep is holding, and both
   CLIs (`install/kosmos`, `tools/windows/kosmos-cli.js`) print it as `(not typed yet: <reason>)`. A Windows board keeps
   its log where an agent does not look, so the log line alone would not reach the agent.

## Decided
- Only the rate_limit-under-sign-in pair changes. Rejected: treating any automatic provider block under it as no wait. That
  also moves the #8782 sibling-run rule and billing / bad-request blocks, none of them measured.
- The held reason is kept in memory, not on disk: a restart empties it until the next pass, one minute. Writing it to
  reminders.json would rewrite that file on every reason change.

## Weakest part
It rests on Claude Code ending a usage-limited turn in StopFailure and never in Stop (measured for the sign-in in #11433,
not for the limit). If a version does fire Stop there, the card reads idle until the next refusal; a limit still on shows
from status.js's own evidence, which this does not touch.

## Tests
- `engine/reminders-heldlines-12121.test.js` (new), `engine/selfreport.signinagain-11433.test.js` (its stacked-limit test
  now expects the clear, plus three controls), `server.remind-11037.test.js`, `cli.remind-11037.test.js`,
  `tools.windows-kosmos-cli-remind-11037.test.js`.
