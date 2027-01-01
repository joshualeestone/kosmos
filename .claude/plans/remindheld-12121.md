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
1. `engine/selfreport.js`: when the block being cleared is a Claude agent's automatic sign-in block, the walk under it also
   steps over automatic usage-limit rows (any run), so that pair alone no longer keeps it. What lies under them (the
   agent's own question, billing, a bad request) is judged as before and still keeps it.
2. `engine/reminders.js`: `reminders.pass` is the whole minute pass, which `server.js` now calls, so it is tested without a
   board. A due reminder the sweep holds is logged with its reason (`heldLines`): once per reason, and on a change only
   after 10 minutes since the last line. The current reason and when it began are kept in memory (`heldFor`).
   `untellableWhy` names the card's state beside "not at its prompt", and for blocked or needs_you points at
   `kosmos report show`, without calling the state the cause (a card at its prompt takes a reminder in either state).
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
