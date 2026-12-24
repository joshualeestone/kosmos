# signintz-11832: the cut's sign-in dates line gives the local time first (kosmos#11832)

## Why
On 12-24 the 0.8.75 cut's step 1h printed "default: ends 2026-12-24T20:40:17.409Z (0 days left), SIGN IN AGAIN". That
is 14:40 CST. It was read as 20:40 Central and relayed that way, six hours late, for a sign-in that blocks the next
promote's agent gate. The trailing Z was the only sign the time was UTC.

## Change
- `engine/signindates.js`: `textOf` prints each end as the machine's local time, then the UTC instant in brackets:
  `ends 2026-12-24 14:40 CST (2026-12-24T20:40:17.409Z) (0 days left), SIGN IN AGAIN`. ENDED lines the same.
  `textOf(report, { timeZone })` takes a zone for tests; with none it uses the machine's own. An unknown zone name
  prints the instant alone, as before.
- The `--json` output is unchanged: `endsAt` stays the ISO instant (schema 1, read by #10086 item 3).
- Nothing else reads the text line (step 1h only prints it, indented); its own test stubs the reader.

## Checks
- `tools.signin-dates-9977.test.js`: the existing text test pinned to America/Chicago, plus a new test: local time
  first with the instant kept, the JSON instant unchanged, a UTC control that differs, and the unknown-zone fallback.
  Mutant (localOf returns the instant): 2 tests fail.
- `yarn test:pre-pr`.
