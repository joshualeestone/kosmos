# kosmos#10228 slice 2c, wall half: agy behind the wall; agent-homes behind every walled agent's wall

Stacked on kcbundle-10228 (the release half, which ships kosmos-kc). Fleet Builders task 31. Baron reviews.

## Finished looks like
- A listed Antigravity (agy) agent on a Mac starts with its own home (slice 2) AND behind the keychain wall: its
  tool cannot read the person's Keychains folder, nor another agent's own home, but reads and writes its own home
  (and so its own keychain) as before.
- Every walled agent (Codex, Grok, Gemini) is also refused `<store>/agent-homes`, so it cannot open an agy agent's
  empty-password keychain by its path.
- Anyone not listed starts exactly as today (launch compared word for word, as the existing tests do).
- A wall that cannot be built for agy leaves it starting with its own home and no wall, and its log says why
  (the same rule as every other runner: a wall that cannot be built never stops an agent).
- The module header and slice 2's "WHAT IT DOES NOT STOP" say what is now closed and what is not.

## Measured (2026-12-09, macOS 27.0.1, this Mac, stand-ins only, scratch store under the scratchpad)
Profile: the shipped rules plus `(deny file-read* file-write* (subpath AGENT_HOMES))` and, for agy only,
`(allow file-read* file-write* (subpath OWN_HOME))` after it.
- The later allow wins over the earlier deny (SBPL, last match): own home file reads ("mine") and writes ("ok");
  another agent's home refused for read and write; the person's Keychains stand-in refused; listing agent-homes
  itself refused; a `..` path into the own home still reads. Control: no wall, the other home reads ("theirs").
- Codex-style profile (no OWN_HOME allow): the agy home's file is refused.
- Review round 7 found, and this measured: with only the subpath allow, a walled agy could not `cd` into its own
  home, nor resolve its path (JS and native realpath, `pwd -P`: "Operation not permitted"), because the agent-homes
  folder itself could not be looked at. Adding `(allow file-read-metadata (literal AGENT_HOMES))` fixes all four;
  listing agent-homes and looking at another agent's home stay refused. A test arm pins both, with the rule taken
  out as its control.
- A keychain made by decideHome's own steps under HOME=<own home>: behind the agy wall, kosmos-kc status reads
  "unlocked", `security default-keychain` names it, the search list is it plus System.keychain, and a stand-in
  generic password written to it by path is found again by a default search. The person's search list and default
  keychain were read before and after: unchanged. Every step under a 15 s alarm; the write ran only after default
  and unlocked were both proven.

## Call made
- One profile builder: the shipped PROFILE gains the AGENT_HOMES rule for every runner; `wordsFor` takes the
  agent-homes folder too; an agy wall adds the OWN_HOME allow rule as its last rule.
- agent-homes path: `realpath(store.ROOT)/agent-homes` (the sandbox matches resolved paths; the folder may not
  exist yet for a Codex-only person, so the store root is resolved, not agent-homes itself).
- `launchPrefix(name, 'antigravity')`: the engine works the own home out itself (ownHomeDir, the same default
  decideHome uses) and requires it to exist and resolve to `<realpath store root>/agent-homes/<name>`. The
  supervisor's agy arm asks it after slice 2's own-home step, only when `_OWN_HOME` is set, and puts the words
  before `"$CLAUDE"` in its tmux_new_session line. With no answer at all it logs that it starts without the wall.
- The own home given back must neither sit inside nor contain the Keychains folder or a log folder.

## Rejected
- Stopping agy when the wall cannot be built: slice 2 already keeps its sign-in out of the person's keychain; the
  wall narrows further. Same rule as the other runners.
- A separate agy profile text: two copies drift; the shared rules must stay one string the tests pin.
- Denying the whole store: the kosmos CLI in the pane needs the board's token under it (ownHomePins).

## Weakest premises
- That agy keeps its sign-in in the FILE keychain under HOME. If it uses the data-protection keychain (secd, by the
  real account), HOME does not redirect it and the wall does not see it. Unmeasured: no signed-in agy run (Ruling 3).
- That agy starts and runs a turn behind the wall: slice 1 measured agy STARTS behind the log-folder rules; a turn
  is unmeasured.
- The tmux route round the wall (module header) still stands: the wall is against a tool's habits, not an agent that
  sets out to go round it.

- That `fs.realpathSync.native` gives a folder's name as the disk spells it on macOS (measured 2026-12-09, and pinned
  by a Mac-only test arm). If a later macOS or Node gave it as typed, the wall's own check would pass a name that
  differs only in letter case; the own-home step's own check (`spelled`, the same call) would then pass it too.

- That Antigravity's own sandbox (`agy --sandbox`, which would not start inside this wall, as the Gemini CLI's does
  not) is never on for a walled agent. Kosmos never passes `--sandbox` (bin/agent-supervisor.sh, _AGY_ARGS), and the
  agent runs with a home of its own that Kosmos makes empty, so none of the person's settings reach it. If a later
  agy turned its sandbox on by default or from the environment, the agent would not start behind the wall; the
  Gemini arm's check (geminiSandboxOn) would then be copied for agy.
- The native realpath also changes how the Keychains folder is named for Codex, Grok and Gemini: as the disk spells
  it, which is the form the sandbox matches. The agents' homes folder, when it exists, is named the same way.

## What would change my mind
- A signed-in agy that cannot sign in behind the wall: then agy keeps only its own home, unwalled, until measured.
