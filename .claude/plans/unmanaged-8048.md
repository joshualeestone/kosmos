# unmanaged-8048: agents Kosmos did not start are counted where they run (kosmos#8048, slice A: the stale reading)

**Done means:** an account whose only agents were started outside Kosmos has its usage asked on the timed poll. Nothing moves them.

**Measured before (2026-11-30, this Mac, 0.8.39):** 18 of 20 listed agents have no Kosmos startup job, so the walk skips them and still calls itself complete. planPoll asks only accounts with agents, at risk, or named as a target, so account-c (nine working agents) was last asked on 11-28 23:33 and account-f read as full with nobody on it.

**The change**
- engine/outsideagents.js: for each running Claude agent of ours whose startup job is MISSING (not unreadable), the account its own session is on, by the reader status.js already has (readPaneLogin). Asynchronous, one at a time, cached three hours, kept through one failed read for the same pane.
- server.js usagePollPlan: such an agent makes its account one that has agents. Not read yet is "cannot tell", which the poll already treats as ask.
- planPoll takes hasMovable: only agents Kosmos could move make an account at risk need targets read. The others are measured, not moved.
- The read runs before each timed poll and the first one, bounded at 60 s, only where the poll itself may run.

**Live, read only, on this Mac's real roster:** 18 found, 18 read in 90 ms, the thread never held over 1 ms; the same accounts which-account.sh names.

**Not in this slice:** saying it. Settings and the record still show no names for these agents (slice B): "N agents here were not started by Kosmos, so it cannot move them". The mover's own list, the Move button and the account guards (disconnect, remove) are unchanged on purpose.

**Rejected:** merging them into claudeAgentsByAccount().on(): the mover, the Move button and the disconnect guard read it, and each would then act on an agent it cannot restart.

**Room is per account, not per folder (Splinter):** the same login can be signed in from two folders. decide() already treats two rows of one email and organization as one account (sameAccount), so a target is never the same login by another folder; this slice adds no count of room.

**Weakest premise:** a session read once is right until the next poll. An agent restarted on another account keeps its pane target, so for up to one poll (30 min) its old account is asked as well as its new one is not. Windows has no pane to read and is unchanged (an agent there stays unread, so its accounts are asked).
