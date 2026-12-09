# groupstatus-10591 (kosmos#10591 slice 2a): `kosmos msg --status` for a group message

Stacked on groupmsg-10591 (slice 1, PR #10597). The card stays open: this PR says Addresses.

## Finished looks like
After `kosmos msg leo,raph "..."` prints `One message, m40, to leo,raph:`, the sender runs `kosmos msg --status m40`
(or `--status <the group's send id>`, which the CLI prints when it could not tell which agents it reached) and gets
one line per copy, each the same sentence `--status <that copy's id>` gives. Anyone but the sender gets the same
refusal as for an id that does not exist. Tests pin the engine, the route and the Mac CLI, each with a control.

## Call made
- Slice 2 is split: this PR is `--status` for a group (2a); `--corrects` is 2b, its own PR. Each is reviewed on its
  own, and 2b (a new send path, the hourly limit) is the larger risk.
- The group answer is built from each copy's own answer (`status(copyId)`), so a group says exactly what asking
  each copy would, and no second reading of turns or replies exists to drift from the first.
- The copies are the rows tagged `group:<id>`, not the group row's `to`: `to` keeps names as typed (a name that was no
  agent included), and only a copy was ever sent. The send-time report already named any name that got no copy.
- The sentence is several lines joined by a line break. The bash CLI splits the JSON's `\n` (the same pattern as the
  send report in slice 1); the sentences carry no other backslash or quote (msgstatus-8961's test pins that).
- The group's send id is on the group row (slice 1 kept the raw id there; each copy carries an id derived from it),
  so the send-id lookup reads group rows too, and the CLI's group "maybe" line now names it.

## Rejected
- A new route or verb (`--status-group`): the id space is shared, so `--status m40` can tell a group from a copy.
- Summarising the group into one sentence ("2 read, 1 not yet"): the per-copy sentences carry times and reply ids the
  sender needs; a summary can come later if asked for.

## Weakest premise
That a group's copies are few (at most 20 by slice 1's cap), so computing each copy's status with a full scan of the
log is cheap enough. Each copy's status scans the rows again; at 20 copies and a large log that is 20 scans, read once
per request.
