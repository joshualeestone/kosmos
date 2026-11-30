# repeatclose-9514: a repeating task somebody else closed is told to its holder once (kosmos#9514)

**Done means:** when a repeating task is closed (or closed as replaced) by anyone but its holder, each holder of an open part
is sent one line: what replaced it and whether they are on that task, or that the watch has ended. Once, over restarts.

**Decided**
- The close stores who held it (`repeatEnded`); a sweep tells them when they are idle, through duepasttell's delivery loop
  (its items, words and mark passed in, not a fifth copy of the loop).
- What replaced it is read when the line is sent, at the end of the chain; named after the line went, the holder is told once more.
- Three days: a board that was off a weekend still tells; old closes never do. A reopen forgets it.
- No history line: the task already records that its repeat ended with the close, and the tell adds nothing to it there.
- Not told: the closer (by its token, or a part's pane claim), an agent off the project (kept, told when back), a swarm
  switched off, a paused or archived project.
**Not covered:** the rule stopped on an open task (it stays in its holder's list); the job itself, if one outside Kosmos still
runs (the line asks the holder to say so).
**Weakest premise:** that the closer is known. A close with no token (the person's terminal, an older CLI) is nobody's, so a
holder that closed its own task that way is told about it.

**Review 1 (opus, 6 WARNINGs, 5 NITs), taken:** only an open part makes the replacement the holder's; chains; a later replacement; a webhook's words left out; the routes and the tick pinned; the cases its titles claimed. Left: `repeatEnded` stays on a closed task (small, no secret); the part route reads the board before a 404.

**Review 2 (2 WARNINGs, 4 NITs), taken:** a replacement the holder is not on is named by number only; both routes run with a real token (server.repeatclose-9514.test.js). Left: the bulk close is the screen's (no closer); told once of a replacement, not again when that one is replaced.

**Review 3 (1 WARNING, 4 NITs): converged.** A holder that names the replacement itself is not told of it.
