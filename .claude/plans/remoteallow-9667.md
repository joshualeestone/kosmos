# remoteallow-9667: allow a new device from a remote Kosmos+ session

Card: kosmos#9667. Josh, 2026-12-01 20:02 CST: "we should make it so that I could do it remotely on any machine I have
connected to Kosmos+". Splinter's conditions (20:02): the code shown on the new device must still be matched; only a
session that is itself already allowed may allow another; it is logged on the computer and named under Devices with where
it was allowed from; a device can never allow itself.

## Why it was refused

kosmos#6595 refused `POST /api/remote/devices/allow` for any request through a forwarder: Allow lets another party in,
so a stolen remote session must not be able to admit the thief's device. Josh met it pressing Review and Allow on his
MacBook (the Mini's board through Kosmos+).

## What finished looks like

From a remote session, a person can allow a waiting device: a browser with a full sign-in at once, a window opened from
another of their computers after typing the second step on the page. Each of these refuses with its own sentence and
allows nothing: a session without a full sign-in or second step; the device allowing itself; a code that is not the
request's; a requesting device not on this computer's list; a list that cannot be read; a request no longer waiting; a
device header the gate would never send. The allow is logged and the Devices list shows "allowed from <device>". Allow at
the computer is unchanged.

## Design

- `REMOTE_STEP_UP_EXACT` gains `POST /api/remote/devices/allow` (not time-bounded). The step-up gate already handles both
  session kinds, including the in-page code for a window from another computer (kosmos#8728, engine/stepup.js).
- `remoteAllowCheck` (server.js) runs after the body is read: header shape, self, waiting, code, list membership.
- The page sends `shown_code` (the code its sheet showed) with Allow. It guards a stale sheet only: the page copies it from the same list the board checks, so the real check is the person comparing the code with the new device. A joining computer is checked by its typed code (the tunnel's pairing check) and a cloud machine has none by design.
- Trust in `x-kosmos-session-device` needs a connector listing `session-id` (kosmos-relay stripped visitor copies of it from #7285, before `session-id` was first listed). A full sign-in that names no device is refused.
- engine/remote.js: `noteAllowedFrom` keeps `{ id: { at, from } }` in remote.json (newest 50, cleared on forget and on an
  identity change, like `vouched`); `devicesList` adds `allowed_from`, matched to the allow it was noted for.

## Rejected

A 10-minute recent-sign-in bound, as for the routes that let another party in: #8785's own note says that bound slows a
thief holding a full session and does not stop one (such a session can make an agent with a shell), and it would send Josh
through a sign-in for every Allow, against the ruling.

## Weakest premise

Two, both about kosmos-relay, which this repo cannot test:

1. That Kosmos+ admits a remote session only for a device that is allowed. The list check here covers a browser sign-in
   (the gate names its device), not a window from another computer (the gate names no device for it; that arm rests on
   the ticket and the second step typed on the page).
2. That a connector listing `session-id` strips a visitor's copy of `x-kosmos-session-device`. Read on kosmos-relay
   origin/main 2026-12-01: proxy.rs drops visitor copies of it (the #7285 commit cb6d6dcb7, 2026-10-26) a month before
   `session-id` was first listed (54cd5250b, 2026-11-30). If it failed, a full-session holder could name another listed
   device: the "allowed from" label could be forged, and the list check would pass for a device it should not.

## Residual, accepted

"Remote" means a forwarding header is present; the board cannot tell Kosmos+ from another forwarder. A proxy of the
person's own that rewrites Host to loopback (so ALLOWED_HOSTS is empty) lets its visitor write the session headers.
Such a visitor still meets the board-token gate first: measured 2026-12-01 20:26 on 0.8.41, a forwarded POST with no
token is refused before any route (the control, Deny, which has no step-up, gets the same refusal). A proxy that
supplies the token has already handed out the whole board, which the #1112 boundary docblock names as outside every
guard here. Every step-up route trusts the same headers; this one is no weaker than they are.

## Out of scope

The phone choosing another computer after one allowed it (Mona Lisa's #9670); the board-v2 typed-code Allow, still
refused remotely and not live.
