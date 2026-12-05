# roots-9942: one read-only command that prints every folder a board would use

**Posture:** production

## Finished looks like
1. `node tools/print-roots.js` prints, for the environment it runs in, the data store, agents' folders, projects, the launch folder (Mac LaunchAgents / Linux units / on Windows the update anchor and where the board reads each agent's task file), and the default Claude account folder, each with what set it.
2. Run with a sandboxed board's environment, it flags every folder that is still the real install's, and exits 1 when any is; a fully redirected sandbox names no real folder and exits 0.

## Shape (decided)
- A tools/ script, not a CLI verb: testers run it beside a board; a `kosmos` verb would need the Mac bash CLI and the Windows CLI both, for a tester's tool.
- Built on the engine's own pure resolvers (store.dataRootFor, store.workersRootFor, win32anchor.anchorDir) so it cannot drift from what the board resolves; reads and writes nothing else (store.root() is never called: it swaps in a throwaway root in test processes).
- The real baseline is the account's own profile (os.userInfo().homedir) with every AGENT_WORKFORCE_* removed and HOME/USERPROFILE/LOCALAPPDATA/APPDATA/CLAUDE_CONFIG_DIR at the account's defaults, so a sandbox that moves HOME is compared against the real home, not its own.
- States two Windows facts rather than guessing them: agents' scheduled tasks are always the real Task Scheduler; with AGENT_WORKFORCE_LAUNCH the board reads task files from a folder nothing writes (#9891); and the anchor follows LOCALAPPDATA, with the Kosmos.exe hand-off trap (#9985).
Rejected: re-implementing each default by hand (drift), or extending engine/sandbox.js's refusal (a board-start guard, not a tester's read).

Weakest part: the Mac and Linux launch folders are written from the defaults create.js and linuxjob.js use today (LaunchAgents, ~/.config/systemd/user), not called through them, since agentsDir/systemdDir are not exported pure; a change there would drift here. Measured only on Windows (this box).

## Tests
tools.print-roots-9942.test.js (6): product env flags nothing; a fully redirected sandbox is isolated (every row under it); a DATA-only sandbox flags workers, projects and claude (control); a sandbox sharing the Claude account flags only claude; Windows: task-file folder moves with LAUNCH, notes name #9891/#9985, the real anchor; the CLI exits 1/0 and writes nothing. Policy tests green (81/81 with these).

## Review round 1 (blind)
- BLOCKER (fixed): one home for all rows. The engine uses AGENT_WORKFORCE_HOME||os.homedir() for data, workers and the Mac launch folder, but os.homedir() alone for projects (projects.projectsRoot), the board's win32anchor.anchorDir calls and linuxjob's default unit folder. An AGENT_WORKFORCE_HOME-only sandbox printed "Isolated" while the board would use the real projects and anchor. Each row now uses the engine's own home; test added.
- BLOCKER (fixed): raw string compare missed the real folder spelled differently (forward slashes, a trailing slash). samePath normalises (and folds case on Windows); test added.
- WARNING (fixed): Linux unit folder is AGENT_WORKFORCE_SYSTEMD_DIR, else <LAUNCH>/systemd/user, else ~/.config/systemd/user (linuxjob.defaultSystemdDir).
- WARNING (checked and fixed): on Windows the default-account agents run as scheduled tasks under the account, and win32launch.childEnv sets no CLAUDE_CONFIG_DIR for them; the sandbox roots file carries only DATA/PROJECTS/WORKERS/AGENT_WORKFORCE_HOME (win32anchor ROOTS_KEYS). So they use the account profile's own .claude whatever the board's USERPROFILE: the tool now says so, and on Windows even a fully redirected sandbox is NOT ISOLATED on that one row. That is the truth, and it means the card's done-when ("names no folder of the real install") cannot hold on Windows for default-account agents; a sandbox agent on its own Claude account (CLAUDE_CONFIG_DIR) is the way to keep it apart.
- WARNING (fixed): the tests always moved HOME with AGENT_WORKFORCE_HOME, hiding blocker 1; new arms cover the HOME-only case and a respelled real folder.
- NITs: data/workers source now says AGENT_WORKFORCE_HOME when it decides them. Not done: printing sandbox.audit (it is in --json), and a redirected-AppData machine's baseline (the account's default AppData is assumed).
Tests: 8/8.

## Review round 2 (blind)
- BLOCKER (fixed): Windows agents run as tasks with NO environment; they get the board's folders only through the roots file (DATA, PROJECTS, WORKERS, AGENT_WORKFORCE_HOME), written only when AGENT_WORKFORCE_DATA is set. The tool now lists the agents' own data, folders and projects as their tasks resolve them, and flags them; test with a no-DATA sandbox (all three flagged) and a full one (none).
- BLOCKER (fixed): Mac/Linux agents' Claude folder is (AGENT_WORKFORCE_HOME, else HOME)/.claude; the board's CLAUDE_CONFIG_DIR is not passed to a default-account agent (plist/unit). Test (runs off Windows).
Tests: 9 pass, 1 skipped on Windows (the Mac/Linux arm).

## Review round 3 (blind)
- BLOCKER (fixed): a sandbox that moves only USERPROFILE/APPDATA/LOCALAPPDATA (no AGENT_WORKFORCE_*) read as "the product's own" and exit 0, while its agents use the real folders. Now sandboxed = any AGENT_WORKFORCE_* OR any folder differing from the product's; test added (Windows).
- WARNING (fixed): sandbox.audit's tmux verdict now counts: on Mac/Linux a sandbox without AGENT_WORKFORCE_TMUX_BIN is flagged (the real tmux server); test added (Mac/Linux, runs on Mac CI). The test helper's full sandbox now carries a tmux stub, as a whole sandbox has.
- NIT (fixed): the Windows note warns that a sandbox agent with a real agent's name replaces that agent's task (default world).
- NIT (open): no agent-side data/projects rows on Mac/Linux (their verdict follows the claude row's home).
- Limit: the Mac/Linux arms cannot be simulated on Windows (the real baseline is the account's Windows profile); they are verified only on Mac/Linux CI.
Tests on this box: 10 pass, 2 skipped (Mac/Linux arms).

## Review round 4 (blind): no false clean on Windows; one Mac/Linux WARNING, fixed
- WARNING (fixed, reasoned on Mac/Linux, not run there): a sandbox moving AGENT_WORKFORCE_HOME but not HOME still has the board read the real home (discover.defaultScanRoots, create.agentClaudeRoot's fallback). New row: the board's own home, flagged when real.
- NIT (fixed): a relative AGENT_WORKFORCE_DATA made dataRootFor throw (raw stack); both data rows now print "unresolved (<why>)".
- NIT (fixed): the AGENT_WORKFORCE_* strip is case-blind (/i).
- NIT (open): "writes nothing" is checked on the sandbox folder only; the code calls only pure resolvers.
Not re-reviewed after these fixes, so the record says converged: false.

## Review round 5 (blind): no BLOCKER; two WARNINGs fixed
- WARNING (fixed): Mac compares were case-sensitive (APFS ignores case); samePath now folds case on darwin too, and resolves links (realpath) where the folder exists. Test: a junction to the real workers folder is flagged (Windows).
- WARNING (fixed): a real tmux program given as AGENT_WORKFORCE_TMUX_BIN, with no TMUX_TMPDIR, is the real server; flagged when the file is full-size (>64 KB, read-only stat). Test with control (Mac/Linux CI).
- NIT (fixed): any AGENT_WORKFORCE_* variable makes it a sandbox; an "unresolved" folder is flagged; the shared-account assertion checks inclusion, not an exact list.
Tests here: 11 pass, 3 skipped (the Mac/Linux arms).

## Review round 6 (blind): no BLOCKER; two WARNINGs fixed
- WARNING (fixed): the Mac/Linux CLI exports AGENT_WORKFORCE_TMUX_BIN for the REAL board, so "any AGENT_WORKFORCE_* is a sandbox" (round 5) called the product a sandbox. Back to the five folder variables or a moved folder; test.
- WARNING (fixed): a bare tmux name or a missing path runs the real tmux on PATH; now only an existing small stub file (or TMUX_TMPDIR) is inert. Stated limit: a small wrapper that calls the real tmux cannot be told apart. Tests use one shared stub outside the sandboxes.
- NIT (fixed): unresolved rows are marked; a pure Mac case-fold test.
Tests here: 12 pass, 3 skipped.

## Review round 7 (blind): no BLOCKER; two WARNINGs fixed
- WARNING (fixed): TMUX_TMPDIR counted as private whenever set; an inherited one is the real server. Now only one inside the sandbox own folders; test. Tests no longer inherit the runner TMUX_TMPDIR.
- WARNING (fixed): a stub-only environment read as the product; a small stub file now marks a sandbox (the CLI only exports a real binary); test.
- NIT (fixed): a bare name is never a stub; only a file is; a missing stub path is real; test.
Tests here: 12 pass, 4 skipped (Mac/Linux arms).

## Review round 8 (blind, the fleet cap): no BLOCKER; two WARNINGs carried to #9942
- WARNING (open): a real board whose launcher picked a small tmux wrapper (an asdf shim under 64 KB) reads as sandboxed, because a small stub marks a sandbox (round 7). Fix: ignore the stub mark when KOSMOS_TMUX_BIN_PICKED=1 and KOSMOS_TMUX_BIN_PICKED_AS equals it (the engine/status.js rule).
- WARNING (open): a tester in an agent pane inherits KOSMOS_TMUX_BIN_PICKED=1; install/kosmos then swaps a stub for the real tmux, while this tool sees the stub and says Isolated. Fix: flag tmux (or note it) when that marker is set and PICKED_AS differs.
- NIT (open): the review-6 arm uses /usr/bin/tmux, absent on macOS; use a 128 KB file.

## Review round 9 (blind, Splinter-approved hard stop): 2 BLOCKERs, 2 WARNINGs, all Mac/Linux. NO tenth round; handed to Splinter for a Mac builder.
- BLOCKER (open): a folder INSIDE a real one is never flagged (samePath is equality only). A tester in a named Kosmos pane inherits AGENT_WORKFORCE_DATA/PROJECTS/WORKERS = <real data root>/worlds/<id>; the tool says Isolated while the board writes the real world store. Same root cause: AGENT_WORKFORCE_WORKERS=~/work/workers/sb. Reverse: that pane unchanged (the real product) reads as sandboxed. KOSMOS_PRE_WORLD_ROOTS is not read.
- BLOCKER (open, Linux): AGENT_WORKFORCE_SYSTEMD_DIR set re-enables real systemctl --user by unit name (linuxjob.js sandboxedWithoutSystemd), so a sandbox agent named like a real one acts on the real unit; the tool says Isolated.
- WARNING (open): a small wrapper that runs the real tmux (asdf shim) with no pick marker reads as an inert stub (stated limit, still a false Isolated).
- WARNING (open): the product with a person-chosen small tmux shim (no marker; install/kosmos honours it) reads as sandboxed.

## The Mac and Linux half (PigeonPete, from head 62642a1646a5; Splinter's hand-off 12-04)
Decision (on the card): rounds 4 to 9 were one fault, the tool re-guessing rules the engine already has. Rebuilt the
verdicts on the engine's own rules instead of fixing round 9 case by case:
- Containment, not equality, for every folder the board writes under (data, agents' folders, projects, launch, anchor,
  the agents' rows): inside or around the real one is the real one (relation()). The two home rows stay exact.
- Named Kosmos: worlds.preWorldEnv(env) gives the roots before the world; sandboxed or not is decided on those. A named
  Kosmos of the real install is the product (exit 0, with a note); of a sandbox, that sandbox.
- systemd: linuxjob.sandboxedWithoutSystemdFor(env), a pure export the board's own sandboxedWithoutSystemd now calls,
  so the tool and the board share one rule.
- tmux: no file-size guess. No AGENT_WORKFORCE_TMUX_BIN is real (sandbox.audit's rule); a socket folder inside the
  sandbox's own (before or after a world) is isolated; the pick marker re-picks the real one; a bare name or a missing
  path is real; any other program is "cannot tell" (exit 2) unless --probe-tmux asks it for its sessions and compares
  them with the real server's. Off by default on Splinter's point: people run this before they trust an environment.
- A tmux program alone no longer marks a sandbox (round 9's reverse case: a person's own small shim is the product).
Rejected: the 64 KB rule with more exceptions (no right answer exists); running the probe by default.
Weakest premise: a socket folder inside the sandbox makes its server private even for a wrapper; a wrapper that names
its own socket (-S) would defeat it. Measured live on this Mac: product exit 0; stub sandbox exit 2; --probe-tmux with
the stub exit 0, with the real tmux exit 1 naming the shared sessions.

### PigeonPete's loop, round 1 (Sonnet, blind): no BLOCKER; four WARNINGs fixed, one CONVENTION part fixed
- WARNING (measured): a relative AGENT_WORKFORCE_WORKERS/PROJECTS/LAUNCH printed Isolated (it resolves against the
  board's start folder). Now "unresolved (a relative path ...)", never isolated. Test; mutant red.
- WARNING (measured): --probe-tmux found the "real" tmux through the sandbox's PATH, so a stub named tmux was compared
  with itself. The real one now comes from the engine's own places by absolute path (status.js, install/kosmos), and a
  stub that is that file is real. Tests; mutants red.
- WARNING (measured): a probe that failed (exit 1, timeout) was read as finding nothing, so Isolated. Now cannot tell.
- WARNING: the tests could not see those three (a stand-in keyed on the name "tmux", always status 0). Fixed with them;
  the "quiet" arm now counts the probe's runs, with a control that the flag runs it.
- CONVENTION, part fixed: linuxboard.js now calls linuxjob.sandboxedWithoutSystemdFor (a third copy gone); no tmux
  program uses sandbox.audit's own tmuxInert. Deferred: the projects, agents' folder and systemd default rows are still
  written from the engine's defaults (projectsRoot and defaultSystemdDir read process.env only; exporting env-taking
  forms is a wider engine change than this card).
- NIT fixed: the socket folder compares as relation() does (links, Mac case). NIT left: a corrupt world marker drops
  the three roots, which is the engine's own rule (preWorldEnv), so the tool follows it.

### PigeonPete's loop, round 2 (Opus, blind): one BLOCKER, three WARNINGs, all fixed
- BLOCKER (measured): a tester's own DATA/PROJECTS/WORKERS over an INHERITED named-Kosmos marker of the real install
  were erased by preWorldEnv, so a half-sandbox read as "the product's own", exit 0. The board reads its roots straight
  from its environment, so the marker is now put back only while all three roots are still the world's own
  (worlds.envOverridesFor); otherwise the roots set are the ones judged, with a note. Test; the old rule (both places)
  turns it red. The round 9 sandbox-world fixture moved only DATA; it now uses envOverridesFor, as a real world does.
- WARNING (measured): macOS launchd labels. Every board shares the account's one gui domain; only the label keeps a
  sandbox's agents apart. The tool now asks engine/create.js launchScopeFor with a live board's inputs
  (accountLaunchAgentsDir, folderHasScopedJob, folderHasBareJob, now exported): bare labels are flagged; a named
  world's labels are flagged when the real install has that world, and cannot-tell when that cannot be read. Test with
  a control; mutant red.
- WARNING (measured): --probe-tmux listed the real server on the default socket while ownSocketDir called the person's
  own TMUX_TMPDIR the real one. It now keeps that TMUX_TMPDIR. Test with a control; mutant red.
- WARNING: a relative (unresolved) folder now counts as cannot tell (exit 2), not real (exit 1). Test changed; mutant red.
- NIT fixed: a board home AROUND the real home (the import scan walks it) is flagged; one inside it is not (control).
- NIT fixed: Linuxbrew's tmux is among the real tmux places. NIT left: KOSMOS_TMUX_BIN_PICKED=1 says real even for a
  board started without the CLI; the note says so and it errs toward caution.
- Live: the tool spawns nothing and writes nothing on a product run and a sandbox run (a logger whose control, the
  --probe-tmux run, logs 2 spawns).

### PigeonPete's loop, round 3 (Sonnet, blind): one BLOCKER, one WARNING, two NITs, all fixed
- BLOCKER (measured): the Claude folder the BOARD itself reads (engine/status.js configRoots: AGENT_WORKFORCE_CONFIG_ROOT
  outright, else CLAUDE_CONFIG_DIR) had no row, so a sandbox with this fleet's normal CLAUDE_CONFIG_DIR printed
  Isolated. It is now a row, real unless it sits in the sandbox's own folders (insideOwn, the rule the socket folder
  already used). Tests for both variables, their precedence, an own folder (control) and the product. Mutants red.
- WARNING (measured): any bare AGENT_WORKFORCE_TMUX_BIN name was called the real tmux. Only the name tmux is; another is a
  program on PATH (agent-supervisor.sh: command -v), so cannot tell, or the probe asks it. Test with a control; mutant red.
- NIT: a test for a named world the real install does not have (own labels), and one pinning that an own socket folder
  decides before a launcher re-pick.
- Live: the product run still exits 0.

### PigeonPete's loop, round 4 (Opus, blind): two BLOCKERs, three WARNINGs, two NITs, all fixed
- BLOCKER (measured): a folder not made yet under a link into the real tree read as Isolated (links were resolved only
  for a whole existing path). Paths now resolve through the nearest existing parent, the engine's rule (store.realish,
  create.js canonicalDir). Test with a plain-folder control; mutant red.
- BLOCKER (measured): folder settings the board honours were never looked at. Each one set (AGENT_WORKFORCE_CLAUDE_CONFIG,
  _CLAUDE_CONFIG_DIR, _SKILLS_DIR, CODEX_HOME, GEMINI_CLI_HOME, GROK_HOME, _TRASH, _RUNNERS_DIR, _SCAN_ROOTS each entry,
  _TUNNEL_STATE; each confirmed in the engine) is a row, real unless inside the sandbox's own folders. Tests; mutant red.
- WARNING: on a Mac, default-account agents share the person's Keychain sign-in (named by CLAUDE_CONFIG_DIR alone,
  engine/loginexpiry.js serviceNameFor; the plist passes none). Now a flagged row, as Windows already flags the account's
  Claude folder: so a full Mac sandbox reads NOT ISOLATED, by that one row. The tests treat it as Windows' shared row.
  Weakest premise: that a tester wants this counted as "real" rather than noted; it is the person's live login, and a
  sandbox agent's refresh rotates its token, so I counted it. Overturn in one line if the walk boards should exit 0.
- WARNING: engine/runningas.js lists panes with a bare tmux from PATH. tmux is now judged by the FILE the board runs (a
  bare name found on PATH; real when its real path is one of the engine's tmux places), and a real tmux on PATH beside a
  stub is the real server; another program there is cannot tell, even after the probe. An own socket folder decides
  first (NIT 6). Tests; mutants red. An unfound name is real (agent-supervisor.sh falls back to the known places).
- WARNING: the port (server.js: PORT, else 16180) is a flagged row when unset or 16180; the installed-app runners folder
  is a note (which copy runs cannot be read). Tests; mutant red.
- NIT: a Mac and Linux link test exists now (it is the BLOCKER's test). The "real install has that world" label case is
  left untested: it needs a world folder in the real install, which a test must not make.
- Got wrong in flight: a scripted edit with a guessed end marker deleted 181 lines of the tool; caught by the line
  count, restored from the round 3 commit, and re-applied with exact anchors only.
- Live: product exit 0; a half sandbox exit 1 with 4 flagged; no process or write without --probe-tmux (logger, control
  as before).

### PigeonPete's loop, round 5 (Sonnet, blind): one BLOCKER, two WARNINGs, two NITs, all fixed
- BLOCKER (measured): the engine reads AGENT_WORKFORCE_CODEX_HOME, _GEMINI_HOME and _GROK_HOME before the vendor names,
  and AGENT_WORKFORCE_AGY_HOME and _CLAUDE_SETTINGS were missing, so a full sandbox with AGENT_WORKFORCE_CODEX_HOME at the
  real ~/.codex exited 0. Instead of adding the five, I swept every path-like setting the engine and server.js read and
  added each that names a folder of the person's (also _GH_CONFIG_DIR/GH_CONFIG_DIR, _VERCEL_CONFIG_DIR, KOSMOS_HOME,
  KOSMOS_INSTALLED_HOME, KOSMOS_HOWHINT_ROOT, SECRETS_DIR, XDG_CONFIG_HOME, XDG_DATA_HOME), with the engine's name
  order (first set wins). Left out on purpose: KOSMOS_PREVIEW_DIR, _SIGNED_FILE, _RECYCLE_PATH, _BOARD_TOKEN_FILE, which
  the board sets for its own children. Tests for each, plus the order and its control; mutants (order reversed, one
  entry dropped) red.
- WARNING (measured): the product's own environment exited 0, so `print-roots && start-board` started on the real
  install. Exit 0 now means Isolated only: no sandbox setting exits 1 and prints NOT A SANDBOX. The named-world test
  (the real install's own world) now expects 1. No script calls the tool (only comments name it). Mutant red.
- WARNING (measured, by design): Isolated cannot be reached on a Mac (the Keychain sign-in) or Windows (the Claude
  folder). Kept, as the safe direction, and stated in the header with the exit codes.
- NIT: the stale "full-size executable" comment is removed; the --probe-tmux comment now sits on probeTmux.
- NIT: network endpoints are out of scope, now said in the header.

### PigeonPete's loop, round 6 (Opus, blind): one BLOCKER, four WARNINGs, four NITs
- BLOCKER (measured): insideOwn trusted any folder under a sandbox variable, and never checked the variable itself, so
  AGENT_WORKFORCE_LAUNCH at the real home (or DATA at /) made the real Claude and GitHub folders "own": exit 0. A sandbox
  folder is now own only when it is not the profile or around it, and not the same as, around or inside a product
  folder (data, workers, projects, launch, anchor, task files, the agent roots); each other one is a flagged
  `own:<VAR>` row. TMUX_TMPDIR=/tmp is tmux's default socket folder, so never own. Tests separate each check (a launch
  folder inside the real data folder; the profile check alone, via the exported trustedOwn, with no product folders);
  mutants red for each.
- WARNING (accepted): with both names set (AGENT_WORKFORCE_CODEX_HOME and CODEX_HOME), only the first was judged, but a
  program the board starts reads the vendor's itself. Every name set is judged now; test updated, mutant red.
- WARNING (accepted): the runners folder was a note. It is now a row: from an installed copy (runtime/bin/node and
  app/server.js beside the engine, engine/runners.js managedRoot's own test) it is the install's and flagged; from a
  checkout it is under the home and judged like a setting. The installed arm is untested (it needs an installed
  layout around this file); reasoned from the same two checks as the engine.
- WARNING (accepted): the only exit-0 test ran on a Linux host. report(..., 'linux') with a full sandbox now asserts
  Isolated and exit 0 on any host.
- WARNING (accepted): insideOwn used the host's platform; it takes report's platform now.
- NITs (accepted): the exit-code comment, the header's taskFilePath claim, the rootsFor comment (parameters, "pure"),
  and the shadowed `real` (renamed `outside`).
- Live: product exit 1, NOT A SANDBOX; LAUNCH at the real home exit 1 with the own: row; no spawn, no write (logger).

### PigeonPete's loop, round 7 (Sonnet, blind): no BLOCKER; four WARNINGs, four NITs
- WARNING (reasoned from install/kosmos, accepted): the real board's port is per account (16180 for uid 501, else
  16181 + uid % 3999), so on Linux uid 1000 a sandbox on 17181 read Isolated. Both 16180 and this account's port count
  as real now (uid read from the process, injectable as opts.uid). Tests; mutant red.
- WARNING (measured by the reviewer, accepted): a sandbox HOME apart from the sandbox variables was not own, so its
  runners folder read NOT ISOLATED. The board's home is own when it passes trustedOwn (the real home never does).
  Test with HOME apart from every variable; mutant red (the first version of the test set AGENT_WORKFORCE_HOME to the
  same folder and could not fail; caught by the mutant).
- WARNING (measured, accepted): a drive root (C:\) lost its separator and was no path at all, so a sandbox there was
  trusted. Roots keep their separator in both normalisers. Test; mutant red.
- WARNING (declined, as round 5): only Linux can exit 0; the header already says why.
- NIT (accepted): PORT=0 or a word: the agents call 16180 (Number(PORT) || 16180). Both ports are judged. Tests.
- NIT (accepted): KOSMOS_INSTALL_GATE_LOG (server.js) added to the settings.
- NIT (declined): the "writes nothing" test reads only the sandbox; the spawn and write logger run in the plan is
  the whole-system check, rerun each round.
- CONVENTION (accepted): the header says it loads the engine's modules, which start nothing.

### PigeonPete's loop, round 8 (Opus, blind, whole branch): one BLOCKER, three WARNINGs, five NITs
The BLOCKER keeps the loop open past 8 (review-usage rule 1); round 9 is a whole-branch read of these fixes.
- BLOCKER (measured): trustedOwn refused only around the product's main folders, so on Linux a sandbox folder at
  ~/.local/share made the real runners folder (or ~/.local the real XDG data home) "own": exit 0. The account's config
  and data trees (~/.local, ~/.config, Library, AppData) and each agent program's dot folder (.claude, .claude.json,
  .codex, .gemini, .grok) are now among the folders a sandbox folder must be away from. Tests (both measured cases,
  control); mutant red.
- WARNING (measured, accepted): sign-ins in the environment (GH_TOKEN, GITHUB_TOKEN, CLOUDFLARE_API_TOKEN, which
  agent-supervisor.sh hands to agent panes; CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY) are flagged rows; the value is
  never printed (tested). The tests strip them from the inherited environment, since CI sets GH_TOKEN. Mutant red.
- WARNING (accepted): KOSMOS_PORT is judged too, and a board started through the kosmos command (the picked-tmux mark)
  listens on KOSMOS_PORT, else this account's port. Tests; mutants red.
- WARNING (measured, accepted): a board engine/sandbox.js refuses (a half sandbox) read Isolated; it is now cannot tell
  (exit 2) with the reason. Test with the audit as premise; mutant red. The tmux comment that said the audit decides
  "whatever the socket folder" is corrected.
- CONVENTION (accepted): the header said it asks the engine for every folder; it now names the three it copies.
- NIT (declined): relation() and samePath() share normalising inline; merging them touches every caller's semantics
  for no behaviour, after eight rounds on them.
- NIT (declined, stated): "installed copy" is judged from where the tool lives, the same way the engine decides it
  (engine/runners.js keys on its own location); run the tool from the copy you start.
- NIT (declined): probeTmux's ownSocketDir without `before` matters only for a named Kosmos under --probe-tmux, and
  there the probe only narrows a non-own socket to the real listing.
- NIT (declined, as rounds 5 and 7): the "writes nothing" test reads only the sandbox; the logger run is the check.
- Live: product exit 1; no spawn, no write.

### PigeonPete's loop, round 9 (Sonnet, blind, whole branch): one BLOCKER, four WARNINGs, two NITs
Round 10 is a whole-branch read of these fixes (a BLOCKER was open at 9).
- BLOCKER (measured): CLAUDE_CONFIG_DIR was judged only when AGENT_WORKFORCE_CONFIG_ROOT was unset, but trust.js,
  orgchartfile.js and status.js read it directly. A sandbox config root plus an inherited real CLAUDE_CONFIG_DIR read
  Isolated while trust entries go to the real folder. It is its own setting row now; the round 3 test that asserted
  the old precedence is inverted (board-claude keeps configRoots' pick, set:CLAUDE_CONFIG_DIR is flagged). Mutant red.
- WARNING (accepted, safe direction): the port. How the board is started cannot be read, so both are judged: PORT
  (node server.js) and KOSMOS_PORT, else this account's port (the kosmos command). The test sandbox sets a KOSMOS_PORT
  of its own. Mutant red.
- WARNING (reasoned, accepted as wording): on Linux the systemd unit does not pass an inherited token to agents; the
  row is kept (gh and Claude Code read it from whatever process starts them, the board included) with that wording.
- WARNING (measured, accepted): "writes nothing" now has a whole-process test: the tool run as a child with a logger
  preloaded on every spawn and write function, for a sandbox and for the product, with a control script that does
  write and spawn. Mutants (a stray write, a stray spawn at load) both red. Its first version could not fail twice
  over: a recursion in the logger killed the child, and "exit 0, 1 or 2" accepted that death; it now asserts the
  tool's own first line and writes its log through a descriptor opened before wrapping.
- WARNING (declined, stated): --probe-tmux calls a program that lists none of the real server's sessions isolated; a
  wrapper that hides list-sessions but proxies the rest would pass. Opt-in only; a fresh sandbox lists none, so
  requiring sessions would make the probe useless.
- NIT (accepted): stale comments (precedence, the Review 7 block over the wrong function, two stacked blocks, an
  identical ternary).
- NIT (accepted in part): GEMINI_CLI_TRUSTED_FOLDERS_PATH added. KOSMOS_BOARD_TOKEN_FILE is set by the board for its
  children (round 5), and the sign-in socket names are sockets the board creates.

### PigeonPete's loop, round 10 (Opus, blind, whole branch): one BLOCKER, one WARNING, three NITs
- BLOCKER (reasoned from install/kosmos; the Isolated reading measured): the kosmos command with no KOSMOS_HOME runs the
  install it lives in, the real one: it removes the real board.stopped, writes the real board.pid and runs the real
  app. The tool judged KOSMOS_HOME only when set. An unset KOSMOS_HOME is now flagged (POSIX; the start method cannot be
  read, so the safe direction), with the fix in its label. The test sandbox sets one under its home. Test with control;
  mutant red. The comment "unset, each follows a home already judged" was false for it and is corrected by this row.
- WARNING (measured, accepted): ANTHROPIC_AUTH_TOKEN, OPENAI_API_KEY, GEMINI_API_KEY and XAI_API_KEY added to the
  sign-ins (engine/anthropiccompat.js LAUNCH_VARS, engine/win32keyed.js). Test; mutant red.
- NIT (accepted): probeTmux judged TMUX_TMPDIR without the pre-named-Kosmos roots; it takes `before` now.
- NIT (accepted): the Windows junction arm could skip silently; a failed junction now fails the test.
- NIT (declined): another account's board port on the same Linux machine is another person's install, not this one's.
- Live: product exit 1; no spawn, no write.

### PigeonPete's loop, round 11 (Sonnet, blind, whole branch): no BLOCKER; four WARNINGs, three NITs, one CONVENTION
No BLOCKER, so this is the last fix round (review-usage rule 1); round 12 is the final whole-branch read covering
these fixes (rule 4).
- WARNING (measured, accepted): the tests inherited the runner's folder settings (CODEX_HOME, XDG_CONFIG_HOME ...):
  nine went red in a pane with them set. The base now drops every SETTING_FOLDERS name and every KOSMOS_ name, and a
  test asserts it. Mutant: red (10 fail) when run with CODEX_HOME set; it survives in a shell with none set, which is
  the point of the fix, not a gap in the test.
- WARNING (measured, accepted): sign-ins beyond the listed names (CODEX_API_KEY, GOOGLE_API_KEY, VERCEL_TOKEN, the
  token-door names). Any variable whose name ends in TOKEN, API_KEY, SECRET, SECRET_KEY or ACCESS_KEY is judged now,
  never printed. Test with a control (TOKENIZER, KEYBOARD read Isolated); mutants (shape ignored, shape too wide) red.
- WARNING (accepted as documentation): the tool judges the environment, not where the board's code runs from. The
  header says so and names the installed-app case. A --board-dir option is a follow-up if wanted.
- WARNING (accepted as wording, rule kept): an own-folder setting must sit inside the sandbox's data, workers,
  projects, launch or home folder, not merely beside them; the row now says that and how to fix it. Stricter is the
  safe direction.
- NIT (accepted): a throw in the CLI now prints CANNOT TELL and exits 2 instead of an uncaught exit 1.
- NIT (declined): the whole-process logger misses fs.promises and streams; the tool uses neither, and a mutant on the
  covered calls is red.
- NIT (declined): an unset KOSMOS_HOME is flagged even when the tester ran a sandbox's own launcher; safe direction,
  and the fix (set it) is in the row.
- CONVENTION (accepted): round and reviewer labels removed from the tool's comments; the history is here.
- Live: product exit 1; no spawn, no write. Tests 35 pass (and 35 pass with CODEX_HOME, XDG_CONFIG_HOME, VERCEL_TOKEN set).

### PigeonPete's loop, round 12 (Opus, blind, whole branch, meant as the final read): one BLOCKER, three WARNINGs, two NITs, one CONVENTION
The BLOCKER reopens the loop; round 13 is a whole-branch read of these fixes.
- BLOCKER (measured): links under the sandbox's own home into the real sign-in places (ln -s ~/.codex, ~/.config,
  ~/.claude.json) were never resolved, because HOME being the sandbox's own vouched for everything under it. Each
  default sign-in place under the sandbox's homes (.claude, .claude.json, .codex, .gemini, .grok, .config, .config/gh,
  .local, .ssh, .gitconfig, .git-credentials, .netrc, .aws, .docker, .kube, .npmrc) is now resolved through its links
  and flagged when it lands outside the sandbox's own folders. Test (a link out flagged; a link that stays inside reads
  Isolated); mutants (links ignored, every link flagged) red. Comparison resolves both sides, since a Linux judgement
  on this Mac does not resolve /var to /private/var (the control caught that).
- WARNING (measured, accepted): SSH_AUTH_SOCK is a sign-in (an agent's git push uses the person's keys);
  GOOGLE_APPLICATION_CREDENTIALS and GIT_CONFIG_GLOBAL are judged by where they point; the shape now takes names ending
  in TOKEN, KEY, SECRET, PAT, PASSWORD or PASSWD. A Linux tester has to unset SSH_AUTH_SOCK to read Isolated, which is
  the honest answer. Tests with controls; mutants red.
- WARNING (measured, accepted): --probe-tmux could call a stub isolated while install/kosmos puts the stub's folder
  first on PATH, where the real tmux beside it is what engine/runningas.js runs. The bare tmux is now looked up both
  ways. Test with a real stub folder, an injected probe, and a stub-alone control; mutant red.
- WARNING (accepted): two controls could not fail (the product is never flagged by construction); one is removed (its
  sandbox-side control stays), one is replaced by a Linux control on the Keychain row.
- NIT (accepted): engine/sandbox.js failing to load is now cannot tell, not silently skipped.
- NIT (declined): the whole-process logger's gaps (fs.promises, streams); the tool uses neither.
- NIT (accepted): the comment that the board's CLAUDE_CONFIG_DIR never reaches agents now names the supervisor's
  forwarding.
- CONVENTION (accepted): the test base's garbled comment and duplicate deletes merged; the settings loop indented.
- Live: product exit 1; no spawn, no write. Tests 36 pass.

### PigeonPete's loop, round 13 (Sonnet, blind, whole branch): one BLOCKER, three WARNINGs, three NITs
Round 14 is a whole-branch read of these fixes.
- BLOCKER (measured): the link check went one level deep, so a real .claude folder holding a link to the real
  .credentials.json (or .codex/auth.json, .config/gh/hosts.yml) read Isolated, and so did a link to nothing yet, which
  the first sign-in writes through. Every sign-in place under the sandbox's homes, and every folder setting the sandbox
  points inside itself, is now walked (depth 5, at most 20000 entries, else cannot tell); a link landing outside is
  flagged, a link to nothing is cannot tell. Tests (deep link, dangling, a link inside a sandbox CODEX_HOME, a link
  staying inside as the control); mutants (no recursion, dangling ignored, settings not walked) red.
- WARNING (measured, accepted): more sign-in files judged by location (AWS_SHARED_CREDENTIALS_FILE, AWS_CONFIG_FILE,
  KUBECONFIG, DOCKER_CONFIG, NETRC, NPM_CONFIG_USERCONFIG, GNUPGHOME, CLOUDSDK_CONFIG, GIT_CONFIG_SYSTEM, the XDG cache,
  state and runtime folders) and more names flagged when set (GIT_SSH_COMMAND, GIT_ASKPASS, SSH_ASKPASS,
  GIT_CONFIG_COUNT, AWS_PROFILE; names ending in KEY_ID). Tests; mutant red.
- DECIDED (the class this keeps finding): no list of credential names is complete, and four rounds have each found more.
  The header now says what Isolated does not cover: a sign-in a tool reads by a name not listed, and ssh's own lookup of
  the account's ~/.ssh through the passwd entry (WARNING 3: no environment shows it; it is stated, not guessed).
  Weakest premise: a tester reads the exit code, not the header. What would change it: a walk board that needs ssh, in
  which case the tool should check the passwd home's ~/.ssh for keys and say cannot tell.
- WARNING (measured, accepted): a HOME inside the account's config trees (HOME=~/.ssh) was trusted, because the trees
  list lacked .ssh. The trees are now every sign-in place's top folder, and a moved HOME that is not trusted is flagged
  like a sandbox folder. Test; mutant red.
- NIT (accepted): the header said --probe-tmux asks the configured tmux; it also runs the real one, and hands the
  configured program this environment. Stated.
- NIT (accepted as documentation): the runners row uses the tool's own location (as engine/runners.js does); the header
  now says so (declined as a code change in round 8).
- NIT (declined): the "base kept no runner setting" assertion can fail: with the strip removed and CODEX_HOME set it is
  red (round 11's mutant). The logger gaps are as rounds 11 and 12.
- Live: product exit 1, no spawn, no write, 0.03 s. Tests 37 pass.

### PigeonPete's loop, round 14 (Opus, blind, whole branch): two BLOCKERs, seven WARNINGs, two NITs
- DECIDED (the class rounds 5 to 14 kept finding): card #9942 asks for a command that prints the folders a board uses
  and, for a sandbox, names none of the real install's. Exit 0 as a certificate of isolation was my addition, and every
  round since has found one more thing a same-account Linux sandbox shares. Linux now gets the row the Mac (Keychain)
  and Windows (the account's Claude folder) already have: what the account shares with every board it runs (the
  keyring over D-Bus, /run/user/<uid>, ~/.ssh through the passwd entry), flagged when this account has a real install
  (its product data folder exists). A same-account sandbox therefore reads NOT ISOLATED on every platform, with that one
  row plus whatever else is real; the other rows are what to fix. Weakest premise: a tester wanted exit 0 on Linux as
  a start gate; on an account with a real install they now read the rows (or filter the by-design row, as the tests
  do). What would change it: a walk that needs a gate, in which case exit 3 for "only the account rows" is the shape.
  This closes WARNING 3 (an unset XDG_RUNTIME_DIR) and WARNING 7 (the Linux keyring) by construction.
- BLOCKER 1 (measured, accepted): a link landing inside the sandbox was not followed, so a link out reached through it
  read Isolated. It is followed from where it lands, each folder read once at the most depth it is reached with.
- BLOCKER 2 (measured, accepted): the kosmos command's PATH also carries $KOSMOS_HOME/tmux/bin after the stub's folder
  (install/kosmos); a bundled real tmux there is now found.
- WARNING (accepted): a folder at the depth limit is now cannot tell, not silent; depth raised to 8; a place reached
  again with more depth is walked again.
- WARNING (accepted): AWS_BEARER_TOKEN_BEDROCK and ANTHROPIC_CUSTOM_HEADERS flagged.
- WARNING (accepted): the sandbox's own socket folder is walked, so a link to the real socket is flagged.
- WARNING (accepted): the Windows-only CLI assertion matched words print() never writes; fixed to its real line.
- WARNING (accepted): the walk budget counts folders (20000), not every file, so a used sandbox home is not cannot tell.
- NIT (accepted): copied or hard-linked sign-in files named in the header as not covered; run-together comments split;
  the round narration in tmuxVerdict's comment replaced by the rule.
- The refused-half-sandbox row is reported whatever else is flagged (it was skipped once any row was flagged, and the
  account row is always one).
- Tests: every exit check of a sandbox goes through iso() (which drops the by-design rows); the Linux CLI arm expects 1
  on an account with an install and 0 on one without (a CI runner). Mutants: account row off, account row always,
  inside links not followed, depth silent, bundled tmux dropped, socket folder not walked, all red. 38 pass.
- Live: product exit 1, no spawn, no write.

### PigeonPete's loop, round 15 (Sonnet, blind, whole branch): no BLOCKER; four WARNINGs, two NITs. CONVERGED.
No BLOCKER past round 8, so the loop stops here (review-usage rule 1), and this round was itself the whole-branch read
(rule 4). Every finding errs on the safe side (a false cannot-tell or a false flag, never a false Isolated), so all six
go to the follow-up card kosmos#10018 rather than another round: a used sandbox (a runner install deeper than the walk
depth, or more than 20000 folders) reads cannot tell; a Windows sandbox under the default %TEMP% is flagged because all
of AppData is an account tree; more sign-in places (.gnupg and others); case-insensitive names on Windows; the Linux
CLI test's arm depends on the runner having an install.

## Follow-up loop after the PR opened (kosmos#10018), 2026-12-05

Windows CI was red on e00cc97b0b (13 tests). Fixing it made the tool trust the account temp folder on Windows, so Splinter asked for a blind round, and Homer named the real board's folders under Temp. Nine blind rounds (alternating Sonnet and Opus) read the follow-up, commits 23b720255d to 5524451bd4. Each commit message lists its round's findings.
- Every round found at least one false "Isolated". Each was fixed with a test that a mutant turns red.
- Rounds 6, 7 and 8 each found a BLOCKER: the link resolver read from the lexical parent, folded B/.. as text, and rested on a Linux CI test premise. All three are fixed; landing() now resolves one piece at a time on disk.
- Homer's rule is in: Temp itself, and any kosmos-* entry directly under it, is refused, with a test per fixed name. The same rule holds for the Mac and Linux temp folders.
- Round 9 ran past the cap because round 8's BLOCKER was open. It found no BLOCKER, plus three older false-Isolated paths: the session bus, another account's port, and .gnupg and other sign-in places. All three are fixed in 5524451bd4 and had no blind round of their own.

## Splinter's ruling, 2026-12-05 03:15 CST: a finder, never a gate

A clean round may never come for a search of this kind, so the tool stops claiming what it cannot know.
- No "Isolated" and no exit 0.
- exit 1: SHARED or NOT A SANDBOX, a reason to stop.
- exit 2: NO SHARED FOLDER FOUND in N checks, "not proof of isolation".
- Nothing may treat exit 2 as permission or gate on it as a pass.
- Every fix and test stays.
- **Rejected:** not shipping, and a tenth round on the old question.
- **What would change it:** a real need for a pass verdict, which would need a sandbox the tool builds itself.

The new contract got its own short loop: three blind rounds at most, each asked only whether anything still reads as a safe verdict.

### Short loop, round 1 (Sonnet, blind): no BLOCKER, no exit 0; three WARNINGs, two NITs
- **WARNING (fixed):** the test helper iso() read 0 as isolated. It is now found(), naming 'shared', 'undecided' or 'nothing found'.
- **WARNING (fixed):** test names and messages said 'isolated'. They are reworded.
- **WARNING (fixed):** the header promised a board "truly separate". It now says which folders the board shares.
- **NIT (declined):** a failure of the check exits 2, like nothing found. Neither is permission, and a third code would break the two-outcome contract.
- **NIT (fixed in round 2):** the tmux 'own' value.

### Short loop, round 2 (Opus, blind): no BLOCKER, no exit 0; four WARNINGs, one CONVENTION, two NITs
- **WARNING (fixed):** the tmux row said 'its own'. It now says 'no sign of the real one found' (verdict 'no-real-found').
- **WARNING (fixed):** --json had no outcome. It now carries result, exit and notProof, one constant shared with the text.
- **WARNING (fixed):** NOT A SANDBOX never said stop. It does now.
- **WARNING (fixed):** my round-1 perl edit had displaced 'use strict' and left the old helper. Both are fixed.
- **CONVENTION (fixed):** "is its own" in test messages is reworded.
- **NIT (no change):** "the product's own" heading and "safe to run" (the latter reworded in round 3).

### Short loop, round 3 (Sonnet, blind, whole branch, the final read): no BLOCKER, no WARNING; five NITs
- **NIT (fixed):** the header now says exit 2 also covers cannot-tell rows and a failed check.
- **NIT (fixed):** the check-failure path now prints the not-proof sentence and, under --json, result, exit and notProof.
- **NIT (fixed):** "safe to run beside a live board" is now "does not disturb a live board".
- **NIT (declined):** the test variable names ok and clean. They are internal and not user-facing; renaming is churn.
- **NIT (declined):** the wording of the test-66 message. It is accurate.

The loop ends here: round 3 was the last allowed, and it found nothing that reads as a safe verdict.
