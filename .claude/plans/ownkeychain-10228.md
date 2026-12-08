# ownkeychain-10228: slice 2 of kosmos#10228, an own home and own keychain for a listed agy agent

Was stacked on geminislice-10228 (PR #10487, merged 12-08 09:30); rebased onto main 12-08, no line of the change moved (same patch id).

## Finished looks like

An agent the person lists in `agent-keychain-wall.json` that runs Antigravity (agy) on a Mac starts with
`HOME=<store root>/agent-homes/<roster name>`. That home holds `Library/Keychains/login.keychain-db`, made by
Kosmos the first time. So agy saves its sign-in in a keychain of its own, and the person's login keychain is not
in its search list. It is NOT a wall: agy still runs as the person, outside slice 1's sandbox, so it can still open
the person's keychain or files by their full path (review 1). An agent that is not listed starts exactly as today (the built launch is identical).
If the own keychain cannot be made, or it reads as locked, the agent does NOT start, and its log says why
in one line. It never falls back to the person's HOME. The PR says plainly that the signed-in arm has not been
run (Ruling 3, 12-06 15:29).

## Measured (12-08, stand-ins only; on the card, comments 7519990839 and 7520016587)

- Under HOME=<own home>, the keychain the Security framework uses follows HOME. With no keychain, there is no
  default. A `login.keychain-db` there becomes the default and the only search entry. A secret saved with no
  keychain named lands there; the person's login keychain does not get it, and the person's entries are not
  visible. The person's own search list and default were unchanged in every arm.
- A keychain named login.keychain-db stays unlocked after lock-keychain, and a password unlock fails on it
  (rc 51). Other names lock and unlock correctly, but `-s` under HOME does not make them the default.
- New keychains are lock-on-sleep, timeout 300s; `set-keychain-settings` with no options makes them no-timeout.
- INCIDENT: a write with no usable default raised a SecurityAgent dialog. Every keychain step here therefore
  names its keychain, runs with a timeout, and is never a write without a proven default.

## Build

1. `engine/keychainwall.js`: `ownHomeFor(name, runner, seams)` returns `{ home, stop, why }`. It only acts for a
   listed agent with runner `antigravity` on darwin; for everyone else it returns `{ home: '' }` and changes
   nothing.
   - The home path must have no line break, and the name must be a roster name (no `/`, no `..`).
   - Make `<home>/Library/Keychains` (mode 700).
   - Run `HOME=<home> /usr/bin/security create-keychain -p '' <home>/Library/Keychains/login.keychain` only if
     the file is missing, with a 10 second timeout (the order of the checks after it is under "Costs said plainly
     (review 2)": default, then the lock check, then `set-keychain-settings`).
   - Then `HOME=<home> /usr/bin/security default-keychain` must print that path. Otherwise refuse.
2. Lock check without a dialog. OPEN: bash and node cannot call SecKeychainGetStatus.
   - Candidates:
     - (a) a small Swift helper built with the Mac app, as native-se is;
     - (b) `security show-keychain-info`, which must first be measured on a locked keychain of another name
       and shown never to prompt;
     - (c) skip the check, on the measured fact that the login-named keychain does not lock in this session.
   - Decide by measurement, (b) first.
3. `bin/agent-supervisor.sh`, antigravity arm: ask the engine (H/S/E/P/Y lines, beside the wall's W/Y). If listed,
   replace HOME in PANE_ENV with the own home. On a refusal, `say` the reason and exit without starting.
4. Tests (`supervisor.keychainwall-10228.test.js` or a new file):
   - not listed: the built launch is unchanged;
   - listed: HOME is the own home;
   - a damaged list: unchanged and says so;
   - a refusal does not start the agent.
   - All with a seam for `security` (no real keychain in a test), except one darwin-only arm that makes a
     keychain under a test-owned home and proves the default follows HOME, with the person's list and default
     checked before and after.
5. Add-provider copy: unchanged (slice 1's sentence stands).

## Decided while building (12-08 08:3x CST)

- **Lock check:** (a), a small Swift helper, native-kc/main.swift (`kosmos-kc status <file>`, which prints
  unlocked or locked). Measured with a control: it reads locked after lock-keychain and unlocked after a password
  unlock; a missing file or bad usage exits 1. (b) was not tried: show-keychain-info on a locked keychain might
  itself prompt. (c) was rejected: a restart is unmeasured.
- **Shipping the helper is its own slice (2c),** not this one. kosmos-kc must be compiled, Developer ID signed and
  notarised like kosmos-se, which runs through tools/build-kosmos-bundle.sh, tools/release.sh step 4, the
  release-freeze bundle check and its checksum lines. That is the release-cut path, so it goes with Baron, outside a
  cut. Until then the engine finds no helper beside it, and a listed agy agent does NOT start, with a one-line
  reason. The setting is off by default, so nobody is affected. Rejected: shipping without the check (fails open),
  and wiring the release path in this PR (it mixes a cut-path change into a feature slice).
- **agy's own data moves with HOME.** The supervisor points AGENT_WORKFORCE_AGY_HOME at the own home, so the
  pre-launch trust answer lands where agy will read it. NOT followed in this slice (a stated cost of the
  off-by-default setting): the board's other readers of agy's data (engine/agysession.js, engine/usageproviders.js,
  engine/backuptick.js) still read the person's home. So for a listed agent they see nothing; its status still
  comes from agy's own hooks in the workdir (#4043).

## Costs said plainly (review 1)

- The own keychain has an empty password (a password unlock does not work on it) and sits under the store, which
  slice 1's wall does not cover. So any program running as the person, a walled Codex, Grok or Gemini agent
  included, can open it by its path and read the agy agent's sign-in.
- Slice 2c is where both of these close: putting a listed agy agent behind the wall as well (around the person's
  Keychains folder), and putting agent-homes behind every other walled agent's wall.
- An engine that throws for a listed agent stops it. A node that dies without a word (review 4): the engine's last
  line is E, and without it the supervisor reads the list at the store's default path and stops any agent the file
  names. Only a list kept somewhere else (a world's own store) is then not seen.

- The first-launch seed (#4417) asks agystatus whether agy is signed in, which is the person's agy state, not the
  own home's. So a listed agent can be seeded while its own agy is not yet signed in. The seed only sends a launch
  note, so the cost is a wasted note, not a leak. Not followed in this slice.
- Order (review 2): make the keychain, check it is the default, check it is unlocked, and only then set it to stay
  unlocked. Changing a locked keychain's settings could itself ask for its password.

## Costs said plainly (review 3)

- A home of its own moves everything the pane found under the person's home. Kosmos's own three paths (the board's
  store, the workers folder, the projects folder) are pinned back to the person's, so the kosmos CLI in the pane
  still finds the board and can post; a listed agent whose paths cannot be worked out does not start. NOT pinned,
  deliberately, since they are the person's identity: git's settings (~/.gitconfig, so its name and email), ssh keys
  and the GitHub CLI's sign-in. A listed agy agent starts without them.
- If keychainwall.js itself cannot load, the supervisor reads the list by its own path beside the store, so a listed
  agent still stops. Only a store that cannot be read either leaves it unknown.

## Costs said plainly (review 9)

- On a person's Mac the store is `~/Library/Application Support/Kosmos`, so the own home has a space in its path.
  A tool or hook that expands $HOME without quotes breaks on that. Not measured: the signed-in agy run has not
  happened (Ruling 3), and every test here uses a stand-in agy. If it bites, the fix is a home outside the store,
  which is a new folder for Kosmos to own; not chosen now.
- If neither the engine nor its store can load, node cannot read the list, says nothing final (no E), and the shell
  reads the list at its default path and stops an agent it names.

## Costs said plainly (review 13)

- The lock check holds at the moment of the start, not for the agent's whole run: if the keychain locked afterwards, a
  write could still raise a dialog. The measured login-named keychain does not lock when told to, which is why this is
  accepted; it is the same premise as the weakest one below.
- A keychain already at the own home's path is used as it is (review 8's comment). So a program running as the person
  could put one there first and read the agent's sign-in from it, the same exposure as the empty password above.

## Not done here

- The signed-in agy run: it waits for a throwaway computer (Ruling 3).
- The Gemini CLI: it is covered by slice 2a's wall, and its sign-in is not in the keychain by the 12-06 table.

## Weakest premise

That a restart leaves the own login.keychain-db usable or at least locked rather than prompting. If it comes
back locked, the agent stays stopped with a reason.
