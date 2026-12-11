# kosmos#10803 slice 2: a test board never writes this computer's own Claude, Codex or agy settings

## Finished looks like

A board with its own data folder (a test board) writes nothing into this computer's home outside its own folders and
the temp folder: no Claude hooks, folder trust, bypass or onboarding keys, no Codex trust table, no agy trusted folder,
for the computer's own account or another account kept in the real home. Creating a Claude, Codex or agy agent whose
settings would be the computer's own is refused before anything is written, and the refusal says how a tester runs one
instead (Splinter 12-11 15:57): start the board with its own home folder too, add a Claude account in that board's
Settings, sign in there once with an account kept for testing, create the agent on that account; never copy this
computer's sign-in. Removing an agent takes its folder-trust line back on Windows too.

## Why

12-11: a test of slice 1 on the Windows PC (Homer) would have rewritten the real ~/.claude/settings.json hooks; four
folder-trust lines from removed throwaway agents are still in the real ~/.claude.json (Splinter decided they stay).
Splinter's ruling: a throwaway board writes none of this outside its own folders, or refuses and says why; and
removing any agent takes its trust entry out again.

## Design

- `engine/testboardhome.js`: one rule, `reachesRealHome(target)`. True only when this is a test board
  (AGENT_WORKFORCE_DATA before any world, as the Windows task guard reads it), the file is inside this account's home
  (os.userInfo, which no HOME or USERPROFILE override moves), not in the temp folder, and not in one of the board's own
  folders (data, projects, workers, home). An unreadable home fails closed. The product (no own data folder) is never
  affected. A test can name a stand-in home; the true home stays protected even then.
- Create (`createAgentInner`): before any write, for a claude, codex or antigravity runner, asks the rule about the
  exact files the writers would write (`trust.claudeTargets`, the Codex config.toml, agy's settings) and refuses with
  the sentence. Field `account`.
- Backstops so no other path writes them: `trust.saveConfig` (folder trust, bypass, onboarding, imports),
  `trustCodexFolder`, `trustAgyFolder`, `accounts.wireDefaultHooks`.
- `win32launch.recordShortTrust`: records the main folder-trust line a launch newly wrote, under the agent's name,
  when no record exists. remove.js already takes a recorded line back.

## Decided

- A person who chooses their own data folder counts as a test board, consistent with the task guard (#10190). The
  weakest premise: someone running a real board on a custom data folder with their own home would be refused. The
  refusal names the way out (its own home), and that setup is not one we ship.
- agy trust is refused on a test board, but removal does not take an agy line back (there is no forget for agy today).
  Not covered here; noted on the card.
- The four stale lines on the Windows PC stay (Splinter).

## Review 1 changes

- A named world as the Mac supervisor exports it (three roots, KOSMOS_WORLD, no marker) is the product: the rule
  re-derives the world's roots from the bare env and, when they match exactly, reads those roots as the world's.
- An own folder, or the temp folder, that holds the real home (AGENT_WORKFORCE_HOME, TEMP or TMPDIR set to the home or
  above it) is never an exemption.
- Paths resolve through links (and Windows short names) before comparing.
- Removal from a test board still takes back a recorded line (forgetFolder is exempt from the backstop).
- create keeps a record its own Windows launch wrote during this create (record time at or after create began);
  reasoned from source, not covered by a test.
- Codex and agy refusals give their own how-to.

## Review 2 changes

- A home that cannot be read refuses only outside the board's own folders.
- A launch that newly wrote the trust line always records it (the line was absent, so an older record is of a gone line).

## Review 3 changes

- The supervisor's marker export (review 2) is reverted: it reached every pane through the tmux server. The supervisor's
  children read a named world through the re-derivation, from the same env that derived the roots.
- A launch records its line only when removal's forgetFolder edits that file (the default account), and keeps a record
  of another key.
- The hooks check reads the file the hooks write.

## Not covered (stated, not built)

- Gemini, Grok and Qwen homes: create still writes them on a test board. Same rule applies in a follow-up.
- agy has no take-back on removal.
- A Windows launch records its line only when removal's file and the written file agree. A board with its own
  CLAUDE_CONFIG_DIR, or with AGENT_WORKFORCE_HOME and no AGENT_WORKFORCE_CLAUDE_CONFIG, records nothing, so removal
  leaves that line (as before this change). The installed product on Windows sets neither. A record that names its
  file, read by forgetFolder as forgetAlso does, would close it; left for a follow-up.

## Tests

- `engine/testboardhome-10803.test.js` (6): the rule's arms, the stand-in protection, the refusal text, trust.js,
  Codex and agy backstops, the launch record.
- `engine/create.testboard-refusal-10803.test.js` (2): refused with the tester's way and nothing written; control.
- `engine/accounts.testboard-hooks-10803.test.js` (5): hooks.
- Each guard perturbed red: create gate, saveConfig, Codex, agy, launch record, stand-in replacing the true home,
  the HOW sentence, the hooks gate.
