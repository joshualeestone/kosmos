# testbind-10748: every test's TCP server names its host, so a Windows dev box is never asked to let node use the network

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

## Change
1. The stub listens on `127.0.0.1` (it only needs to stay alive; nothing connects to it).
2. `test-support.listen-host-10748.test.js`: a static guard over the files the suite runs (`*.test.js`,
   `engine/*.test.js`, `test-support/*.js`) that fails on a host-less TCP listen: a port (a number, or a name with
   "port") with no host before the callback; an options object with a port and no host; `createServer().listen()`
   with no arguments. Pipes, socket paths and helper methods are allowed. Line-based, so a listen inside a string
   (a stub's source) counts. Its own file is exempt with a reason (its header and controls spell out what it finds).

## Rejected
- Patching net.Server.prototype.listen at test runtime: catches only what runs on that platform and that run, and a
  stub written to a file and run as its own process (this very case) escapes it.
- A full JavaScript parser: no dependencies in this repo, and the line scanner's controls pin its edges.

## Done when
- The stub binds 127.0.0.1 and `tools.run-tests-winleak-9278.test.js` behaves as on main (3 Windows arms fail on this
  box with main's file too; same 16 pass).
- The guard fails on the tree before the fix (only the stub) and on planted host-less listens, and passes on the tree
  after the fix and on planted host-naming, pipe and helper listens.
- The policy tests (tmpscope-first, fixture-discipline, no-name-refs) pass.

## Weakest part
A line scanner, not a parser: a listen split across lines, or a port held in a variable not named like one
(`listen(n)`), is not seen. Accepted: every TCP listen in the tree today is on one line with a port-like first
argument, and the guard's purpose is to stop the common slip, not to prove the absence of all of them.
