# secretbody-11413: one helper for sending a secret body to a proven board (kosmos#11413)

Card: kosmos#11413 (follow-up from #11389 slice 2a). Owner: Ice Cream Kitty. Unparked 12-18: #11389 closed, and
`cmd_accounts_key` is on main beside `cmd_connect`, with a copied path.

## Change (install/kosmos only, plus the one test that pins the source)
- `_secret_body_unproven <board-token> <words>`: the two #6464 refusals (no board token where the proof can run; an
  installed layout whose proof cannot run). Says why and returns 0 when the secret must not be sent.
- `_send_secret_body <prefix> <noun> <none-sent> <node> <board-token> <seconds> <path> <writer> [args]`:
  - the private mode-600 body file;
  - the INT/TERM/HUP traps and the stop sequence (`_ssb_stop`);
  - the background writer (`node -e <writer> "$tmp" args <&0 &`) and `wait`;
  - the private answer file and the stop dir;
  - the one-line background `kosmos_curl` with `-w '\n%{http_code}'` (curl's own escape, so the arguments stay on
    one line), then `wait`.
  It returns 0 with `_ssb_rc`, `_ssb_code` and `_ssb_body`; 2 when the writer refused (3 empty, 4 too long); 1 when
  it could not start (already said).
- `cmd_connect` and `cmd_accounts_key` call both, and keep their own words, their own 28 / `_write_maybe_rc` /
  7|96|97|98 mapping (the sentences differ) and their own answer readers.

## Behaviour changes, deliberate
- `kosmos connect` now checks the board proof BEFORE reading the token from stdin, as `accounts key` already did, so a
  refused send never writes the token to disk at all.
- `kosmos connect`'s request now also asks curl for the status line (stripped before the answer is read). Its answer
  handling is unchanged.
- `kosmos connect` with an empty token AND an unproven board now says the board cannot be proven (exit 1) rather than
  "Nothing to connect" (exit 2): the proof comes first now. `accounts key` already worked this way.
- `kosmos accounts key` reads "could not reach Kosmos" from a missing status line instead of an empty answer (a
  status-only answer is no longer read as a body).
- The helper always returns 0 and reports through `_ssb_status`, so it runs as a plain command and `set -e` stays live
  inside it and in the request's background job, as it was in both commands before (review round 1: a call on the
  left of `||` switches `-e` off for everything it runs).

## Tests
- `cli.connections-4451.test.js` #6432 pins the writer launch and the traps' order; it now reads them in
  `_send_secret_body` and checks that `cmd_connect` sends through it.
- Every test that drives either command: cli.connections-4451, cli.accountkey-11389, cli.maybecodes-11125,
  cli.unknown-flag-4889, cli.board-proof-1765, cli.connfound-8519, cli.refused-retry-6968, cli.busy-health-4466,
  server.connheld-4451, engine/connections, and the Windows board-proof and maybecodes tests.
- Linux: the same files run in CI's Linux job.
