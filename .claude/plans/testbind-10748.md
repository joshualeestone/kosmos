# testbind-10748: every TCP server our test and tooling code starts names a host, never one that means all addresses

**Posture:** production

Card: kosmos#10748 (filed by Homer from the Windows host pass, Splinter 2026-12-11 00:29: take it when the queue is
empty, merge after 0.8.57).

## Why
On Windows, a program that listens on all addresses (Node does that when `listen` gets a port and no host) makes
Windows ask "allow Node.js to communicate on networks?", and the answer stays as a firewall rule for that node.exe. A
Windows development box runs the suite with Kosmos's own node.exe, so one host-less test stub is enough to raise the
question there. The product listens on loopback or named pipes only; the tests should too.

## Measured on origin/main (8f7bbd1497)
One TCP listen in the tests names no host: `tools.run-tests-winleak-9278.test.js` line 340, the `STUB` source
(`createServer().listen(0)`). Every other TCP listen binds 127.0.0.1 (371). Calls like `board.listen()` are helper
methods whose own `server.listen` binds 127.0.0.1; `listen(addr)` / `listen(at)` are named pipes.

Review 1 (challenge loop) widened it: ten browser checks (docs/browser-checks/*.js, run by the browser-check gate for
every web/ change) picked a free port with `createServer().listen(0, () => ...)` in a `node -e`, no host either. Their
30+ siblings already bind 127.0.0.1.

## Change
0. The ten browser checks' free-port probe binds `127.0.0.1` (the board they start listens there anyway; the probe
   still returns a usable free port, measured).
1. The stub listens on `127.0.0.1` (it only needs to stay alive; nothing connects to it).
2. `test-support.listen-host-10748.test.js`: a static guard over what runs on a development box (`*.test.js`,
   `engine/*.test.js`, `test-support/*.js`, `docs/browser-checks/*.js`, `tools/*.js`) that fails on a host-less TCP
   listen: a port (a number, or a name with "port") whose second argument is not a host (fail closed: only a string
   literal or an expression named like a host counts; a function never does); a host that is all addresses ('0.0.0.0',
   '::', ''); an options object with a port and no host; `createServer().listen()` with no arguments. Pipes, socket
   paths and helper methods are allowed. Line-based, so a listen inside a string (a stub's source) counts. Its own file
   is exempt with a reason (its header and controls spell out what it finds).

## Rejected
- Patching net.Server.prototype.listen at test runtime: catches only what runs on that platform and that run, and a
  stub written to a file and run as its own process (this very case) escapes it.
- A full JavaScript parser: no dependencies in this repo, and the line scanner's controls pin its edges.

## Done when
- The stub binds 127.0.0.1 and `tools.run-tests-winleak-9278.test.js` behaves as on main (3 Windows arms fail on this
  box with main's file too; same 16 pass).
- The guard fails on the tree before the fix (exactly 11: the stub and the ten probes) and on planted host-less
  listens, and passes on the tree after the fix and on planted host-naming, pipe and helper listens.
- The policy tests (tmpscope-first, fixture-discipline, no-name-refs) pass.

## What this does NOT claim (review 3)
"Names a host" is not "binds loopback". The guard stops the accidental all-addresses listen, the default Node makes
when given a port and no host. It does not stop a deliberate non-loopback listen: two Windows tests listen on this PC's
own LAN address on purpose to measure real behaviour (engine/win32uninstall.realboard.test.js, ownAddress();
engine/win32relocate.test.js round 6). Those may raise the Windows prompt once, by design, and are named in the guard.

## Weakest part
A line scanner, not a parser: a listen split across lines, or a port held in a variable not named like one
(`listen(n)`), is not seen. Accepted: every TCP listen in the tree today is on one line with a port-like first
argument, and the guard's purpose is to stop the common slip, not to prove the absence of all of them.
