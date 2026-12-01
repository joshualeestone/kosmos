# chartpic-9498: a picture that fails once comes right wherever it is drawn (kosmos#9498)

## Report
After a restart, the org chart on a person's laptop showed broken-image marks for the person and two agents.

## Cause (by reading; that those requests failed on that laptop is not measured)
The #8990 retry acted only inside `#grid, #alist, #my-agents-list`, and only on `/api/agent/<name>/avatar`. The org
chart, swarm marks elsewhere, rooms and the person's picture had none, and most of those surfaces skip identical markup.

## Decision
- One listener, both picture routes, any container. Same backoff (5, 10, 20, 40, 60 s).
- One request a try per ADDRESS (review 1): an off-page `Image` at a new address; when it loads, every element waiting for
  that address is asked for once. A room or a swarm draws one picture many times.
- An `<img>` is asked for at its OWN address, emptied first; the SVG `<image>`s share the address that loaded. Two painters
  compare the element with what they would write (`kappHeadPaint`: innerHTML; `asbPaint`: src).
- Waits go on from where they were when an element fails after a good try (review 4), up to a fifth longer each.
- An agent page's hidden `#d-img` drops its address, so a hidden picture is not asked for.

Rejected: relying on browsers to coalesce same-address requests (nothing here measures it).

Weakest premise (was): that setting the same src reloads a failed `<img>` in every browser. FALSE in WebKit, see below.

Not covered: `refreshYou` reads the person's picture once with a HEAD; a board that answers that with an error leaves
the person's initial, not a broken picture, until the next load.

## Tests
- `web.avatar-retry-9498.test.js` runs the retry itself on its own clock.
- `docs/browser-checks/render-chart-picture-9498.js`, with the old scope as its control, in both browsers.
- `render-avatar-steady-8990.js` arm 4: two requests in 28 s for all the elements, then both load.
- `web.board-memo-8990.test.js`: source pins.

## Review 2 (3 WARNINGs, 4 NITs)
- Taken: the swarm mark on an agent's page compared the browser's own serialization, which never equals what was written
  (so it was rewritten on every paint, before this branch too); it now compares the string last written.
- Taken: the control requires that its page was really served.
- Left: an element drawn after its picture has been failing for minutes waits for the address's next try, up to 60 s (a
  restart takes seconds; a shorter wait would cost every broken picture more requests for ever).

## Review 3 (1 WARNING, 4 NITs): converged
- The warning (a cached error answer served again for the same address): left. The board's picture routes answer
  `no-store`; the relay's and the tunnel's own error answers I read carry `no-store` or no freshness at all, and a 5xx is
  not cached without it (read in kosmos-relay, not measured through a live session).
- Nits left: a picture that is gone for good costs one request a minute per address; the checks' timing windows.

## The first browser run (16:22), and what it changed
- WebKit: an `<img>` set to its own address again answers with the failure it has and asks nothing. Emptying it first works
  in chromium, webkit and firefox, and leaves the markup as it was (measured on a bare page in all three).
- Chromium fires no load event for an SVG `<image>`, drawn or retried (it IS drawn: pixels equal), so a try made by one of
  them could not be seen to succeed, and the hidden grid's took the visible chart's turns.
- So the try is now an off-page `Image` per address, at its own new address; its load asks every waiting element once.

- The #8790 second ask (same address) has the same flaw in WebKit, the browser it was made for: it now empties an `<img>` first too (kosmos#8790, mine).

## Review 4 (opus, 2 WARNINGs, 6 NITs): taken
SVG elements share the tried address (Kosmos+ lets 8 requests a device in flight), the waits survive a failed recovery, a spread, a hanging try cancelled, both checks' SVG arms require the new address. Left: a hidden swarm mark's picture on a page you left costs a request a minute.
