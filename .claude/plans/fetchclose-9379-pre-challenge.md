---
pre_challenge: true
method: challenge-loop
branch: fetchclose-9379
diff_hash: 6b9110a97a8977fdaedfec4cc3a32cd1912cf63fc873d65dc38e3cbd26b30a50
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T19:07:25Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 found no bug; its one flake-risk nit was fixed and re-measured.

**Validation:** test-only change to one file. On this Mac: the file 16 of 16, with the tree guards 40 pass, 0 fail. On windows-latest (probe run 46298037485, never merged, the final file): 120 runs, three at once, 0 failures. Mutation: without the server-side close the connection-count test fails.

#### Iteration 1
- No bugs. The close header survives every response path in server.js (the prepended listener runs first; no route sets its own connection header except one that also sets close); undici and curl obey it; nothing in the file reads keep-alive state.
- [NIT] Port-uniqueness could repeat on a client that picks ports at random (macOS). Fixed: the test counts connections the board accepted.
- [NIT] The precondition fails if the test is run alone by name. Kept: it is labelled PRECONDITION and normal runs go in file order.

**What round 1 checked and found sound (from its report):**
- The prepended request listener runs before the board's createServer callback on every request, so the header is set before any route writes.
- writeHead merges headers set with setHeader; no route names its own connection header; the only other setter (refuseUpload) also sets close; no removeHeader calls.
- No header-list writeHead, raw socket writes, upgrade, checkContinue or clientError handlers, so curl's Expect: 100-continue still reaches the listener.
- Streamed answers (the zip writer), 304s and HEAD go through the normal response; there are no SSE routes.
- Node marks a response carrying Connection: close as the connection's last and ends the socket; undici and curl obey it.
- Routes read only req.socket.remoteAddress and localPort, neither of which depends on keep-alive.
- node --test runs each file in its own process, so the extra listener cannot reach another file; test.after closes the server.
- The new test's requests are sequential and awaited, and the board makes no HTTP calls to itself, so its counts cannot be inflated.
- The err line only appends to the test's own err array and rethrows the same error, so the CLI's own handling is unchanged; undici keeps the real reason in cause, which the line prints.
