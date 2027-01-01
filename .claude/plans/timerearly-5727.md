# timerearly-5727: lower bounds on a Node timer allow it to fire a few ms early (kosmos#5727, one slice)

Routed by Splinter 2027-01-01 10:45; Kano keeps the card's claim. Scope: tests that assert a measured time is at
least the in-process timer they set, with no slack. Node tests only.

## Sweep (origin/main 7b2502215f)
- 66 lower-bound time assertions found in *.test.js: 52 with a literal bound next to a Date.now delta or a
  `.ms`/`took`/`elapsed` name, and 14 more on any variable assigned from `Date.now() -`.
- A bound can read 1 ms short only when the wait is a libuv timer armed in the SAME process (setTimeout,
  sock.setTimeout, AbortSignal.timeout) and the bound equals it. Not at risk: a child process's own wait (its
  start-up is measured too), Atomics.wait, a Date.now loop, and a bound that already has slack (e.g. 290 on 300).
- Two assertions meet that rule, both in engine/win32channel.budget-1765.test.js: line 73 (>= 1000 on a 1000 ms
  socket timer) and line 101 (>= 250 on 250; main run 53143777511 read 249).

## Change
TIMER_EARLY_MS = 5 with a comment, subtracted from those two lower bounds. Upper bounds unchanged.

## Proof
- File 6/6 pass.
- Mutants on engine/win32channel.js (restored from a cp backup, cmp clean): conversation cut to half on the
  fast-check path -> line 73 red (514 ms); no-check bound halved -> line 101 red (129 ms); no-check bound 20 ms
  short -> line 101 red (234 ms).
- Early-fire arm: no-check timer 4 ms early. Old assertion red 2 of 3 runs ("took 249 ms", the CI symptom); the
  new one passed 3 of 3.
