# kosmos#10710 part 1: a cloud box whose first certificate request failed retries by itself

## Call
`engine/enrolment.js` lets the `hosted` latch (the file install/setup.sh writes after a Kosmos Cloud box joins)
stand in for a missing certificate, as `held` already does, on Linux only (as engine/cloudmachine.js reads it).

## Why
A box's join keeps its registration when its one certificate request fails (kosmos-relay crates/tunnel/src/setup.rs,
the cloud-only soft-certificate path: "the running tunnel fetches a missing certificate itself"). Here that box
counted as not set up, so the board never started its tunnel, and the tunnel is what asks again (renew.rs: after its
ticket, a session with no certificate fetches one; a failure ends the session as cert-first-fetch, the board relaunches
it, and asks are at most 10 minutes apart). Seen on prod 12-10 (kosmos#9733): one failed ask, then nothing for an hour.

## Rejected
- A retry loop in install/setup.sh's join: runs only at install, so it cannot outlast a long authority outage.
- Writing `held` from the tunnel's soft path: `held` means "waiting for the Allow" to the page and the report, which
  would be untrue on a box, and it needs a relay release as well.

## Weakest premise
That a box's tunnel, started with no certificate and no `held`, reaches its ticket and the renew step. Read from
source (session.rs run_session: resolve_identity, then renew_if_due), not measured on a box. The #9733 rerun after
release measures it, with the authority made to fail once if that can be arranged.

## Out of scope
Part 2 (the page's honest words) reads Renet's per-computer cert_failed record (part 3, kosmos-relay); a later PR.
