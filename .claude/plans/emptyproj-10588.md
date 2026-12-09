# kosmos#10588: a team that cannot be made leaves nothing behind

## Finished looks like
On a computer where the chosen account cannot run an agent (no Claude account, or no Claude Code), pressing Create
on a team makes no project and no folder, says why in the step's message, and pressing it again still makes nothing.
With a usable account, Create is unchanged. Proved by a route test in the page's order with a control on main that
shows the leftover project, and an engine test held against the lead's real create.

## Seen first (served 0.8.54, throwaway board, #10403 walk)
No Claude account: the lead's row said "Not made. There is no Claude account signed in ...", and the project
"Accounts Payable" was already made, empty. Each later Create from a fresh page made "Accounts Payable 2", "3".

## Decisions
- **Prevent, not undo.** Removing the project after a failed lead is the obvious fix and does not satisfy the card:
  `projects.remove` keeps the folder (Kosmos never deletes a folder), the setup answers are already written into it,
  and the next Create would take "<name> 2" because the folder name is taken. So the refusal must come before
  `POST /api/projects`.
- **Where:** the step already makes one call before the project, the name check (`/specs` with `check: true`).
  The board answers it now with `create.teamCanStart` too, so no change to `web/index.html`: the page already shows
  the check's 400 sentence in `#tc-msg` and makes nothing (the tc-go handler's catch).
- **What it asks: the lead's create's own refusals, not a copy** (changed in iteration 1). `accountConnectable` as the
  agents route asks it; then `createAgentInner` itself in a probe mode (a module-private Symbol, which no JSON body
  can carry) that runs its provider stretch and returns just before the name checks, where nothing has been
  written: a vendor's switch, a provider this computer does not offer, company policy, quiet hours (not reported as
  an agent event in a probe), the usage cap, and each provider's program, Windows included. The runner's program and
  tmux are checked after the name checks in create (the required loop, after a write), so they are asked here with
  that loop's sentences, and the engine test holds each against the real create's words.
- **Order:** after the names, so a name problem stays the first thing said.
- **A check that throws never blocks:** the lead's create asks again.

## Weakest premise
That the refusals past the probe point are per member. Two are not and stay unasked: a Qwen agent with no account
(create's account block, after the name checks) and an OpenAI model the account cannot run (#2140, an async read at
the agents route). Either would still leave a project. Neither was seen; both need a Qwen or OpenAI account picked
on the step, which the step's own menus constrain. The runner and tmux words are a second spelling of the required
loop's; the engine test compares them to the real create on every run, so a change to one goes red.

## Not done
The fifth-member and page-driven making seen in the walk are not part of this card.

#### Iteration 1
Blind review (Opus): FINDINGS, no false refusal. Taken:
- [BLOCKER] The check was a partial copy of create's refusals and passed Meta without Muse Code, Qwen on Windows,
  Antigravity not named agy or switched off on Windows, a vendor switched off, tmux missing, and company policy,
  quiet hours and the usage cap. Now the create's own provider stretch runs as a probe, and tmux is checked with the
  required loop's words. New engine arms for Meta, Antigravity and an unknown provider fail with the probe's refusals
  ignored (measured).
- [NIT] The Qwen wording differed ("the OpenAI runner"): gone, the probe gives create's own sentence.
- [NIT] The docstring's "anything else is about one member" was false: rewritten, with the two exceptions named.
- [NIT] The no-account arm compared the check with accountConnectable only: it now goes through the agents route's
  order (accountConnectable, then createAgent).
Not taken: Qwen with no account (create's account block is past the probe point), recorded as the weakest premise.

#### Iteration 2
Blind review (Sonnet): no correctness defect in the engine or the route. Taken:
- [IMPORTANT] The "writes nothing" test could not see a write (the probe's folder would be the workers root, there
  was no before-snapshot, jobs and events were never read). Now a snapshot of the whole sandbox, every file and
  folder with size and modified time, is taken before and after three refusing checks and one passing one; its
  control (a real create in the same sandbox) shows a difference.
- [NIT] Policy, quiet-hours and usage-cap refusals carried code account_unusable and dropped `capped`. Now only an
  account refusal carries a code (accountConnectable's), and `capped` passes through the route.

#### Iteration 3
Blind review (Opus, the whole branch): page path, iPhone app, guided setup, probe and non-probe paths clean. Taken:
- [BLOCKER] Two browser checks, render-guidedsetup-10405 and render-teamcreate-4557, let the name check reach the
  sandboxed board, which has no account and no runner, so the check now refused every Create there. Both now stand
  in for create.teamCanStart with a yes (their creates were already intercepted), with a CAN_START hook for an arm
  that wants the refusal. Measured: guided setup without the stand-in fails 10 arms; with it 69 of 69, and the team
  step 407 of 407, both engines.
- New arm in render-teamcreate-4557 (#10588): the check refuses, two presses ask for no project and make no member,
  the board holds no new project, the sentence shows in the step, Create and the names stay open. Green in chromium
  and webkit.

#### Iteration 4
Blind review (Sonnet, the whole branch): CLEAN. Its one note, that a throw inside the probe fails open (the lead's
create asks again, and a project would be left in that case), is the deliberate fail-open recorded under Decisions.
Also run: render-marketplace-10403 185/185; CI's selector picks guided setup and the team step (changed), plus
render-allagents-4812, render-avatar-bundle-9672 and render-otheraccounts-6178 for server.js.

#### Validation (after iteration 4)
The 241 test files that load engine/create, as one queued heavy run: 4,301 tests, 4,231 pass, 69 skipped, 1 fail.
The fail was engine/team.newrole-4474.test.js's guard that every option create reads is sorted into "an agent may
send it" or not: `probe` was new. Listed as never from an agent (a Symbol, which no JSON carries); the file then
22 of 22. The 33 other test files that read create.js as text: all pass. Browser checks run locally, both engines:
guided setup 69/69, team step 407/407, marketplace 185/185, all-agents 64/64, avatar bundle 12/12, other accounts
58/58. The whole suite runs in CI on the pull request.

#### CI on PR #10593 (first run)
- [BLOCKER] Linux 3/3 and Windows: the Meta arm asserted the Muse sentence, but Meta is offered only where
  musestatus enables it (a Mac). On Linux and Windows the create refuses it as "pick a provider from the list", and
  the check said the same. Fixed: the arm still requires the create's own sentence everywhere, and the Muse words only
  where Meta is offered.
- [BLOCKER] Windows: four arms compare with a real create that runs fake-tmux.sh by its shebang line, so it refused
  early there. They skip on Windows under skipOnWin32's owed-arm exception, naming kosmos#10594, filed for the arms.
- Windows shard 4: remote.win32-connector-4597 EPERM on a temp folder; not in this change and green on main 2a6801e2e.
