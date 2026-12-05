# awayunheld-9486 (kosmos#9486 slice 17)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held] 05:00 to 07:20 CST)
`server.js:3589 < server.js:21254` (safeRoster in GET /api/away) held the loop 1.5 s in two hours. Every agent's
hook asks this route (as=hook, waithook, text, at=startup) to find out what arrived while it was away.

## In this branch
server.js: the route finds its sender with `await safeRosterUnheld({ after: true })`, as POST /api/report does: a
gather begun after the request arrived, shared one at a time, read without holding the board.

## Weakest premise
That nothing in the route after the read depends on state taken before it. The read is the route's first act after
parsing its query, so nothing is.

## Tests
server.sweeproster-unheld-9486 (+1: the route's read, and no blocking snapshot left in it); the away suites
(server.away-8548, -9049, -8634, -openwork-9239, server.resumecrash-9602, cli.away-8548, cli.away-hookmiss-9605)
run the route end to end through the new read: 72 pass.
