# relayfollows-11280: the production relay is the default only for the production coordinator

Card: kosmos#11280 (claimed: icecreamkitty). Splinter 12-16 11:09: build the recommended fix with the test that would have caught the 12-16 walk.

## Problem
engine/remote.js picks the relay as env, else saved, else the production relay, whatever the coordinator is. A board
pointed at a test coordinator (AGENT_WORKFORCE_TUNNEL_COORDINATOR) with no relay set dialled relay.kosmosplus.com:8443
with tickets the test coordinator signed (seen on the #5536 walk, all refused).

## Decision
The fallback follows the coordinator: production relay only when COORDINATOR() names the production host (case, a
trailing slash, a port or a trailing dot do not matter, as communitysend's ownerLinkProdHost judges it). The shipped-key
checks ask the same productionCoordinator(), so they cannot disagree; a respelled production address now also gets the
shipped keys pinned (it is production). Rejected: a strict string compare (a respelled production address would read as
another coordinator and lose its tunnel). Otherwise no relay: the tunnel (ensure) and room seats (server.js fedseats enrolled gate) do not
start, and status() says "this Kosmos signs in to a coordinator other than Kosmos+'s ... set AGENT_WORKFORCE_TUNNEL_RELAY".
An explicit relay (env, or saved via setRelay) is kept: it is a choice.
configured() stays true for a test coordinator, because the Plus page gates the whole sign-in flow on it (#790) and
sign-in and registration go to the coordinator, not the relay.

Rejected: asking the coordinator for its relay (/v1/meta carries no relay address today; a coordinator change is a
relay-repo change and a deploy). Rejected: refusing to start the board (too strong for a dev setting).

Weakest premise: that nothing relies on a non-default coordinator plus the default relay on purpose. Searched:
tools/tunnel-handshake-gate.sh names the production relay itself (explicit, unaffected); every test file
naming the changed code (configured, relaySet, fedseats, enrolled, DEFAULT_RELAY, TUNNEL_COORDINATOR, plus the
communitysend tests: 93 files) is run with node --test on the branch; the result is on the card and the PR.

## Tests
engine/remote.test.js, five #11280 tests:
1. a test coordinator with no relay starts no tunnel, says why, and stays configured;
2. the production coordinator (unset, exact, trailing slash, uppercase host) still dials the production relay;
3. server.js gates the room seats on relaySet (a source pin);
4. an address that is not a URL is not the production coordinator;
5. a test coordinator with an explicit relay keeps it.
Control: main's remote.js plus only the relaySet export fails test 1 ("ensure started a tunnel with no relay of its
own"; the first version of the test showed the tunnel started on --relay relay.kosmosplus.com:8443); tests 2 and 5
pass on both.
