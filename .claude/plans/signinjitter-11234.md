# kosmos#11234: the sign-in phone notice is told twice when a login's end date moves by milliseconds

## Finished looks like
A login already told about is not told again when its end date comes back a few milliseconds (up to just under an hour) off, after a restart or within one board run. A real new sign-in, which moves the date by days, is still told again.

## Evidence
Fleet Mac board, 12-13 02:16 and 12-15 23:50 CST: two notices for `Claude Code-credentials-cee6125c` (casey), ids ending 08:16:23.124Z and 08:16:23.078Z (needs-you-acks.json). No new sign-in; the refresh rewrote refreshTokenExpiresAt 46 ms earlier. `sweepOnce` compared `told.endsAt === adv.expiresAt`.

## Change
- `engine/signinnotice.js`: `SAME_END_MS` (1 hour) and `sameEnd(a, b)`. The book and the per-run record treat an end within it as the same sign-in. On a match the book keeps the current exact date (toldAt unchanged), so a slow drift is measured from the latest reading, not from the first. Exported for the tests.
- `engine/signinnotice-jitter-11234.test.js`: 46 ms after a restart (no notice, book updated); the same with an unwritable book; four 59-minute steps adding up past the hour (one notice); controls: a move of exactly 1 hour and of 2 days is told again, 1 ms under the hour is not.

## Rejected
- Comparing whole days or the date only: a re-sign-in a few hours after the first warning would then be silent. An hour is far under any real re-sign-in's move and far over the 46 ms seen.
- Keying the book on the notice id: the id carries the exact date, so it has the same problem.

## Weakest premise
That a provider refresh never moves the end date by an hour or more without a new sign-in. Only one drift has been seen (46 ms over three days). If a provider recomputes the end from the refresh time, the date would move by hours each refresh and this would still repeat; the board log line `signin-notice: told the phone` would show it.

## Tests run
- `node --test engine/signinnotice-jitter-11234.test.js engine/signinnotice-10251.test.js`: 17/17.
- The new file against origin/main's module: 4 fail (the bug), the told-again control passes.
