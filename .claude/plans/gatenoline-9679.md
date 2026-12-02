# gatenoline-9679: the tunnel gate proves "up" by a visit when the connector prints no line

## Why
0.8.42's prod promote was held at dial-auth (Baron, 05:27 12-02). Relay #889 (kosmos#9679 step 1) gave `kosmos-tunnel run` a
fixed log filter (`off,kosmos_tunnel_lifecycle=warn`) that ignores RUST_LOG, so the connector prints no "tunnel up"
line even when it connects. The gate waited for that text. Measured by Baron on Mortals: 0.8.42's connector printed 0
lines under RUST_LOG=debug, while https://kosmos-release-gate.kosmosplus.com/ answered 200 within 1 s. With the relay
port wrong (8444) there was no answer for 20 s.

## Change (tools/tunnel-handshake-gate.sh)
- The wait loop still breaks on a "tunnel up" line. Without one, it visits the gate URL every 2 s (5 s limit each) until
  the attempt timeout. A 200 with the connector's session page title proves dial, auth and serve.
- The serve step still visits after (20 s), unchanged.
- At the deadline with no ended session: "FAIL at dial, auth or serve", not a guessed step; if the LAST visit got a 200
  that was another page, "FAIL at serve". A connector that exits with no ended session: "FAIL at ticket, dial or auth".
- `visit()` holds the curl call used by both.

## Ruled (Baron 05:30, Splinter's conditions)
Fix 1 tonight; no visit within the limit still fails; three real runs on Mortals (0.8.41 pass, 0.8.42 pass, wrong relay
port fail); honest wording. Fix 2 (the connector writes its first "tunnel up" at lifecycle level) is relay work for 0.8.43.

## Why a visit cannot pass for the wrong connector
Only a connector holding the gate identity serves the gate address, and the preflight refuses while another one does.
A page left behind cannot pass: the relay serves only while a tunnel is up, and the test's page now lives only while
the stub that wrote it is alive.

## A tunnel the relay still serves from the last attempt
Without a "tunnel up" line, a visit cannot tell this connector's tunnel from one the relay has not dropped yet. So each
attempt first checks the session page is NOT answering (waiting up to 10 s, else CANNOT TELL), and a visit counts only
while this connector is running, checked before and after it. Baron's real run on Mortals saw a silent stand-in fail
right after a control had served the page, so the relay drops a stopped tunnel within the first probe's 2 s.
Tested: a page answering throughout is CANNOT TELL; one that goes within the wait is waited out, then PASS. The check
after each visit that this connector still runs is defensive and has no row of its own (the harness cannot make a
connector die mid-visit).

## Not covered, now on the visit path
A copy of the gate identity on another machine was already outside the gate (its header). With a "tunnel up" line it
could not make the gate pass; for a connector that prints none, a visit is the only evidence, so such a copy serving
mid-attempt would count. The gate identity lives only on Mortals.

## Weakest premise
That nothing else answers the gate URL with a 200 page titled "Kosmos+" when no connector is up. For a name with no
tunnel the relay closes the connection without any answer (kosmos-relay serve.rs place_visitor: an SNI relay has no
certificate to answer with), and the stand-in server does the same; Baron's wrong-port arm (no answer in 20 s) is the
measured control. So before an attempt, a visit with no answer is a miss, and two misses in a row mean no page is up.

## The relay's hold for a name that just lost its tunnel (#1330)
For a few seconds after a tunnel leaves, the relay holds a visitor waiting for it to come back, then closes. The
pre-start visits then run to their 5 s limit and count as misses, so the wait still ends, just slower. No stand-in mode
models the hold; it is reasoned from serve.rs, not tested.

## Tests (tools/test-tunnel-handshake-gate.sh, 80 rows)
quietup passes by a visit; quietwrong fails at serve; silent fails at "dial, auth or serve"; a silent candidate around
a quiet control fails (that row checks wording only: the stand-in drops a page with its writer, so the gate's own guard
against a page left behind is the two run_linger rows); quiet on both passes. Every case, tarball ones included, starts with the page down.
