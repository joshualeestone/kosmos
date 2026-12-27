# handoffscan-11911: warn when a handoff holds something credential-shaped

## Finished looks like
When Kosmos types a pickup line into a fresh session (the restart flow, and the account move's pickup and maybe-restarted
lines), and the handoff it names holds text shaped like a key, password or token, the line ends with one sentence naming
the line numbers, never the text. Nothing is blocked.

## Built
- `engine/handoffscan.js`: `credentialLines(text)`, `scanFile(path)` (missing, folder, over 256 KB: nothing), `warning(lines)`, `warningFor(path)`.
- `engine/handoff-restart.js`: `pickupPrompt(path, warn)` and `maybeRestartedPrompt(path, warn)` append it; no I/O there.
- `server.js`: the three pickup calls pass `handoffScan.warningFor(...)`.

## Decided
- The detector is `engine/secretmask.js`, not the card's "pre-push private-words check": that one matches the fleet's private word list on this Mac (names, internal terms), is not shipped, and the report came from a person's Windows install.
- Every secretmask kind counts except `long_token`. Measured on 21 fleet handoffs (12-27): ordinary ones had 0 hits; the only hits (31 in one 6,000-line archive, 1 in another) were all `long_token` on file paths and web addresses. Warning on them would teach agents to ignore the warning.
- Kept, knowing it over-warns (review 1, measured): the bare "key:" rule fires on notes like "Cache key: run-52141740261", and named shapes fire on placeholders. A "key: <value>" line is also how a real key is pasted into notes. Pinned by a test so a change is noticed.
- `split_search_limit` counts (review 2): secretmask gives up on such a line before its key shapes run, so a key there would otherwise pass. Not tested: no input was built to exhaust the budget.
- A private key block (PEM or PGP) is reported BEGIN through END (review 2), capped at 200 lines with no END, after which scanning carries on with the next line (review 3); a block on one line is one line. A BEGIN quoted in prose with no END over-warns on up to 200 lines.
- The warning names runs ("lines 2 to 28 and 40"), up to eight, then counts the rest (review 4: five single numbers hid a token after a key block). A BEGIN inside a block restarts the 200-line cap (review 4).
- Not handled: an END and the next BEGIN joined on one line (two key files pasted with no newline); the second block's body goes unnamed.
- Cap 256 KB (review 3): the scan is synchronous inside the pickups, and 1 MB took about 260 ms with held secrets. Fleet handoffs are about 20 KB; only archives, which no pickup names, are larger.
- UTF-16 handoffs with a byte order mark are decoded (review 2: Windows PowerShell 5 writes them). Without a mark they are read as UTF-8 and match nothing.
- The warning says "If it is real, take it out" (review 2): it knowingly over-warns, so it gives the agent the out.
- The scan uses `secretmask.maskUncached` (new, review 1): through `mask()` each line took a cache slot, evicting stored rows and keeping the handoff's raw lines in memory.
- At the pickup, not the write: Kosmos does not write the handoff (the card's weakest premise). The pickup is the moment Kosmos next touches the finished file, and the reader is the session about to copy it.
- Rejected: blocking (the card's own call), and scanning on every sweep (more prompts for the same file).

## Weakest premise
That excluding `long_token` loses little. A key with no known prefix, not in an assignment and not a value Kosmos holds, is caught only by `long_token`, so it goes unwarned. The trade is noise against reach; one line in `NOT_A_FIND` changes it.

## Not covered
- A handoff an agent writes and never restarts from (no pickup). The `kosmos handoff` command could carry the same check later.
- The fill-band handoff prompt (autohandoff) is unchanged: it asks for a handoff, it does not hand one over.

## Checks run
handoffscan-11911 11/11 (mutant: the pre-review-3 loop index fails the block test) (controls: the long path fires long_token and is still not warned; mask() of a new text takes a cache slot; UTF-16 read as UTF-8 matches nothing; mutant maskUncached-through-mask fails the cache test); handoff-restart, server.handoff-restart-3492, accountmove-handoff-9010, server.agyhold-4588 (two text pins updated), engine.reachable, tools.all-node-tests-considered: 81/81. Mutants: no exclusion fails 4; one server call unwired fails 1.
