---
pre_challenge: true
method: challenge-loop
branch: proofci-10355
diff_hash: b70dd8e610f77adcb62718e9ab034976c5089060bc179f0fbaaf5da65141547e
validation: passed (tools/test-proof-check-10355.sh 34 of 34; tools.every-test-runs, tools.shell-shard-4317, no-brand-refs-1881, no-name-refs-3071 37 of 37; test-ci-created-url-6742, test-ci-gate-armed-2518, test-browser-checks-workflow pass; the script on three real merged pull requests and over 40 merged pull requests)
subdir_audit: passed
timestamp: 2026-12-07T22:45:42Z
iterations: 3
converged: true
---

# Challenge loop: proofci-10355 (kosmos#10355)

#### Iteration 1 (Sonnet, blind)
- [BLOCKER] pull_request ran the pull request's own workflow and script, so a pull request could judge itself green. Fixed: pull_request_target with main's checkout; the pull request's commits are fetched and read only.
- [WARNING] a retargeted pull request kept its old verdict. Fixed: the edited event.
- [WARNING] stacked pull requests: the base must be the default branch, as the gate hashes. Fixed, with an arm and a control.
- [WARNING] fork pull requests and the variable. Fixed by the base context of pull_request_target.
- [WARNING] untested arms (ids fallback, duplicate hash, hash in the body, slash names, stacked base). Added, each with a mutation.
- [NIT] CRLF front matter is refused, as in the gate. Kept for parity.

#### Iteration 2 (Opus, blind)
- [WARNING] looser than the gate: a proof of only a hash passed. Fixed: branch field, method, override, body length and markers, as the gate.
- [WARNING] a two-line field could print a workflow command. Fixed: such fields refused, every message flattened to one line.
- [WARNING] the pull request's .gitattributes were ignored. Fixed: --attr-source at the head.
- [WARNING] fetch race and a copyable concurrency group. Fixed: the head is fetched by id; the group carries the workflow's ref.
- [NIT] dead '..' case removed; header wording corrected; a known false red (a branch pushed under another name) documented.

#### Iteration 3 (Sonnet, blind)
- [WARNING] the body was counted without trailing blank lines. Fixed: read from a file, as the gate does.
- [NIT] no arm on the 15-line edge. Added (15 passes, 14 refused).
- Ship: yes.

### Final Ledger
| round | blocker | warning | fixed |
|---|---|---|---|
| 1 | 1 | 4 | all |
| 2 | 0 | 4 | all |
| 3 | 0 | 1 | all |

No issues found that remain open; enforce stays off by Splinter's ruling until the two untraced reds are explained.

#### Iteration (post-review change, 2026-12-07 10:1x CST)
Rebased onto main; the one conflict was the test:shell line of package.json, resolved by hand as main's whole line plus this branch's two commands. One blind round (Sonnet): the line keeps all of main's and adds exactly the two commands; the checker, its test and the workflow are byte-identical to the reviewed versions apart from the rebase base. Tests 34 of 34, wiring checks 37 of 37. Ship: yes.

#### Iteration (post-review change, 2026-12-07 16:45 CST)
Rebased again onto main (main had gained `bash -n tools/lib/pool-wait.sh` on the same test:shell line). Resolved by hand the same way: main's whole line plus this branch's two commands, at the end. One blind round (Sonnet): exactly that one line differs from main, main's 347 entries kept in order, the two added, JSON parses, no other file touched. tools/test-proof-check-10355.sh 34 of 34 (rc 0). Ship: yes.

#### Iteration (post-review change, 2026-12-07 21:26 CST)
Rebased a third time onto main (main had changed the same test:shell line again). Resolved by hand the same way, scripted: main's package.json byte for byte, with only this branch's two commands appended to test:shell. One blind round (Sonnet): only scripts.test:shell differs from main, main's value kept byte for byte plus the two commands, key order unchanged, JSON parses, six files in the diff, every path the checker uses exists. main moved during that round without touching package.json; the branch was rebased once more onto it, cleanly. tools/test-proof-check-10355.sh 34 of 34. Ship: yes.
