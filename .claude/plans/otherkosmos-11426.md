# kosmos#11426: account folders and the agents of other Kosmoses (and removed agents)

## Problem
Account folders (`.claude-*`, `.codex-*`, `.gemini-*`, `.grok-*`) sit under `AGENT_WORKFORCE_HOME`. A Kosmos (a world)
changes only its data roots (`worlds.WORLD_ROOT_ENV_VARS`), never that, so every Kosmos on a computer shares the
folders. `agentsByAccountWalk` (server.js) reads only the open Kosmos and leaves removed agents out, then says it is
complete. So:
1. a label-less add (#11412's `accountFolderInUse`) can take a keyless folder an agent of another Kosmos names, and
   Disconnect / Remove can take an account from under such an agent;
2. a label-less add can take a keyless folder a removed agent of this Kosmos names; put back, it starts there.

## Change
- `engine/otherkosmosagents.js` (new):
  - `otherKosmosAgents(runner, { includeRemoved })`: the agents of every OTHER Kosmos in the world registry, from each
    one's own profiles folder and launch files (`create.readJobVerdict(name, worldId)`), with folder and Kosmos name.
    Fail-closed: an unreadable or corrupt registry, profiles folder or removed list, or a launch file that is neither
    read nor proven absent, makes `complete` false. Not failures: no registry file (only the default Kosmos ever
    existed), and a data folder that is none of the registry's Kosmoses (a sandbox), as `orgrollup.otherWorlds` answers.
    The registry is read directly because `worlds.readRegistry` answers a corrupt file with the default alone.
  - `removedAgentsHere(runner)`: this Kosmos's removed agents and the folders their launch files name, reading the
    removed list directly (`remove.removedAgents` answers an unreadable list with none).
- server.js:
  - `accountFolderInUse` adds both (others with removed agents included): a folder handed out must not be one any of
    them comes back to.
  - `agentsOfOtherKosmosOnAccount` / `usedElsewhereRefusal`: Disconnect and Remove for the key routes (Gemini, Grok and
    the other `handleApikeyAccountDelete` providers), OpenAI and Claude refuse when another Kosmos's agent is on the
    account, with `usedElsewhere` naming each agent and its Kosmos and `usedBy: []`.

## Decisions
- Other Kosmoses' agents are kept OUT of `usedBy`. The disconnect-and-stop paths stop every name in `usedBy`; this
  board must never stop, or try to stop, an agent of another Kosmos. The refusal is placed right after the
  completeness check, before any stop, and says to move them in that Kosmos.
- A removed agent does not block Disconnect / Remove in another Kosmos either (the card's rule, and `knownAgentNames`'
  for this one): the other Kosmos's removed list is read and applied, and an unreadable one is "cannot tell".
- No child process per Kosmos (as orgrollup does for its reads): only names, the removed list and launch files are
  needed, all readable by path, so no other store is loaded into this process.
- The GET accounts list's "unlisted" rows are unchanged (out of scope: they list, they decide nothing).

- A launch file is "proven absent" through `create.jobPresence(name, platform, worldId)` when `readJobVerdict` gives no
  job without saying `absent` (a Mac plist: missing and unreadable look the same there). Otherwise every profile with
  no launch file made the whole answer "cannot tell", and every add and Disconnect refused.
- Another Kosmos's removed entry drops an agent only on an EXACT name match, as `knownAgentNames` does here. A
  differently spelled entry leaves the agent counted, which can only refuse more (a looser match, by `safeKey`, could
  drop a live agent whose removed entry is another spelling, kosmos#8112's case, and take its account).
- Which registry entry is THIS Kosmos is decided on canonical paths (realpath, case-folded on Windows): a symlinked home
  or /var against /private/var must not make it look like no Kosmos, which reads no others. A data folder that is
  truly none of the registry's Kosmoses (a sandbox, a hand-set AGENT_WORKFORCE_DATA) still reads none, as
  `orgrollup.otherWorlds` does: failing closed there would refuse every Disconnect on such a board.
- Account folders are compared by `sameAccountFolder` (case-blind on Windows), in both the add's walk and the other
  Kosmos refusal, since another Kosmos's launch file may spell a folder in another case there.
- This Kosmos's removed entry keeps the person's spelling ("Cai", kosmos#8112); its launch file is looked up under
  `store.safeKey` of it when the spelling is not a machine name, and a name with no such form is "cannot tell".
- A "cannot tell" refusal names the Kosmos something could not be read in, so the person knows where to look.
- The registry is read once; its list comes from that read (the default Kosmos added, as `readRegistry` does).
- The refusal names agents by the profile's display name, and names this Kosmos's own agents on the account too, so
  one refusal tells the person everything. `usedBy` stays empty, so the page offers no "Disconnect and stop".
- Cost: on Windows each other-Kosmos agent is one fresh Task Scheduler read on the request path: its cached entry is
  forgotten first (`win32job.forgetTaskSpec`, now exported), because this board's cache is busted only by its own
  install/remove/enable/disable and would keep a stale answer about another board's task (absent, or an old account)
  until restart. So the Windows cost grows linearly with the other Kosmoses' agents, of every runner (the runner is
  known only from the task), each a synchronous schtasks read. Accepted: Disconnect, Remove and a label-less add over a
  keyless folder are rare, and a stale answer there takes an account. Not measured on a Windows box with several Kosmoses.
  jobPresence is reached when the launch-file read cannot tell (a Mac plist, a Windows read that failed, a masked or
  unreadable Linux unit), only when the add meets an existing keyless folder or a Disconnect / Remove runs. Not capped: a cap would have
  to fail closed, which on a large Kosmos would refuse every Disconnect.

## Known gaps (recorded, not closed here)
- Another Kosmos's removed entry spelled otherwise than its profile (kosmos#8112) keeps blocking here, and the refusal
  tells the person to move an agent that has no card there. Fails closed; the person can Restore and remove it again.
- A masked systemd unit (Linux) in another Kosmos reads as "cannot tell", so every add and Disconnect here refuses
  until it is unmasked; the same as a masked unit of this Kosmos does today.
- An agent of another Kosmos with a launch file but no profile there is missed (see the weakest premise). On the card.
- An agent of another Kosmos moved off the DEFAULT Claude account whose session has not restarted still runs on the
  default sign-in, while its launch file already names the new folder. kosmos#10943's guard (`accountmove.busy()`,
  `agentsStillRunningOnDefault()`) covers this Kosmos only. Reading another Kosmos's move state or sessions needs its
  store; noted on the card.

## Weakest premise
That a profile file is the full list of another Kosmos's agents. It is what `register.known()` uses for this one, and a
running agent always has one, but an agent adopted from panes with no profile in that Kosmos would be missed. Its
roster cannot be read without loading that store. That gap fails OPEN (the agent is missed), so it is the one to
watch. Not measured: which paths, if any, leave an agent of a Kosmos with a launch file and no profile there.

## Tests
`server.otherkosmos-11426.test.js` (17): the OpenAI and Claude refusals hold with an agent of THIS Kosmos on the same
account and stopAgents sent, and no stop command runs (the removal runner records none); the add skips a folder a REMOVED agent of another Kosmos names; every read of
another Kosmos's launch file forgets the cached answer first; a removed entry spelled Gonecap still finds its launch file; a "cannot tell"
refusal names the Kosmos; seen from a non-default Kosmos, the default Kosmos's agent is read; the reader; a profile or removed agent with no launch file is absent, not
"cannot tell"; another Kosmos's removed entry must match exactly (Cai does not drop cai, cai does); a corrupt removed
list or unreadable profiles folder there is "cannot tell"; a symlinked spelling of this Kosmos's folder still finds
the others; the Disconnect refusal uses the display name and names this Kosmos's own agent too; the reader (and a sandbox folder outside the registry reads none; another
runner's agent is not counted); case 1 add; case 2 add; Gemini Disconnect refuses, `usedBy` empty; CONTROL a removed
agent of another Kosmos does not block; OpenAI and Claude Remove refuse with `stopAgents: true` and take nothing; a
corrupt registry is "cannot tell" for both Disconnect and the add.
Mutants, each red: add without others (fail 1), add without removed here (fail 1), no key-route gate (fail 2), no
OpenAI gate (fail 1), no Claude gate (fail 1), removed counted in Disconnect (fail 1), no jobPresence fallback (fail 5), case-blind removed match (fail 1), no realpath (fail 1), machine name in
the refusal (fail 1), this Kosmos's agents left out of the words (fail 1), default Kosmos skipped
(fail 1), capitalised removed entry skipped (fail 1), refusal not naming the Kosmos (fail 1), no cache forget (fail 1), OpenAI refusal moved below the stop (fail 1: launchctl disable and bootout ran), add path not counting another Kosmos's
removed agents (fail 1),
corrupt registry read as none
(fail 1).
