# unmanaged-8048: agents Kosmos did not start are counted where they run (kosmos#8048, slice A: the stale reading)

**Done means:** an account whose only agents were started outside Kosmos has its usage asked on the timed poll. Nothing moves them.

**Measured before (2026-11-30, this Mac, 0.8.39):** 18 of 20 listed agents have no Kosmos startup job, so the walk skips them and still calls itself complete. planPoll asks only accounts with agents, at risk, or named as a target, so account-c (nine working agents) was last asked on 11-28 23:33 and account-f read as full with nobody on it.

**The change**
- engine/outsideagents.js: for each running Claude agent of ours whose startup job is MISSING (not unreadable), the account its own session is on (status.paneAccountRead: the Claude process under the pane, found, never assumed to be the pane's own, since a launcher may leave a shell there). Asynchronous, one at a time. A failed look is never "on no account" at once: the last answer is kept three hours, then it is unread, and after three failed looks in a row with no answer it counts as none, so one that can never be read does not have every account asked for ever (the usage endpoint refuses for hours).
- server.js usagePollPlan: such an agent makes its account one that has agents. Not read yet is "cannot tell", which the poll already treats as ask.
- planPoll takes hasMovable: only agents Kosmos could move make an account at risk need targets read. The others are measured, not moved.
- The read runs before each timed poll and the first one, settles always and within 60 s (outsideagents.settled), and only where the poll itself may run with auto-balance on.
- The triggered read of empty accounts does not count an unread agent: there "cannot tell" leaves an account out, so one would cancel the whole read.

**Live, read only, on this Mac's real roster:** 18 found, 18 read in 90 ms, the thread never held over 1 ms; the same accounts which-account.sh names.

**Not in this slice:** saying it. Settings and the record still show no names for these agents (slice B): "N agents here were not started by Kosmos, so it cannot move them". The mover's own list, the Move button and the account guards (disconnect, remove) are unchanged on purpose.

**Rejected:** merging them into claudeAgentsByAccount().on(): the mover, the Move button and the disconnect guard read it, and each would then act on an agent it cannot restart.

**Room is per account, not per folder (Splinter):** the same login can be signed in from two folders. decide() already treats two rows of one email and organization as one account (sameAccount), so a target is never the same login by another folder; this slice adds no count of room.

**Weakest premise:** an agent restarted on another account keeps its pane, so if the look after that fails, its old account is believed for up to three hours. Each timed poll looks first, so this needs the looks to keep failing.

**Known limits:** a config folder with a space in its path is cut at the space by the ps read (as the login notice already is), so it matches no account. On Windows there is no pane to read: an agent with no job there is on none, as before.

## Review round 1 (opus): 4 important, 5 minor, all taken
Failed look read as none (this card's own bug again); an unread agent cancelled the triggered target read; a shell-led pane read as the default account; the timer chain untested (it is one tested function now); a second full roster per poll (sweepRoster); read with auto-balance off; links; this plan's text; planPoll's doc.

## Review round 2 (sonnet): 1 important, 5 minor; 4 taken, 2 named
- Taken: the timer step (read, then tick, then next) is outsideagents.pollAfter, and its gate readAllowed, both tested, so a regression in the wiring fails a test (the important one). A roster that could not be read is "cannot tell", never "no outside agents". A session that can never be read stays none, rather than going unread again every three hours. The step can no longer reject unhandled (next and tick are caught inside it).
- Named, not changed: a hung refresh is joined by the next one, so readings can be old while it runs; each look has a hard limit and entries expire, so it is staleness, never a wedge. The poll and the read use different rosters a few seconds apart; a retargeted pane reads unread, which is ask, which is safe.
- status.paneAccountRead now has a test on real processes (a launcher with the agent under it), as the handoff asked.
- Mutants: 8 of 8 red on outsideagents and the plan wiring, 4 of 4 red on paneAccountRead, each checked to have applied.
