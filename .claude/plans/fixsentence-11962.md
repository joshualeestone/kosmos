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

## Design notes for item 2 (19:15, before building)
- hiddenRefusal reads only k.home / k.homeId, so every check in sensitiveForFix before the final kept check needs only
  the BASE roots (home, data, workers, library ids, the wholesale named roots). Only the final
  `chain.some(c => k.kept.has(c.id))` needs the per-agent part.
- Proposed: keptRoots(..., { agents: false }) builds the base only; sensitiveForFix uses it, and at the end checks the
  base kept set, then agents one by one: idOf(workerDir(key)) once per agent; if that id is in the chain at index i>0,
  the file is kept when chain[i-1] is, by identity, own/f for some f in KOSMOS_WRITES (stat those only for THAT agent).
  Created agents need no per-agent work (the workers root is kept wholesale in the base).
- Verdict difference to settle (weakest premise): keptRoots kept idOf(own/f), which FOLLOWS a link, so a connected
  agent's CLAUDE.md linked to a file ELSEWHERE made that target kept. The per-chain check misses a target outside
  own. Options: (a) accept and record (advice only; a link to a file in the same folder, the common case, is still
  caught); (b) lstat each own/f and resolve only the links (lstat is cheap, but it is again 9 per agent). Decide (a)
  unless a reviewer finds a real case; write it on the card.
- The dead-mount concern is not removed by fewer stats: the first stat of a dead mount still blocks. Say so on the
  card: this cuts the count (116 -> agents + base), not the worst case.
- Pin: a test that counts fs.statSync calls (wrap it) during attach of a plain /tmp file with N connected agents,
  asserting at most base + N, plus the existing verdict tests unchanged.

## Calls made (19:35)
- Item 1: kept by spelling. Identity would resolve other agents' project folders on a refusal, which #7232 B3 forbids
  (dead mount, share, another agent's folder). allowedRoot resolves nothing when no project of the agent holds the
  file, which is exactly the NOT_YOURS path that gets the fix, so there is no identity to reuse. Rejected: full
  identity; reusing allowedRoot's depthCache. Weakest premise: a nested project spelled through a link still gets the
  fix (advice only; the attach itself is still refused).
- Item 2: done as designed; a connected agent's brief linked to a file elsewhere no longer makes that target kept
  (accepted, advice only). Fewer stats, not a cure for a dead mount: the first stat of each agent's folder remains.
- Item 3: done by chain position. Item 4: tests added for a connected agent's kept files.

## Challenge loop iteration 1 (opus) and the calls it forced
- W1: agentKeptIn now counts a kept name by its link target anywhere below the agent's folder (idOf follows the link),
  not only as the child at the folder: a start.log linked to own/logs/start.log keeps its target (test added; red
  under the child-only rule). NOT followed, decided: a kept name linking OUT of the agent's folder (own/Inbox ->
  /Volumes/X/Inbox, or a brief linked elsewhere). Seeing it needs an lstat of every name of every agent on each
  refusal, which is the cost item 2 removes. Advice only: the attach itself stays refused, and the fix sentence only
  names the person's own Files folder. Weakest premise: a colleague's Inbox linked to another volume is a real setup.
- W2: the pin now records stat, lstat, exists, readlink and realpath of ANY path below the agent's folder, not five
  exact names (red under the full keptRoots on Files).
- W3: the item 3 test makes the link with type 'junction', so Windows CI runs it against a real junction.
- Nits taken: workersId passed in (no second stat), keptRoots header names agents:false, the created-agent branch
  only continues (the base keeps the workers root).

## Challenge loop iteration 2 (sonnet)
- BLOCKER (from my iteration 1 nit): dropping found.add(oid) for a created agent lost a created agent whose folder in
  the workers root links to another disk (its real path is outside the workers root, so the base set never saw it).
  Restored; test with a linked worker folder (red without it).
- W: a connected agent's Files now has its own arms: a reply gets the fix, a room post does not (red when the agentFiles
  check reads only the base set).
- Nit: the "links OUT" gap above also covers a connected agent's Files linked to another disk: a room post then gets
  the fix for a colleague's file there. Same reasoning; the attach is still refused.

## Challenge loop iteration 3 (opus)
- W: the "links OUT" deferral from iterations 1 and 2 is REVERSED. The reviewer's point holds: the fix sentence is the
  very step (copy into your own Files) that carries the file past the kept-folder refusal, so "advice only" was not a
  reason. Now: when the file or a folder above it carries a kept name (Files, Inbox, start.log, a brief or its
  .previous), sensitiveForFix also reads the full keptRoots list, as main did. A plain refusal (/tmp/x.txt) still reads
  no agent's names, so item 2's pin holds. Test: a connected agent's AGENTS.md linked to OUTSIDE/shared-repo/CLAUDE.md
  gets no fix (red without the fallback). Weakest premise now: a kept name linked to a target with a DIFFERENT name
  outside the agent's folder (Inbox -> /Volumes/X/mail) is still missed; link targets usually keep the name.
- Nits taken: the item 3 rule reuses the name rule's Temp cut; the test's folder restore says what failed.

## Challenge loop iteration 4 (sonnet)
- W: the full-list fallback also looks at the path as given, so GEMINI.md linked to a repo's instructions.md, attached
  through the link, gets no fix (test; red without the given check). Left: naming a differently-named target directly.
- W x2: two tests had been answered by the fallback instead of agentKeptIn. The created-agent test now uses an ordinary
  name (notes-11962.txt), and the in-folder link targets logs/launch-11962.txt. Each is red under its own mutation
  (created-agent branch dropped; child-only rule), proven 20:05 after this round.
- Card wording (nit): the cost saving is for a refusal whose path carries no kept name. A file in a colleague's Files,
  the card's own case, still reads every agent's names, as main did.

## Challenge loop iteration 5 (opus)
- W (differently-named link target attached by its own path): duplicate of the gap left in iteration 4; stays deferred.
  Closing it means an lstat of every connected agent's names on every refusal, the cost item 2 removes, and a dead
  mount under an agent's folder would then block every plain refusal again. Now also stated at the code, in the
  sensitiveForFix header, as a RESIDUAL.
- Nits taken: header accuracy; the connected-agent test says which arms reach agentKeptIn. Not taken: the second
  keptRoots call re-stats the base roots on kept-name paths (small, kept simple); the read pin's unhooked calls
  (nothing uses them).
