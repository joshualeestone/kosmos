# chartpic-9498: a picture that fails once comes right wherever it is drawn (kosmos#9498)

## Report
After a restart, the org chart on a person's laptop showed broken-image marks for the person and two agents.

## Cause (by reading; that those requests failed on that laptop is not measured)
The #8990 retry acted only inside `#grid, #alist, #my-agents-list`, and only on `/api/agent/<name>/avatar`. The org
chart, swarm marks elsewhere, rooms and the person's picture had none, and those surfaces skip identical markup.

## Decision
- One listener, both picture routes, any container. Same backoff (5, 10, 20, 40, 60 s).
- An `<img>` is asked for again at its OWN address (setting src again reloads it); only an SVG `<image>` gets `retry=N`.
  Two painters compare the element with what they would write (`kappHeadPaint`: innerHTML; `asbPaint`: src), so a changed
  address would be rewritten, and asked for again, on their every paint.
- The wait is one timer per element, cleared by a load. With an unchanged address the old "same address" guard alone
  could leave two waits running for one element.
- A count starts again when the element is pointed at another picture (an agent's page reuses one `<img>`).

Rejected: one shared retry per address (one probe, then the rest). Fewer requests when a room shows one broken agent
many times, but more state; browsers coalesce same-address requests made together.

Weakest premise: that setting the same src reloads a failed `<img>` in every browser. Measured in chromium and webkit
(render-chart-picture-9498), not in Firefox.

Not covered: `refreshYou` reads the person's picture once with a HEAD; a board that answers that with an error leaves
the person's initial, not a broken picture, until the next load.

## Tests
- `docs/browser-checks/render-chart-picture-9498.js`, with the retry as it was as its control.
- `render-avatar-steady-8990.js` arm 4: the rail's `<img>` keeps its address, so its tries are counted by its errors.
- `web.board-memo-8990.test.js`: source pins.
