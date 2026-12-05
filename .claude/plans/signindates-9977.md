# signindates-9977: read every Claude sign-in's end date on a machine (kosmos#9977, for #10086 item 3)

## Why
On 2026-12-05 the default Claude sign-in on the release-gate machine ended at about 05:45 CST. The 0.8.48 promote's
agent check failed on it at 08:30 (#10086). The date had been readable for weeks. The board's login notice (#3532,
status.computeLoginAdvisories) covers only accounts an agent runs on, and the gate falls back to accounts with none
(#9079).

## What
- `engine/signindates.js`: for every non-API-key row `accounts.list()` gives, the refresh-token end date, dates only.
  Each row reads the entry its agents and the gate's probe read (#2129, #3417): the default the bare entry, or the
  tmux server's pinned folder (asked through a tmux that can talk to the live server), and only when it is the real
  ~/.claude, as create.claudeProbeDir; any other row its folder's entry, read once. The pin is asked through the
  supervisor's tmux order (KOSMOS_TMUX_KNOWN honoured, deduped by real path); a tmux that exists but cannot be asked
  makes the default cannot-tell, never ok. The default is dropped only when unreadable, its entry proven absent (credExists), and belonging to no
  listed row. Names: AI Models labels, else row.<n>. `--json` schema 1, `--warn-days N` (default 3). Exit 0 ok,
  3 soon (under N x 24 h) or ended, 2 cannot tell, 64 bad argument. `main()` so the installed app (engine/, no
  tools/) runs it.
- `tools/signin-dates.js`: the same command from a checkout.
- The daily warning to the PM is a fleet job in Josh-Brain (signinwatch-9977), not in this repo: it names a machine
  and reaches it over ssh.

## Privacy condition (Splinter, 09:26, because it ships to every user)
The reader runs only when a person or our own job calls it. Nothing in the product calls it, and its output never
leaves the machine: not in the daily feedback report, the coordinator or a diagnostics bundle. Pinned by a test: no
file in the repo (every type) names signindates except the reader, tools/signin-dates.js, tests and .claude/plans/ (dist/ build output skipped). The PR says so in one
sentence.

## Decided, rejected, weakest premise
- Decided: engine/, not tools/. Measured on the gate machine: no checkout there follows main, and the installed app
  ships engine/ only.
- Rejected: a `kosmos` CLI verb. It means more wiring, and an installed CLI can predate a verb. Rejected: reading only
  accounts with a live agent, since the gate does not.
- Weakest premise: that a launchd job in the logged-in session reads the keychain with no dialog on every gate
  machine. Measured on the fleet Mac (8 accounts, 11 to 14 ms each, no dialog). If a dialog does come, the 5 s cap
  turns it into "unreadable". That was measured with a stand-in that never answers: 5002 to 5004 ms, exit 2.
- Second keychain call (review 7), Splinter's condition 2: to tell "no default sign-in" from "the read failed", an
  unlisted default that reads nothing is checked through loginexpiry.credExists (the one keychain seam, review 8),
  which asks for the item WITHOUT -w: the
  item's attributes only, no secret, so no ACL prompt. Measured on this Mac 12-05: present 25 ms exit 0, absent 29 ms
  exit 44, no SecurityAgent. Same 5 s cap; its output is discarded. Only exit 44 drops the row; anything else keeps it
  as cannot-tell.

## Proof so far
- tools.signin-dates-9977.test.js: 27 tests (37 with engine.reachable and tmpscope-first), all green after review round 7.
- pre-pr on 87332fe504: one red (tmpscope-first, the new test file), fixed in e3f431746d.

## Review rounds
(recorded in the pre-challenge proof)
