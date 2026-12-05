# signindates-9977: read every Claude sign-in's end date on a machine (kosmos#9977, for #10086 item 3)

## Why
On 2026-12-05 the default Claude sign-in on the release-gate machine ended at about 05:45 CST. The 0.8.48 promote's
agent check failed on it at 08:30 (#10086). The date had been readable for weeks. The board's login notice (#3532,
status.computeLoginAdvisories) covers only accounts an agent runs on, and the gate falls back to accounts with none
(#9079).

## What
- `engine/signindates.js`: for every non-API-key row `accounts.list()` gives, the refresh-token end date, dates only.
  The default row reads the bare keychain entry (CLAUDE_CONFIG_DIR unset), any other row its folder's entry (#2129),
  which is what an agent made from that row reads. `--json` schema 1, `--warn-days N` (default 3). Exit 0 ok,
  3 soon (under N x 24 h) or ended, 2 cannot tell, 64 bad argument. `main()` so the installed app (engine/, no
  tools/) runs it.
- `tools/signin-dates.js`: the same command from a checkout.
- The daily warning to the PM is a fleet job in Josh-Brain (signinwatch-9977), not in this repo: it names a machine
  and reaches it over ssh.

## Privacy condition (Splinter, 09:26, because it ships to every user)
The reader runs only when a person or our own job calls it. Nothing in the product calls it, and its output never
leaves the machine: not in the daily feedback report, the coordinator or a diagnostics bundle. Pinned by a test: no
file in the repo requires engine/signindates except tools/signin-dates.js and test files. The PR says so in one
sentence.

## Decided, rejected, weakest premise
- Decided: engine/, not tools/. Measured on the gate machine: no checkout there follows main, and the installed app
  ships engine/ only.
- Rejected: a `kosmos` CLI verb. It means more wiring, and an installed CLI can predate a verb. Rejected: reading only
  accounts with a live agent, since the gate does not.
- Weakest premise: that a launchd job in the logged-in session reads the keychain with no dialog on every gate
  machine. Measured on the fleet Mac (8 accounts, 11 to 14 ms each, no dialog). If a dialog does come, the 5 s cap
  turns it into "unreadable". That was measured with a stand-in that never answers: 5002 to 5004 ms, exit 2.

## Proof so far
- tools.signin-dates-9977.test.js: 8 tests, plus engine.reachable and tmpscope-first green.
- pre-pr on 87332fe504: one red (tmpscope-first, the new test file), fixed in e3f431746d.

## Review rounds
(recorded in the pre-challenge proof)
