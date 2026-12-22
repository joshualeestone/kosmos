# presentingleft-11655 challenge-loop ledger (working record, for the proof written after the rebase)

Converged at iteration 6 (2026-12-21 18:24 CST): round 6 raised NITs only. Reviewed against origin/presenting3-11652 (the stack base), since the branch opens as a PR only after that stack is on main.

| # | Iter | Model | Category | File | Description | Status | Commit |
|---|------|-------|----------|------|-------------|--------|--------|
| 1 | 1 | opus | WARNING | web/index.html | an IPv6:-tagged URL host fell to the new pass, user name and password start showed | FIXED | ebfe94f81f |
| 2 | 2 | sonnet | WARNING | web/index.html | any short hex bracket taken; plan called it an IP literal | FIXED (pinned, plan worded) | 2db5d8fd41 |
| 3 | 3 | opus | BLOCKER | web/index.html | the new pass ran before the address pass and uncovered pat@ in pat@example.com/jo@[::1] | FIXED (moved after) | 1b2b739d09 |
| 4 | 3 | opus | WARNING | web/index.html | the card's rewrap was still uneven | FIXED | 1b2b739d09 |
| 5 | 4 | sonnet | WARNING | web/index.html | a bare @[ip] after a masked address showed, not listed | FIXED (listed; superseded by 6) | 081a5f54ee |
| 6 | 5 | opus | WARNING (SELF) | web/index.html | the round-4 sentence was wrong: the split-address pass hides @example.com, so @[ip] should go too | FIXED (code: split pass takes the bracket; sentence deleted) | 4309d1b99c |

NITs taken: run-on text after the bracket (1), comment wording (1, 2, 5), plan test names (1), IPv6 tag case mix (2), mask-twice coverage (3), plan order wording (5), test comment (5).
NITs not taken: https://jo@[::1] masks like the plain-domain form (2); trailing run swallows a sentence stop (6, hides more); quoted local part shows, as in the address pass (6); one large test (6, the file's style); timing guard for @[ input (5, measured linear by three reviewers).
Mutation controls: removing the new pass fails 1 of 16; running it before the address pass fails 1 of 16.
