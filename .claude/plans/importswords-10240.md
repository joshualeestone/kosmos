# importswords-10240: say where the imports question comes from (kosmos#10240)

## The problem

A person with two Claude accounts in Kosmos: the first account's own instructions (`~/.claude/CLAUDE.md`) pull in other
files with `@` lines. Every new agent on the SECOND account stops at Claude Code's "Allow external CLAUDE.md file
imports?". Measured by Baron on kosmos#9079 (2026-12-06, two arms): on a second account Claude Code reads
`~/.claude/CLAUDE.md` as a parent folder's project file, because Kosmos keeps agent folders under the home folder, and
a project file that imports from outside the working folder is what the question is for.

Kosmos already shows the question on the agent's page (kosmos#8039): "<name> is waiting on one question. Its
instructions use files from outside its folder. Continue without them and <name> starts now; it just will not read
those files." with one button, Continue without them. Those words are true and do not say WHERE the files come from,
so a person who wrote no import into this agent's instructions cannot tell what is being asked or why every new agent
asks it.

## What this builds (the card's option 1)

When Kosmos can tell that the files the question lists are the ones the home folder's `.claude/CLAUDE.md` imports, and
the agent runs on another Claude account than the one that folder belongs to, the page's sentence says so and says
what each answer does. Otherwise the sentence is today's, unchanged.

- `engine/importsfrom.js` (new, read-only, no writes):
  - `listedImports(screenText)`: the absolute paths under the dialog's "External imports:" row.
  - `homeImportTargets(home)`: the files `<home>/.claude/CLAUDE.md` imports with `@` lines, resolved (`~/`, absolute,
    or relative to that file's folder), following imports of imports up to five deep, skipping code blocks and code
    spans. Capped in size and count.
  - `fromHomeInstructions(screenText, {home, configDir})`: true only when at least one path is listed, EVERY listed
    path is one of those targets (compared as written and by real path), and `configDir` is set and is not
    `<home>/.claude`.
- `engine/create.js`: `importsFromHome(name, screenText)` beside `importsBoardCanAnswer`: reads the agent's launch job
  for its account folder and asks the module. Any failure is false.
- `server.js`: the agent page's GET carries `importsFromHome` beside `importsAsk`, from the same fresh capture.
- `web/index.html`: when `importsFromHome`, the label reads (name filled in):
  "<name> is waiting on one question. The files it asks about are the ones named in the CLAUDE.md file in the .claude
  folder of your home folder. An agent on another Claude account reads that file as a shared one, and asks before
  using what it names. Continue without them and <name> starts now; it just will not read those files. To let it read
  them, answer Yes in its terminal on the computer it runs on. Either answer is kept for this agent's folder only, so
  other agents on that account ask too."

## Decisions

- **Kosmos still never answers it.** Option 3 on the card is rejected there and here; `carryExternalImports` says why.
- **Attribution by content, not by guess.** The words appear only when every listed file is one the home instructions
  import. If the heading has scrolled out of the capture (twelve or more files), or any listed file is not among them,
  the sentence is today's. Rejected: saying it whenever the agent is on a second account; that would be wrong for an
  agent whose own instructions import outside files.
- **No Yes button.** The page keeps one button. Rejected: adding "Allow them" to the page; pressing Yes for the person
  from the board is a second way to answer a safety question, and #8039 decided the board offers only the answer that
  reads nothing.
- **Option 2 (tell the person once when a second account is connected) is not built here.** It needs a place in the
  connect flow and its own words; said on the card.
- **"Kept for this agent only"**: Claude Code stores the answer per folder in the account's own config (status.js,
  the #6063 note, read on 2.1.296; Baron's 12-05 reading on 2.1.337 found the two keys per folder entry).

## Weakest premise

That the list on screen and the `@` lines parse the same way Claude Code parses them. If my parser reads an import
Claude Code does not (or the reverse), the attribution is refused and the person gets today's sentence, which is the
safe direction; a WRONG yes needs every listed file to be in my set by accident. What would change it: a Claude Code
version that lists the importing file instead of the imported ones.

## Not measured, said now

- A second account that has its own `CLAUDE.md` (Baron's open arm on #9079).
- Windows and Linux hosts (the module uses the home folder and path rules of the machine it runs on; tests cover
  POSIX paths, and the Windows arm is a unit test on path shapes only).
- "Done when" on the card asks for a real second account. This computer's agents run on second accounts and its home
  instructions import four files, so the real arm is: a throwaway agent on a second account here, the page read with
  the question up, answered with Continue without them, then removed.

## Validation

- `engine/importsfrom.test.js` (new): the listed paths; the targets (relative, `~/`, absolute, nested, code block
  skipped); every arm of `fromHomeInstructions` including the two refusals (one listed file not in the set; the
  default account).
- the GET arm in `server.decline-imports-8039.test.js`; the page words are pinned by the browser check
  `render-imports-recovery-8039.js`, which reads the shipped page (no separate source-reading test).
- existing: engine/chat.imports-idle-8039, engine/trust.decline-imports-8039, server.decline-imports-8039,
  engine/status.test.js, web tests that name `d-qask-imports`.
- surface gate and browser-check gate on the committed branch; the full suite through the queue.

## Review round 1 (2026-12-06, blind, read only): 0 BLOCKER, 1 MAJOR, 8 MINOR, 3 NIT

- MAJOR, fixed: a list cut short still counted as "every listed file" (a home import followed by a row that is not an
  absolute path, such as "and 3 more"). The list is now taken only when it is whole: it ends at a blank row; any other
  row, or the screen ending inside it, is no.
- MINOR, fixed: an older answered dialog's heading could be used when the live dialog drew without one. The heading
  must be followed by exactly one set of answer rows.
- MINOR, fixed: the home `.claude` in another letter case read as a second account on a Mac. Compared through the
  native real path, and without case on Mac and Windows.
- MINOR, fixed: no cap on `@` words (a 250 KB file of words naming nothing cost 2.6 s per poll, the reviewer's
  measurement). At most 256 are taken, and the reading is kept for ten seconds while the home file's size and time
  are unchanged. Left: a change to an imported file alone is seen up to ten seconds late.
- MINOR, fixed: listed paths are resolved through links only when they are under the home folder, and the list is
  capped at 64 rows.
- MINOR, fixed in words: the module's comment claimed the `@` reading fails toward saying less. It over-reads in some
  places; the comment now says what that can and cannot cause. HTML comments are skipped.
- MINOR, fixed: "your first Claude account" was not checked by anything. The sentence now names the file, not an
  account. "Asks again" became "other agents on that account ask too", and "this agent only" became "this agent's
  folder only", since the answer is kept by folder.
- MINOR, fixed: this plan promised a source-reading page test that did not exist; the line now says the browser check
  pins the words.
- MINOR, said in the code: an agent on the default account whose tmux server pins it to another account folder gets
  the plain sentence.
- NITs: "this computer" in this plan; a function replacement in the server test.
