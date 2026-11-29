# fetchclose-9379: builtcommit's test board closes every connection (kosmos#9379)

## Finished looks like
No client in server.builtcommit-7508.test.js reuses a pooled keep-alive socket the board may be closing, and if a
"could not reach" ever recurs, its assertion message names the cause.

## Measured
- Probe run 46296750021 (windows-latest, never merged): the file 120 times, three copies at once: 0 failures, and the
  instrumented fetch never threw. The cause was not caught.
- Scratch script: a client-side `connection: close` header alone still reuses sockets other fetches left pooled; a
  server-side `Connection: close` gives every request its own connection.

## Change (test only)
- test.before: a prepended request listener sets `Connection: close` on every answer; the board's connections and
  requests are counted.
- The Windows CLI helper writes a thrown fetch error's cause into the CLI's err (assertion messages print it).
- A test: three requests make three connections (review 1: counted at the board, not by client port). Without the
  close they share one (mutation-checked).

## Rejected
- Retrying the reach: would hide a board that really stopped answering.
- Logging only, waiting for a second sighting: costs a red on someone else's PR first.

## Weakest premise
That keep-alive reuse was the cause. If it recurs, the err line says what it was.
