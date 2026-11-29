# codextrust-9419: no folder trust in the person's own ~/.codex off Windows (kosmos#9419)

## Finished looks like
Making, adopting, repairing or switching a default-account Codex agent, and the trust-and-restart route, leave the
person's ~/.codex/config.toml as it was on a Mac and on Linux, and the agent still starts trusted in its private home.

## Why it was safe to stop the write (read in the code)
- bin/agent-supervisor.sh (#4592) gives every Codex agent a private home (codexruntime.forSession) and writes the
  folder trust into it with trustCodexFolder(folder, runtimeHome, false) at every launch, before it refuses a private
  home that resolves to the account home; it refuses to start an agent it cannot give a private home. Pinned by
  supervisor.codexhook-5812.test.js ("a codex launch installs the hook and its trust record in the private home").
- Nothing else reads the person-home entry (status, codexsession and personalinstr read other things).
- Windows is different: win32codexsup runs each `codex exec` turn with CODEX_HOME set to the account home itself, and a
  turn without autonomy may lean on the project's trust level. So Windows keeps the write (personCodexTrustNeeded).

## Change (engine/create.js)
- personCodexTrustNeeded() (Windows only) and personCodexHomeSkipped(home, agentDefaultAccount): true when the write
  would land in the person's default Codex home (by path, so a switch that passes that folder explicitly is caught
  too) off Windows.
- trustCodexFolder returns without writing when it is skipped; the supervisor's private-home write is a different path.
- trustAgentFolder (the trust-and-restart route and the class-1 sweep) answers wrote: false with a reason instead of
  claiming a write; the restart is not gated on it and still runs.
- Not changed: named Kosmos account homes (Kosmos owns them), Windows, and entries already written (forgetCodexFolder
  still removes them; the card says removing them is its own decision).

## Tests updated to the new contract (each was pinning the old write)
create.setprovider-writes-2811 (exact set, the trust gate, the plist gate), create.codex-wedge-2129b (trust and forget,
the forget now on a hand-seeded old entry), create.test #245 and #246, discover.adopt #1159 (with a control that the
read can see an entry), register #1337, server.trust-restart-fallback-2129. Those that run on Windows (2811, 2129b,
#1337, the route) keep their old assertion there; #245, #246 and #1159 already skip on Windows (review 1).
All 19 trust-related test files: 843 tests, 0 failing. Mutation: removing the guard turns 6 red.

- engine/class1-autohandle.js: its summary says it wrote the trust key only when it did (review 1).

## Not in this change (review 1, stated)
- A default-account agent on a board whose environment sets CODEX_HOME still gets the trust written into that folder,
  the person's own Codex home under another name. Same class; it needs engine/create.codex-wedge-2129b's CONTROL
  reworked (that control writes into the engine's CODEX_HOME on purpose). Noted on the card for a follow-up.
- No Mac test now drives setProvider's trust-write refusal for a named OpenAI account; the Windows run still covers
  the gate, and named homes are unchanged here.

## Rejected
- Writing the trust into the private home from create.js too: the supervisor already does at every launch, and the
  home may not exist yet at create time.
- Stopping the write on Windows: its turns run in the account home.

## Weakest premise
That no Mac or Linux path starts a Kosmos Codex agent outside the supervisor's private home. The supervisor fails
closed when it cannot make one, but a path I did not read (an old installed supervisor copy) would start untrusted.
