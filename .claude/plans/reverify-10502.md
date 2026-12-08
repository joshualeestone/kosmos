# reverify-10502: a code verified again makes no second copy (#10502, board side)

**Asked:** #10502 (Splinter's guest walk): a guest who verified and then lost the snapshot (30 minutes, a restart, another window) can never join, because Verify spends the code. Baron owns the coordinator side (Splinter 10:08): the coordinator gives a spent code back to the computer that spent it, until its first room ticket.

**Done when:** on this board, a code that comes back for an edge already joined here makes no second project (verify answers 409 already_joined, and Join checks the same), a link with no project behind it does not refuse, and an unreadable record leaves things as before.

**Steps:** memberEdgeHere in engine/federation.js; the verify check; the Join check (defence in depth); tests in engine/federation.test.js and server.federation-3311.test.js; the #4649 guest fixture moved to its own edge. Done.
