# fixsentence-11962: the attach refusal's fix sentence, the four follow-ups of #11958 (PR #11961)

Card: kosmos#11962 (night shift, Renet Tilley, claimed 19:05 CST 12-28). Code: engine/replyfile.js,
sensitiveForFix (about line 766), inAnyProject (about 813), keptRoots (233), attach (about 870).

## What the code does now (read 12-28)
- attach -> allowedRoot returns null (NOT_YOURS) -> `offer` computes sensitiveForFix, which calls keptRoots FIRST.
- keptRoots loops every agent: create.workerDir(key) and, for a connected agent, idOf(own/f) for every f in
  KOSMOS_WRITES (each idOf is a stat). The card measured 116 stats for 5 agents. On main, a refusal with no project
  of the agent's returned from allowedRoot before keptRoots, so this cost is new to plain refusals.
- inAnyProject judges by spelling only, by design (#7232 B3: a refusal never resolves another agent's folder).

## Plan, by the card's items
2 (cost, do first): split the agent part of keptRoots out of the advice path. sensitiveForFix needs from k only
  home/data/workers/library ids up to the last step; only the final "is the file under something kept" check needs
  the agents. Replace that with a per-chain check: stat each agent's folder ONCE (create.workerDir), and only if its
  id is in the file's chain look at the KOSMOS_WRITES names below it (by identity of that one child). 116 -> about
  agents+base stats. Run the cheap checks (dot names, system tops, AppData, project spelling) before any agent stat.
  Pin it: a test counting fs stats (or idOf calls) on a refusal with N connected agents, and the same verdicts.
4 (tests): add tests for a connected agent's Inbox, start.log, CLAUDE.md / AGENTS.md / GEMINI.md and .previous:
  no fix. And a junctioned home AppData on the Windows stand-in (feedback: run Windows-only tests in the stand-in).
3 (Windows junction): apply the same "nearer than the Temp" cut to the identity AppData rule
  (`win && within(idOf(home/AppData)) && !temps.some(within)`): the cut must be by position in the chain, as the
  name rule above it does, not "any Temp anywhere in the chain".
1 (project by identity): DECIDE, probably decline. Identity needs resolving the project folder (a stat that follows
  links), which #7232 forbids on a refusal (dead mount, share, another agent's folder). The only free identities are
  allowedRoot's depthCache, filled only when the agent HAS a project holding the file; on the plain refusal (no own
  project) nothing was resolved. Option: return the depthCache from allowedRoot and reuse it when present; otherwise
  spelling. Write the call, the rejected full-identity option, and the weakest premise on the card.

## Weakest premise
That a per-chain identity check over agent folders gives the same verdicts as the kept-set membership for every
KOSMOS_WRITES entry (a kept FILE that is a link elsewhere: keptRoots used idOf(own/f), which follows the link).
