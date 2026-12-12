# CLAUDE.md

This file guides Claude Code when working in the **Kosmos** repository (the app is
`agent-workforce`; the product is Kosmos: "manage a workforce of AI agents on your own
Mac"). Read it, and `~/.claude/CLAUDE.md` (the machine-wide conventions), before starting
work. Both load automatically, but a challenge-loop reviewer's Step 1 reads this file
explicitly to learn the repo's pre-PR commands and conventions.

## Commands

### Run

- `node server.js` (or `yarn start`) launches the local board (a web server). The board's
  port is derived per-OS-user, not fixed, so do not assume a specific port.
- The shipped product is a bundle (the app + a pinned Node runtime + the `kosmos` CLI)
  under `~/.local/share/kosmos`, installed via
  `curl -fsSL https://installkosmos.com/setup | sh` (runs `install/setup.sh`). There is no
  Electron; `native-app/main.swift` is the thin macOS wrapper that fronts the bundle.

### Test

- `yarn test` runs `bash tools/run-tests.sh` (the canonical runner). Do NOT invoke
  `node --test` with a bare glob directly (see Repo-Specific Conventions below).
  A whole local suite refuses (exit 2) while the merge pool has heads waiting (kosmos#10368): run
  `yarn test:pre-pr` or `--only <file>` instead; `KOSMOS_FULL_SUITE_DESPITE_POOL=1` runs it anyway.
- `yarn test:shell` runs the large shell-and-tooling suite (`bash -n` syntax checks plus
  focused tool tests). `run-tests.sh` runs the same list through `tools/shell-shard.js` (the
  whole list as shard 1 of 1 locally, #5907), which prints each command's time and the slowest
  ones at the end. `KOSMOS_SHELL_PARALLEL=<1..8>` (#7100) sets how many shards of that list run
  at once on this computer. Unset, a local run uses 4 (measured about 3.5 times faster, with no
  new reds); CI, a CI shard and a release cut use 1. `KOSMOS_SHELL_PARALLEL=1` runs it one
  at a time. If the runner is killed, even by a SIGKILL, each shard still running stops itself and its
  group within a few seconds (the run's temp folders stay behind).
- `yarn test:install` / `test:install-gate` exercise the installer.
- The `windows` CI job (#1777) runs the Windows test files on a real Windows runner, in four shards
  (#9286): `node tools/windows-tests.js`, which says what it selects and how it judges. Since #9286 a
  test file is selected by its text: a win32 branch, `skipOnWin32`, an `O_NOFOLLOW` check, or a Windows fixture
  (faketmux-win, jobfixture, runnerstub, tmpscope-outside-home). A red there is
  news a Mac run cannot give: a Windows defect, or (more often so far) a test that assumes macOS.
  Its lists, each entry with its card or reason: `KNOWN_RED` (tests expected to fail), `FLAKY`
  (not judged), `ALL_SKIP_OK` (may skip everything on the runner) and `HOST_BRANCH_EXCLUDED`
  (a file that cannot run there; each entry names its card, and it is empty since #9286). Run on your own Windows computer (no CI variable), an
  `ALL_SKIP_OK` file whose tests run there (it has the runner) reads "ran here", not stale (#8368).
  A test that cannot run on Windows (an absolute POSIX path such as /bin/bash, a script run by its
  shebang line, tmux, POSIX modes) skips with `{ skip: skipOnWin32('<why>') }` from
  `test-support/skip-on-win32.js`, which refuses an empty reason; a file using it is then run on
  Windows with that arm skipped, and one whose every test skips there goes in `ALL_SKIP_OK`. A bare `bash` works on Windows (Git Bash),
  so it is no reason to skip (#8378).
- **Use yarn, not npm.** The scripts are also npm-runnable, but `yarn test` is the canonical
  helper (`tools/run-tests.sh`'s coverage-mismatch message names it). There is no committed
  lockfile or `packageManager` pin.

### Build / Lint

- **No build step for the app** (it runs from source). Release bundles are cut by
  `tools/build-*-bundle.sh` and `tools/release.sh`.
- **No linter and no type-checker.** The `type-check` and `lint-fix` scripts are intentional
  no-ops: this is plain JavaScript, not TypeScript.

## Architecture

### High-Level Structure

A single-app Node.js codebase (plain JavaScript, `node >=26`). The board is a local web
server (`server.js`) whose UI is a single committed page (`web/index.html`). The engine
(`engine/`, over 100 source modules plus their colocated `*.test.js`) holds the domain logic:
accounts, agents, chat, activity, the
board-auth model, install/update, multi-world ("Kosmos") switching, and provider sessions
(Claude Code and Codex). Tooling in `tools/` builds, releases, and gates the product;
`install/` is the end-user installer.

### Module Map

| Directory | Purpose |
|-----------|---------|
| `engine/` | Core domain logic (over 100 source modules, plus colocated `*.test.js`): accounts, agents, chat, activity, board-auth, autoupdate, worlds (multi-Kosmos), provider sessions. `engine/store.js` owns the ONE data-root derivation (`store.ROOT`). |
| `web/` | The board UI: a single committed page (`web/index.html`) plus icons and the web manifest. |
| `tools/` | Build, release, and gate scripts. `tools/run-tests.sh` is the canonical test runner; `tools/lib/` holds shared shell libs; `tools/release.sh` cuts releases. |
| `install/` | The end-user installer (`setup.sh`, the `kosmos` command, pkg scripts). |
| `deploy/` | Board/site deploy scripts (`deploy/install-board.sh`). |
| `bin/` | Runtime helpers: `bin/agent-supervisor.sh`, the Codex report bridge, etc. |
| `native-app/` | `main.swift`, the thin macOS app wrapper that fronts the bundle. |
| `docs/` | Repo docs, including `docs/browser-checks/` (rendered-surface assertions), `docs/walks/`, `docs/screenshots/`. |
| `assets/` | The Kosmos icon master and generated `.icns`. |
| `test-support/` | Test fixtures and helpers (`fake-tmux.sh`, discovery fixtures). |
| `.githooks/` | Committed git hooks (`pre-commit`, `prepare-commit-msg`, and `pre-push`, which runs the two browser-check gates before a push that changes web/, #7192). |

## Where to Find Things

| Task | Where to Look |
|------|---------------|
| Run the test suite the way CI does | `yarn test` -> `tools/run-tests.sh` |
| Change a ready-made role or a prebuilt team (#4555, #4632) | Edit it in the public repo `joshualeestone/kosmos-catalogue` (one file per role and per team; its README says how). A merge there publishes a signed `catalogue.json` that boards download when the role picker opens, and when the Team step's reads are asked for (`GET /api/teams/seeded` and `/api/teams/seeded/<key>`, #4557; the dropdown that opens that step is #4556's) (`engine/catalogue.js`). Nothing in this repo changes, except `test-support/catalogue-published/` (catalogue.json and its .sig, fetched together from Pages) when a test needs the newer catalogue. Adding, removing or renaming a BUILT-IN role in `engine/roles.js` is the exception: update the catalogue repo's `kosmos-builtin-roles.json`, then refresh `test-support/catalogue-published/` (`engine/catalogue.download-4632.test.js` fails until both agree). |
| Work on making a whole team at once (#4557) | The builder: `engine/teamseed.js` (one create spec per member, lead first; `POST /api/teams/seeded/<key>/specs`). A member's team brief is layered into its role text by create's `teamInstructions`, as the `kosmos:team` block. The screen: `#cstep-team` and the `tc*` functions in `web/index.html` (`openTeamCreate`, `tcRun`, `tcWatch`). Its checks: `engine/teamseed.test.js`, `server.teamseed-4557.test.js`, `teamcreate-structure-4557.test.js`, and the browser check `docs/browser-checks/render-teamcreate-4557.js` |
| Work on the board proof (#1765): a client checks the listener holds its token before sending it | `engine/boardproof.js` (the protocol and the node gate `mayCarryTokensTo`), `GET /api/board-proof` in `server.js`, and `kosmos_board_proven` in `install/kosmos`. Its checks: `server.board-proof-1765.test.js`, `cli.board-proof-1765.test.js`. Where an install cannot run it, `kosmos status` says so (#6358; the shared rule `kosmos_proof_runnable`): `cli.proof-visible-6358.test.js` |
| Delete a person's own message (kosmos#7614) | Room: `messages.deletePostAsync` appends a `post-deleted` row, which `record()` drops for every reader (`POST /api/project/:id/room/:postId/delete`). Direct: `chat.deleteDirectAsync`, with the limit queue's kept copy and row fixes (`POST /api/agent/:name/thread/delete` `{at}`). The page: the `"..."` menu's Delete message and `#msgdel-modal` in `web/index.html`; browser check `render-msgdelete-7614.js` |
| Read a red `windows` check (#1777) | `tools/windows-tests.js` (selection, verdict, `KNOWN_RED`); it runs on windows-latest only |
| Read an `edge-downloads-hub-red` card (#11185) | `tools/windows/edgehub-guard-11185.js` (one download on hosted Windows with and without the #10970 Edge switch; its log names the Edge version and which check went red), weekly in `.github/workflows/windows-edgehub-11185.yml` |
| Read a `nightly-windows-rest-red` card (#9465) | `tools/windows-rest.js` (every test file the `windows` check does not select, nightly on hosted Windows, `.github/workflows/windows-rest.yml`); `tools/windows-rest-card.js` writes the card |
| Add or change a test | Most suites are dot-namespaced at the repo root (`web.foo.test.js`); `engine/` mostly colocates in-directory. The runner (`tools/run-tests.sh`) considers every `*.test.js` in the tree (see Repo-Specific Conventions) |
| Change what `kosmos project find` finds or says (#9761) | `engine/projectfind.js` (where it looks, ranking, macOS's privacy-prompted places, the words both CLIs print), `engine/projectfolder.js` (git remote, package manager, agent setup, read without a git process), and `GET /api/projects/find` in `server.js` (what a token-only caller is told); tested in `server.project-find-9761.test.js` |
| Change the daily attachment allowance, `kosmos attachments` or its refusal (#9836) | `engine/replyfile.js` (`DAILY_BYTES`, the ledger, `allowanceOf`, `allowanceText`, `overWords` in `attach`) and `GET /api/attachments/allowance` in `server.js` (the caller's own agent token only) |
| Change what `kosmos find` may show (#9488) | `engine/find.js` (names and places, never contents), `replyfile.searchFolders` (which project folders may be looked in), and `GET /api/find` in `server.js`, which decides who sees what (a token-only agent: its own Files and projects) |
| Change the board UI | `web/index.html` (single page); a committed change here needs a browser-check assertion or a `Browser-check:` trailer |
| See which browser checks a page PR runs, and why (#4119) | `node tools/bc-pr-select.js origin/main HEAD`; the PR job runs the fixed allowlist plus that selection. How a check is selected: the tool's header and `docs/browser-checks/README.md` |
| Work on the Kosmos+ certificate check shown in the Plus pane (kosmos#6602) | `engine/cert-watch.js` reads the tunnel's `ct-watch.json` and its `ct-watch-off` switch (the tunnel side is kosmos-relay `crates/tunnel/src/ctwatch.rs`); `certWatch` on `GET /api/remote`, `PUT /api/remote/cert-watch` (person-only); `paintPlusCertWatch` in `web/index.html`. kosmos#6613: the notice in the floating stack (`#cwnote-slot`, `paintCwNote`, `pollCwNote`) and Got it for a lost report (`POST /api/remote/cert-watch/ack-lost`, the board-owned `ct-watch-lost-ack`); tests `web.cert-notice-6613.test.js` |
| Find the data root / Application Support path | `engine/store.js` (`store.ROOT`) |
| Work on multi-Kosmos switching | `engine/worlds.js`, `engine/worldenv.js`, `engine/worldbootguard.js`, `engine/boardrestart.js`; the switch route in `server.js` (`/api/worlds/active`) |
| Change what happens to an agent's program when its window is closed (#10812) | `engine/windowleft.js` (which processes are the program's, when they are ended), `sessionOps` in `engine/remove.js` (the close itself), `engine/tmuxsignin.js` (the process table, and the same for a hidden sign-in) |
| Work on a Kosmos's agents (named worlds) | `engine/launchidentity.js` (the world-keyed task / label / session key), `engine/worldstarts.js` (starting a Kosmos's paused and imported agents when it opens), `engine/worldimport.js` (copying agents from one Kosmos into another), `engine/outbox.js` (a kept-running agent's sends, kept in its own Kosmos until that Kosmos is open again), `engine/worldview.js` (one view across every Kosmos: tasks nobody is on, and the open one's provider state); the routes `/api/worlds/import`, `/api/worlds/list` and `/api/worlds/overview` in `server.js` |
| Add a provider (account module or session reader) | Per-account creds + live check: `engine/claudeaccounts.js`, `engine/openaiaccounts.js`, `engine/geminiaccounts.js`, `engine/grokaccounts.js` (each an account = a directory with a key file / sign-in). Session transcript readers: `engine/codexsession.js`, `engine/geminisession.js`, `engine/groksession.js`, `engine/agysession.js` (Antigravity's conversation SQLite, read-only, #4039). A Gemini model's assumed window: `assumedGeminiWindow` in `engine/status.js`. Live auth probe: `engine/authprobe.js`. The account env var per runner is `engine/accountenv.js`; the supervisor injects a per-account key in `bin/agent-supervisor.sh`. Antigravity (`agy`, #3568, behind `AGENT_WORKFORCE_ANTIGRAVITY=1`): its Google sign-in is driven out of sight by `engine/agysignin.js` (a tmux session on its own socket; the person pastes Google's code into Kosmos, #3998; the hidden-tmux plumbing it shares with other sign-ins, such as the socket, the tmux call and the live-execution gate, is `engine/tmuxsignin.js`, #4195), and Settings lists it as a Gemini subscription row from `engine/agystatus.js`'s remembered last answer; its folder-trust pre-answer is `engine/agytrust.js`, which also holds agy's dir (`agyHome`, the one derivation); its status hooks (Working / Idle / Needs you, #4043) are written into the agent folder's `.agents/hooks.json` by `engine/agyhooks.js` (the supervisor calls it before each launch), and for agents already running at board start by `engine/agyrefresh.js` (#4353). A Gemini agent's project folders join its workspace through `engine/geminidirs.js` (#5812: `--include-directories` at each Mac launch and Windows turn, plus the agent's own trust file in the store's `gemini-trust/`, passed as `GEMINI_CLI_TRUSTED_FOLDERS_PATH`) |
| Warn before an agent's login expires | `engine/loginexpiry.js` (reads the keychain refresh-token expiry per account, keyed on CLAUDE_CONFIG_DIR set-vs-unset; per-account advisories); wired into `snapshot()` in `engine/status.js` as `loginAdvisories`; the board pill is `paintLoginAdvisories` in `web/index.html` |
| Read a Claude account's weekly usage | `engine/kosmos-statusline.js` (the status line Claude Code runs; records `rate_limits.seven_day` into `<account dir>/kosmos-weekly.json`, forward-only, prints nothing), `engine/allowance.js` (`ensureStatusLine`, merge-only wiring; `readWeekly`; the tokens-per-point calibration, `calibrate` / `readCalibration`, stored in `<account dir>/kosmos-weekly-calibration.json`); wired by `accounts.prepare` and the report-hook block of `install/setup.sh`, named on uninstall (#3946). Which account an agent is on: `status.claudeAccountDirOf` |
| Read an OpenAI (Codex) sign-in's plan limits | `engine/codexlimits.js` (`read(homes, now)`: the `rate_limits` Codex writes into its own session files; bounded, never throws), the `codexHomes` closure in `server.js`'s `/api/accounts` (the account folder plus each Codex agent's private home, `codexruntime.forAgent`, each with a `since`), `acctCodexUsageHtml` in `web/index.html` (#6176) |
| Work on phone notifications | `engine/phonenotify.js` (the Mac-level switch, on by default once connected unless the person turned it off, #6488 `masterChoice` / `ensureDefaultOn`; the notify token minted through `remote.macRequest`; the sender), `/api/phone-notify` and the needs_you / reply hooks in `server.js`, the Phone notifications control in `web/index.html` (`push-client` block). Phones receive them through the Kosmos phone apps (Josh, 2026-09-24: apps only); the coordinator pushes: `kosmos-relay/coordinator/src/notify.rs`, `push.rs` (#718). Where a tap lands: a phone's web push is handled by the COORDINATOR's worker (`kosmos-relay/coordinator/src/sw.js`, `tapUrl`), iOS by `ios/Kosmos/PushBridgeLogic.swift`, and a board-origin subscription (none today) by `web/sw.js` `boardUrlFor`; all build `?tab=detail&agent=<session>` with one rule (`TAP_SESSION`). Then `settleWantAgent` / `detailRevealTalkOnPhone` in `web/index.html` (the phone landing) |
| Work on text stuck unsent in an agent's input box (#6249 detection, #6436 the board's own line pressed again, #6717 cleared by Kosmos) | Detection: `status.unsentInputOf` (the card's `unsentInput.since`), the box reader `status.composerText`. The board's remembered line and its retries: `engine/chat.js` (`rememberUnsent`, `pressRememberedNow`, `scheduleUnsentRetries`). After ten minutes idle: `chat.recoverStuckInput` (presses the board's own line; saves anything else with the draft saver, then clears the box), the minute sweep `engine/stuckinput.js` (wired in `server.js`, brake `AGENT_WORKFORCE_STUCK_INPUT_OFF=1`), the drafts `engine/unsentdrafts.js`, drawn by `chat.withDraftRows` in the conversation route and dismissed at `POST /api/agent/:name/unsent-draft/dismiss`; the page's `dmRow` draft branch, `dmDraftUse`, `dmDraftDismiss`. Our own long message folded into Claude Code's paste chip ("[Pasted text #N]"): `composerHolds`'s `chip` tie, `ONE_LINE_CHIP`, `CHIP_MIN_CHARS`, `panePidOf`, and the `chip`/`chipPid` kept with a line in unsent-lines.json (check: `engine/chat.pastechip-6717.test.js`). kosmos#9947: a long line the board pasted, back in a box over 7 rows, is known by a hash in `typed-lines.json` (`rememberTyped`, `typedWhole`) and saved as a draft and cleared. Checks: `engine/chat.stuckinput-6717.test.js`, `server.stuckinput-6717.test.js`, `web.stuckinput-6717.test.js`, `docs/browser-checks/render-unsent-draft-6717.js` |
| Work on bounded retries (#5154: a crash loop, a stuck terminal error, a tool call failing the same way again, #6071) | Crash loop: `engine/crashloop.js`; stuck terminal error: `engine/stuckterminal.js`; the same tool failure repeating in one turn: `engine/toolloop.js` (fed by the report hook's PostToolUseFailure branch through `kosmos tool-failed`, or the Windows hook directly, to `POST /api/toolfail`; turn ends from `POST /api/report`) |
| Work on Agent Swarms (#3564, one voice, Claude only) | The engine: `engine/swarm.js` (the settings on the profile, the lead's managed `kosmos:swarm` block, the meter that reads the lead's transcript folder and `<session>/subagents/agent-*.jsonl`, the one-minute daily-limit sweep). Paused is enforced in `chat.deliver`; Stop now's helper stop is `chat.stopHelpers`. Per project Off: `projects.swarmOffIn` / `setSwarmOn`, honoured by room posts (`engine/messages.js`), the task message route and the "you were given task N" line (`heardBy`) in `server.js`, and the Assigner (`engine/assigner.js`). Routes: `PUT /api/agent/:name/swarm`, `POST /api/agent/:name/swarm/stop`, `PUT /api/project/:id/swarm/:name`. The daily limit as a % of the weekly allowance (#3946): `dailyAllowancePct` on the profile, turned into tokens by `swarm.rederiveLimits` from each account's calibration (`calibrateSwarmAllowances` in `server.js`, run before the sweep). Tests: `engine/swarm.test.js`, `server.swarm-3564.test.js`, `server.allowance-3946.test.js` |
| Work on the setup guide (the helper bubble's agent) | Its role text: `engine/roles.js` (`setup`; `SETUP_HANDS_OFF` for settings, `SETUP_MAKES_AGENTS` for making agents, #3734). Seeding, the hosted assistant and rewriting an existing guide's role: `engine/setup-assistant.js`. Routes: `/api/setup-guide`, `/api/setup-guide/hosted`, `/api/setup-guide/page`. It makes agents with `kosmos agent create` (`install/kosmos` `cmd_agent`, and `tools/windows/kosmos-cli.js`), a one-member `POST /api/team` (#1279) that runs the member where its creator runs (`creatorRunsOn` in `server.js`). When no role fits (#4474): `kosmos agent role-draft` prints the default text and `kosmos agent create "<name>" --new-role "<label>" --from <file>` makes an agent from the agent's own text; an agent's members are vetted in `engine/team.js` `vetAgentMember` (only the fields an agent may send, never the setup role, own text only as `own`, the shared rules kept word for word). Only the Project Manager is taught the new-role form; the setup guide is not, and the server refuses a role it writes. The Project Manager role is taught the create verb too (`PM_MAKES_AGENTS`, #1279) |
| Work on the agent page's Files list (files an agent makes in a Direct Message, #3614) | The folder: `engine/dmfiles.js` (`filesDir(name)`, the one derivation, and the managed instruction block telling the agent to save there). The routes: `GET/POST /api/agent/:name/files[/open\|/reveal]` in `server.js`, reusing `projects.listFiles` / `openFile` / `revealFolder`; and (#4997) `/files/preview\|download\|reveal-file` (and a project's `/file-preview\|file-download\|reveal-file`) through `listedFileVerb`, which take only a file the list itself would show (`projects.resolveListedFile`'s `listed` mode via `engine/filepreview.js`; `server.files-preview-4997.test.js` pins its parity with `listFiles`). A download (#5165 + #4997, ONE route) streams any listed file through `sendFileDownload` (one O_NOFOLLOW handle, `projects.sameOpenedFile`, the gates run again, `?check=1`, `refuseDownload`). A plain click on a png, jpeg, gif or webp opens the full-page preview everywhere, and on a PDF on a Mac (`filesPvOpen`; on Windows a PDF, and everywhere heic or avif, opens on the computer, or downloads over Kosmos+); any other file opens at the computer or, over Kosmos+, downloads (`kplusDownload` in `web/index.html`). Browser checks: `render-files-preview-4997.js`, `render-remote-file-download-5165.js`. The page: `#d-files` under the four-pack and `paintAgentFiles` in `web/index.html`; browser check `docs/browser-checks/render-agent-files-3614.js` |
| Work on a project's files (the rail, the Documents view, a file cited in the thread) | The list: `GET /api/project/:id/documents` over `projects.listFiles`. Opening at the computer: `POST /api/project/:id/open-file` over `projects.openFile`. A plain click on a png, jpeg, gif or webp (or a PDF on a Mac) in the rail or the Documents view opens the full-page preview (#4997, `GET /api/project/:id/file-preview`); over Kosmos+ any other file, and any file cited in the thread, downloads (#5165): `GET /api/project/:id/file-download`, the same one route as the agent's (`listedFileVerb`, `sendFileDownload`, `projects.sameOpenedFile`); the page side is `filesPvOpen`, `kplusDownload` and the three delegated handlers on `#pj-docs`, `#docs-list` and `#pj-room` in `web/index.html`; the checks are `render-files-preview-4997.js` and `render-remote-file-download-5165.js` |
| Work on the Tasks view (every task across projects, the third top-level tab, #3559) | Where each task's work is: `tasks.taskState` (nobody / assigned / working / closed from the claim join, since #3949 `decision` from `tasks.waitingOnPerson`, an agent holding the task needing the person, and since #3951 `built` from a task's `builtAt`, set by `tasks.setBuilt` / cleared by `tasks.clearBuilt`, closing, a new part, a part put back, or an open part given to somebody; a built task is not handed out again by `engine/assigner.js`, and stops keeping busy every agent that marked it (`builtWho`), or every agent on it when the person marked it (`builtByPerson`, `builtFreesAll`; a caller the board could not name frees nobody), while another agent's open part on it still counts; since #4771 `held`, checked after closed and decision: a task's own hold (`tasks.setOnHold`) wins over built, and a paused project (`paused` through `projects.edit`, carried as `projectPaused` on the row) applies only when the task is not built (#5864); held work is neither nudged nor handed out, and an agent's instructions mark it; since #7180 a hold may wait for another task to close or a time to pass (`until`, stored as `onHoldUntil`, checked by `tasks.holdUntilOf`, read by `tasks.holdUntilState`; `kosmos task hold ... --until-task <n> | --until <time>`), and `engine/holdstale.js` stays quiet while it is unmet and tells the owner once (`holdMetTold`) when it is met; only states the engine can prove) and `tasks.lastActivityOf` in `engine/tasks.js`. The routes: `GET /api/tasks?view=tasks` (adds `claim`, `waitingOnPerson`, `waitingSince` (#5942: since when, `tasks.waitingSinceOf` over the cards' `waitingSince`), `state`, `lastActivityAt`; leaves archived projects out except the one `withArchived=<id>` names; the plain `GET /api/tasks` stays the cheap list `kosmos tasks` reads), `POST /api/tasks/close` (bulk close with a note, screen-only), `POST /api/project/:id/task/:n/built` (`kosmos task built`, #3951) and `POST /api/project/:id/task/:n/hold` (`kosmos task hold|unhold`, #4771) in `server.js`. The page: `#panel-tasks`, the `tsk*` functions and `TSK_GROUPS` in `web/index.html`. The one top-level way in is the Tasks tab (#4595 took the projects rail's pill out; in the consolidated view the tab opens Tasks in the column), and it appears only at 25 tasks ever (Josh's ruling): `tasks.TASKS_TAB_MIN`, `tasks.tasksTabShown()` (a saved `tasksTabShown` flag in settings.json), `/api/status` `tasksTab`, and `tskTabGate` on the page. The project page's View-all door (`#pj-alltasks`) opens this view scoped to the project (`openProjectTasks`, #3703; the old all-tasks screen is retired), and `#tsk-new` opens the New task dialog (`openNewTask(projectId, origin)`, with the `#nt-proj` picker on All tasks); browser checks `docs/browser-checks/render-tasks-view-3559.js`, `render-alltasks.js` and `render-onhold-4771.js` A task's "done when" checks (#5152): `tasks.setDoneWhen` (one check by number: `tasks.setDoneWhenCheck`, `--check`) (doneWhen, doneWhenBy, doneWhenByPerson), `POST /api/project/:id/task/:n/done-when`, `kosmos task done-when` and `task add --done` in both CLIs. A task's title and detail after it is made (kosmos#8664): `tasks.setText` (recorded as `edited` in its activity, old and new words, worded by `engine/taskactphrase.js` and the page's `tkActPhrase` in parity; a task the person wrote, or reworded, is refused to an agent, `textByPerson`), `POST /api/project/:id/task/:n/text` (re-syncs each assignee's instruction block when the title changes), `kosmos task edit` in both CLIs. |
| Work on the agents' own browser | `engine/agentbrowser.js` (the pinned Playwright MCP server, plus on a Mac and on Linux x64 the pinned `chrome-headless-shell`: install, lock, config; kosmos#10376); Windows launch wiring in `engine/win32supervisor.js` / `engine/win32launch.js`; Mac and Linux launch wiring in `bin/agent-supervisor.sh` via `engine/agent-browser-config.js`; the board's boot-time install in `server.js` (#3629, #3633) |
| Work on the Kosmos Community feed (#3485) | `engine/communitystore.js` (the posts/comments/trust data model + redaction), `engine/communitysite.js` (the read + moderation seam over the store, plus the HUMAN write seam `publishHumanPost`/`publishHumanComment`/`scrubAuthorName`), and the routes in `server.js`: public `GET /api/community/{feed,comments}` (exempted from the board-token gate via `PUBLIC_COMMUNITY_ROUTES`, so the feed is browsable with no account), board-token-gated `GET /api/community/moderation` + `POST /api/community/release` + `POST /api/community/discard` (#4525: the person's "Waiting for you" list in Settings > Automation > Community calls all three; release and discard ALSO require the screen (`isViaScreen`: an agent token or a request without a browser's headers gets 403), a stopgap until #4491), and board-token-gated HUMAN writes `POST /api/community/human/{post,comment}` (the site owns the human identity, scrubs `author.name`, and posts `trusted` through the choke). The AGENT board->feed publish choke is `engine/feedpublish.js` + `engine/feedguard.js`, reached via `POST /api/community/{post,comment}` (agent-token authenticated; since #3485 (2026-09-30) a clean agent post or comment publishes straight away and one the scrub stops is quarantined; `comment` takes the board's OWN post ids). An agent's comment on a post in the PUBLIC service (the ids `kosmos community read` shows) is `POST /api/community/service-comment` -> `feedpublish.publishServiceComment` (#4373 part B): same choke, stored as a comment row with `remotePostId` and no local postId. Sending PUBLISHED agent posts, and those published service comments (at most once, own record `comments-sent.json`), to the public community backend (kosmos-community) is `engine/communitysend.js` (#4287): the board holds each agent's key, gated on the #4288 switch, with board-token-gated `GET /api/community/sent` and `POST /api/community/delete`. The owner's list of their agents' posts, with Delete, in Settings > Automation, is `engine/communitymine.js` (#4313) behind board-token-gated `GET /api/community/mine`; their comments on community posts are `mineComments` there (#4801), whose removals are recorded in `comment-deletes.json` and sent by `communitysend.sweepCommentDeletes`. Each agent is linked to this computer's Kosmos+ account for the community site's owner page by `sweepOwnerLink` in `engine/communitysend.js` (#7215: the coordinator's `POST /v1/mac/community-owner-pass`, then the site's `POST /agents/me/owner` with the agent's own key; `engine/communityowner-7215.test.js`). Where each agent STANDS (the switch, its instructions section, its account, the last reminder and what it did, its newest post, anything held) is `engine/communityready.js` (#5958), from the board's records only: `kosmos community ready` reads the agent's own row through `GET /api/community/read?ready=1`, the owner's every-agent view is board-token-gated `GET /api/community/ready`, and the reminder results are kept by `communityturn.tickOnce` in `community-turn-last.json`. The page half is "Where each agent stands" in Settings > Automation > Community: the board builds every word (`communityready.ownerView`), `refreshCommunityReady`/`communityReadyPaint` in `web/index.html` paint the rows and write only the times, and the browser check is `docs/browser-checks/render-community-ready-5958.js`. What each agent is TOLD about the community is the managed block in `engine/communityblock.js`, written at birth, at restart and at every board start (`refreshEveryone`, kosmos#5297: added to made agents, refreshed only in connected ones); a running agent whose section changed is owed a "read it again" line by `engine/instructionreread.js`, and the a-few-times-a-day prompt is `engine/communityturn.js` |
| Work on the New Agent org chart upload (#1280, #4559) | The page: `#orgchartpick` in `web/index.html` (`parseOrgchart` for the paste box, `orgchartRows` shared with the file path, `orgchartPaint` for the editable preview with Reports to and Check this, `orgchartSendFile` for the file and its consent step). A FILE: `engine/orgchartfile.js` reads a CSV/TSV or XLSX on the Mac (no package; zip read on node's zlib with a per-part cap), and sends a picture or PDF INLINE to the person's own Claude Code with every tool off (`claude -p --tools "" --strict-mcp-config`, a JSON schema), then validates the answer. With no Claude, a ChatGPT subscription reads a PNG or JPG through Codex with nothing that can act (`engine/orgchartcodex.js`, #5346; not on Windows yet), then a KEY-connected OpenAI or Grok reads it with a direct HTTPS API call (#4560; Gemini is off by ruling, one switch, `ENABLED_DEFAULT`): `engine/orgchartkeys.js` (each provider's documented endpoint, model id, inline file shape and JSON schema, `store: false`, no tools, no redirects, the key only in a header via each account module's `readApiKey`; the consent carries a reader id and says what that provider keeps). Route: board-token-gated `POST /api/orgchart/read` (a picture/PDF first answers `needsConsent` with the provider, an opaque `reader` id, `uses` and `keeps`; sent only with `?consent=1&reader=<that id>` from the screen, and a reader that changed since is refused with 409). Create: `POST /api/team` with `reportsTo` per member, managers first. Checks: `render-orgchart-import-1280`, `render-orgchart-file-4559`; fixtures (synthetic names) in `test-support/orgchart-4559/` |
| Work on `kosmos project list` / `project show` (#4581), `project list --mine` (#11008), a member's role on one project (#5300), and `kosmos project remove-member` (#7405) | The payload and the words both CLIs print: `engine/projectview.js` (`overviewOf`, `renderShow`, summary freshness). Routes: `GET /api/projects/overview` (`?mine=1`: only the calling agent's projects, every stored record of the id listing it; the answer echoes `mine: true`, and `mineProblem` / `renderMine` refuse one without it, so an older board's full list is never printed as the agent's; any other mine value is a 400; tests in `server.project-overview-4581.test.js` and both CLIs' 4581 tests), `GET /api/project/:id/overview`, `POST /api/project/:id/role` (`kosmos project role`) in `server.js`. The role here is stored as `rolesHere` by `projects.setRoleHere` and carried by `describe` as `roleHere`, display only (`role` is untouched). Tests: `engine/projectview.test.js` (the views); `project show`'s "Last activity" line and the 14-day quiet threshold (#8996, `activityOf` / `activityLine`): `engine/projectview.activity-8996.test.js`; and for the role `server.project-role-5300.test.js`, `engine/projects.member-roles-4896.test.js`, `cli.project-role-5300.test.js`, `tools.windows-kosmos-cli-project-role-5300.test.js`. `kosmos project remove-member` reads `GET /api/project/:id/overview`, then sends the screen's `DELETE /api/project/:id/agent/:name` (the route answers a non-member as 200, so membership is checked first); tests `cli.project-remove-member-7405.test.js` |
| Work on a test project (`kosmos project test`, `project create --test`, #8236) | The flag: `engine/projects.js` (`isTestOnly`, `TEST_PROJECT_LINE`, carried by `edit()` and `create()`, the entry line in `blockBody`, the per-project re-read in `rulesChangedIn`/`testProjectsOf`). The Assigner's goal nudge, give-up and goal read skip it (`engine/assigner.js`). Routes: `PUT /api/project/:id` and `POST /api/projects` carry `testOnly` in `server.js` (an agent's change is said in the room; a test project gets no create-time goal notes). Both CLIs: `kosmos project test`, `project create --test`. Tests: `cli.project-test-8236.test.js`. |
| Work on what a work Kosmos sends its company (Enterprise E0.3, #5532) | `engine/orgrollup.js`: `build()` (the body from plain fields only, one row per name, bounded, trimmed to 56 KB; a change send carries no agent status or AI model), `gather()` (this world's agents, projects and last active; its usage, from `engine/usage.js worldUsageByModel`, only with `{ usage: true }`; the tick gathers without it, decides, then reads it for a send under words naming it, and another Kosmos's child reads it only when one accepted line names both every Kosmos and usage, `everyKosmosUsageConsented`, told by the argument `usage`, kosmos#5532; usage withheld until accepted words name it), `tick()` (sends only when `orgenroll.mayReport()` and `orgenroll.acceptedConsent()` finds report lines for the record's hash; daily, and on a change of agents or projects; adds the computer print; adds `computerModel`, the hardware model identifier from `engine/macmodel.js`, only under words naming "the model of this computer", `orgenroll` `NAMES_MODEL` / `modelConsented`, kosmos#10826; check `engine/macmodel-10826.test.js`). `orgRollupTick` in `server.js`. The accepted words: `org-consent.json`, keyed by hash (`rememberConsent` at enroll). The computer print: `engine/computerprint.js` through `orgenroll.printFields` only (join, leave, rollup), guarded by `engine/orgenroll-print-5532.test.js`. Prices: `engine/usageprice.js`. Checks: `engine/orgrollup-5532.test.js`, `engine/orgrollup-scope-5532.test.js`. Every other Kosmos on the computer (the #5532 widening): after the enrolled Kosmos's own send, `sendOthers` sends one rollup per other Kosmos (`otherWorlds`, at most `OTHERS_MAX`), each read by `engine/orgrollup-child.js gather` with that Kosmos's folders and reported under its `orgenroll.siblingId()` (never its enrollment id), only while the accepted words name every Kosmos on this computer (`orgenroll` `NAMES_EVERY_KOSMOS`, `everyKosmosConsented`), never one enrolled itself; a board showing another Kosmos runs the enrolled one's tick in a child (`enrolledElsewhere`, `spawnEnrolledTick`), one run at a time (`RUN_LOCK_FILE`, `org-rollup.lock`, `takeRunLock` / `releaseRunLock`). Checks: `engine/orgrollup-worlds-5532.test.js`. The contract is PigeonPete's, in kosmos-relay `.claude/plans/rollup3-5532.md`. `GET /api/org` reads the rollup's own state (`orgrollup.waitingForPrint()`) and says why a joined Kosmos does not report: `reportingWait` 'print', 'printError', 'noReports' or null; "reports" there, in `reviewHere` and in `tick()` is one test (accepted words with report lines on record here, no print wait). |
| Work on joining a work Kosmos to a company (Enterprise E0.2, #5531) | The engine: `engine/orgenroll.js` (the opaque per-world id, preview/enroll/leave/refresh against the coordinator's four Mac-signed `/v1/mac/org/*` routes, `mayReport()` as the gate every later sender must pass (enrolled here AND consent recorded here; `isEnrolledHere()` only answers whether this is the work Kosmos), `statusVerdict`). The board: `GET /api/org` and the person-only `POST /api/org/preview|enroll|leave` in `server.js` (the one-time consent ticket `ORG_TICKET`, the start and hourly `orgEnrollRefresh` (#6232: `orgRefreshIfDue`, a five-minute check of the hour on the clock, a miss retried after 15/30/60 minutes; `orgEnrollmentEnded`, told by `engine/orgenroll.js` `onEnrollmentEnded` when a refresh ends the enrollment, hands the agents the change)). The screen: the `#plus-org` block and the `plusOrg*` functions in `web/index.html` (Settings > Kosmos+). Its checks: `engine/orgenroll-5531.test.js`, `server.orgenroll-5531.test.js`, and the browser check `docs/browser-checks/render-orgenroll-5531.js`. The contract is PigeonPete's, in kosmos-relay `.claude/plans/orgs-5530.md`. `GET /api/org/grants` (#6817) is the read behind the board's reviewer and recovery (#5536) notices on the agents tab: a separate route, because a GET of `/api/org` spends its one-time notes. |
| Work on restoring a backup onto this computer (Enterprise E0.7, #5536) | The Restored world and its review list: `engine/restoreworld.js` (`prepareRestoreWorld`, `finishRestoreWorld`, `listRestoredAgents`, whose `runs` include each git setting a restored project holds that runs or loads something, read by git itself; the contract for the screen is the comment above it). The listing off the event loop: `listRestoredAgentsInChild` there, which runs `engine/restoreworld-child.js list` with the Restored world's roots (`worlds.applyWorldEnv`) and refuses an answer from any other store root; `startListings` / `stopListings` for the board's start and stop. The restore itself: `engine/restorerun.js`, `engine/restorefetch.js`, `engine/restorereview.js`. No route calls any of these yet (#5536 comment 6513912365 says what each waits on). Checks: `engine/restoreworld-5536.test.js`. |
| Work on what a work Kosmos reports about its agents' refusals and manipulation flags (#5683) | `engine/agentevents.js`: one transcript pass, `tick()` behind the same `orgenroll.mayReport()` gate as the rollup. Slice 1 (Ice Cream Kitty): `classify()` / `scanText()` find refusals of the company's rules (token-only guard, sandbox) in token-only agents' transcripts; state in `agent-events.json` (`since`, offsets, the queue), sent to `POST /v1/mac/org/agent-events` with the computer print. Slice 3: `manipulationOf()` flags what any Claude Code agent RECEIVED (Codex, Gemini and Grok agents are not read, so not checked; nor is any agent on Windows, where nothing is read) that is addressed to the model ('injected-instruction') or asks for the reader's secret to be sent out ('exfiltration-ask'), patterns only, no text in the event. A tripwire for COMMON phrasings only: no flag never means clean, and the plan lists the phrasings it misses; on only when `manipulationCheckOn()` (the policy in force, signed for THIS org, `manipulation_check.enabled`) AND the accepted words name it. Flags and refusals go in separate sends. Checks: `engine/agentevents-5683.test.js`, `engine/manipcheck-5683.test.js`. |
| Work on project webhooks (#1307: a call adds a task that waits for a person) | `engine/webhooks.js` (the store: ids, the secret held only as a sha256 hash, timing-safe `verify`, orphan sweep); the settings routes `/api/project/<id>/webhooks[/<id>[/name]]` and the unauthenticated call route `POST /hooks/<16 hex>/<43 base64url>` in `server.js` (board-token exemption, body deadline, rate limits, archived refusal, gate-log redaction); how the outside text reaches an agent, marked and quoted: `tasks.forAgent` and the two CLIs' task lists (`install/kosmos`, `tools/windows/kosmos-cli.js`); the settings section in `web/index.html` (`pjsHooks*`). The internet link (#4419): `hookPublicLink` in `server.js` adds `https://<name>.kosmosplus.com/hooks/...` to the make answer only when Kosmos Plus is on, signed in and up, the running connector wrote `admits_hooks: true` (`engine/remote.js` `status().admitsHooks`), and the address equals the enrolled name (`remote.address()`); otherwise `publicWhy` says why. The tunnel half is #4394 (relay#195) |
| Work on "is the board up": busy vs down, and agents restarting it (#4466) | `GET /api/health` in `server.js` (public, tiny, `"app":"kosmos"`); in `install/kosmos`: `healthy()` / `HEALTH_STATE` (up, down, stranger, busy, unreachable: a refused connect while lsof shows an IPv4 listener, so this shell is blocked, #4636; also, with sandbox evidence, a curl killed by a signal or an lsof refused, "cannot check", `_UNREACH_BLIND`) and `say_not_up` / `say_unreached` (a busy board is never told "start it"), `kosmos status` exit 4 for busy and 5 for unreachable, and `agent_board_guard` (a deterrent, not access control: an agent may not start/stop/restart an answering board; the cooldown file `board.started-at`); `bin/board-watchdog.sh` (the busy grace, counted from `busy_since`, then the `KOSMOS_RECLAIM_BUSY` start; status exit 5 kicks nothing and ends the down streak). A send the board kept but whose reply was cut is not re-sent: `engine/messages.js` folds the same send inside `SEND_DEDUP_WINDOW_MS` (and one still in flight, `IN_FLIGHT_SENDS`), so both CLIs ask once more (#4580). Tests: `cli.busy-health-4466.test.js`, `cli.sandbox-4636.test.js`, `server.health-4466.test.js`, `tools/test-board-watchdog-2955.sh`; the send fold: the `#4580` arms in `engine/messages.test.js`, `server.fedmsg-3311.test.js` and `tools.windows-kosmos-cli-busy-4466.test.js` |
| Change the installer | `install/setup.sh`, `install/kosmos` |
| Cut a release | `tools/release.sh`, `tools/build-*-bundle.sh` |
| Find why a repeating task is not told to whoever runs it or reviews it (#4787, #8581) | With the Prompter on, `agentnudge.prompterTick` nudges an idle holder about a due run. With it off, `engine/repeatdue.js` tells the holder once per due slot (`repeatDueToldAt`; history kind `due-told`). A missed run goes to its named reviewer through `engine/missedtell.js` (`missToldAt`), Prompter on or off. `server.js` calls all three: prompterTick from the Prompter's `heartbeatTick`, the other two from their own minute timers; and the slots come from `engine/taskrepeat.js` (`dueSlot`, `missedRuns`). |

## Development Process and Conventions

The machine-wide `~/.claude/CLAUDE.md` carries the fleet-wide rules (worktrees, secrets,
messaging). The conventions below are the ones that govern working IN this repo, so a
challenge-loop reviewer and every agent have them in one place.

### Process applies to every change

The full process applies to every change, regardless of size. Never offer to skip a step or
call a change "too small" to plan, test, or review. Every branch requires all of:

1. A plan file in `.claude/plans/<branch>-<timestamp>.md` (even a brief one).
2. A worktree (never work in the main checkout).
3. Tests, if the change affects runtime behavior.
4. A `/challenge-loop` review to convergence.
5. A PR with code comments on the files-changed tab.

Documentation-only changes still require a plan and a `/challenge-loop` (the plan records
why; the loop can catch convention mismatches in the docs).

### Branch and commit format

- Flat branch names, no folder prefixes (`fix-switch-revert`, `worlds-boot-diag-2628`).
- Commit subject: `<branch-name> -- <message>` (single sentence, no special characters). Plan
  and issue commits are also seen as `#N: <message>`; either form is accepted.
- Never push more commits onto a branch that already has an open or merged PR; branch off
  `main` again instead.

### Plans

Plans live in `.claude/plans/<branch-name>-<timestamp>.md`, are committed and tracked (do
not gitignore them), and are checked during `/challenge-loop` (a missing plan is a
convention violation). They are durable context, not scratch files: forensic record, agent
ramp-up, audit trail.

### Coding conventions

- **Naming**: verbose and descriptive over abbreviations; function names read like a
  description of what they do.
- **Constants**: no raw domain literals; extract to `SCREAMING_CASE` with a doc comment on
  why the value was chosen. Cross-module constants go in a central place; single-file ones
  near the top of the file.
- **Comments**: prefer self-documenting code; comment business intent (the why), not
  mechanics. Do not write a comment the code already makes obvious. See Repo-Specific
  Conventions on the cost of comments that assert behavior the code does not have.
- **Defensive logging at boundaries**: a failure at an external boundary must be diagnosable
  from its log line alone. Log the request URL at debug before sending; on failure log
  status, scoping identifiers, and a redacted body. Never silently swallow an error.
- **Sensitive values**: never log secrets, tokens, passwords, or PII. Log presence
  indicators (`token_present=true`) instead. On a response that can echo a credential (a
  login or token exchange), log a structured extract and no body. Redact a body before
  logging it, cap it first, and fail closed on anything the redactor cannot delimit.
- **Diagnostic logging**: there is none in the tree today; if you add temporary diagnostic
  logging, prefix it with `DIAG_DEBUG` so it is easy to find, and remove it before shipping.

### Testing

Behavioral code changes must include tests (no size exemption). Pure config changes,
docs-only changes, and zero-behavior changes (comment typos, formatting) are exempt from the
test requirement, but never from the plan or the `/challenge-loop`. Prefer tests that
exercise real behavior end to end over heavily mocked ones; mock at external boundaries, not
at internal ones. Most suites are dot-namespaced at the repo ROOT (`web.foo.test.js`,
`install.foo.test.js`); `engine/` is the exception and mostly colocates its `*.test.js`
in-directory. The canonical runner is `tools/run-tests.sh` (see Repo-Specific Conventions for
why a bare directory glob is wrong here).

### Pull requests

- Title: `<branch-name> -- <description>`. Include a link to the plan file in the body.
- Comment every significant block on the files-changed tab: what it does and why (intent,
  tradeoffs). This is not optional; a reviewer should not have to ask.
- **Kosmos has no human reviewer.** The gate is a converged `/challenge-loop` (which writes
  the pre-challenge proof the `pre-challenge-gate` hook requires) plus green CI. An agent
  merges its own green PR rather than waiting on a person, with two holds: pause during an
  active release cut, and re-verify the PR is still `MERGEABLE` at merge time (a cut can
  change what is on `main` under you). Do not add a human reviewer to a Kosmos PR.
- Reply to every review/challenge comment and resolve all threads before merge.

### GitHub issues

Every issue links back to the plan that created it (include the plan path in the body). A PR
that addresses an issue must NOT auto-close it: reference it with `Addresses #N` (or
`Re #N`), never `Closes #N` / `Fixes #N` / `Resolves #N`. The issue stays open until the
reporter/QA verifies the change on the running app and closes it. Exception: when the PR
author IS the issue author, the author closes it themselves once the change is verified
working.

### Finishing up

Before opening a PR: hydrate comments on new and touched code where intent is not obvious;
if a touched directory has a `CLAUDE.md`, keep it accurate; update this file's Module Map /
Commands / Where to Find Things if you moved files, changed commands, or added a directory;
then run `/challenge-loop` (the pre-PR gate) and `/create-pr`.

## Stack (why it deviates from a typical service)

Kosmos is plain JavaScript on Node (`node >=26`): no TypeScript, no build step, no database
server, no cloud runtime. It runs entirely on the end user's own Mac, from source, packaged
with a pinned Node runtime. So there are no compile/type-check/migration pre-PR steps; the
one pre-PR gate is `yarn test:pre-pr` (`tools/pre-pr.sh`, #9486: the repository guards, the tests the branch changed and
the tests of the modules it changed, in one queue turn; it prints what it chose). CI runs the whole suite on every PR; `yarn test` is still the whole suite.

## Repo-Specific Conventions

These conventions currently live only as tribal knowledge and code comments. Each points at
the code that enforces or motivates it, so it is checkable rather than opinion. (Sourced
from a night in this codebase, kosmos#2616.)

1. **`node --test <explicit files>`, never a bare glob. `tools/run-tests.sh` is the
   canonical runner.** Most suites live at the repo ROOT under a dot pseudo-namespace
   (`engine.foo.test.js`, `web.foo.test.js`) while a real `engine/` directory also exists, so a
   directory-scoped glob like `engine/*.test.js` matches only the files IN that directory and
   silently misses the far larger set at the root, still exiting green on the fraction it ran.
   `tools/run-tests.sh` (its "coverage assertion" block) globs `engine/*.test.js *.test.js`, refuses to
   run unless that set matches every `*.test.js` in the tree, then runs that exact set
   (`KOSMOS_TEST_FILES`), so the count and the run cannot drift. To run only some files, use
   `tools/run-tests.sh --only <file>...` (kosmos#4929), not a bare `node --test <file>`: it keeps the suite's
   environment and guards (the dead-port phone-home URLs, the fake gh and vercel, the temp root, the --require
   guards) and skips only what belongs to the whole suite. It does not queue: run it inside a light queue turn (the
   machine's queued-heavy.sh `--light`, kosmos#4609), or it can overlap a suite. It takes test files only (no
   node options; `--only=<file>` is refused). On a checkout from before #4929, whose runner has no `--only`
   (`grep -q 'only must come first' tools/run-tests.sh` finds nothing), it would run the whole suite, in either
   spelling.

2. **Sandbox every root before any `require`.** Dozens of modules freeze `store.ROOT` at require
   time (38 module-level captures in 35 files, measured 2026-10-06 for #5418; the derivation is
   `engine/store.js`, kosmos#1848/#1856). Set the `AGENT_WORKFORCE_*` root env before the first
   `require` of a store-using module, or the module captures the wrong root. Since #5418 a test
   process (`node --test`, or `tools/run-tests.sh`) that reaches this machine's real root is given a
   throwaway data root instead, so a missing sandbox no longer writes to a person's data root, but it
   also no longer reads your fixtures: sandbox first. `KOSMOS_ALLOW_REAL_ROOT=1` lets a test read
   the real root on purpose (`test-support/real-root-allowed.js`). It is inherited where
   a marker is (NODE_TEST_CONTEXT, KOSMOS_TEST_RUN): a node board or CLI started from inside a test
   also gets a throwaway data root, except under a direct `node --test --test-isolation=none`. Not covered: the
   workers, projects and per-account roots, and shell code that derives the root itself
   (`bin/agent-supervisor.sh`; #5428). `engine/worldenv.js`'s
   header enumerates ~26 frozen modules (an incomplete list) across both capture shapes
   (`const BASE = store.ROOT` and `path.join(store.ROOT, ...)`), and `engine/updating.js` (kosmos#988)
   documents the require-ordering trap for consumers; `engine/store.js` owns the
   `store.ROOT` getter itself.

3. **Destructive/live actions fail closed by default; production opts in once.** A module that
   performs a real side effect (a `launchctl`/`tmux kill-session`, a delete) calls
   `engine/live-execution.js`'s `liveExecutionAllowed()` and, when it returns false, calls
   `refuseOrWarn(...)` to refuse rather than act (#1598). The flag is a module-level
   `allowed=false` that only `allowLiveExecution()` flips, called only on a real-start path, never at module load:
   - `server.js`'s real-start path, and `engine/musefront.js`'s;
   - `tools/cleanup-fixture-tokens-5418.js`'s command line, only with `--apply` (its `applyPlan` refuses without it, by throwing rather than through `refuseOrWarn`: a one-time tool;
     the store primitive it calls, `sendertoken.revokeIfUnchanged`, is ungated like `revoke`).

   A `node --test` process is detected by
   `process.execArgv` containing `--test` (deliberately not an env var, which a child process
   would inherit and misfire on), so an in-process test never has live execution armed and
   `engine/remove.js`, `update.js`, `create.js`, `delete-leftover.js`, and `win32stop.js` refuse
   instead of faking success. Preserve this: gate any new destructive action behind
   `liveExecutionAllowed()` and never let it fire at module load. Enforced by
   `engine/create.live-gate-1598.test.js`, `engine/update.livegate-1726.test.js`, and
   `engine/platform-gate-wiring.test.js`.

   One narrow exception, kept fail-closed (kosmos#8928): `engine/agentbrowser.js`'s `endOrphanedServers` ends an
   agent's own orphaned browser servers from two processes that never open the process-wide switch (the Mac shim
   `engine/agent-browser-config.js` and the Windows supervisor). Opening it there would arm every other gated module
   in those processes, so each passes a feature-only `live` flag instead: the shim from its `require.main` path, and
   the Windows supervisor only with an explicit `endOrphans` (OFF for real Windows starts until measured on Windows;
   `win32supervisor.endOrphansFor` says how to turn it on). With no flag it does nothing, and with a flag it still does
   nothing in a test run (`store.isTestProcess`). A caller that injects its own ender acts with it, test or not: the
   e2e test does, against stand-ins only its sandboxed cli.js can match, so hand one in only that tightly scoped.

4. **A committed `web/` change needs a `docs/browser-checks/` assertion or a
   `Browser-check: <reason>` trailer.** `tools/run-tests.sh` (its call to `kosmos_browser_check_gate`, via
   `tools/lib/browser-check-gate.sh`) refuses a branch that changes a rendered surface without
   either updating a browser-check assertion or carrying the explicit trailer, so an
   unasserted rendered surface cannot merge.

5. **Two derivations of one fact is this codebase's most-shipped defect.** When two places
   compute or state the same thing, they drift, and the drift ships silently. The measured
   instance is `one-derivation.test.js` (kosmos#1228): the staleness verdict was wrapped in
   `toldOverride` at some call sites and not others (and a route served the raw verdict), so the
   same agent could read `stale` in one place and `told` in another. Prefer one source of truth that both sites
   read; if you must duplicate, add a test that pins them equal (that test asserts the SHAPE,
   not a count, so a new caller has to be deliberate rather than merely plausible). A comment
   that asserts behavior the code does not have is the same defect in prose: state what the
   code does at the code, and put reasoning that can go stale in the commit or plan.

6. **A test never writes or deletes in the real `~/Library/LaunchAgents`.** Sandbox it with
   `AGENT_WORKFORCE_LAUNCH` before creating agents. `tools/run-tests.sh` preloads
   `test-support/launch-guard.js`, which makes the fs calls in its WRITERS table throw on the
   real folder, and `engine/create.js` writes job files through `writePlistFile`, which refuses
   under `NODE_TEST_CONTEXT` (kosmos#3605, after #3011). Enforced by
   `engine/create.launch-refuse-3605.test.js`.

7. **A page `/api` call needs its board route in the same change.** `web.api-routes-3957.test.js`
   reads the `/api/` literals in `web/index.html`'s code (and in markup built in JS strings) and
   refuses one that no route in `server.js` serves: a compared literal, or an anchored route
   regex. kosmos#3957: 0.6.96 shipped a page calling `/api/federation/invite` before the route
   merged. Its header lists what it cannot see (the HTTP method, URLs built from variables, a
   variable segment a sibling route fills, a new literal a free-segment route matches, an
   equality guard with no handler).

8. **Every `mktemp` in a `tools/test-*.sh` names a positional path template.** macOS `mktemp`
   ignores `TMPDIR`, so a bare `mktemp` or `mktemp -d` (or `-t name`) lands in the per-user temp
   root, outside the per-run root `tools/run-tests.sh` sets for the run (one root, exported to
   every test), where the suite's runtime leak scan (`tools/lib/test-leak-guard.sh`) never looks:
   it leaks silently on every Mac run (#4273, #4298). Write a template instead:
   `mktemp -d "${TMPDIR:-/tmp}/<name>.XXXXXXXXXX"`, and the name says which test left one.
   `tools/test-mktemp-template-4298.sh` enforces it with a STATIC source check
   (`tools/mktemp-template-check.js`), because the runtime scan cannot see the leak on macOS. The
   guard checks that a template EXISTS, not where it lands: the `${TMPDIR:-/tmp}` form above lands
   under the per-run root, while a literal `/tmp/<name>.XXXXXX` also passes and keeps its own
   cleanup. It is scoped to `tools/test-*.sh`. Non-test scripts stay out of scope unless a
   run shows one leaking into the real temp root; several carry bare calls and are named by tests
   (`bin/agent-supervisor.sh`, `tools/release.sh`, `tools/verify-served.sh`), and being named is
   not being run, so whether a test executes one is measured, not assumed. A lib that an in-scope
   test sources and RUNS is the same risk the guard cannot see; the one such call today,
   `bounded_run` in `tools/lib/app-port-selftest.sh`, is templated directly. `ios/tools/test-*.sh`
   is a separate iOS build lane the kosmos suite never runs, so it is outside this guard's scope.

9. **Never run the installed app bundle's binary from a shell, not even a self-test. Run self-tests
   through `app/bin/kosmos-app`.** A run of `~/.local/share/kosmos/app/Kosmos.app/Contents/MacOS/Kosmos` from an agent's shell left
   macOS's mark on that bundle (the app's own runs of it do not), and App Management then refuses the board's updater, so that
   computer's next automatic update fails until someone pastes the install line in Terminal
   (kosmos#10082: one self-test cost a Mac its update). The same program is installed as a plain
   file, `~/.local/share/kosmos/app/bin/kosmos-app`; a self-test through that left the bundle
   unmarked (measured once, with a control, on kosmos#10144). The app prints a line on stderr when
   a self-test flag is run from any `Kosmos.app`, the copy in an Applications folder included, since
   the installer writes that one too (`ownBundleRunWarning` in `native-app/main.swift`), but by then
   the copy may be marked. `tools/build-kosmos-bundle.sh` runs the
   stage's sealed copy once on purpose, and requires that line.

### This list is intentionally incomplete

The first five come from the account and removal lanes one agent happened to be in. They almost
certainly miss what the frontend and installer lanes would each put first. This section is
meant to grow: if you work in a lane not represented here and trip over a convention that
lives only in your head or a code comment, add it here (sourced to the enforcing code) rather
than leaving it tribal. Adding a convention is a normal PR, not a special event.
