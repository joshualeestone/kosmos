# keychainwall-10228: the keychain wall, slice 1 (Codex and Grok)

Card: joshualeestone/kosmos#10228 (claimed:renettilley). Ruling by Splinter on the card, 2026-12-06 10:23 CST
(issuecomment-7460688821): no keychain-only fix; the wall is one part of a contained launch, built as a per-agent
setting that is OFF by default. This is slice 1 of that ruling.

## What it is

A provider tool Kosmos starts runs as the person and can run `/usr/bin/security`, which reads every login keychain
entry saved through that tool with no dialog (measured on the card: 324 of 404 entries on one Mac, every Claude
sign-in among them). An agent the person lists in `<store root>/agent-keychain-wall.json` is started inside a macOS
sandbox that refuses the account's Keychains folder. Slice 1 covers the two tools that do not keep their own
sign-in in the keychain: Codex and Grok.

## What changes

- `engine/keychainwall.js` (new): the list reader (`readWall`, the token-only list's shape and failure rule), the
  sandbox profile, and `launchPrefix(name, runner)`, which returns the five words to put before the tool, or none
  and the reason.
- `bin/agent-supervisor.sh`: one block before the Codex branch asks the engine and fills `_KC_WALL`; the three Codex
  launch lines and the Grok launch line get `${_KC_WALL[@]+"${_KC_WALL[@]}"}` in front of the tool. A reason, when
  there is one, goes to the agent's log.
- `web/index.html`: one sentence in the Add a provider dialog (the ruling's step 4).
- `supervisor.keychainwall-10228.test.js` (new).

## Decisions

- **Where the setting lives: a list file beside agent-token-only.json, edited by hand.** There is no per-agent
  settings record for provider tools today, and no on/off control on the agent page (mapped before building). The
  token-only pilot (#4491) set the pattern: a file the person edits, read by the supervisor at every launch, so no
  launchd plist is rewritten and a change takes effect at the agent's next start. Rejected: a new profile field and
  a page control in this slice; it doubles the size for a setting whose costs are not yet measured on a real turn.
- **Fails toward off.** No file, a damaged file, no node, no engine, no sandbox-exec, off the Mac: the launch is
  today's. When the engine can be asked, the agent IS listed and the wall cannot be built, the log says so. With
  no node or no engine nobody is known to be listed, so that case is silent.
- **The wall is tried before it is used.** The engine starts `/usr/bin/true` behind the built words; if that fails
  (a supervisor that is itself inside a sandbox), the agent starts without the wall and the log says so, with how
  it failed. Without this a listed agent under a sandboxed supervisor would never start, under a log line saying
  the wall was on (review round 1). It is tried in the supervisor's process; the tool is started by the tmux
  server. A tmux server that was itself started inside a sandbox is not seen by this, and a listed agent there
  does not start (review round 2, reasoned, not measured).
- **A list that is there and cannot be read is said in the log** of every Codex and Grok agent at its start: the
  person who wrote it meant somebody (review round 2).
- **The sentence in the dialog belongs to the form.** It is hidden with the form when the dialog shows Success and
  comes back when the dialog closes (review round 2). It also shows when the same dialog is used to sign in again:
  it is as true there, and that dialog is where a person next touches a provider tool. Rejected: hiding it on
  Sign in again, which is a second rule for one sentence. The test pins that only the Success and close lists name
  it (review round 3).
- **A reason is one line.** The supervisor reads the engine's answer line by line, so the engine takes line breaks
  out of the reason (the list's path is quoted in one of them) (review round 3).
- **The folder is the account's real one** (`os.userInfo().homedir`), not `$HOME`: a test board's HOME is a
  scratch folder and the keychain that matters belongs to the account.
- **The profile takes the folder as a parameter**, as `engine/pdfpages.js` does, never spliced into the text.

## Measured (2026-12-06, macOS 27.0.1)

| what | result |
|---|---|
| OFF: launch built by this branch against main's, Codex and Grok | identical, 39 and 61 words |
| ON: the launch | the same words plus the five wall words, before the tool |
| ON: login keychain named by its path, through the built wall | 0 bytes |
| ON: default lookup | 0 bytes |
| control, same run, no wall | 13 bytes |
| inside the wall: ls, a local git log, a file write, an https request, a Playwright headless browser | all work |
| inside the wall: git over https to a private repo (password from the keychain) | FAILS |
| inside the wall: starting another sandbox | refused ("sandbox_apply: Operation not permitted") |
| inside the wall: `ps`, `top` (programs that run with another account's rights) | refused, rc 71; `ls` works |
| inside the wall: asking the tmux server to do the read (`tmux run-shell`) | reads 13 bytes |

Mutations of the new code are in the proof file. One is green and changes no launch: widening the supervisor's
`case` to gemini (the engine refuses every runner but Codex and Grok, and the Gemini launch line has no splice). It
would add a "covers Codex and Grok only" line to a listed Gemini agent's log, which today is silent.

## What it does not do, said here so nobody claims more

- It does not stop a process that gets a helper outside the wall to do the read (the tmux row above). A wall that
  stops that is a deny-by-default profile, which is the contained launch's later slices.
- It is not measured on a real Codex or Grok turn. Grok's binary carries its own sandbox use; if Grok sandboxes the
  commands it runs, they will be refused inside this wall. That needs one real turn of a listed agent to learn, and
  is the first thing to measure after merge. The setting is off by default for exactly this reason.
- Antigravity and the Gemini CLI are not covered: they sign in through the keychain. Slice 2. A listed agent of
  theirs starts as before, and nothing is logged (the supervisor asks the engine for Codex and Grok only).
- Linux: no wall; a listed agent starts as before and its log says so. Windows has its own launch path, which this
  does not touch.
- Only `~/Library/Keychains` is walled. The System keychain and a keychain file kept elsewhere are outside it.
- A listed agent cannot run `ps`, `top`, `sudo` or any other setuid program (the table above). That is a real cost
  for an agent that inspects processes, and a second reason the setting is off by default.
- Not measured: whether Codex keeps a connector's (MCP) sign-in in the keychain.
- A list entry that nearly matches (a display name, another case, the session name with `-discord`) is silent.

## Weakest premise

That a wall with a known way round it (a helper outside) is worth shipping. It is, as the ruling says, a wall
against a tool's own habits and an agent's ordinary commands; the code comment and this plan say what it is not.

## Validation

- `node --test supervisor.keychainwall-10228.test.js` with web.membertold-8938, web.accounts-add and web.connect-success-1656
- the launch tests it sits beside: engine/create.test.js, engine/codex-docbytes-4477.test.js,
  supervisor.grokplugins-9897, supervisor.codexhook-5812, supervisor.grokhook-7976
- browser-check gate and surface gate on the committed branch
- the full suite through the queue

## After the pull request opened: other processes' environments (2026-12-06, 14:00 CST)

Found by Mona Lisa's review of her own launcher and passed on by Splinter: a program behind the wall could read the
arguments and the environment of any other process of the person with one system call (`sysctl kern.procargs2`), and
other processes' environments hold tokens. Four review rounds of this slice did not find it, and neither did I: `ps`
not starting behind the wall read as "the process list is closed".

- Measured, the gap: behind the first profile the call returned a marker variable from a node process started outside,
  the same 3,196 bytes as with no wall.
- Measured, what does not close it: the sysctl rule alone (by name or by prefix), a refusal of every sysctl read, the
  process-information rule alone, a refuse-by-default profile.
- Measured, what closes it (Mona Lisa's finding, repeated here on this profile): the sysctl PREFIX rule and the
  process-information rule aimed at others, both, and the reader in another process group than its target. A tmux
  pane's process leads its own group (read from a live pane), so a walled tool is in that case for every process
  outside its pane.
- Built: the two rules in the profile; a test arm with the raw call, a node target and three controls. Three
  mutations (each rule removed, the plain name for the prefix), all red.
- Costs measured behind the new profile: node runs, git status runs, a walled process reads its own children.
- Still open, said in the module and the pull request: process NAMES and ids are listed (`pgrep`); a walled process
  can signal outside processes; the tmux server will still do any read for it (`tmux run-shell`), this one included.
- **Weakest premise:** nobody can say why the process group matters or why neither rule works alone. It is this macOS
  version's measured behaviour, and the test arm is what would show a change. (Superseded 2026-12-07 for the shipped
  profile: see "Re-review after the proof" below.)
- Not measured: `lsof` and `top` behind the new profile; a real Codex or Grok turn behind it.

## A second route, the same afternoon: launchd's job list (2026-12-06, 14:55 CST)

Mona Lisa's next review round found that launchd answers any process with the arguments of every job it manages,
over the port every process is born with. Measured here with her probe: 637 jobs, 428 with arguments, outside the
wall and behind slice 1's profile alike; no environments on that call.

- What closes it: a process-information refusal with NO target. Her four rules, in her order, are in the profile.
  Behind the new profile launchd refuses the probe.
- Cost measured behind the four rules: none found. Node, Python, git, Codex, Grok and the Gemini CLI start; a
  walled process reads its own child's environment and lists its own open files; `pgrep` still lists processes.
- **Not pinned by a test.** The probe is a small C program, and the suite has no compiler step. Dropping the
  unfiltered refusal leaves the wall test green (mutated and seen). The environment refusal is pinned.
- Not probed: the newer launchd interface (`launchctl print`), which can show a job's environment.

## After the reviews: the launchd route is pinned by a test (2026-12-06, about 15:23 CST)

Splinter asked for the launchd job-list refusal to be pinned before merge. Mona Lisa's probe is a compiled C
program; this test asks the same question (`launch_msg` "GetJobs") from the system Python, so it needs no compiler.

- Three readings in one run: ANSWERED outside the wall (control), REFUSED behind the shipped profile, ANSWERED
  behind the same profile with its first process-information rule taken out (so the refusal is that rule's).
- Mutation: `(deny process-info*)` turned into an allow in `engine/keychainwall.js` reds the arm at "ON: behind the
  wall launchd refuses" (14 of 15 pass); restored, 15 of 15.
- Not reviewed by a blind reviewer: a test and a comment only, no change to the profile.
- Weakest premise: a Mac whose `/usr/bin/python3` cannot run (no developer tools). This first said such a Mac reds
  the arm, chosen so a wall nobody could test does not read as tested. Changed 2026-12-07: the arm now SKIPS with its
  reason there, because running the stub opens an install dialog on the person's screen. A skip is reported as
  skipped, not passed. The check (`xcode-select -p`) is a stand-in: a broken developer path still reaches the first
  control and reds it.

## Re-review after the proof (2026-12-07, Splinter's 08:20 rule)

The commits after the 12-06 12:03 proof (14:03 to 15:42, and the 23:12 Mac-only listing) had no recorded review
round. One blind round (Opus) read `c051b20382..ef9d7bf013`: no blocker, no major. What it found, and what changed:

- The env section above was measured on the TWO-rule profile and is no longer true of the shipped one. Repeated
  here, each rule removed, a reader in its target's group and in its own: the procargs2 sysctl rule refuses the read
  (without it, FOUND in both groups); the untargeted `(deny process-info*)` holds the refusal in the same group
  (without it, FOUND for a same-group reader); `(target others)` changes nothing measured while the untargeted rule is
  there, and is kept as defence (it would hold the cross-group refusal again if that rule were dropped). So
  "only across groups" and "only together" are struck: the module and the test say what is measured now, and the
  test gains a same-group arm and the two controls that pin those two rules. The "three mutations, all red" line
  above was true of the two-rule profile; removing `(target others)` now stays green, by design.
- The launchd arm skips, with its reason, when the developer tools are not installed (the system Python is then a
  stub that opens an install dialog on the person's screen).
- The env reader has a timeout and an error handler, so a hung or missing perl fails an assertion.
- The module no longer says "measured cost: none found": a whole Codex or Grok turn and a Playwright browser behind
  the four rules are not measured. "Reads its own child's environment" was confirmed in round 3 (a walled perl read
  its node child's marker, as with no wall).
- The Mac-only listing stays, by the list's own rule (the file skips Mac work off a Mac). Its cost, said in the list:
  the supervisor-level off-Mac arm now runs only in linux.yml (by hand or a `linux-ci-*` branch). The engine's
  off-Mac decision stays pinned on every runner by the seam test ("a listed agent whose wall cannot be built").
