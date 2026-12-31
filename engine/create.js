'use strict';

/**
 * Creating an agent.
 *
 * ⚠️ This is the most powerful thing this codebase does. Restart and clear act
 * on something that already exists; this MAKES things — a directory, a file an
 * agent boots from, a tmux session, and a launchd job that will start it again
 * on every reboot until someone removes it.
 *
 * So it is built like the destructive routes rather than like a form handler:
 *
 *   - **A name is validated once, hard, and early.** It has to be exactly its
 *     own sanitised form AND start alphanumeric — the two rules the rest of the
 *     system already enforces separately, which have disagreed before.
 *   - **Every command is `execFile` with an argument array**, never a shell
 *     string, and **nothing is interpolated into shell text at all**. The agent
 *     needs a supervising script — `tmux new-session -d` exits immediately, and
 *     launchd would otherwise respawn the job forever — but that script is
 *     `bin/agent-supervisor.sh`, shipped and shared, taking the agent as
 *     ARGUMENTS. So a name reaches launchd, tmux and the script as one argument
 *     each, never as text a shell could reinterpret.
 *     ⚠️ This is the second correction of this paragraph. It first read "no
 *     shell, ever", which stopped being true when a script was generated per
 *     agent with the name written into it; then it described that generated
 *     text and named `launcherFor`, which no longer exists. A safety header
 *     that is wrong about the safety model is the worst place in the file for
 *     it to be wrong, because it is what stops the next reader checking.
 *   - **A runner seam with a bidirectional interlock**: leaving dry-run throws
 *     unless a runner is already injected, and clearing the runner re-arms
 *     dry-run, so neither ordering leaves a test able to spawn real agents.
 *     ⚠️ And dry-run now suppresses the WRITES as well as the commands. It
 *     guarded them with `DRY_RUN && !runner` — true only in the state where the
 *     commands are inert anyway — so a test that installed a recorder still
 *     wrote a real plist into `~/Library/LaunchAgents`, and launchd starts that
 *     job at the next login whether or not anybody ran `bootstrap`. The
 *     interlock was covering the quieter half of the danger.
 *     ⚠️ This used to say "dry-run by default", and that was FALSE: the flag
 *     starts at `AGENT_WORKFORCE_DRY_RUN === '1'`, which is false unless
 *     somebody sets it, so a fresh process with no runner installed executes
 *     for real. The server relies on exactly that. What actually holds the
 *     tests off the machine is the test file arming dry-run at load, which it
 *     now does explicitly rather than by inheriting a guarantee that was only
 *     written down. A safety comment claiming more than the code does is worse
 *     than none — it is what stops the next reader checking.
 *   - **Nothing is claimed that was not verified.** "Created" is a claim about
 *     us; "it answered" is a claim about the agent, and only the second means
 *     the person has an agent.
 */

const fs = require('node:fs');
const { envDelete, envSet } = require('./win32env');   // #5386: env copies keep names as spelled; on Windows any spelling counts
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const codexupdate = require('./codexupdate');
const { execFileSync, execFile } = require('node:child_process');
const roles = require('./roles');
const agentnames = require('./agentnames');   // #5957: one display name per agent
const liveExec = require('./live-execution');
const runners = require('./runners'); // #1616: one definition of runnable
const launchidentity = require('./launchidentity'); // #1704: the per-Kosmos launch key

/**
 * The models an agent can be created on.
 *
 * ⚠️ Served to the screen from HERE (via the create panel's boot data), so
 * the menu a person chooses from and the flag the job runs with cannot
 * drift -- the design pack's own check asserts its display list against
 * this one. `arg` is the exact string handed to `claude --model`; `key` is
 * what the route accepts. The DEFAULT (sonnet56 since #9793) sends the flag too: an explicit
 * choice and the preselected one must not behave differently, or the menu
 * lies about what changing it does.
 */
// `why`: one line a business person can choose by, shown under the picker on
// the create form and the agent's Model tab (#405). Relative to each other,
// which is the only comparison a person making this choice has.
/**
 * ⚠️ EVERY ENTRY CARRIES ITS PROVIDER (#1026), and it is not decoration.
 *
 * This list was written when there was one vendor, so nothing checked which
 * one a model belonged to. Two things follow from that today, and the second
 * is live rather than theoretical:
 *
 *   - the create screen reads this list straight into its dropdown, so a GPT
 *     agent is offered four Claude models; and
 *   - `createAgent` resolved a key with no provider check.
 *
 * 🛑 AND THE FIRST VERSION OF THIS COMMENT CLAIMED A HOLE THAT DOES NOT EXIST.
 * I wrote that `setModel` would hand `--model claude-opus-5` to codex. It does
 * not: it refuses a codex agent outright, and has since #245, three lines into
 * its own body. I asserted that before reading the function I was describing,
 * in the comment justifying this change. What is actually wrong with that
 * guard is narrower and is fixed below: its refusal says OpenAI "picks its own
 * model for now", which stops being true the day this list has OpenAI rows in
 * it, and it is a blanket refusal where a provider-scoped one now fits.
 *
 * 🛑 NO GPT ENTRIES ARE INVENTED HERE. A wrong model name is not a cosmetic
 * error, it is an agent that fails to start, and the list of models an account
 * can actually use is already fetched by engine/openaiaccounts.js on every key
 * check and thrown away (#1026). The OpenAI rows come from that, plus a `why`
 * line a person can choose by, which no runner can produce. This change is the
 * prerequisite: the shape that makes adding them safe.
 */
/* #2140 (Josh, 0.6.35 feedback item 10): the Claude picker is ordered
   MOST-POWERFUL-FIRST, in Josh's exact order. #3459 (2026-09-23) added Opus 5.5
   ahead of Opus 5, #4439 (2026-09-28) added Sonnet 5.5 ahead of Sonnet 5,
   #5626 (2026-10-08) added Haiku 5.5 ahead of Haiku 4.5, and #9793 (2026-12-31)
   added Opus 5.6 and Sonnet 5.6 at the head of their tiers, so the order is
   now: Fable 5.2 (#8461), Fable 5.1, Fable 5, Opus 5.6, Opus 5.5, Opus 5, Opus 4.8, Sonnet 5.6,
   Sonnet 5.5, Sonnet 5, Haiku 5.5, Haiku 4.5. The array order IS the display order (the picker
   renders MODELS in sequence), so this list is the single source of that order;
   create.test.js and model-sort-order-2284.test.js assert it exactly. The DEFAULT
   (`default: true` below) was Sonnet 5 until #9793 (2026-12-31) moved it to Sonnet 5.6:
   the same per-token price, half the cache-hit price, and newer. The call and its
   weakest premise are written on #9793. The menus pre-select it (create, import, team, and an
   agent switched onto Claude; the person confirms), and a found agent a company policy moves tries
   it first, then its own family, then the least costly (discover.js). A create that names no model
   still names none. A running or restarted agent keeps the model written into its job: no start
   path falls back to this row. A company list written before Sonnet 5.6 existed may not name it, so the
   menus there pre-select a model the list refuses; the refusal names it and the person picks
   another, as for any refused model. */
const MODELS = [
  // #8461: Fable 5.2 (Josh asked, 2026-11-12), id pinned from the installed Claude Code's
  // own model list (2.1.322 names claude-fable-5-2, "Fable 5.2"). It leads the menu as the
  // newest and most capable Fable, as 5.1 did (#2140); 5.1 stays, one place down.
  { key: 'fable52', provider: 'anthropic', label: 'Claude Fable 5.2', arg: 'claude-fable-5-2',
    why: 'The newest and most capable Fable, and cheaper to run than Fable 5.1. For the hardest and longest work.' },
  // #1356: Fable 5.1 (Josh, 2026-09-01), id pinned from the tool's own model
  // list (claude-fable-5-1). #2140: it led the menu until #8461 added 5.2.
  { key: 'fable51', provider: 'anthropic', label: 'Claude Fable 5.1', arg: 'claude-fable-5-1',
    why: 'The Fable before 5.2. Strong on code, and it reports progress as it works through a long task.' },
  { key: 'fable', provider: 'anthropic', label: 'Claude Fable 5', arg: 'claude-fable-5',
    why: 'The previous Fable. Very capable, and the most expensive to run. For work where being right matters more than being quick.' },
  // #9793 (Splinter, 2026-12-31): Opus 5.6 and Sonnet 5.6 (released 2026-12-21). Ids claude-opus-5-6 and
  // claude-sonnet-5-6 as Anthropic's models overview lists them (dateless), and both are in the installed
  // Claude Code 2.1.358's own model catalog. Each leads its tier, as 5.5 did; every older row stays and the
  // DEFAULT is decided on #9793, not here. Named in status.js MODEL_NAMES and priced in engine/usageprice.js,
  // web/index.html USAGE_MODEL_PRICES and ios/Kosmos/UsageLogic.swift (the phone's copy) too.
  { key: 'opus56', provider: 'anthropic', label: 'Claude Opus 5.6', arg: 'claude-opus-5-6',
    why: 'The newest Opus. For long, involved work.' },
  // #3459 (Josh, 2026-09-23): add Opus 5.5, then the newest Opus. Id claude-opus-5-5
  // confirmed against Anthropic's current model list (no date suffix). Placed
  // ahead of Opus 5 per the most-powerful-first order; the existing Opus entries
  // stay unchanged. Named in status.js MODEL_NAMES too, so a running 5.5 agent is
  // not shown its raw id (the same pairing the Fable 5.1 entry documents).
  { key: 'opus55', provider: 'anthropic', label: 'Claude Opus 5.5', arg: 'claude-opus-5-5',
    why: 'The Opus before 5.6. For long, involved work.' },
  { key: 'opus', provider: 'anthropic', label: 'Claude Opus 5', arg: 'claude-opus-5',
    why: 'Slower, and it holds more of a long job in its head.' },
  // #1356: Josh asked to add Opus 4.8 (2026-08-28). The product already knew it
  // (status.js names it and carries a measured 1M context ceiling); only the
  // picker was missing it. The `why` states what is measured (a very large
  // context) and does NOT assert the separate, unmeasured claim that it loops
  // less -- that is Part 2 of #1356 and is not settled here.
  { key: 'opus48', provider: 'anthropic', label: 'Claude Opus 4.8', arg: 'claude-opus-4-8',
    why: 'The previous Opus generation, with a very large context for long, involved work.' },
  // #9793: Sonnet 5.6, the newest Sonnet and the default (source above; the default call in the note above MODELS).
  { key: 'sonnet56', provider: 'anthropic', label: 'Claude Sonnet 5.6', arg: 'claude-sonnet-5-6', default: true,
    why: 'The newest Sonnet, and the everyday choice. Quick, and good at most work.' },
  // #4439 (Josh, 2026-09-28): add Sonnet 5.5, then the newest Sonnet. Id claude-sonnet-5-5
  // verified from the installed Claude Code 2.1.284's own model catalog (no date suffix;
  // SONNET_ID there), posted on the card with the source. Placed ahead of Sonnet 5 as the
  // newest of its tier, as Opus 5.5 leads the Opus tier. The DEFAULT stayed Sonnet 5 (until #9793): the
  // card asked to add it, not to change which model is pre-selected. Named in status.js
  // MODEL_NAMES and priced in web/index.html USAGE_MODEL_PRICES too.
  { key: 'sonnet55', provider: 'anthropic', label: 'Claude Sonnet 5.5', arg: 'claude-sonnet-5-5',
    why: 'The Sonnet before 5.6, with knowledge to June 2026. Quick, and good at most work.' },
  { key: 'sonnet', provider: 'anthropic', label: 'Claude Sonnet 5', arg: 'claude-sonnet-5',
    why: 'The Sonnet before 5.5. Quick, and good at most work.' },
  // #5626 (Josh, 2026-10-08): add Haiku 5.5, the newest Haiku. Id claude-haiku-5-5, as Anthropic's models page and
  // models API list it (released 2026-10-07; dateless, its own pinned snapshot). Placed ahead of Haiku 4.5 as the
  // newest of its tier. Haiku 4.5 STAYS (Josh: "let's not delete any other Claude models"), and the DEFAULT stayed
  // Sonnet 5 (until #9793). Named in status.js MODEL_NAMES and priced in engine/usageprice.js and web/index.html too.
  { key: 'haiku55', provider: 'anthropic', label: 'Claude Haiku 5.5', arg: 'claude-haiku-5-5',
    why: 'The newest Haiku, with more recent knowledge (to June 2026). The quickest and the cheapest, for small jobs done often.' },
  { key: 'haiku', provider: 'anthropic', label: 'Claude Haiku 4.5', arg: 'claude-haiku-4-5-20251001',
    why: 'The previous Haiku generation. Quick, for small, simple jobs done often.' },
];

/**
 * The models a given provider can actually run.
 *
 * ⚠️ ONE resolution, used by the route, by `setModel` and by creation, so the
 * menu a person sees and the check that accepts their answer cannot disagree.
 * That is the same rule the list itself was already written to: served from
 * here so the menu and the flag the job runs with cannot drift.
 *
 * 📌 `provider` is the PROVIDER key ('anthropic' | 'openai'), which is what
 * `createAgent` already takes, not the runner name ('claude' | 'codex') it
 * derives. Two vocabularies for one fact is how these drift.
 */
/* 🛑 ONE SENTENCE PER CONDITION, BECAUSE THREE COPIES AGREED BY COINCIDENCE.
   Each of these refusals was written out at every site that raises it: the name
   check in setAccount/setProvider/setModel (three copies of ONE validation,
   `!NAME_RE.test(cleanName(name))`), the provider check in setProvider and
   createAgentInner, the account lookup in setAccount and createAgentInner.
   Nothing kept them in sync and the suite was green either way, so a caller
   giving the same bad input through two entry points could have started getting
   two different answers with nobody noticing.
   ⚠️ STAKES, STATED SO NOBODY INHERITS sendertoken's URGENCY BY ASSOCIATION:
   this is CONSISTENCY, not security. Unlike NO_MATCH in sendertoken.js, nothing
   is hidden by these sentences matching and nothing is disclosed if they drift.
   ⚠️ AND THE RETURN SHAPES ARE NOT THE SAME even where the sentence is: the two
   createAgentInner sites also carry `steps`. Only the SENTENCE is shared here,
   which is why these are string constants and not shared return objects.
   #1170/#1175 did the same for sendertoken.js. Found by sweeping for the class,
   2026-08-27. */
const REFUSE_NAME = 'that is not a name we can act on';
const REFUSE_PROVIDER = 'pick a provider from the list';
const REFUSE_ANTIGRAVITY_WIN32 = 'Kosmos cannot start an Antigravity agent on Windows yet'; // #3568
/* #5977 review 3: the Windows codex launch (win32codexsup) has no endpoint arguments, so a Qwen agent there would start
   codex against OpenAI. Refused until it reads qwenaccounts.launchArgs.
   #7445 round 1: lifting this ALSO needs a private Codex home on Windows. switchLosesConversation (and its page twin,
   web/index.html switchCrossesFamily) says OpenAI <-> Qwen keeps the conversation because a Mac agent runs in one
   private Codex home whatever its account (codexruntime.forSession, #4592). On Windows win32launch.childEnv sets
   CODEX_HOME to the ACCOUNT folder and win32codexsup keeps the thread id in memory only, so there that rule would be
   wrong: give Windows the private home first, or make the rule lose the conversation on Windows. */
const REFUSE_QWEN_WIN32 = 'Kosmos cannot start a Qwen agent on Windows yet';
const REFUSE_ACCOUNT = 'we do not know that account on this computer';

function modelsFor(provider) {
  const want = provider === 'openai' ? 'openai' : 'anthropic';
  return MODELS.filter((m) => m.provider === want);
}

/**
 * Resolve a model WITHIN a provider, by its menu key or its full id (kosmos#8618), or answer null.
 *
 * ⚠️ THE REFUSAL IS THE POINT. Both of its first call sites used a bare
 * `MODELS.find(x => x.key === key)`, which cannot tell "no such model" from
 * "a real model belonging to the other vendor" -- and the second is the one
 * that produces an agent launched with a flag its runner has never heard of.
 */
function modelFor(provider, modelKey) {
  // kosmos#8618: the menu key ("opus55") or the model's full id ("claude-opus-5-5"); either names one row. Trimmed, so a
  // pasted id with a stray space resolves the same on the model route (untrimmed body) as on the provider route.
  const k = String(modelKey).trim();
  return modelsFor(provider).find((m) => m.key === k || m.arg === k) || null;
}
/* kosmos#8618 (feedback: a refusal said only "pick a model from the list", so an agent found the accepted value by
   trial): the refusal names what is accepted, the menu keys of this provider's models, and that a full id works too. */
function pickModelWords(provider) {
  const ms = modelsFor(provider);
  if (!ms.length) return 'pick a model from the list';
  // Each key with its label, so "haiku" reads as Haiku 4.5; the example id is the default model's, not the costliest.
  const example = ms.find((m) => m.default) || ms[0];
  return 'pick a model from the list: ' + ms.map((m) => m.key + ' (' + m.label + ')').join(', ')
    + '. A model\'s full id works too, such as ' + example.arg;
}

/**
 * The KEY of a provider's default model, or null (#2453).
 *
 * The `default: true` model of the provider -- the same one the create form
 * pre-selects. Used to give an IMPORTED agent a model to land on, so it is not
 * created model-less and shown as 'unknown model' + not reachable (Josh, 0.6.47
 * re-test). Anthropic returns 'sonnet56' (#9793; 'sonnet' before); OpenAI has no static models (codex picks
 * its own), so it answers null -- an openai import carries no model key, which is
 * the intended 'let codex choose' state. A null/absent provider means anthropic
 * (modelsFor's own default), the connected-Claude case the re-test hit. Single
 * source, so the import default cannot drift from the picker's default.
 *
 * NOTE (#2453): this only supplies the model. The model is downstream of the
 * PROVIDER: the import-prefilled form must still submit a RUNNABLE provider
 * ('anthropic', not the 'claude' display hint) to POST /api/agents, or
 * createAgentInner refuses the create before the model key is ever consulted.
 */
function defaultModelKeyFor(provider) {
  const m = modelsFor(provider).find((x) => x.default);
  return m ? m.key : null;
}
/**
 * #5534: whether the company policy in force allows an agent on this provider and model. The model may be given by
 * its key or its full id; both names are checked so a policy may list either. Given no model, an agent runs what its
 * runner picks: Gemini and Grok are pinned by the supervisor (win32keyed.DEFAULT_MODEL), so that model is the one
 * asked about; Claude Code, Codex and Antigravity choose their own (it depends on the account), so no list can name it and a
 * provider with a model list refuses a model-less agent. A failure inside the policy code never blocks a create.
 */
function policyAllows(provider, modelKey, accountDir) {
  try {
    let given = modelKey == null ? '' : String(modelKey).trim();
    // #5977: a Qwen agent runs its account's model, so a policy on Qwen models is checked against that one.
    if (provider === 'alibaba' && !given && accountDir) {
      const got = require('./qwenaccounts').readEndpoint(accountDir);
      if (got.kind === 'ok') given = got.endpoint.model;
    }
    const pinned = require('./win32keyed').DEFAULT_MODEL;
    const key = given || (provider === 'google' ? pinned.gemini : provider === 'xai' ? pinned.grok : '');
    // Both names of a model in this provider's own list (modelsFor answers Claude's list for providers without one).
    const known = key ? modelsFor(provider).find((x) => x.provider === provider && (x.key === key || x.arg === key)) : null;
    return require('./orgpolicy').allows({ provider, model: known ? [known.key, known.arg] : [key] });
  } catch {
    return { ok: true };
  }
}
// ⚠️ The ROSTER, from the module that defines what an agent name is. A second
// reading of tmux here would be a second definition of "who is already
// running", and this codebase's worst defects have all been two definitions of
// one fact. `status` does not require this module, so there is no cycle, and
// its `setPaneSource` seam is what keeps these tests off the real machine.
const status = require('./status');
// ⚠️ The same key every name-keyed route resolves by. Comparing raw names let
// this create `mybot` beside a live `my.bot-discord`: two names, one key, one
// instruction file, one avatar, one commitment record -- so a write naming
// either reached the other. This module's own header exists to prevent exactly
// that ("a name that sanitises to something else means two names can become
// one"), and the gate was checking the wrong thing to enforce it.
const store = require('./store');
const sendertoken = require('./sendertoken');

/* 🛑 A FUNCTION, NOT A CONST (#1432). Frozen at require time this read past
   the sandbox seam: a caller setting the seam AFTER requiring this module
   operated on the operator's real machine while believing it was sandboxed.
   Measured in this class: `accounts.list()` returned four of the operator's
   real accounts against an empty fixture (#1419), and `delete-leftover`'s
   TRASH() resolved to the operator's real ~/.Trash (#1432). */
/* #1780: honours `AGENT_WORKFORCE_HOME`, the same seam accounts.js/openaiaccounts.js/
   runners.js/delete-leftover.js already carry. This module was the gap: the first-run
   About-you write resolves the workers root THROUGH here, so with the seam unset it fell
   through to the real machine and a QA walk reconfigured the live fleet even when the
   operator had set the seam everywhere else. Resolved per call (a const would re-freeze
   it, #1432), so the value is read when the write happens, not at require. */
function homeDir() { return process.env.AGENT_WORKFORCE_HOME || os.homedir(); }
/* 🛑 A FUNCTION (#1432). As a const this CALLED `homeDir()` at require
   time, so making homeDir() lazy moved the freeze up one level rather
   than removing it: measured, `create.workerDir()` still returned the
   real machine with the seam set after require. */
function workersDir() { return store.workersRootFor(process.env, homeDir()); }
/* 🛑 A FUNCTION (#1432). As a const this CALLED `homeDir()` at require
   time, so making homeDir() lazy moved the freeze up one level rather
   than removing it: measured, `create.workerDir()` still returned the
   real machine with the seam set after require. */
function agentsDir() { return process.env.AGENT_WORKFORCE_LAUNCH || path.join(homeDir(), 'Library', 'LaunchAgents'); }

/* 🛑 #3605: a test must never write a job file into the operator's real
   ~/Library/LaunchAgents. #3011 sandboxed the one test that did and added a
   suite-level guard, but that guard only notices AFTER the run and cannot say
   whose run it was: on 2026-09-24 a suite from a checkout that predates #3011
   leaked five codex* plists while another branch's suite was running, the
   other branch's guard fired, and launchd loaded the five at the next login.
   This refuses at the write instead, and the rollback's delete of the same file.
   "Under test" is NODE_TEST_CONTEXT, which `node --test` sets in every file's
   process (and which the children those tests spawn inherit when spawned with the
   parent's env); a real board never
   has it. This parts from live-execution.js (which keys on execArgv so a spawned
   server may still act) for the reason win32job.js's schtasksMayRunInThisProcess
   gives: the real LaunchAgents has no sandbox a spawned child could fall back to.
   "Real" is the ACCOUNT's home from the password database, not $HOME or
   AGENT_WORKFORCE_HOME, so a test that points either seam at its sandbox is left
   alone and one that forgot both is caught. Exported for its unit test, which
   exercises it with no write at all. */
function realLaunchAgentsDir() {
  let home = '';
  try { home = os.userInfo().homedir; } catch { home = ''; }
  return home ? path.join(home, 'Library', 'LaunchAgents') : '';
}
function isRealLaunchTargetUnderTest(file, env = process.env) {
  if (!env.NODE_TEST_CONTEXT) return false;
  const real = realLaunchAgentsDir();
  if (!real) return false;
  const b = path.resolve(real);
  const norm = process.platform === 'darwin' ? (x) => x.toLowerCase() : (x) => x;
  const p = norm(path.resolve(String(file))), r = norm(b);
  return p === r || p.startsWith(r + path.sep);
}
function refuseRealLaunchWriteUnderTest(file, env = process.env) {
  if (!isRealLaunchTargetUnderTest(file, env)) return;
  const real = realLaunchAgentsDir();
  const msg = `#3605: refused to write ${path.basename(file)} into the real ${real} from a test. ` +
    'Set process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, "LaunchAgents") before this test creates agents.';
  try { process.stderr.write(msg + '\n'); } catch { /* the throw still carries it */ }
  throw new Error(msg);
}
/* kosmos#10167: the same for a READ. A test that reads this computer's real launch jobs passes or fails on which
   agents the computer happens to run: kosmos#10166 was a fixture name that a real agent also had, and 160 test files
   were reading the real folder when this was added. Refused at the read, by the same test of "real" and "under test"
   as the write above. Called OUTSIDE the readers' own try blocks, which treat any error as "no job".
   MOST CALLERS CATCH EVERYTHING around these readers (readJobVerdict, discover.js, status.js, server.js, agyrefresh.js
   and more) and carry on with their fallback answer, so the throw alone would be silent for them. That is why the
   refusal also sets process.exitCode: `node --test` fails a test file whose process exits non-zero, whatever its
   tests reported, so a file that forgets the line goes red even when every caller swallowed the throw, and the line
   on stderr names the file's read. Nothing is read either way. Covered: the lookups by agent name here, register.js's
   and setup-assistant.js's, machine.js's two checks and boardrestart.js's. Not covered: register.js's whole-folder scan for other people's jobs (readRoot, inside a try that reads any error as
   "could not look"), and any reader added later that does not call this. */
function refuseRealLaunchReadUnderTest(file, env = process.env) {
  if (!isRealLaunchTargetUnderTest(file, env)) return;
  const msg = `kosmos#10167: refused to read ${path.basename(String(file))} in the real ${realLaunchAgentsDir()} from a test. ` +
    'Set process.env.AGENT_WORKFORCE_LAUNCH to a folder inside this test file\'s sandbox: right after the line that sets its data folder, ' +
    'or, in a file that sets none, to a folder under os.tmpdir() right after it loads test-support/tmpscope.';
  try { process.stderr.write(msg + '\n'); } catch { /* the throw still carries it */ }
  if (env === process.env) process.exitCode = 1;   // the caller may swallow the throw; the test file still fails (see above)
  throw new Error(msg);
}
// #3605: under test, never delete a job file in the real LaunchAgents (it may be a real
// agent's). Returns whether it tried the delete.
function removeJobFileForRollback(file) {
  if (isRealLaunchTargetUnderTest(file)) return false;
  try { fs.rmSync(file, { force: true }); } catch { /* best effort */ }
  return true;
}
function writePlistFile(file, text, { mkdir = false } = {}) {
  refuseRealLaunchWriteUnderTest(file);
  if (mkdir) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

/**
 * Where the product keeps things it installs for itself, as opposed to things
 * that belong to an agent.
 *
 * ⚠️ The same root `engine/store.js` uses, honouring the same variable, so a
 * sandboxed test sandboxes this too — and so there is one answer to "where does
 * this product keep its files" rather than a second convention introduced by
 * whoever needed a directory next.
 */
/* 🛑 A FUNCTION (#1432). As a const this CALLED the (now lazy) home
   resolver at REQUIRE time, so unfreezing the resolver moved the freeze
   up one level rather than removing it. A multi-line declaration also
   hid it from a line-based sweep. */
function supportDir() {
  // #2039: ONE win32-aware formula, not a second copy. This function used to
  // carry its own copy of the data-root path with NO win32 branch, so on Windows
  // it built a literal Mac data path on an NTFS disk (the first real Windows test
  // found exactly that). store.dataRootFor is the single source store.js already
  // uses and the one that HAS the win32 branch. Pass create's own homeDir() so
  // AGENT_WORKFORCE_HOME still applies, and the running platform + env so the
  // sandbox var and the Windows roaming var are honoured. The sandbox and mac
  // results are byte-identical to before; win32 is the only change, to correct.
  //
  // #2439: DELIBERATELY a PURE resolver, NOT store.ROOT. store.ROOT routes through
  // root() -> maybeMigrateLegacyStore(), which fires the one-time rename on the FIRST
  // access. supportDir() is called in read-only contexts too (path assembly, tests that
  // only compare the resolved string), so routing it through the migration would give a
  // pure resolve a real-store mutation side-effect -- which on a shared dev box migrates
  // the operator's LIVE store from any un-sandboxed test call (this happened, #2439). The
  // migration seam is instead protected by call ordering: the board touches store.ROOT at
  // boot (sourceChannelNow / boardauth.ensureToken) before any create path runs, so the
  // rename always happens before recordBirth()'s mkdirSync(supportDir()) could pre-create
  // the new leaf. A future early-writer that runs a create BEFORE boot would need to touch
  // store.ROOT first; the migrate test + review guard that, and it is not reachable today.
  return store.resolveDataRoot(process.platform, homeDir(), process.env);   // #5418: a test process never gets the real root
}
const OUTCOME = { CREATED: 'created', REFUSED: 'refused', PARTIAL: 'partial' };

/* ── the runner seam ─────────────────────────────────────────────────────── */

let DRY_RUN = process.env.AGENT_WORKFORCE_DRY_RUN === '1';
let runner = null;

/**
 * ⚠️ A BIDIRECTIONAL interlock. `setDryRun(false)` refuses unless a runner is
 * installed, and `setRunner(null)` re-arms dry-run — so neither ordering can
 * leave a test able to spawn a real tmux session. A one-directional invariant
 * would depend on every test's `finally` running in the right order.
 *
 * (Earlier comments here cited `engine/lifecycle.js` as the precedent. That
 * module is on another branch and does not exist beside this one, so a reader
 * sent to it could not check the invariant being claimed — the same
 * cross-branch reference that put a call to a nonexistent function in this
 * file's own route once already.)
 */
/* #4918 review 7: every systemctl/loginctl create issues on Linux goes through THIS module's run() (setRunner, dry
   run), as launchctl does on the Mac. run() throws on a non-zero exit, and systemctl answers non-zero for ordinary
   states ("inactive" is exit 3), so the throw becomes a result here: { ok:false, code, stdout, stderr }. */
function linuxRun(body) {
  const lj = require('./linuxjob');
  lj.ensureRuntimeDir();
  return lj.runWith((file, args) => {
    try { return run(file, args); } catch (err) {
      // #5445: the live-execution gate's refusal (a test that forgot its seam) stays a throw, so it fails loudly.
      if (err && err.code === 'LIVE_EXECUTION_REFUSED') throw err;
      return { ok: false, code: err && err.status != null ? err.status : 1, stdout: String((err && err.stdout) || ''), stderr: String((err && err.stderr) || ''), because: (err && err.message) || String(err) };
    }
  }, body);
}

function setRunner(fn) {
  runner = fn || null;
  if (!runner) DRY_RUN = true;
}
function setDryRun(on) {
  if (!on && !runner) {
    throw new Error('refusing to leave dry-run with no injected runner: this would create real agents');
  }
  DRY_RUN = Boolean(on);
}

/**
 * launchctl verbs this codebase uses that only READ. Everything else is treated
 * as a mutation.
 *
 * 🛑 AN ALLOWLIST, NOT A DENYLIST, AND THE DIRECTION IS THE WHOLE POINT. A
 * denylist of mutating verbs defaults a verb nobody listed to REACHING THE REAL
 * LAUNCHD, which is the same default-is-dangerous shape that caused #1539 in the
 * first place. `launchctl` has many mutating verbs that were not on that list:
 * `load`, `unload`, `remove`, `start`, `stop`, `submit`, `kill`, `setenv`,
 * `config`, `limit`, `attach`, `bsexec`, `asuser`, `reboot`. `load`/`unload` are
 * the legacy spellings of `bootstrap`/`bootout` and are what every macOS doc
 * shows, so anyone transcribing the manual recipe this product exists to spare
 * people would have walked straight past the guard.
 *
 * 📌 The allowlist is also strictly smaller: the codebase uses exactly three.
 */

function run(file, args) {
  /* 🔑 `runner` IS CHECKED FIRST, AND THAT IS THE SEAM TO REACH FOR IN A TEST (kosmos#1465).
     Reaching for `AGENT_WORKFORCE_DRY_RUN` instead gives you a GREEN test that measured
     nothing: it makes this function inert AND disables the account block below, so the
     feature never runs. `setRunner(fake)` intercepts every external call while DRY_RUN
     stays false, so the machine is safe and the feature is live at the same time.
     ⇒ `server.switch-account-1373.test.js` and `engine/remove.test.js` both drive real
     behaviour through this seam. ⚠️ `engine/remove` keeps its OWN runner: intercepting
     this one alone leaves the restart path shelling out for real. */
  if (runner) return runner(file, args);
  if (DRY_RUN) return { ok: true, stdout: '', dryRun: true };
  /* #1598: create.js uses the shared fail-closed live-execution gate here,
     replacing the narrower #1539 launchctl-sandbox guard (removed with its
     test, its launchIsSandboxed predicate, and the run export that only existed
     to assert its refusal message). The gate keys on an EXPLICIT production
     opt-in (server.js calls allowLiveExecution() on its real-start path), not on
     inferring intent from the environment, and it covers every binary rather
     than launchctl alone. remove.js and delete-leftover.js already use it. */
  if (!liveExec.liveExecutionAllowed()) {
    /* In a test process refuseOrWarn THROWS, refusing to fake success past a
       missing seam; in production it WARNS loudly and we fall through to a
       fail-closed result rather than stopping the board.
       ok:FALSE is deliberate and is the ONE place create.js must diverge from
       remove.js's {ok:true,dryRun:true}. installJob reads
       started = Boolean(r && r.ok !== false); returning ok:true here would turn
       an honest not-started into a silent started:true on the unauthorized path,
       so the caller would report an agent started when nothing registered it.
       ok:false keeps installJob honest with no change at that site. */
    liveExec.refuseOrWarn('engine/create.js', file, args);
    return { ok: false, stdout: '', liveExecutionRefused: true };
  }
  // stdio pipes stderr rather than inheriting it. Without this, the launchctl
  // print probe -- which fails for every FREE name, by design -- printed
  // "Could not find service" to the operator's console immediately before the
  // board reported a successful creation.
  return {
    ok: true,
    stdout: execFileSync(file, args, { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }),
  };
}

/* kosmos#9486 slice 16: run, off the board's thread. The same seams in the same order (runner, DRY_RUN, the
   live-execution gate), and the same outcome: a non-zero exit rejects as execFileSync throws. Only the status route's
   two launchd probes use it (launchProbesForStatus). */
async function runAsync(file, args) {
  if (runner) return runner(file, args);
  if (DRY_RUN) return { ok: true, stdout: '', dryRun: true };
  if (!liveExec.liveExecutionAllowed()) {
    liveExec.refuseOrWarn('engine/create.js', file, args);
    return { ok: false, stdout: '', liveExecutionRefused: true };
  }
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: 'utf8', timeout: 20000 }, (err, stdout) => { if (err) reject(err); else resolve({ ok: true, stdout }); });
  });
}

/* ── names ───────────────────────────────────────────────────────────────── */

/**
 * Is this a name we can build an agent out of?
 *
 * ⚠️ ONE function, because the rules it combines have already disagreed with
 * each other elsewhere in this codebase and the disagreement was the worst
 * defect found on the previous branch. A name has to survive:
 *
 *   - `safeKey` unchanged — the routes resolve by exact name, and a name that
 *     sanitises to something else means two names can become one.
 *   - an alphanumeric first character — `safeServiceName` and `safeTarget` both
 *     require it, so a leading `_` produces a directory we can make and a
 *     service we cannot.
 *   - a length a human will actually see, and a shape a person can type.
 */
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

/**
 * The name we will actually use, from whatever was typed.
 *
 * ⚠️ ONE trim, in one place, EXPORTED. `nameProblem` trimmed its input and
 * `createAgent` trimmed again independently, so the two agreed only by
 * coincidence: `nameProblem(' ab')` answered "that is fine" about a string
 * nobody would ever use, and any third caller that validated a raw value and
 * then used it unchanged would have carried a leading space into a directory
 * name and into the startup script. Found by a property test asking what the
 * validator actually accepts rather than what I remembered it accepting.
 *
 * So: validate the cleaned name, use the cleaned name, and let a caller ask for
 * it rather than re-deriving it.
 */
function cleanName(raw) {
  return String(raw == null ? '' : raw).trim();
}

/**
 * The name to SPEAK, when this file has the name to ACT on (#1367).
 *
 * 🛑 JOSH SAW BOTH NAMES FOR ONE AGENT IN ONE FLOW. The dialog title said
 * "Switch Miles to OpenAI" and the refusal one screen later said "so RESEARCHER
 * would start on it". His note: "we might want to put his actual username in
 * there, not his title or whatever."
 *
 * ⭐ THE RULE IS ALREADY WRITTEN IN THIS FILE, at the bottom of `made()`:
 * "act on the machine name, speak the display name, and never make a caller
 * derive either one for itself." The sentences below were filling their name
 * slot from the function's own argument, which is the machine name, so they
 * spoke the slug.
 *
 * ⭐ AND THE RESOLVER IS NOT NEW EITHER. `engine/remove.js` already does exactly
 * this at three sites (`:500`, `:1116`, `:1279`):
 *
 *     status.readIdentity(clean).displayName || clean
 *
 * ⇒ This is that precedent given a name so the eleven call sites below cannot
 * each re-derive it, which is the half of the rule they were breaking.
 *
 * ⚠️ THE FALLBACK IS THE MACHINE NAME, DELIBERATELY, AND THE CATCH IS NOT A
 * SWALLOWED ERROR. The worst outcome here is today's behaviour, never a sentence
 * with a hole in it. There is no direction in which this can name the WRONG
 * agent: `readIdentity` is keyed on the same string we would otherwise print.
 *
 * 🛑 AND THE `|| clean` IS UNREACHABLE TODAY. I claimed a test covered it and it
 * did not. Measured: `readIdentity` DEFAULTS `displayName` to the session name,
 * so it returns `'plainbot'` for an agent created as `plainbot` and `'ghostbot'`
 * for a name that was never created at all. **It has no falsy path.**
 *
 * ⇒ Kept anyway, and the reason is the distinction rather than caution: that is
 * `readIdentity`'s BEHAVIOUR, not its stated CONTRACT, and this file would
 * otherwise print `undefined` at eleven sites the day it changed. **It is
 * unreachable, therefore untested, and I am not claiming otherwise.**
 */
/* #4474: the role key a create request asks for, read ONE way: createAgent and team.vetAgentMember (which refuses
   the setup role to an agent) both call this, so a role sent as ["setup"] cannot read as one thing to the vetting
   and another to create. */
function roleKeyOf(opts) { return String((opts && opts.role) || '').trim(); }

/* #4557: the block a seeded team member's brief rides in, inside its role's standard instructions. */
// A bound, so a catalogue cannot hand create a novel. The published briefs are a few kilobytes (2026-09-30).
const TEAM_BRIEF_MAX = 32 * 1024;
function teamBlockBody(brief) {
  /* Neutralised like every other value that lands in a managed block (round 2): a brief carrying any
     kosmos marker would make the NEXT splices find two candidate spans, refuse as ambiguous, and leave
     the agent silently without its reports/colleagues blocks. */
  // A brief that opens with its own heading (the catalogue's does: "## On this team") keeps it; the
  // fixed heading is only for one that has none, so no file carries an empty heading above a real one.
  const body = require('./projects').neutralise(String(brief).trim());
  return (/^#{1,6} /.test(body) ? '' : '## Your team\n\n') + body + '\n';
}

/* kosmos#10833: a job's bound. The same as a team brief's, and for the same reason: the template plus a job this size
   stays far below instructions.MAX_BYTES, so the fits-checks on the blocks spliced in after it never drop one. */
const JOB_MAX = 32 * 1024;
/* kosmos#10833: the own template with the person's job in it. Neutralised like a team brief, so words carrying a
   kosmos marker cannot make a later splice find two spans. */
function ownJobText(shown, job) {
  return roles.withJob(roles.instructionsFor('own', shown), require('./projects').neutralise(job));
}

/* kosmos#8784: the name a "that name is taken" refusal gives. The existing agent's own display name when it has one (a
   second spelling, "Taylors Coach", is told about "Taylor's Coach", the name the board shows); otherwise what was typed,
   so a leftover folder with no profile keeps the person's capitals ("Josh", not the machine's "josh"). readIdentity
   defaults the display name to the session name, so only a different one counts as the agent's own. */
function takenName(name, shown) {
  try {
    const d = status.readIdentity(name).displayName;
    return d && d !== name ? d : shown;
  } catch { return shown; }
}

function spokenName(clean) {
  try { return status.readIdentity(clean).displayName || clean; }
  catch { return clean; }
}

/* kosmos#8784: the apostrophes a keyboard types, all dropped from the machine name and all inert in the markdown the
   display name goes into: straight ', the curly pair U+2018 U+2019 (what an iPhone types), U+02BC (the modifier letter
   apostrophe some layouts type, Ukrainian among them), U+02BB (the Hawaiian okina), U+FF07 (the fullwidth one from CJK
   input). NOT the backtick (shell-active), the prime U+2032 or the acute accent U+00B4: those are refused. */
const APOSTROPHES = /['\u2018\u2019\u02BC\u02BB\uFF07]/g;
const LEADING_APOSTROPHE = /^['\u2018\u2019\u02BC\u02BB\uFF07]/;

/**
 * The name the MACHINERY uses: the tmux session, the launchd label, the folder,
 * every key in the store.
 *
 * ⚠️ TWO NAMES, ONE OF THEM LOWER CASE, and the split is the whole change here.
 * This used to refuse a capital outright — "use lower case, so the name is the
 * same everywhere it appears" — which is a true sentence about the machinery
 * and the wrong thing to say to somebody naming a colleague. They type `Casey`
 * and were told their own name for it was invalid.
 *
 * So the capital survives as the DISPLAY name and everything the operating
 * system touches uses this. Nothing on disk changes shape: the session is still
 * `casey`, the label is still `com.kosmos.agent.casey`, and every existing agent
 * keeps every path it has.
 *
 * ⚠️ It is not `safeKey`, deliberately. `safeKey` STRIPS every character it
 * does not like, so `Ca.sey` would become `casey`, a different agent's name,
 * arrived at silently, which is the exact hole this repo has closed three times
 * on other routes. This lowercases, folds runs of whitespace and periods to a
 * hyphen, and drops ONE kind of character, the apostrophe (kosmos#8784, see the
 * body: every spelling lands on one name, so a second is refused as taken, by
 * name). `nameProblem` then refuses anything the result is not made of.
 */
function slugFor(raw) {
  /* #740 (Josh, 2026-08-24 21:17: "I've got to be able to have capitals.
     I've got to be able to have spaces... first name, last name") and #2605
     (Josh, 2026-09-09: a title like "Dr." must be allowed, "blocking me from
     making this agent's name Doctor"): a run of whitespace OR periods becomes
     ONE hyphen, and case is the only other thing that changes.
     🛑 STILL NOT safeKey, AND THAT DISTINCTION IS THE WHOLE SAFETY ARGUMENT.
     safeKey STRIPS, so `Ca.sey` would become `casey` -- a DIFFERENT agent's
     name, arrived at silently, the exact hole this repo has closed three times.
     This REPLACES a period with a hyphen (the same as whitespace) rather than
     removing it, so `Ca.sey` is `ca-sey`, DISTINCT from `casey`, never a silent
     collision. The change is a NO-OP for any name without a period (`[\s.]+`
     matches exactly what `\s+` did), so its whole blast radius is the period.
     "Dr. Maya Okafor" is shown as typed and is `dr-maya-okafor` to the
     machinery; if an agent already holds that machine name, createAgent refuses
     by name, so two spellings can never land on one folder in silence.
     ⚠️ A LEADING period is still refused, not silently dropped: it folds to a
     leading hyphen, which NAME_RE rejects, so `.Net` is refused rather than
     becoming `net`. Only the period joins whitespace here; every other
     character still survives unchanged to be caught by NAME_RE.
     kosmos#8784 (Josh, 2026-11-19: "we need to be able to support apostrophes in agent names"): an apostrophe
     (APOSTROPHES, above) is DROPPED, so "Taylor's Coach" is shown as typed and is `taylors-coach` to
     the machinery. Dropped, not folded to a hyphen like the period: it sits inside a word ("taylor-s-coach" names no
     one), and it cannot collide in silence, because every spelling of the name ("Taylor's", "Taylor's" curly,
     "Taylors") lands on one machine name and createAgent refuses the second as already taken, by name. */
  return cleanName(raw).toLowerCase().replace(APOSTROPHES, '').replace(/[\s.]+/g, '-');
}

function nameProblem(raw) {
  /* #740: a plain space between words is a name; a tab or a line break
     inside one is not (it would break the "You are **Name**" line every
     agent boots from). Refused here, in words, before slugFor folds it. */
  if (/[^\S ]/.test(cleanName(raw))) return 'use plain spaces between the words of a name, not tabs or line breaks';
  const name = slugFor(raw);
  if (!name) return 'give the agent a name';
  // ⚠️ Length gets its OWN sentence. `NAME_RE` enforces 2 to 32 characters, and
  // a person who typed `a` was told to use letters, numbers, hyphens and
  // underscores -- a rule they had not broken, with no way to work out what was
  // actually wrong. A refusal that names the wrong rule is worse than a vague
  // one.
  if (name.length < 2) return 'use at least two characters, so the name is something you can pick out';
  if (name.length > 32) return 'keep it to 32 characters or fewer';
  /* kosmos#8784: slugFor DROPS an apostrophe, so a name that starts with one ("'ab") would pass NAME_RE as `ab` while its
     display name starts with a quote. A leading apostrophe is refused, as a leading period is (#2605), so a name still
     starts with a letter or number in the file an agent boots from. */
  if (!NAME_RE.test(name) || LEADING_APOSTROPHE.test(cleanName(raw))) {
    // kosmos#8784: the sentence names every character a name may hold (spaces #740, periods #2605, apostrophes #8784).
    return 'use letters, numbers, spaces, periods, apostrophes, hyphens and underscores, starting with a letter or number';
  }
  /* ⚠️ NOT `<something>-discord`, and this is not cosmetic.
   *
   * The board files an agent under its session name with `-discord` STRIPPED.
   * So an agent created as `angel-discord` would be filed under `angel` — the
   * name a real agent already holds — and the roster collision check, which
   * compares board names, would not see it: it looks for `angel-discord` in a
   * list where the live `angel-discord` session appears as `angel`.
   *
   * Two failures from one accepted name. The creation collides with a running
   * agent the check was written to protect, and even on an empty machine the
   * new agent is filed under a name that is not its session, so its identity,
   * its instructions and its writes all resolve to the wrong key and its card
   * is anonymous and uneditable.
   */
  if (/-discord$/.test(name)) {
    return 'names cannot end in -discord, which the board reads as an agent running somewhere else';
  }
  /* ⚠️ `kosmos-connect` is the sign-in flow's own tmux session
   * (engine/connect.js SESSION). connect.js pins every target with the `=`
   * exact-match prefix, so a NEAR-collision is already harmless there -- this
   * gate closes the EXACT collision, where an agent and the sign-in flow
   * would share one session name and the driver's send-keys, capture and
   * kill would all be aimed at a real agent's pane. Prefix-named agents
   * (kosmos-connect2) stay allowed; exactness is what matters. */
  if (name === require('./connect').SESSION) {
    return 'that name is reserved: it is the window Kosmos signs Claude in through';
  }
  /* kosmos#6952: the room's text view names the person `operator`, so an agent by that name (in any case) would read as
     the person on every post, reaction and claim line. */
  if (name === 'operator') {   // slugFor has already lowercased it, so Operator and OPERATOR land here too
    return 'that name is reserved: the room calls the person operator';
  }
  return null;
}

/* ── paths, derived once ─────────────────────────────────────────────────── */

/**
 * Where an agent's files are.
 *
 * 🛑 A RECORDED FOLDER BEATS A DERIVED ONE, and that is the whole of what lets
 * Kosmos look after an agent it did not create. Until now this was
 * `<workersDir()>/<name>` and nothing else could be true, so an agent somebody
 * had already built somewhere on their Mac could be SEEN and never MANAGED.
 * Josh, 2026-08-22: "if people already have agents anywhere, we need to be able
 * to find them and bring them into the Kosmos platform."
 *
 * ⚠️ NOTHING IS COPIED, WHICH IS WHY THIS IS A FOLDER AND NOT AN IMPORT. Their
 * CLAUDE.md stays their CLAUDE.md, in their folder, and editing it in Kosmos
 * edits the file their own tooling reads. A copy would be a second file that
 * drifts from the first the moment either is touched, which is the defect this
 * codebase pays for most often.
 *
 * 🔑 THE CONTAINMENT GUARD IS NOT WEAKENED BY THIS, IT IS NARROWED. Readers pass
 * a root to `workerfile.readWorkerFile` and it refuses anything outside it. They
 * used to pass the SHARED workers directory, so any agent's file could contain
 * any other agent's; they now pass THIS agent's folder. For an ordinary Kosmos
 * agent that is a strictly tighter root than before. Every other protection --
 * realpath, the symlinked parent, the fifo, the size cap -- is untouched.
 *
 * ⚠️ AND A RECORDED FOLDER IS VALIDATED, NEVER TRUSTED. The record is ours, but
 * "ours" is exactly what was assumed the last six times a reader walked out of
 * the root. It must be an absolute path to a real directory that is not itself a
 * link; anything else falls back to the derived folder, which is always safe.
 */
function agentDirRecorded(name) {
  let dir;
  try { dir = store.readProfile(name).dir; } catch { return null; }
  return usableRecordedDir(dir);
}
/* The validation above, on a folder value already in hand. Exported so importing an
   agent from ANOTHER Kosmos (engine/worldimport.js) finds its brief by the same rule,
   reading that Kosmos's profile rather than this store's (#1704 PR4). */
function usableRecordedDir(dir) {
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) return null;
  let st;
  try { st = fs.lstatSync(dir); } catch { return null; }
  /* `lstat`, so a link is refused rather than followed: the escape this whole
     module family exists to prevent. */
  if (!st.isDirectory()) return null;
  return dir;
}
/* #7232: the recorded folder as WRITTEN, read from the profile only: no lstat, so a connected agent's folder on a
   share or a mapped drive whose server is down is never touched by asking where it is. Not validated: a caller uses
   it only to decide whether that folder is on another computer (engine/replyfile.js keptRoots), and goes through
   workerDir, which validates, for anything else. */
function recordedDirSpelling(name) {
  let dir;
  try { dir = store.readProfile(name).dir; } catch { return null; }
  return typeof dir === 'string' && dir && path.isAbsolute(dir) ? dir : null;
}

/**
 * 🛑 THE DERIVED PATH IS BUILT FROM A SANITISED NAME, AND THAT IS LOAD-BEARING
 * NOW IN A WAY IT WAS NOT BEFORE. Callers used to pass the SHARED workers root
 * to `workerfile.readWorkerFile`, so a name like `../victim` produced a path
 * outside it and the containment check caught it. Readers now pass THIS AGENT'S
 * folder as the root -- which is what lets a connected agent be read at all --
 * and a file is always inside its own folder, so that check can no longer catch
 * an escaping name. Containment moved; it did not disappear. It is here.
 *
 * ⚠️ MEASURED, NOT REASONED: the first version of this joined the raw name and
 * `instructions.test.js`'s escape fixture went red immediately --
 * `readIdentity('../victim')` served a name and role parsed out of a file
 * outside the root, which is the sixth defect in this module family arriving for
 * the seventh time. The test that caught it was written for exactly that.
 *
 * An unusable name has no folder at all rather than a guessed one.
 */
function workerDir(name) {
  const recorded = agentDirRecorded(name);
  if (recorded) return recorded;
  /* ⚠️ IT REFUSES A BAD NAME, IT DOES NOT REWRITE ONE. `store.safeKey` was the
     obvious sanitiser and it is wrong here: it LOWERCASES, and a worker folder's
     spelling is case-sensitive on purpose -- `remove.js` has two tests saying a
     case-variant must not report a live agent removed, and both went red. The
     question here is "may this name become a path", not "what would this name
     look like tidied", and the honest answer to a name that may not is no path
     at all. */
  /* ⚠️ AND IT IS A REFUSAL RULE, NOT THE CREATION RULE. Two sanitisers were
     wrong here before this one. `store.safeKey` LOWERCASES, and a worker
     folder's spelling is case-sensitive on purpose. An alphanumeric allow-list
     then refused `orch.main`, `has space`, `0` and `UPPER` -- and removal acts
     on names nobody chose, because the roster admits any tmux session running
     Claude, so refusing those breaks managing the agents somebody already has.
     Both were caught by tests written for exactly those cases.

     🔑 SO IT ASKS THE ONLY QUESTION THAT MATTERS: can this name build a path of
     its own. Separators and traversal are refused; everything else is somebody's
     agent, spelled the way they spelled it. Same shape as `instructions.registryKey`,
     which answers the same question for the same reason. */
  const raw = String(name == null ? '' : name);
  if (!nameUsable(raw)) return path.join(workersDir(), '\u0000-invalid');
  return path.join(workersDir(), raw);
}

/**
 * May this name become a path, a tmux session and a launchd label?
 *
 * 🔑 EXPORTED SO THERE IS ONE ANSWER. `workerDir` asks it to decide whether to
 * join, and `discover.connect` asks it before offering to bring a folder in --
 * two callers, one rule. A second copy is how the six escapes in this module
 * family happened, each one a reader with fewer guards than its sibling.
 */
function nameUsable(raw) {
  const s = String(raw == null ? '' : raw);
  if (!s || s === '.' || s === '..') return false;
  if (/[/\\\0]/.test(s) || s.includes('..')) return false;
  return true;
}

/**
 * Does this agent have a startup job -- 'yes', 'no', or 'unknown'?
 *
 * 🛑 THE ONE ANSWER TO A QUESTION THAT WAS ASKED IN FIVE PLACES (#570, roadmap
 * §3b). `register.js`, `delete-leftover.js`, `status.js`, `discover.js` and
 * `installJob` below each stat-ed a `.plist` to decide it. On the Mac the plist
 * IS the job, so that is right. On Windows the job is a Scheduled Task and no
 * plist is ever written -- so none of them refused, they all answered NO,
 * confidently and wrongly, about agents that DO come back at logon (measured on
 * a real box 2026-09-08, R8). `remove.js` had already solved this with
 * `jobFor`/`jobOps`; this is that solution moved to where every reader can share
 * it, rather than a sixth copy.
 *
 * 🔑 THREE STATES, NOT TWO, because "we could not look" is not "no" -- the rule
 * `disabledJobs`/`runningJobs` above already keep, and the one #149/#150 wrote
 * into `jobMissing`. Both of those callers get exactly what they had; the new
 * value is that a Windows reader can now tell an absent job from an unreadable
 * one instead of publishing a claim it never checked.
 *
 * ⚠️ `platform` IS INJECTED, NOT READ, and that is the branch's whole method: a
 * bare `process.platform` cannot be driven from the fleet's Macs, so the win32
 * arm would sit unexercised and a green suite would say nothing about it. It
 * defaults to the real platform, so production is unchanged. Same shape as
 * `installJob`'s `opts.platform`, `remove.jobFor` and `store.dataRootFor`.
 */
/* `worldId` (#1704 PR4): the same question about ANOTHER Kosmos, under that world's
   launch key -- an import asks it of the Kosmos it is copying INTO, which is not
   always the one this process serves. Absent means this process's own world. */
function jobPresence(name, platform, worldId) {
  const plat = platform || process.platform;
  if (plat === 'win32') {
    /* require at CALL time, matching win32RegisterJob below: this module is
       required by half the engine and win32job pulls in the anchor. */
    /* kosmos#9998: this Kosmos's own agents are answered from ONE listing of its task folder (win32job.list, the same
       read and the same short memo the snapshot's "switched off" sentence uses, forgotten the moment Kosmos changes a
       task), not one schtasks /Query per agent: a snapshot asks this of every agent, and on a slow machine right after an
       update's swap those per-agent queries held the board's only thread for 9 s. A listing that could not be read, or
       another world's task, or a sandboxed board (whose listing shows only the tasks it made), asks by name as before. */
    if (worldId === undefined) {
      let l = null;
      try { l = require('./win32job').listForPresence(); } catch { l = null; }
      // Task Scheduler's names are case-blind (a /Query by name finds agent-ava as agent-Ava), so the listing is too.
      /* Review 1 (measured): only a YES is taken from the listing. A listing can come back ok and empty of tasks this
         account cannot see ("INFO: There are no scheduled tasks presently available at your access level"), where the
         query by name says access denied (unknown); a NO from it could let installJob start a second agent. So an agent
         the listing does not show is asked by name, as before: in a snapshot every agent has its task, so none is. */
      if (l && l.known) { const want = String(name).toLowerCase(); if ([...l.names].some((n) => String(n).toLowerCase() === want)) return 'yes'; }
    }
    let p;
    try { p = require('./win32job').presence(name, worldId); } catch { return 'unknown'; }
    if (!p.known) return 'unknown';
    return p.registered ? 'yes' : 'no';
  }
  if (plat === 'linux') {
    try {
      fs.statSync(require('./linuxjob').unitPath(name, worldId));
      return 'yes';
    } catch (e) {
      return (e && e.code === 'ENOENT') ? 'no' : 'unknown';
    }
  }
  refuseRealLaunchReadUnderTest(plistPath(name, worldId));
  try { fs.statSync(plistPath(name, worldId)); return 'yes'; } catch (e) {
    // Only ENOENT is evidence of absence; EACCES and a broken directory are not.
    return (e && e.code === 'ENOENT') ? 'no' : 'unknown';
  }
}

/** Does Kosmos already have a launch job for this name? */
function hasJob(name, platform) {
  return jobPresence(name, platform) === 'yes';
}
/**
 * #149/#150: "no launch file" as a PROVEN absence, never an unreadable one.
 * `!hasJob(name)` fails the wrong way for this question: a look that failed
 * would be swallowed into false, so the negation would stamp "made before
 * Kosmos recorded this", a provenance claim, on every agent the moment
 * LaunchAgents cannot be read. Only a proven absence counts; any other failure
 * answers "we could not check", which is false here.
 */
function jobMissing(name, platform) {
  return jobPresence(name, platform) === 'no';
}
/* #2245: the brief file an agent boots from depends on its RUNNER -- a codex
   (OpenAI) agent boots from AGENTS.md (engine/discover.js reads it as the codex
   analogue of CLAUDE.md), a claude agent from CLAUDE.md. This is the ONE mapping
   from runner to brief filename; instructions.fileFor and the birth write below
   both go through it, so the doctrine and the per-project block land in the file
   the agent actually reads. Before this, every brief write assumed CLAUDE.md, so
   a codex agent got neither the "where your files go" doctrine nor its project
   folder path -- kosmos#2245. Pure. */
function briefFilename(runner) {
  // #3391: Grok Build reads AGENTS.md as its native project-instructions file
  // (measured: grok's user-guide "Project Rules (AGENTS.md)"), the SAME file codex
  // boots from, so a grok agent shares the codex arm here.
  // #3568: Antigravity (agy) reads AGENTS.md too (its docs: project and global AGENTS.md or GEMINI.md).
  // #3939: Muse Code reads AGENTS.md too, in a trusted workspace at session start (the card's spike, step 6).
  if (runner === 'codex' || runner === 'grok' || runner === 'antigravity' || runner === 'muse') return 'AGENTS.md';
  // #3296: gemini-cli reads GEMINI.md as its context/brief file, the codex-AGENTS.md
  // / claude-CLAUDE.md analog. instructions.fileFor and the birth write both go
  // through this ONE mapping, so a gemini agent's brief lands in the file it boots
  // from.
  if (runner === 'gemini') return 'GEMINI.md';
  return 'CLAUDE.md';
}
/* The absolute brief path for an agent. `runner` is passed at birth (the plist
   is not written yet, so the runner is not readable back). Post-birth callers
   omit it and the RECORDED runner is read from the plist (readJob, never a live
   pane), defaulting to claude/CLAUDE.md when there is no job -- the pre-#2245
   behaviour for every claude agent, unchanged. */
/* #2250: the RECORDED runner for an agent, resolved the way the BOARD already
   resolves it -- the launch job first, the profile's `provider` as the fallback.
   `readJob` reads the runner from the plist but REFUSES a name outside NAME_RE,
   because its argument becomes a filesystem path through `plistPath` (a
   traversal surface), and it returns null. So a CONNECTED codex agent whose name
   passes `nameUsable`/`safeKey` but fails NAME_RE (uppercase, a dot, a space, a
   single char) had no readable runner, and its brief fell to CLAUDE.md -- the
   file it does NOT boot from (a codex agent boots from AGENTS.md). The profile
   is the same source `server.js` derives a card's runner from "whenever the pane
   is not the source": `discover.connect` writes `provider: 'openai'` for a codex
   agent, keyed by `safeKey`, so it is readable for a name `readJob` refuses.

   Read as the FALLBACK only: a live plist stays authoritative (readJob truthy
   wins), and `setProvider` writes the plist and the profile together, so they do
   not disagree for a NAME_RE-passing agent. This never touches `readJob`'s
   NAME_RE guard on `plistPath` -- the path check is unchanged. It never throws:
   `readProfile` already swallows a missing or unreadable profile (including
   `safeKey` throwing on an empty key) and returns `{}`, so `.provider` is
   undefined and the result defaults to claude, the historical fail-closed
   answer; the try/catch is a belt in case `readProfile` is ever changed to
   throw. */
/* #3296/#3391: the ONE provider -> runner map. createAgentInner, setProvider and
   recordedRunner each resolve a runner from a provider string, and a copy in each
   is exactly the two-copies-of-one-fact defect (Repo-Specific Convention #5): a
   fifth provider added here must reach the switch path and the recorded-runner
   fallback for free, rather than silently missing one. `anthropic` and any unknown
   or absent value both floor at claude, the historical default. Pure. */
function providerRunner(provider) {
  if (provider === 'openai') return 'codex';
  if (provider === 'google') return 'gemini';
  if (provider === 'xai') return 'grok';
  if (provider === 'antigravity') return 'antigravity'; // #3568
  if (provider === 'meta') return 'muse'; // #3939: Meta Muse, run one turn at a time by engine/musefront.js
  if (provider === 'alibaba') return 'codex'; // #5977: Qwen, codex pointed at its account's endpoint
  // #7206: a vendor whose endpoint speaks Claude Code's API (DeepSeek) runs on claude too (the floor below).
  return 'claude';
}
/* #3519: the INVERSE of providerRunner -- the ONE runner -> provider map. The
   adopt path (discover.connect) classifies a runner from the brief file on disk
   and then has to record the matching provider in the profile, which the board
   reads back to label the card (server.js derives a card's runner from
   `profile.provider` when the pane is not the source). Before this, connect wrote a
   single hand-rolled `runner === 'codex' ? 'openai'` ternary, so a gemini or grok
   adoption recorded NO provider and the board fell back to claude. This is the same
   two-copies-of-one-fact hazard providerRunner's header names (Convention #5): a
   fifth provider added to providerRunner must round-trip here for free. claude and
   any unknown/absent runner floor at anthropic, the mirror of providerRunner's
   claude floor. Pure. */
function runnerProvider(runner) {
  if (runner === 'codex') return 'openai';
  if (runner === 'gemini') return 'google';
  if (runner === 'grok') return 'xai';
  if (runner === 'antigravity') return 'antigravity'; // #3568
  if (runner === 'muse') return 'meta'; // #3939
  return 'anthropic';
}
/* #5977: the provider a launch job runs on. Qwen shares the codex runner with OpenAI, so the runner alone cannot
   say which: a codex job whose account home holds a Qwen endpoint is Qwen. Read from the job itself, so the
   switch's "already runs on" check and the job cannot disagree. Every other runner maps one-to-one. */
function jobProvider(job) {
  const runner = job && job.runner ? job.runner : 'claude';
  if (runner === 'codex' && job && job.configDir && require('./qwenaccounts').isQwenHome(job.configDir)) return 'alibaba';
  // #7206: a claude job whose account home is a vendor account runs on that vendor, read from the folder's name (the
  // one every vendor decision goes by), so a folder whose file went missing is still the vendor's and fails closed.
  if (runner === 'claude' && job && job.configDir) {
    const v = require('./anthropiccompat').vendorOfName(job.configDir);
    if (v) return v;
  }
  return runnerProvider(runner);
}
/* #5977 review 2: the provider of a NAMED agent, for a caller that holds its runner and its name but not its job
   (the failover, the project view, the org rollup). Only a codex agent needs its job read; any failure to read it
   keeps the runner's own provider, the answer every one of those callers gave before Qwen existed. */
/* Review 4: several readers ask this per codex agent on every board tick, and readJob parses the job file each time.
   An answer is kept for AGENT_PROVIDER_MS, and every job write here (rewriteAgentJob, installJob) drops that
   agent's entry, so a switch is seen at once and the cache only collapses the reads within one tick. */
const AGENT_PROVIDER_MS = 2000;
const agentProviderMemo = new Map();
function forgetAgentProvider(name) { if (name) { agentProviderMemo.delete(String(name)); agentProviderMemo.delete('claude\u0000' + String(name)); } }   // #7206: both runners' entries
/* Review 6: the provider a codex agent's JOB names ('alibaba' or 'openai'), or null when there is no job to read, so
   a caller with its own fallback (the profile) can tell "the job says OpenAI" from "there is no job". Same memo. */
function codexJobProvider(sessionName) {
  if (!sessionName) return null;
  const key = String(sessionName);
  const hit = agentProviderMemo.get(key);
  const now = Date.now();
  if (hit && now - hit.at >= 0 && now - hit.at < AGENT_PROVIDER_MS) return hit.provider;
  let job = null;
  try { job = readJob(sessionName); } catch { job = null; }
  const provider = job ? jobProvider({ ...job, runner: 'codex' }) : null;
  agentProviderMemo.set(key, { at: now, provider });
  return provider;
}
/* #7206: the provider a CLAUDE agent's job names (a vendor such as 'deepseek', or 'anthropic'), or null with no job.
   Same memo as codexJobProvider, kept under its own key so the two runners' answers cannot be confused. A job read
   costs about 0.023 ms (measured 10-26 on 3 real jobs), so reading one per claude agent per tick is cheap. */
function claudeJobProvider(sessionName) {
  if (!sessionName) return null;
  const key = 'claude\u0000' + String(sessionName);
  const hit = agentProviderMemo.get(key);
  const now = Date.now();
  if (hit && now - hit.at >= 0 && now - hit.at < AGENT_PROVIDER_MS) return hit.provider;
  let job = null;
  try { job = readJob(sessionName); } catch { job = null; }
  const provider = job ? jobProvider({ ...job, runner: 'claude' }) : null;
  agentProviderMemo.set(key, { at: now, provider });
  return provider;
}
function agentProvider(sessionName, runner) {
  const r = runner || 'claude';
  if (!sessionName) return runnerProvider(r);
  if (r === 'claude') return claudeJobProvider(sessionName) || runnerProvider(r);   // #7206
  if (r !== 'codex') return runnerProvider(r);
  return codexJobProvider(sessionName) || runnerProvider(r);
}
/* #3296/#3391: the ONE "is this a non-claude runner" predicate -- the recognized set
   {codex, gemini, grok, antigravity}. plistFor (which slots run only for a non-claude runner),
   installJob (which runners it will back-fill a job for) and worldstarts (which imported
   runners it passes through) each hand-enumerated this set; a copy in each drifts when a
   fifth runner lands (Repo Convention #5). Claude and any unknown value are false. Pure.
   (The separate runner->binary ladder -- codex/gemini/grok/claude -> which bin -- is NOT
   folded in here: it also lives in setProvider and createAgentInner, so collapsing it is a
   cross-cutting follow-up rather than this backfill card's scope.) */
function isNonClaudeRunner(runner) {
  return runner === 'codex' || runner === 'gemini' || runner === 'grok' || runner === 'antigravity' || runner === 'muse';
}
/* #3296/#3391: the ONE provider -> vendor label. The switch's "already runs on X"
   refusal and the /provider route's "X it is" sentence both name the vendor, and a
   copy in each drifts (Convention #5). `anthropic` is the one value the two callers
   spell differently -- the route wants the PRODUCT word ("Claude"), the already-runs
   refusal wants the COMPANY word ("Anthropic") -- so a caller that wants the product
   word special-cases anthropic itself; every other provider comes from here. Pure. */
function providerLabel(provider) {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'google') return 'Gemini';
  if (provider === 'xai') return 'Grok';
  // #3568: the name the person picked in the menu, not the program's; board labels that name the
  // program ("an Antigravity agent", "signs in to Antigravity") say Antigravity on purpose.
  if (provider === 'antigravity') return 'Gemini (Google subscription)';
  if (provider === 'meta') return 'Meta Muse'; // #3939
  if (provider === 'alibaba') return 'Qwen'; // #5977
  { const v = require('./anthropiccompat').vendorOf(provider); if (v) return v.name; }   // #7206
  return 'Anthropic';
}
/* #3568: the Antigravity runner (Google's agy): Gemini on a Google subscription. ON by default
   since Josh's ruling (2026-09-25 20:57, "We don't need googles permission");
   AGENT_WORKFORCE_ANTIGRAVITY=0 turns it off. Its launch was measured signed in (2026-09-25).
   Read at call time so a test can flip it. Checked by every route that sets one up: createAgentInner, setProvider, installJob
   (which backfill, repair, connect and an import's first start all reach) and connect's provider
   hint in engine/discover.js. Recognising a running agy pane does not depend on it. */
function antigravityEnabled() {
  // Off by 0, false or off (review round 7: an operator writing false meant off); anything else is on.
  return !/^(0|false|off|no)$/i.test(String(process.env.AGENT_WORKFORCE_ANTIGRAVITY || '').trim());
}
/* #3939 slice 3c-3a: Meta Muse agents. On a Mac (on by default since 2026-10-12) and, behind its own switch, on Windows
   (kosmos#5953 slice 5), only while Muse is on
   (engine/musestatus.enabled decides, the same switch the sign-in and the Settings row read). Switching an
   existing agent to Meta (setProvider) is not offered yet, so that route refuses 'meta' as it always has. */
function museEnabled(platform) {
  return require('./musestatus').enabled(platform || process.platform);
}
/* #3939: the refusal for anything that would give a Muse agent an account. Muse's sign-in is one
   per person on this Mac, made in Settings, AI Models; Kosmos keeps no per-agent Muse accounts. */
const REFUSE_MUSE_ACCOUNT = 'a Meta Muse agent uses the Muse sign-in on this computer, so it cannot be given an account here';
/* #3939: Muse picks its own model; Kosmos sends none, so it accepts none. */
const REFUSE_MUSE_MODEL = 'Meta Muse picks its own model, so one cannot be chosen here';
/* #3296/#3391: the ONE provider-named "unknown account" refusal, shared by the switch
   path and createAgentInner's per-provider create arms, so a new provider does not add
   yet another hand-written copy of the same sentence. (setGeminiAccount/setGrokAccount
   use the generic REFUSE_ACCOUNT instead -- a pre-existing choice in the setAccount
   route, left as-is rather than widened by this card.) Pure. */
function unknownAccountRefusal(providerName) {
  return `we do not know that ${providerName} account on this computer`;
}
function recordedRunner(name) {
  const fromJob = (readJob(name) || {}).runner;
  if (fromJob) return fromJob;
  let provider;
  try { provider = store.readProfile(name).provider; } catch { provider = null; }
  // The same provider->runner map createAgent uses, read as the fallback only (a
  // live plist stays authoritative via the readJob above).
  return providerRunner(provider);
}
function instructionFile(name, runner) {
  const r = runner || recordedRunner(name);
  return path.join(workerDir(name), briefFilename(r));
}
function logFile(name) { return path.join(workerDir(name), 'start.log'); }
/* 🔑 KEYED BY WORLD (#1704 / #2828). A launchd label is machine-wide, but an agent
   belongs to one Kosmos, so a named world's agent is `com.kosmos.agent.<name>+<world>`
   and the default world's is unchanged. The world is this process's own
   (launchidentity.currentWorldId: the board's booted world), so every caller that
   labels by agent name -- the plist, launchctl enable/print/bootout, and
   remove.js / delete-leftover.js through here -- reaches THIS world's service and can
   never reach another Kosmos's agent of the same name. An explicit world wins (a
   named remove acting on a specific world). */
/* The world-INDEPENDENT launchd namespace. serviceLabel builds on it, and the
   stray sweeps (createdroster / register) that ENUMERATE every Kosmos agent's
   plist match on it and then attribute each to a world. They
   cannot use serviceLabel('') for the prefix any more, because that is now
   scope-dependent (a named board's serviceLabel('') is `...agent.+<world>`, a live
   macOS throwaway board's `...agent.+launch-<hash>`, kosmos#8860). */
const SERVICE_LABEL_PREFIX = 'com.kosmos.agent.';
/* kosmos#8860: the key a launchd label is built from. A named world keeps its own id (#1704). The default world's
   board keeps the bare name ONLY when its job files go in the account's real ~/Library/LaunchAgents. A board
   writing them anywhere else (a throwaway board with its own AGENT_WORKFORCE_LAUNCH, HOME or AGENT_WORKFORCE_HOME)
   still registers in the account's one gui/<uid> domain, so with bare names its agents shared labels with the real
   board's: measured 11-21 on the 0.8.13 walk, com.kosmos.agent.obriens-helper beside the real agents'. Such a
   board's labels get `+launch-<hash of its job folder>`. The real folder comes from the account record
   (os.userInfo), not HOME, because a throwaway board sets HOME. Only the label moves: data roots and tmux sessions
   keep the world's rules, which is why this is not a derived KOSMOS_WORLD (a named world nests the store roots,
   worlds.applyWorldEnv). macOS only (Linux units and Windows tasks are keyed by the world), and only while run() is
   really live (server.js opens the gate on the real-start path, no test runner is installed, and dry-run is off):
   that is when a label can reach launchd at all. A folder already holding a bare-labelled job also keeps bare
   labels (folderHasBareJob). A test or dry run, whose temporary job folder stands in for the real board's, keeps
   the bare label the rest of the suite asserts. */
const LAUNCH_SCOPE_PREFIX = 'launch-';
function accountLaunchAgentsDir() {
  try { return path.join(os.userInfo().homedir, 'Library', 'LaunchAgents'); } catch { return null; }
}
/* A folder in its on-disk spelling (case, symlinks), so `/USERS/x` and a symlinked HOME compare equal to the account's
   folder on a case-insensitive volume. A folder not made yet is spelled from its nearest existing parent, so a
   throwaway board's label does not change when its job folder is first created. */
function canonicalDir(dir) {
  let head = path.resolve(dir);
  const tail = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(head), ...tail); } catch { /* not there yet: one level up */ }
    const up = path.dirname(head);
    if (up === head) return path.resolve(dir);
    tail.unshift(path.basename(head));
    head = up;
  }
}
/* Whether a job folder already holds a bare-labelled agent job (`com.kosmos.agent.<name>.plist`, no `+`). Such a folder
   belongs to a board that labels bare, so it keeps doing so: a real board whose HOME is not the account record's
   spelling, a throwaway board made before kosmos#8860, or jobs a tool seeded in another process. Read only when the
   other tests say "scope it". */
function folderHasBareJob(dir) {
  try {
    return fs.readdirSync(dir).some((f) => f.startsWith(SERVICE_LABEL_PREFIX) && f.endsWith('.plist')
      && !f.slice(SERVICE_LABEL_PREFIX.length).includes(launchidentity.WORLD_SEPARATOR));
  } catch { return false; }
}
/* Whether a job folder holds a job already carrying `scope` (`com.kosmos.agent.<name>+<scope>.plist`): this board's own
   scoped jobs, which a restarted board must go on reading whatever else has landed in the folder since. */
function folderHasScopedJob(dir, scope) {
  try {
    const tail = `${launchidentity.WORLD_SEPARATOR}${scope}.plist`;
    return fs.readdirSync(dir).some((f) => f.startsWith(SERVICE_LABEL_PREFIX) && f.endsWith(tail));
  } catch { return false; }
}
/* The decision, with every input passed in, so a test can drive each arm (an ordinary test process is not "really
   live": its live-execution gate is closed). `hasBareJob` is a function, read last. */
function launchScopeFor(o) {
  if (!launchidentity.isDefaultWorld(o.world)) return String(o.world);
  // macOS only: Linux units (linuxjob) and Windows tasks (win32job) are keyed by the world, and their readers here
  // (nameInThisWorld on a unit key) must keep comparing with that.
  if (o.platform !== 'darwin') return launchidentity.DEFAULT_WORLD_ID;
  // Not live: nothing this process does can reach launchd, so there is nothing to collide with.
  if (!o.live) return launchidentity.DEFAULT_WORLD_ID;
  // An account record that cannot be read keeps today's bare labels: renaming a real board's jobs would orphan them.
  if (!o.account) return launchidentity.DEFAULT_WORLD_ID;
  const here = canonicalDir(o.folder);
  if (here === canonicalDir(o.account)) return launchidentity.DEFAULT_WORLD_ID;
  const mine = LAUNCH_SCOPE_PREFIX + crypto.createHash('sha256').update(here).digest('hex').slice(0, 8);
  // This folder's own scoped jobs come first: a restarted throwaway board keeps reading its agents even if a bare job
  // (from a dry-run board, a tool, an older build) has landed beside them since.
  if (o.hasScopedJob && o.hasScopedJob(here, mine)) return mine;
  if (o.hasBareJob && o.hasBareJob(here)) return launchidentity.DEFAULT_WORLD_ID;
  return mine;
}
/* Declared here, above launchScope, which reads it; setProbePlatformForTests (further down) sets it. */
let probePlatformOverride = null;
let launchScopeOverride = null;
function setLaunchScopeForTests(scope) { launchScopeOverride = scope || null; }
/* Forces only the "live" input (true, false, or null for the real answer), so a test can drive launchScope's own
   wiring (its folder, the account's folder, the bare-job check) on the live path no test process can reach. */
let launchLiveOverride = null;
function setLaunchLiveForTests(on) {
  launchLiveOverride = on === null || on === undefined ? null : Boolean(on);
  launchScopeLatch.clear();
}
/* A live board's answer, kept per job folder for the life of the process: once a throwaway board has scoped (or
   kept bare labels), a job file that appears later (a bare one another process wrote) cannot flip it and strand the
   agents it already registered. Keyed on the folder as configured, so the lookup is a string compare. */
const launchScopeLatch = new Map();
function launchScope(worldId) {
  const world = worldId === undefined ? launchidentity.currentWorldId() : worldId;
  if (!launchidentity.isDefaultWorld(world)) return String(world);
  if (launchScopeOverride) return launchScopeOverride;
  const folder = agentsDir();
  const platform = probePlatform();
  /* Live means run() really calls launchctl: the gate is open (server.js, real start), no test runner stands in,
     and dry-run is off (run() returns before the gate under AGENT_WORKFORCE_DRY_RUN=1). remove.js builds its
     labels through serviceLabel too, so its own runner seam cannot give it a different label. */
  const live = launchLiveOverride !== null ? launchLiveOverride : (!runner && !DRY_RUN && liveExec.liveExecutionAllowed());
  if (!live || platform !== 'darwin') {
    return launchScopeFor({ world, platform, live, folder, account: null });
  }
  const latched = launchScopeLatch.get(folder);
  if (latched !== undefined) return latched;
  const decided = launchScopeFor({ world, platform, live, folder, account: accountLaunchAgentsDir(),
    hasScopedJob: folderHasScopedJob, hasBareJob: folderHasBareJob });
  launchScopeLatch.set(folder, decided);
  return decided;
}
function serviceLabel(name, worldId) {
  return `${SERVICE_LABEL_PREFIX}${launchidentity.launchKey(name, launchScope(worldId))}`;
}
function plistPath(name, worldId) { return path.join(agentsDir(), `${serviceLabel(name, worldId)}.plist`); }

/* #4279: the system temp roots a leftover test job's plist can sit in: /tmp and
   macOS's per-user /var/folders. Only their /private spellings are listed, because
   leftoverJob compares the plist's REALPATH, and on macOS /tmp and /var are symlinks
   into /private, so a real path never starts with the bare spelling. FIXED on
   purpose: os.tmpdir() and $TMPDIR are NOT trusted, because TMPDIR is often
   repointed (direnv, a sandbox, a shell profile) to a folder that persists. */
function tempRoots() {
  const roots = [];
  roots.push('/private/tmp');
  roots.push('/private/var/folders');
  return roots; // one literal per line: the #1732 inventory counts one match per row
}

/* #4279: whether a LOADED job for a name is a leftover we may boot out, from
   `launchctl print` output. Returns {path, why} or null. Only when launchd names
   the plist it loaded, that plist is not `ours`, and it is gone or in temp. */
/* #4279: whether p is the root or inside it, by whole segments: /tmpfoo is not under /tmp. */
function underRoot(p, root) { return p === root || p.startsWith(root + '/'); }

/* #4279: the plist a `launchctl print` names: its first-level `\tpath = ` line, checked
   against real output on macOS 26 (2026-09-27); nested lines carry two tabs. The ONE
   reader of that format, used by leftoverJob and by the refusal that names the file. */
function printedPath(printed) {
  const m = /^\tpath = (.+)$/m.exec(String(printed || ''));
  return m ? m[1].trim() : '';
}

/* One path through its real folder: a missing file cannot be realpath'd, but its folder can,
   so /private/var/... and /var/... name the same absent plist. */
function canonPath(p) {
  const r = path.resolve(p);
  try { return fs.realpathSync.native(r); } catch { /* absent: canonicalise the folder */ }
  try { return path.join(fs.realpathSync.native(path.dirname(r)), path.basename(r)); } catch { return r; }
}
/* Is `p` this agent's own plist, under any spelling of it? One helper for every own-path
   question (#4279 review 11), so the bootout guard and the refusal copy cannot disagree. */
function isOurs(p, ours) {
  if (!p || !path.isAbsolute(p)) return false;
  return path.resolve(p) === path.resolve(ours) || canonPath(p) === canonPath(ours);
}

function leftoverJob(printed, ours) {
  const loadedFrom = printedPath(printed);
  if (!loadedFrom) return null;
  if (!path.isAbsolute(loadedFrom)) return null;
  /* Both checks use the NORMALIZED path, never the raw string launchd reports: a
     `/tmp/../Users/...` spelling would otherwise pass the temp-root prefix test while
     naming a live plist elsewhere. A file that exists is also realpath'd, so a
     symlink in temp that points at a live plist outside it is judged by its target. */
  const resolved = path.resolve(loadedFrom);
  if (isOurs(resolved, ours)) return null;
  /* GONE means ENOENT, and only that: a permission error or a flaky mount also makes
     existsSync say false, and "could not check" is not "deleted". Anything else refuses. */
  try { fs.statSync(resolved); } catch (e) {
    if (e && e.code === 'ENOENT') return { path: loadedFrom, why: 'its startup file is gone' };
    return null;
  }
  let real = resolved;
  try { real = fs.realpathSync.native(resolved); } catch { return null; }
  if (isOurs(real, ours)) return null;
  if (tempRoots().some((root) => underRoot(real, root))) return { path: loadedFrom, why: 'its startup file is in a temporary folder' };
  return null;
}
/* {name, worldId} for one of our service labels, or null when it is not ours.
   The stray sweeps use it to keep only THIS board's world and to read the bare
   agent name from a label (#1704). */
function parseServiceLabel(label) {
  if (typeof label !== 'string' || !label.startsWith(SERVICE_LABEL_PREFIX)) return null;
  return launchidentity.parseKey(label.slice(SERVICE_LABEL_PREFIX.length));
}

/**
 * The model an agent's launchd job will start it on, read back out of the job
 * this module wrote.
 *
 * ⚠️ THIS EXISTS BECAUSE THE PRODUCT WAS THROWING THE ANSWER AWAY. The model a
 * person picks at create time is written into `ProgramArguments` by `plistFor`
 * and was then never read again: the screen asked a CLAUDE TRANSCRIPT instead,
 * and that file does not exist until the agent has completed a session. So a
 * freshly created agent reported "Unknown Model" on a fact that was on disk
 * the whole time.
 *
 * ⚠️ IT DOES NOT FIX THE MEMORY RING, and an earlier version of this comment
 * implied it did. The context limit is looked up BY model, so the two blanks
 * share a cause — but with no transcript there is no numerator either, so
 * `context.percent` stays null whatever the model is. This closes one blank.
 * The other needs a reading that does not exist yet.
 *
 * ⚠️ IT READS OUR OWN FILE AND LIVES BESIDE `plistFor` FOR THAT REASON. The
 * argument order is the supervisor's contract ($5 log, $6 model); a reader that
 * knew that order from anywhere else would be a second definition of this
 * format, free to drift from the writer the first time an argument is added.
 * This module's own header names that habit as the source of its worst defects.
 *
 * ⚠️ THIS IS NOT THE SAME FACT AS THE RUNNING MODEL and must not be shown as
 * one. It is what the job WILL start on; a transcript says what an agent
 * actually ran as, and the two can disagree (a job edited by hand, a session
 * started some other way). The caller decides the tense. Nothing here outranks
 * a live reading.
 *
 * Returns the raw `--model` argument, or null when there is no job, when the
 * job carries no model argument (every agent created before the picker
 * existed), or when the file cannot be read. ⚠️ Null means WE DO NOT KNOW. It
 * never means "the default".
 */
function plannedModelArg(name) {
  /* ⚠️ THE ONLY CALLER THAT RECEIVES AN UNVALIDATED NAME. Every other use of
     `plistPath` is downstream of `NAME_RE`; this one is handed `a.sessionName`
     straight out of `tmux list-panes`, so the name is whatever a person called
     their session. `path.join(agentsDir(), 'com.….' + name + '.plist')` with
     separators or `..` in it walks out of LaunchAgents and reads an arbitrary
     file. It is not reachable today only because tmux forbids `.` in session
     names — an invariant nothing in this repo states, tests, or controls, which
     is not a guarantee, it is a coincidence we would inherit. */
  if (!NAME_RE.test(String(name == null ? '' : name))) return null;
  let text;
  refuseRealLaunchReadUnderTest(plistPath(name));
  try {
    text = fs.readFileSync(plistPath(name), 'utf8');
  } catch {
    return null;
  }
  const block = text.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/);
  if (!block) return null;
  const args = [...block[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => unxml(m[1]));
  // 0 bash, 1 supervisor, 2 name, 3 worker dir, 4 claude, 5 tmux, 6 log, 7 model.
  // Anything shorter is the five-argument job an agent without a model choice
  // gets, which is a real and permanent state rather than a malformed file.
  return args.length > 7 && args[7] ? args[7] : null;
}

/* #4416: the job's raw model id on EITHER platform. plannedModelArg reads the plist only, so on Windows (a
   Scheduled Task, no plist) it is null for every agent; readJob reads both. Null means the job names none. */
function plannedModelId(name) {
  const p = plannedModelOf(name);
  return p && !p.isDefault ? p.id : null;
}

/* #4416: what a stopped or not-yet-running agent will start on, from ONE read of its job (a plist on a Mac, a
   Scheduled Task on Windows): { id, isDefault }. The job's own model when it records one; else, for Gemini and Grok,
   the model the launcher pins when none is given (win32keyed.DEFAULT_MODEL, held equal to bin/agent-supervisor.sh by
   engine/modelname-4416.test.js), marked isDefault; else null (Claude with no --model, Codex and Antigravity pick
   their own). Tested against real launch files in engine/modelname-4416.test.js. */
function plannedModelOf(name) {
  let job = null;
  try { job = readJob(name); } catch { job = null; }
  return plannedModelOfJob(job);
}

/* #5811: the pure half of plannedModelOf, for a caller that already holds the job (status.readGeminiSession reads it
   on every poll), so the planned model costs no second read. */
function plannedModelOfJob(job) {
  if (!job) return null;
  if (job.model) return { id: job.model, isDefault: false };
  const pinned = require('./win32keyed').DEFAULT_MODEL;   // required here: win32keyed requires this file lazily too
  return job.runner && Object.prototype.hasOwnProperty.call(pinned, job.runner) ? { id: pinned[job.runner], isDefault: true } : null;
}

/**
 * Everything a rewrite of an agent's launch file has to preserve.
 *
 * 🛑 THIS EXISTS BECAUSE `plistFor` REGENERATES THE WHOLE FILE. `setModel` read
 * the two binary paths out, passed them back in, and every other field came
 * from defaults -- which was correct while the model was the only settable
 * thing in it. The moment a SECOND settable field exists (the account), each
 * setter silently erases the other's, and the erasure is invisible: the file
 * still parses, the job still starts, and the agent quietly moves back to the
 * default account the next time somebody changes its model.
 *
 * 🔑 SO THE FIX IS ONE READER, NOT TWO CAREFUL CALLERS. A third settable field
 * added later joins this shape and both setters inherit it, rather than the
 * author of the third field having to find and patch two call sites. Tonight's
 * own lesson, twice over: a new sibling does not inherit the guard.
 */
/* `worldId` (#1704 PR4): read ANOTHER Kosmos's job, whose label carries that world's
   key. Absent means this process's own world, which is every caller before import.

   🛑 `platform` (win32-agent-job-read): ON WINDOWS THE JOB IS A SCHEDULED TASK, NOT A
   PLIST. This read was plist-only, so on win32 it answered null for EVERY agent, and
   every reader took that null as "Kosmos did not start it": setModel / setProvider
   refused with "was not started by Kosmos", setAccount with "could not read how it is
   started", and Trust & Restart skipped its trust write. Defaults to the real
   platform, injected so a Mac can drive the win32 arm (the jobPresence shape). */
function readJob(name, worldId, platform) {
  return readJobVerdict(name, worldId, platform).job;
}

/**
 * The job AND why there is none, so a caller that refuses can say which.
 *
 * `{ job }` when there is one; otherwise `job: null` with `win32` saying which
 * substrate was asked, `absent: true` for a proven absence (no task registered, or
 * a name Kosmos never builds a job from), or `because` for a look that failed.
 * readJob folds all of those into null, as it always has.
 *
 * 🔑 THE win32 ARM READS THROUGH `win32job.cachedTaskSpec`, never a schtasks call of
 * its own: the argv positions live once in `win32argv.specFromArgv`, and the cache is
 * the #2717 one, busted by `install`/`remove`. Several callers of readJob run on the
 * five-second poll (accountForAgent, status.readCodexSession), so an uncached arm
 * would spawn one schtasks per agent per poll. World-keyed: a named Kosmos's agent is
 * `Kosmos\agent-<name>+<world>` (win32job.taskName).
 *
 * The Windows job has no tmux; `claude` is the runner binary the task recorded
 * (argument six), null for a task registered before that argument existed, which
 * `win32launch.binFor` already treats as "resolve it again".
 */
function readJobVerdict(name, worldId, platform) {
  const plat = platform || process.platform;
  const win32 = plat === 'win32';
  const linux = plat === 'linux';
  if (!NAME_RE.test(String(name == null ? '' : name))) {
    const res = { job: null, win32, absent: true };
    if (linux) res.linux = true;
    return res;
  }
  if (linux) {
    const lj = require('./linuxjob');
    const uPath = lj.unitPath(name, worldId);
    // #5445: a masked unit is a link to /dev/null; read, it is empty, which said "its ExecStart line is incomplete".
    if (lj.masked(name, worldId)) return { job: null, win32: false, linux: true, masked: true, because: lj.maskedSentence(name, worldId) };
    let content;
    try { content = fs.readFileSync(uPath, 'utf8'); }
    catch (e) {
      return { job: null, win32: false, linux: true, absent: Boolean(e && e.code === 'ENOENT'), because: (e && e.message) || 'could not read unit file' };
    }
    const job = lj.readUnitJob(content);
    // #4918 review 9: a unit whose ExecStart is incomplete is said, never "(undefined)".
    return job ? { job, win32: false, linux: true } : { job: null, win32: false, linux: true, because: 'its ExecStart line is incomplete' };
  }
  if (!win32) return { job: readPlistJob(name, worldId), win32 };
  let read;
  try { read = require('./win32job').cachedTaskSpec(name, worldId); }
  catch (e) { read = { known: false, because: (e && e.message) || 'no detail' }; }
  if (!read || !read.known) return { job: null, win32, because: (read && read.because) || 'Task Scheduler did not answer' };
  if (!read.registered) return { job: null, win32, absent: true };
  const s = read.spec || {};
  return {
    job: {
      claude: s.claudeBin || null,
      tmux: null,
      model: s.model || null,
      configDir: s.configDir || null,
      runner: s.runner || 'claude',
    },
    win32,
  };
}

/* The setters' refusal when there is no job to change, in words that name the
   actual fault. The Mac sentence is the caller's own, unchanged. On Windows "not
   started by Kosmos" was the false claim this branch removes, so it says instead
   whether the task is missing or could not be read, and why. */
function noJobRefusal(clean, spoken, verdict, macSentence) {
  if (verdict && verdict.linux) {
    let task = clean;
    try { task = require('./linuxjob').unitName(clean); } catch { /* the bare name still identifies it */ }
    return {
      outcome: OUTCOME.REFUSED,
      because: verdict.absent
        ? `${spoken} has no startup unit in systemd (${task}), so there is nothing to change and we have not changed it.`
        : verdict.masked ? `${spoken} is not changed because ${require('./linuxjob').maskedFact()}. ${require('./linuxjob').maskedRemedy(clean)}`   // #5445: read and found masked, not unreadable
        : `we could not read ${spoken}'s startup unit in systemd (${verdict.because}), so we have not changed it.`,
    };
  }
  if (!verdict.win32) return { outcome: OUTCOME.REFUSED, because: macSentence };
  let task = clean;
  try { task = require('./win32job').taskName(clean); } catch { /* the bare name still identifies it */ }
  return {
    outcome: OUTCOME.REFUSED,
    because: verdict.absent
      ? `${spoken} has no startup task in Task Scheduler (${task}), so there is nothing to change and we have not changed it.`
      : `we could not read ${spoken}'s startup task in Task Scheduler (${verdict.because}), so we have not changed it.`,
  };
}

/**
 * Rewrite an agent's launch job with new facts: ONE writer for the four setters.
 *
 * darwin: the plist, through `plistFor`, with the same sentence each setter used to
 * carry its own copy of. win32: RE-REGISTER the Scheduled Task through
 * `win32RegisterJob` (win32AgentSpec, then win32job.install's `/Create /F`), the same
 * constructor creation uses. The caller's `removal.restart` (`/End` then `/Run`) is
 * what then starts the new definition, exactly as bootout+bootstrap does for a plist.
 *
 * 🛑 THE win32 ACT IS LIVE, SO IT IS GATED (#1598). A plist write is a file; `/Create
 * /F` is the side effect itself, and install also anchors the interpreter. It runs
 * only when win32job's runner seam is installed or live execution is armed, and
 * otherwise refuses (and, in a test process, throws via refuseOrWarn).
 *
 * Returns null on success, or a REFUSED outcome naming what went wrong.
 */
function rewriteAgentJob(clean, spoken, fields, platform) {
  forgetAgentProvider(clean);   // review 4: the job is about to change
  const f = fields || {};
  const plat = platform || process.platform;
  if (plat === 'linux') {
    const lj = require('./linuxjob');
    const runnerBin = f.runnerBin || f.claudeBin;
    const tmuxBin = f.tmux || f.tmuxBin;
    try {
      // #4918 review 2: unitFor refuses an unsafe value by throwing, so it sits inside the try with the write.
      const unit = lj.unitFor(clean, runnerBin, tmuxBin, f.model, f.configDir, f.runner);
      /* #4918 review 11: write the file only, as the Mac arm does (a plist takes effect at the next bootstrap). The
         restart that applies a change reloads systemd first (linuxjob.startOnly), so a reload here could only fail
         AFTER the new file was in place and report as refused a change that the next restart applies anyway. */
      lj.writeUnitFile(lj.unitPath(clean), unit);
    } catch (e) {
      return {
        outcome: OUTCOME.REFUSED,
        because: `could not rewrite systemd unit for ${spoken}: ${String((e && e.message) || e)}`,
      };
    }
    return null;
  }
  if (plat === 'win32') {
    const win32job = require('./win32job');
    if (!win32job.commandsAreReal()) {
      liveExec.refuseOrWarn('engine/create.js', 'schtasks.exe', ['/Create', '/F', '/TN', win32job.taskName(clean)]);
      return {
        outcome: OUTCOME.REFUSED,
        because: `this Kosmos is not allowed to change startup tasks, so ${spoken}'s startup task was not changed.`,
      };
    }
    /* 🛑 THE TASK KEEPS ITS SWITCH (round 1 SAFETY). `/Create /F` writes a whole new
       definition, and a definition says whether the task is enabled. Removing an
       agent or pausing its Kosmos (#1704) DISABLES its task, and these setters do
       not check either, so re-registering with the default would switch a removed
       agent's task back on and start it at the next logon. On the Mac a plist
       rewrite leaves `launchctl disable` in force, so the Mac has never had this.
       ⇒ The state is read first and written back through the one definition
       (taskXml), rather than re-disabling afterwards, which would leave a window.
       ⚠️ FAIL CLOSED: a state we could not read refuses the change. Guessing
       "enabled" is exactly the failure this prevents. */
    /* 🛑 READ FROM THE TASK'S OWN DEFINITION, NOT THE LIST TEXT (round 2). `presence`
       decides "disabled" by searching the whole localized `/FO LIST` output, which
       also prints the task's name and the machine's: an ENABLED `agent-disabled-bot`
       read as switched off, and on a non-English Windows a removed agent read as on.
       `taskEnabled` reads `<Settings><Enabled>` from `/Query /XML`, which is
       locale-independent and carries no names in that element. Uncached, because a
       switch flipped since the definition was remembered must be seen here. */
    const state = win32job.taskEnabled(clean);
    const gate = win32RewriteGate(spoken, state);
    if (gate) return gate;
    const registered = win32RegisterJob(clean, {
      runner: f.runner, runnerBin: f.runnerBin || undefined, model: f.model, configDir: f.configDir,
      enabled: state.enabled !== false,
    });
    // kosmos#8478: every setter rewrites through here, so an account move or a model change is recorded too.
    if (registered && registered.ok) recordWin32Task(clean, f);
    return win32InstalledOutcome(spoken, registered);
  }
  try {
    writePlistFile(plistPath(clean), plistFor(clean, f.runnerBin, f.tmux, f.model, f.configDir, f.runner));
  } catch {
    return { outcome: OUTCOME.REFUSED, because: `we could not write ${spoken}'s startup file, so nothing changed.` };
  }
  return null;
}

/* #6231 item 7: the win32 rewrite's two REFUSED gates, shared by the sync `rewriteAgentJob` win32 arm and the
   async `rewriteAgentJobWin32Steps`, so the fail-closed "keep its switch" SAFETY (a state we could not read, or
   a task no longer registered, refuses the change) reads identically in both and cannot drift. `state` is a
   `win32job.taskEnabled`/`taskEnabledSteps` result. Returns a REFUSED outcome or null (proceed to install). */
function win32RewriteGate(spoken, state) {
  if (!state.known) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not tell whether ${spoken}'s startup task is switched on or off (${state.because || 'Task Scheduler did not answer'}), so we have not changed it.`,
    };
  }
  if (!state.registered) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `${spoken}'s startup task is no longer in Task Scheduler, so there is nothing to change and we have not changed it.`,
    };
  }
  return null;
}

/* #6231 item 7: the win32 install outcome, shared by the sync and async rewrite forms. `registered` is a
   `win32job.install`/`installSteps` result. Returns a REFUSED outcome or null (success). */
function win32InstalledOutcome(spoken, registered) {
  if (!registered || !registered.ok) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not update ${spoken}'s startup task in Task Scheduler (${(registered && registered.because) || 'no detail'}), so nothing changed.`,
    };
  }
  return null;
}

/* #6231 item 7: `rewriteAgentJob`'s win32 arm as an async step generator, for the put-back run off the board's
   thread. Mirrors the sync arm command-for-command through the SAME shared helpers (win32RewriteGate,
   win32InstalledOutcome) and the SAME spec builder (win32AgentSpec), yielding the `taskEnabled` `/Query /XML`
   then the `install` `/Create /F` as steps. The known&registered gate runs BEFORE install, preserving the
   round-1/round-2 "keep its switch" SAFETY. win32-only by construction (its caller routes only win32 agents
   here); linux/mac put-backs write a local file and stay synchronous. Returns null on success, or a REFUSED
   outcome. */
function* rewriteAgentJobWin32Steps(clean, spoken, f) {
  forgetAgentProvider(clean);   // the job is about to change (mirrors rewriteAgentJob's top)
  const win32job = require('./win32job');
  if (!win32job.commandsAreReal()) {
    liveExec.refuseOrWarn('engine/create.js', 'schtasks.exe', ['/Create', '/F', '/TN', win32job.taskName(clean)]);
    return {
      outcome: OUTCOME.REFUSED,
      because: `this Kosmos is not allowed to change startup tasks, so ${spoken}'s startup task was not changed.`,
    };
  }
  const state = yield* win32job.taskEnabledSteps(clean);
  const gate = win32RewriteGate(spoken, state);
  if (gate) return gate;
  const registered = yield* win32job.installSteps(win32AgentSpec(clean, {
    runner: f.runner, runnerBin: f.runnerBin || undefined, model: f.model, configDir: f.configDir,
    enabled: state.enabled !== false,
  }));
  if (registered && registered.ok) recordWin32Task(clean, f);   // kosmos#8478: as the sync arm
  return win32InstalledOutcome(spoken, registered);
}

/**
 * The trust half of Trust & Restart (#2129): write the folder-trust entry for the
 * agent's OWN folder, in the account its OWN job names, per runner.
 *
 * Moved out of the route so the job read has a platform (win32-agent-job-read): the
 * route called a plist-only readJob, so on Windows it always skipped the trust write
 * and restarted anyway. BEST-EFFORT AND NON-GATING as before: the route restarts
 * whatever this answers. The trust writers are the create path's, unchanged.
 *
 * 🛑 #2808 class-1 (c): this now has a SECOND caller - the invisible auto-handle sweep
 * (class1autohandle.sweepOnce, server.js's class1Sweep timer). Unlike remove.restart,
 * which self-gates on liveExecutionAllowed() inside its own run(), this function does a
 * real config write with NO gate of its own. That is safe today because of BOTH callers'
 * contexts: the HTTP route is MEANT to be reached only on a running board (the route's own
 * tests that drive its handler directly protect the write with sandboxed config-dir env
 * vars, not a gate), and the sweep checks `liveExecution.liveExecutionAllowed()` before it
 * ever calls this - `false` under `node --test`, so the sweep path cannot write for real in
 * a test. If you add or move a caller, keep it behind that gate (or add one here) - an
 * ungated call would write real trust/config files under `node --test`, the
 * a-test-of-the-real-env hazard this file's create path guards against elsewhere.
 */
function trustAgentFolder(name, opts) {
  const clean = cleanName(name);
  let verdict;
  try { verdict = readJobVerdict(clean, undefined, opts && opts.platform); }
  catch (err) { verdict = { job: null, win32: false, because: String((err && err.message) || err) }; }
  const job = verdict.job;
  if (!job) {
    // #5445: a masked Linux unit is still the agent's job; it is masked, not missing (review 6).
    // The reason first: the masked sentence goes on to say how to undo it, which is not why the trust was skipped (review 7).
    if (verdict.masked) return { wrote: false, because: `we did not write the folder trust because ${require('./linuxjob').maskedFact('this agent\'s startup unit')}. ${require('./linuxjob').maskedRemedy(clean)}` };
    if (!verdict.win32) return { wrote: false, because: 'this agent has no Kosmos launch job, so there was no folder to trust' };
    return {
      wrote: false,
      because: verdict.absent
        ? 'this agent has no startup task in Task Scheduler, so there was no folder to trust'
        : `we could not read this agent's startup task in Task Scheduler (${verdict.because}), so we did not write the folder trust`,
    };
  }
  /* A truthy job means the name passed NAME_RE, so workerDir returns a real path
     under WORKERS and the trust writers always have a folder to key on. */
  const folder = workerDir(clean);
  if (job.runner === 'codex') {
    /* kosmos#9419: a default-account agent off Windows has nothing written here: its trust goes into its private home
       when the restart launches it (the supervisor), so the route says so rather than report a write that did not happen. */
    if (personCodexHomeSkipped(job.configDir, !job.configDir)) return { wrote: false, runner: 'codex', because: 'its folder trust is written into its own Codex home when it starts' };
    /* kosmos#10032 review 4: say when the entry was already there, as the claude arm below does, so a restart that
       changed nothing keeps its own "Nothing was changed." (trustCodexFolder answers false for an entry it found). */
    try { const added = trustCodexFolder(folder, job.configDir, !job.configDir); return { wrote: true, runner: 'codex', already: added === false }; }
    catch (err) { return { wrote: false, runner: 'codex', because: String((err && err.message) || err) }; }
  }
  /* #3296: a gemini agent clears its folder-trust gate with --skip-trust at launch
     (agent-supervisor.sh) and its birth writes go to its own gemini settings.json, so
     there is no CLAUDE trust to (re)write here. Falling through to the trustFolder
     below would write a claude trust entry for a gemini agent whose home is ~/.gemini
     -- the exact wrong-tool's-config class createAgentInner guards at birth
     (provider !== 'google'). This is the post-birth entry point (trust-and-restart /
     the class1-autohandle sweep) reaching the same code; guard it the same way. */
  if (job.runner === 'gemini') return { wrote: false, runner: 'gemini' };
  /* #3391: a grok agent clears its folder-trust gate with --trust at launch
     (agent-supervisor.sh) and its birth writes go to its own grok hooks file, so
     there is no CLAUDE trust to (re)write here -- the same reasoning and guard as the
     gemini arm directly above. Without this a grok agent whose home is ~/.grok would
     get a claude trust entry written into the wrong tool's config. */
  if (job.runner === 'grok') return { wrote: false, runner: 'grok' };
  /* #3568: an Antigravity agent is not a Claude Code agent either; never write it a claude trust entry. */
  if (job.runner === 'antigravity') return { wrote: false, runner: 'antigravity' };
  if (job.runner === 'muse') return { wrote: false, runner: 'muse' };   // #3939: nor a Muse one
  /* trustFolder soft-fails ({ok:false, because}) rather than throwing, so read ok.
     createIfAbsent matches the create path: on a fresh user the file may not exist. */
  let t = null;
  try { t = require('./trust').trustFolder(folder, { configDir: job.configDir, createIfAbsent: true, agentDefaultAccount: !job.configDir }); }
  catch (err) { t = { ok: false, because: String((err && err.message) || err) }; }
  return t && t.ok
    /* kosmos#10032 review 5: `already` only when NOTHING was written. trustFolder answers already:true when the main key
       was there even if it newly wrote the second spelling (`also`, kosmos#4260), the one the runner looks up. */
    ? { wrote: true, runner: 'claude', already: !!t.already && !t.also }
    : { wrote: false, runner: 'claude', because: (t && t.because) || 'the trust write did not complete' };
}

/* kosmos#8039: whether the board's "Continue without them" can answer for this agent's folder (trust.importsAnswerKey,
   read-only), so the page and the typed-line refusal offer the button only where a press would be taken (review 8). */
function importsBoardCanAnswer(name) {
  try { return require('./trust').importsAnswerKey(workerDir(cleanName(name))).ok === true; } catch { return false; }
}

/* kosmos#10240: whether the files this screen's imports question lists are the ones the home folder's own instructions
   import, for an agent on another Claude account (importsfrom.js has the rule). Read-only; the account folder is read
   from the agent's launch job, as declineAgentImports reads it. Anything that cannot be read is false, and the page
   then keeps its plain sentence. A job with no account folder is the default account and is always false, also in
   the one case where it is wrong: a tmux server that carries its own CLAUDE_CONFIG_DIR pins default agents to that
   folder (see the supervisor's note on it). That miss says less, never more (review round 1). The agent's own
   folder goes along: one kept outside the home folder never reads the home instructions as a parent's file, so
   the question there has another cause (review round 2). */
function importsFromHome(name, screenText) {
  try {
    const clean = cleanName(name);
    const job = readJobVerdict(clean).job;
    if (!job || (job.runner && job.runner !== 'claude') || !job.configDir) return false;
    return require('./importsfrom').fromHomeInstructions(screenText, { configDir: job.configDir, agentDir: workerDir(clean) }) === true;
  } catch { return false; }
}

/* kosmos#8039: the person chose to start this Claude agent without its outside imports. Written to the account the agent
   actually runs on, read from its job, as trustAgentFolder does. Claude only: only Claude Code asks this. */
function declineAgentImports(name, opts) {
  const clean = cleanName(name);
  let verdict;
  try { verdict = readJobVerdict(clean, undefined, opts && opts.platform); }
  catch (err) { verdict = { job: null, because: String((err && err.message) || err) }; }
  const job = verdict.job;
  if (!job) return { wrote: false, because: 'this agent has no Kosmos launch job, so there was no folder to answer for' };
  if (job.runner && job.runner !== 'claude') return { wrote: false, because: 'only Claude Code asks this question' };
  const folder = workerDir(clean);
  let d = null;
  try { d = require('./trust').declineExternalImports(folder, { configDir: job.configDir, agentDefaultAccount: !job.configDir }); }
  catch (err) { d = { ok: false, because: String((err && err.message) || err) }; }
  if (!(d && d.ok)) return { wrote: false, because: (d && d.because) || 'the write did not complete' };
  return { wrote: !!d.wrote, already: !d.wrote };
}

/* The decoded ProgramArguments of an agent's plist, or null (a bad name, no plist). #4353: the
   one reader of that list, shared by readPlistJob and agyrefresh's launch folder. The text is
   returned too, for readPlistJob's environment reads. */
function plistArgs(name, worldId) {
  if (!NAME_RE.test(String(name == null ? '' : name))) return null;
  let text;
  refuseRealLaunchReadUnderTest(plistPath(name, worldId));
  try { text = fs.readFileSync(plistPath(name, worldId), 'utf8'); } catch { return null; }
  const block = text.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/);
  const args = block ? [...block[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((x) => unxml(x[1])) : [];
  return { args, text };
}

/* The launchd arm of readJob. */
function readPlistJob(name, worldId) {
  const read = plistArgs(name, worldId);
  if (!read) return null;
  const { args, text } = read;
  // 0 bash, 1 supervisor, 2 name, 3 worker dir, 4 runner-bin, 5 tmux,
  // 6 log, 7 model, 8 runner (#245; absent means claude).
  if (args.length < 7 || !args[4] || !args[5]) return null;
  /* ⚠️ Matched inside EnvironmentVariables only in the sense that it is the one
     place this key is ever written; the value is read back verbatim, and an
     absent key is `null` rather than the default path, so "unset" and "set to
     the default" stay distinguishable in the one direction that matters. */
  const cfg = text.match(/<key>CLAUDE_CONFIG_DIR<\/key>\s*<string>([\s\S]*?)<\/string>/)
    // A codex agent's account rides CODEX_HOME instead (#540); one field,
    // because to everything above the launch it is "the account's directory".
    || text.match(/<key>CODEX_HOME<\/key>\s*<string>([\s\S]*?)<\/string>/)
    // #3296/#3391 accounts slice: a gemini/grok agent's account rides
    // GEMINI_CLI_HOME / GROK_HOME (accountenv.accountEnvVar), the same one field.
    // These MUST be read back, or a per-account gemini/grok plist round-trips to a
    // null configDir and rewriteAgentJob/readGeminiSession silently drop the account.
    // For gemini the value IS the account dir (== GEMINI_CLI_HOME); readGeminiSession
    // appends `.gemini` for the CLI storage via geminiStorageHome, so this stays the
    // account dir, symmetric with the other three.
    || text.match(/<key>GEMINI_CLI_HOME<\/key>\s*<string>([\s\S]*?)<\/string>/)
    || text.match(/<key>GROK_HOME<\/key>\s*<string>([\s\S]*?)<\/string>/);
  return {
    claude: args[4],
    tmux: args[5],
    model: args.length > 7 && args[7] ? args[7] : null,
    configDir: cfg ? unxml(cfg[1]) : null,
    // Absent means claude, the same way it does in the supervisor: every
    // plist written before runners existed carries no ninth argument.
    runner: args.length > 8 && args[8] ? args[8] : 'claude',
  };
}

/* kosmos#9916: the model a Claude agent whose job names none last ran, as a full id the catalogue offers, or null
   (the job is then left as it was). Asked for by the agent's launch key (status.js kosmos#8605; with no registry entry
   for it, status.js finds the transcript by worker folder), and a reading borrowed from an earlier session is not
   used (status.js splitModelReading, called here, keeps those out of anything that acts). Once written, a carried model
   is the job's model like one a person chose: later moves keep it and an account default no longer applies. Guarded by
   the #9916 tests in create.test.js. */
function defaultRunningModelReader(name) {
  const r = status.readModel(name, launchidentity.launchKey(name, launchidentity.currentWorldId()));
  return status.splitModelReading(r).model;
}
let runningModelReader = defaultRunningModelReader;
function carriedModel(name) {
  let raw = null;
  try { raw = runningModelReader(name); } catch { raw = null; }
  if (typeof raw !== 'string' || !raw) return null;
  const m = modelFor('anthropic', raw);
  if (!m) return null;
  // A model the company policy in force refuses is not written: the job keeps naming none, as before.
  return policyAllows('anthropic', m.arg).ok === false ? null : m.arg;
}
function setRunningModelReaderForTests(fn) {
  runningModelReader = typeof fn === 'function' ? fn : defaultRunningModelReader;
}

/**
 * Point an existing agent at a different Claude account.
 *
 * 🛑 IT REFUSES WHEN THE ACCOUNT'S HISTORY IS NOT THE SHARED ONE, and that
 * refusal is the feature rather than a safety rail around it. Transcripts live
 * under the config directory, so an agent moved to an account with its own tree
 * comes up with no memory and NOTHING ON SCREEN SAYS SO: it looks like a working
 * agent and behaves like a blank one. Josh's rule is the opposite of that --
 * *"her memory should follow her everywhere she goes"* -- so an account that
 * cannot keep the promise is not an account we will move anybody to.
 *
 * `accounts.share()` is the fix a caller offers instead of the move.
 *
 * opts.carryModel === false (kosmos#9916): leave a job that names no model naming none, rather than writing in the
 * model the agent last ran. setProvider passes it; create.switch-claude-5091.test.js goes red without it.
 */
function setAccount(name, dir, opts) {
  const platform = opts && opts.platform;
  const clean = cleanName(name);
  const spoken = spokenName(clean);
  if (!NAME_RE.test(String(clean == null ? '' : clean))) {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_NAME };
  }
  /* Read how the agent is started BEFORE resolving an account, so the account
     is looked up in the runner's OWN world. #2826: a CODEX agent's accounts
     live in `openaiaccounts` (each is a `~/.codex*` home with its own
     auth.json), not `accounts.js`, which only ever scans `~/.claude*`.
     Resolving against `accounts.list()` first refused a real codex account at
     REFUSE_ACCOUNT before the runner branch below was ever reached -- Dave's
     actual blocker, measured by April with a discriminating control. */
  const verdict = readJobVerdict(clean, undefined, platform);
  const job = verdict.job;
  if (!job) {
    return noJobRefusal(clean, spoken, verdict, `we could not read how ${spoken} is started, so we have not changed it.`);
  }
  /* #5977: a Qwen agent (codex on a Qwen account) moves between Qwen accounts only; an OpenAI agent never lands on a
     Qwen folder here. Changing which provider it runs on is a provider switch (setProvider), which checks policy and
     records the provider; letting the account route do it would leave the job and the profile disagreeing. */
  if (job.runner === 'codex' && jobProvider(job) === 'alibaba') {
    if ((platform || process.platform) === 'win32') return { outcome: OUTCOME.REFUSED, because: REFUSE_QWEN_WIN32 };   // #5977 review 3
    return setQwenAccount(clean, spoken, dir, job, platform);
  }
  if (job.runner === 'codex' && dir && require('./qwenaccounts').isQwenHome(dir)) {
    return { outcome: OUTCOME.REFUSED, because: `${spoken} runs on OpenAI; to move it to Qwen, switch its provider to Qwen` };
  }
  if (job.runner === 'codex') return setCodexAccount(clean, spoken, dir, job, platform);
  /* #7206 (1b review 1): a vendor agent (claude on a DeepSeek account) moves between that vendor's accounts only, and a
     Claude agent never lands on a vendor folder here: either would leave the job and the profile (provider,
     vendorAccount) disagreeing. Changing the provider is a provider switch (setProvider), which checks the switch,
     policy and records the provider. */
  if (job.runner === 'claude') {
    const compat = require('./anthropiccompat');
    const v = compat.vendorOf(jobProvider(job));
    if (v) return setVendorAccount(clean, spoken, dir, job, platform, v);
    if (dir && compat.vendorOfName(path.resolve(String(dir)))) {
      return { outcome: OUTCOME.REFUSED, because: `${spoken} runs on Claude; to move it to ${compat.vendorOf(compat.vendorOfName(path.resolve(String(dir)))).name}, switch its provider` };
    }
  }
  /* #3296 accounts slice: gemini accounts now exist (engine/geminiaccounts.js), so a
     gemini agent's account swap is resolved in ITS OWN world (~/.gemini* dirs), not
     the CLAUDE accounts path below (which scans ~/.claude* and would misconfigure a
     gemini agent). Split out exactly as setCodexAccount is, for the same reason. */
  if (job.runner === 'gemini') return setGeminiAccount(clean, spoken, dir, job, platform);
  /* #3391 accounts slice: grok accounts now exist (engine/grokaccounts.js); a grok
     agent's swap resolves in ~/.grok* dirs. Same split as gemini/codex above. */
  if (job.runner === 'grok') return setGrokAccount(clean, spoken, dir, job, platform);
  /* #3568: an Antigravity agent signs in with its own Google account inside its pane; Kosmos keeps
     no Antigravity accounts yet, so it has none to switch to. Refused rather than falling into the
     Claude accounts path below, which would write a CLAUDE_CONFIG_DIR into an agy job. */
  if (job.runner === 'antigravity') {
    return { outcome: OUTCOME.REFUSED, because: `${spoken} signs in to Antigravity in its own window, so there is no other account to move it to yet` };
  }
  if (job.runner === 'muse') return { outcome: OUTCOME.REFUSED, because: REFUSE_MUSE_ACCOUNT };   // #3939

  const accounts = require('./accounts');
  const all = accounts.list();
  /* The empty string means "back to the default account", which is a real
     choice and not a missing value. */
  const wanted = dir === '' || dir == null ? null : String(dir);
  const acct = wanted === null ? all.find((a) => a.isDefault) : all.find((a) => a.dir === wanted);
  if (!acct) {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT };
  }
  if (!acct.memoryShared) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `${acct.email || 'that account'} keeps its own separate history, so `
        + `${spoken} would arrive there with nothing it has ever done. Point that `
        + 'account at your agents\' history first.',
    };
  }

  /* kosmos#9916: a job that names no model runs on its account's default, so a move can change the model. Here the
     move writes the model the agent last ran into the job instead. Not on a provider switch (`carryModel: false` from
     setProvider): there "no model" is the person's choice, written a moment earlier. */
  const model = job.model || (opts && opts.carryModel === false ? null : carriedModel(clean));
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model, configDir: acct.isDefault ? null : acct.dir, runner: job.runner, accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) return unwritten;

  /**
   * 🛑 #1629: TRUST THE WORKER FOLDER IN THE ACCOUNT WE ARE MOVING THEM TO. This
   * is the moment the new config dir becomes real, and it was the moment we did
   * nothing.
   *
   * Claude Code records trust PER CONFIG DIR. #164/#165 pre-record it at CREATE
   * time, into the config THIS process reads - so a flip pointed the agent at a
   * config where the flag had never been written, and it came up frozen on
   * "Is this a project you created or one you trust?" with **`No, exit`
   * preselected**. From outside that is indistinguishable from an agent ignoring
   * you: the session is alive and the process is running. Measured on this
   * machine: one folder, `~/.claude.json` TRUE, two account configs FALSE.
   *
   * ⚠️ BEST-EFFORT AND NON-GATING, deliberately, and the direction is chosen:
   * the plist is already written, so the flip HAS happened. Refusing here would
   * report failure for a change that took effect. The cost of the write failing
   * is the prompt the person would have met anyway; the cost of gating on it is
   * a half-applied flip that says it did not happen.
   *
   * 📌 IT IS REPORTED RATHER THAN SWALLOWED. `trustFolder` names its reason for
   * every refusal, and #164's own comment records that throwing that away is why
   * "nothing on the machine says which guard fired" when an agent still stops.
   * The field below is that sentence, carried out for a caller that wants it.
   * ⚠️ It does NOT reach a screen yet: surfacing a blocked agent is this card's
   * point 3 and its own piece of work.
   */
  let trust = null;
  let bypass = null;
  let onboarding = null;
  let imports = null;
  if (!DRY_RUN) {
    const configDir = acct.isDefault ? null : acct.dir;
    try {
      /* #2129: createIfAbsent, same as the create path. Moving an agent to a
         freshly-added Claude account whose .claude.json was never written hits the
         identical wedge: trustFolder would refuse, and the agent parks on Claude
         Code's trust prompt in a TUI nobody can answer. The paired preacceptBypass
         below already creates settings.json on a fresh account, so without this the
         two calls are asymmetric exactly as they were on the create path. Claude-only
         already (a codex agent branched off to setCodexAccount above), so no provider guard is needed. */
      trust = require('./trust').trustFolder(workerDir(clean), { configDir, createIfAbsent: true, agentDefaultAccount: !configDir });
    } catch { trust = { ok: false, because: 'we could not read that account\'s config file' }; }
    /* #1919: the account we are MOVING the agent to needs the Bypass-Permissions pre-accept
       in ITS settings.json too, for the same reason the trust write does -- the agent will
       start under this configDir and meet the one-time consent if the key was never written
       there. setAccount is already Claude-only (a codex agent branched off to setCodexAccount above), so no provider
       guard. Best-effort / non-gating, as trustFolder is here: a failed write is a prompt the
       board now renders as needs_you (#1933), not a failed account flip. */
    try {
      bypass = require('./trust').preacceptBypass(configDir, !configDir);
    } catch { bypass = { ok: false, because: 'we could not read that account\'s settings file' }; }
    /* #3383: the same account also needs Claude Code's first-run onboarding pre-accepted in
       ITS .claude.json, or a fresh Anthropic agent moved onto it parks on the v2.1.278 theme
       picker -- the third first-run gate, one past the trust prompt trustFolder just cleared.
       Best-effort / non-gating, exactly as trust and bypass are here. */
    try {
      onboarding = require('./trust').preacceptOnboarding(configDir, !configDir);
    } catch { onboarding = { ok: false, because: 'we could not read that account\'s config file' }; }
    /* #6063: the fourth first-run question, and the one Kosmos must not answer itself. Claude Code asks "allow
       external imports?" per folder per account, so a moved agent whose CLAUDE.md imports files outside its folder
       came up waiting on it. The person already answered it on the account the agent is leaving (`job.configDir`,
       read before the rewrite above); that answer is carried over as it was, and no answer carries nothing.
       After trustFolder, which makes the destination file. Best-effort / non-gating, as the three above.
       ⚠️ NOT on a provider switch (`carryImports: false` from setProvider): there the job was rewritten onto the
       main Claude account a moment earlier, so the job read here says "main account", where the agent never ran,
       and that account's answer for this folder is not this agent's to carry. */
    if (!(opts && opts.carryImports === false)) {
      try {
        imports = require('./trust').carryExternalImports(workerDir(clean), { fromConfigDir: job.configDir || null, configDir });
      } catch { imports = { ok: false, because: 'we could not carry the external imports answer across' }; }
    }
  }

  /* #6231 item 8: report the configDir this write committed (as the job will read it back,
     `job.configDir || null`) so the account-move START path can cache the per-agent `to` read
     instead of forcing an uncached /Query. The Claude default writes null; a named account its dir. */
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir: acct.isDefault ? null : acct.dir, trust, bypass, onboarding, imports };
}

/**
 * #6214: put an agent back on the account it ran on before a bulk move that was stopped before its turn.
 *
 * Not setAccount, which checks an account as a DESTINATION (listed, sharing this computer's history) and prepares it
 * for a first start (trust, bypass, onboarding, imports). The agent is still running on this account, so it needs
 * none of that, and a refusal there (an account that keeps its own history, or one no longer listed) would leave the
 * agent saved on the move's account, to move at its next restart: the thing the put-back exists to prevent.
 * So this rewrites the launch job only, every other field as it is now, the account folder as it was (`dir` is the
 * folder the job carried before the move, null for none), for any runner the move covers.
 */
/* #6231 item 7: the sync pre-work of restoreAccount -- validate the name, read how the agent is started now
   (the staleness read; SYNC, and warm from the board poll's cache), and for a Qwen agent write the account into
   its profile BEFORE the job (restored on failure). Shared by the sync `restoreAccount` and the async
   `restoreAccountSteps` so the two cannot drift on what the put-back reads or on the Qwen ordering. Returns
   `{ refusal }` to stop, or `{ ok:true, clean, spoken, job, configDir, qwenJob, qwenBefore, fields }`. */
function restoreAccountPrep(name, dir, platform) {
  const clean = cleanName(name);
  const spoken = spokenName(clean);
  if (!NAME_RE.test(String(clean == null ? '' : clean))) return { refusal: { outcome: OUTCOME.REFUSED, because: REFUSE_NAME } };
  const verdict = readJobVerdict(clean, undefined, platform);
  const job = verdict.job;
  if (!job) return { refusal: noJobRefusal(clean, spoken, verdict, `we could not read how ${spoken} is started, so we have not changed it.`) };
  const configDir = dir == null || dir === '' ? null : String(dir);
  /* A Qwen agent's account is also recorded in its profile, which Repair rebuilds from (setQwenAccount, review 6):
     put that back too, before the job, and restore the record if the job cannot be rewritten. */
  const qwenJob = job.runner === 'codex' && jobProvider(job) === 'alibaba';
  let qwenBefore = null;
  if (qwenJob) {
    try { qwenBefore = store.readProfile(clean).qwenAccount || null; } catch { qwenBefore = null; }
    try { store.writeProfile(clean, { qwenAccount: configDir }); }
    catch { return { refusal: { outcome: OUTCOME.REFUSED, because: `we could not record which Qwen account ${spoken} is on, so nothing was changed` } }; }
  }
  return {
    ok: true, clean, spoken, job, configDir, qwenJob, qwenBefore,
    fields: { runnerBin: job.claude, tmux: job.tmux, model: job.model, configDir, runner: job.runner, accountChosen: true },   // kosmos#8478 round 6: the put-back chooses it
  };
}

/* #6231 item 7: restoreAccount's sync post-work, shared by both forms. On a failed rewrite, roll the Qwen
   profile back (the job did not move); on success, resolve the account's name for the sentence where a cheap
   read has it (Claude's list). `prep` is restoreAccountPrep's ok result; `unwritten` is the rewrite's return
   (a REFUSED outcome, or null/undefined on success). */
function restoreAccountFinish(prep, unwritten) {
  if (unwritten) {
    /* #6231 item 13: two failures in a row (the job, then undoing the record) leave the record on the old account and
       the job on the move's. Said in the answer, not only here: a Repair rebuilds from the record. */
    if (prep.qwenJob) {
      try { store.writeProfile(prep.clean, { qwenAccount: prep.qwenBefore }); }
      /* Its own sentence: the job's refusal says "nothing changed", which is no longer true (review 1). The job is on the
         move's account and the record on the old one, so say what each way of starting it would do. */
      catch { return { ...unwritten, because: `we could not rewrite how ${prep.spoken} is started, and Kosmos's note of its Qwen account now names its old account, so a restart moves it to the new account but a Repair would put it back on the old one` }; }
    }
    return unwritten;
  }
  let account = null;
  if (!prep.job.runner || prep.job.runner === 'claude') {
    try {
      const all = require('./accounts').list();
      account = (prep.configDir === null ? all.find((a) => a.isDefault) : all.find((a) => a.dir === prep.configDir)) || null;
    } catch { account = null; }
  }
  return { outcome: OUTCOME.CREATED, because: null, account };
}

/**
 * #6214: put an agent back on the account it ran on before a bulk move that was stopped before its turn.
 * (See restoreAccountPrep for the full why; this is the sync form that writes the launch job inline.)
 */
function restoreAccount(name, dir, platform) {
  const prep = restoreAccountPrep(name, dir, platform);
  if (prep.refusal) return prep.refusal;
  const unwritten = rewriteAgentJob(prep.clean, prep.spoken, prep.fields, platform);
  return restoreAccountFinish(prep, unwritten);
}

/* #6231 item 7: the win32 put-back as an async step generator -- the same prep and finish as the sync
   `restoreAccount`, with ONLY the job rewrite yielded off the board's thread (via rewriteAgentJobWin32Steps).
   The staleness read (in prep) stays SYNC and completes before the first yield, so no yield sits between the
   re-read and the write-issue (contract 3); keeping the agent held until this generator settles is the caller's
   job (contract 3b). win32-only: linux/mac put-backs write a local file and do not freeze the board, so they
   stay on the sync `restoreAccount`. */
function* restoreAccountSteps(name, dir) {
  const prep = restoreAccountPrep(name, dir, 'win32');
  if (prep.refusal) return prep.refusal;
  let finished = false;
  try {
    const unwritten = yield* rewriteAgentJobWin32Steps(prep.clean, prep.spoken, prep.fields);
    finished = true;   // the write settled; restoreAccountFinish now owns the Qwen record (it rolls back on a failed
                       // write). If finish itself threw the rollback is skipped, which is right: the job DID move.
    return restoreAccountFinish(prep, unwritten);
  } finally {
    /* #6231 item 7: prep writes the Qwen account to the OLD dir BEFORE the job, and restoreAccountFinish is what
       rolls it back on a failed write. But the async driver ABANDONS this generator at its cap (or on a throw) by
       calling .return(), so restoreAccountFinish never runs -- which would leave the record naming the old account
       while the job stayed on the new one (the move's). This finally runs on .return() too, so roll the record
       back to what prep read. For a clean abandon (the job write never landed) this matches restoreAccountFinish's
       failed-write rollback. In the narrow abandon-AFTER-success window (the cap fires after the /Create landed but
       before finish ran) it rolls back though the job did move, so the record names the new account while the job
       is on the old one -- the same record/job disagreement item 13 handles, reconciled by a Repair; the
       alternative, trusting a write the driver has already abandoned, is the worse of the two. The sync
       `restoreAccount` never abandons, so `finished` is always true there and this is a no-op for it. */
    if (!finished && prep.qwenJob) {
      try { store.writeProfile(prep.clean, { qwenAccount: prep.qwenBefore }); } catch { /* best effort; the job did not move */ }
    }
  }
}

/**
 * Point a CODEX agent at a different OpenAI (codex) account -- the #2826 half of
 * what `setAccount` does for Claude, split out because the two resolve accounts
 * in different worlds.
 *
 * 🔑 AN ACCOUNT SWAP, NOT A RUNNER SWITCH. `setProvider` owns claude<->codex;
 * this only changes WHICH codex home a codex agent boots (its `CODEX_HOME`). A
 * codex account is a `~/.codex*` directory with its own `auth.json`, listed by
 * `openaiaccounts`, NOT by `accounts.js` (which scans `~/.claude*` only). That
 * mismatch is exactly why the old `setAccount` refused Dave's account at
 * REFUSE_ACCOUNT: it resolved every account against the Claude list, so a codex
 * home was an unknown account before the runner was ever consulted. April
 * measured this with a discriminating control (#2826).
 *
 * The mechanism mirrors `setProvider`'s codex path: resolve the wanted home in
 * `openaiaccounts.list()`, rewrite the plist through `plistFor` (which writes
 * the home as `CODEX_HOME` for a codex runner), and trust the worker folder in
 * the NEW home's `config.toml` -- without it codex boots into the blocking trust
 * dialog nobody can answer (#245). No `trustFolder`/`preacceptBypass`: those are
 * Claude `.claude.json` concepts and mean nothing to codex.
 */
function setCodexAccount(clean, spoken, dir, job, platform) {
  const openai = require('./openaiaccounts');
  const accounts = openai.list();
  /* The empty string means "back to the default codex home", a real choice --
     the same convention the Claude path uses. Resolved like `setProvider`'s
     `wantDir`, because `list()` stores `path.resolve(dir)`; without it an
     equivalent-but-unnormalised path is refused as a ghost account. */
  const wanted = dir === '' || dir == null ? null : path.resolve(String(dir));
  const acct = wanted === null ? accounts.find((a) => a.isDefault) : accounts.find((a) => a.dir === wanted);
  if (!acct) {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT };
  }
  /* 🔑 THE DEFAULT ROW WRITES NO CODEX_HOME (#1600), unless an override home is
     in force. Absent means "follow the machine's default", and stamping the
     resolved default would pin the agent to it and stop it following a later
     `CODEX_HOME` change -- the exact divergence #1600 aligned across creation
     and the provider switch. This is the same expression `setProvider` writes,
     so the two account-writing paths onto a codex agent agree by construction. */
  const homeArg = acct.isDefault && !codexHomeOverridden() ? null : acct.dir;
  /* `job.claude` is the recorded runner binary (arg[4] of a plist, argument six of
     a task) and `job.model` is kept: an account swap is not a runner or model
     change. Runner stays codex. */
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model: job.model, configDir: homeArg, runner: 'codex', accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) return unwritten;
  /* 🛑 TRUST THE FOLDER IN THE HOME THE AGENT WILL ACTUALLY BOOT, tied to
     `homeArg` so the plist and the trust write cannot look in different homes:
     when `homeArg` is null the agent reads `defaultAgentCodexHome()` (`~/.codex`),
     which is exactly what `trustCodexFolder` resolves for a default account.
     ⚠️ BEST-EFFORT AND NON-GATING, matching the Claude sibling's #1629 reasoning:
     the plist is already written, so the swap HAS happened. Refusing here would
     report failure for a change that took effect; a failed trust is the prompt
     the person would have met anyway, surfaced (`trust` field) rather than
     reported as a failed swap. `trust` is null on success, an object on failure. */
  let trust = null;
  if (!DRY_RUN) {
    try { trustCodexFolder(workerDir(clean), homeArg, homeArg === null); }
    catch { trust = { ok: false, because: 'we could not let it work in its own folder' }; }
  }
  /* #6231 item 8: report the configDir written (homeArg) so account-move can cache the `to` read.
     This is the override-aware value: a default Codex account with CODEX_HOME in force writes a
     concrete dir, not null, so the cache must use exactly what was written, not `isDefault ? null`. */
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir: homeArg, trust };
}

/**
 * Point a GEMINI agent at a different Gemini account -- the #3296 accounts-slice
 * analog of setCodexAccount, split out for the same reason: a gemini agent's
 * accounts live in `geminiaccounts` (~/.gemini* dirs), NOT `accounts.js` (~/.claude*).
 *
 * 🔑 AN ACCOUNT SWAP, NOT A RUNNER SWITCH. `setProvider` owns claude<->google; this
 * only changes WHICH Gemini home a gemini agent boots (its GEMINI_CLI_HOME). configDir
 * is the account dir VERBATIM (the plist writes it as GEMINI_CLI_HOME via
 * accountEnvVar); the CLI's own `.gemini` storage append is create.js's
 * geminiStorageHome concern, not this one.
 *
 * NO trustFolder / preacceptBypass: those are Claude `.claude.json` concepts. gemini
 * clears its OWN folder-trust at launch (`--skip-trust`, agent-supervisor.sh) on every
 * (re)launch, and the per-account KEY is injected by the supervisor from the account
 * dir's key file -- neither belongs here.
 */
function setGeminiAccount(clean, spoken, dir, job, platform) {
  const gemini = require('./geminiaccounts');
  /* Empty string / null = move back to the DEFAULT account (the machine-global
     GEMINI_API_KEY door), a real choice -- the same convention the claude/codex
     paths use. The default is not credentialed through this subsystem, so it is not
     in list(); represent it directly (configDir null) rather than searching a row. */
  const wanted = dir === '' || dir == null ? null : path.resolve(String(dir));
  let configDir; let acct;
  if (wanted === null) {
    configDir = null;
    acct = { provider: 'google', providerName: 'Gemini', dir: gemini.defaultDir(), isDefault: true };
  } else {
    acct = gemini.list().find((a) => a.dir === wanted);
    if (!acct) return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT };
    /* isDefault -> null, the SAME transform createAgentInner's google arm and setCodexAccount
       apply: a default-account agent carries NO configDir (absent means the default). Without
       this, an explicit credentialed-default dir arg would write GEMINI_CLI_HOME=~/.gemini and
       geminiStorageHome would then nest storage at ~/.gemini/.gemini. The empty-string "back to
       default" path above already yields null; this makes the explicit-dir path agree. */
    configDir = acct.isDefault ? null : acct.dir;
  }
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model: job.model, configDir, runner: 'gemini', accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) return unwritten;
  // #6231 item 8: report the configDir written so account-move can cache the `to` read.
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir };
}

/**
 * Point a GROK agent at a different Grok account -- the #3391 accounts-slice analog
 * of setGeminiAccount / setCodexAccount. grok's home (GROK_HOME) is read verbatim as
 * the storage root, so configDir is the account dir with no transform anywhere. NO
 * trust writes (grok clears its own with `--trust` at launch); the per-account KEY is
 * injected by the supervisor from the account dir's key file.
 */
/* #5977: move a Qwen agent to another Qwen account. A named, usable Qwen account only: there is no default, and an
   OpenAI folder here is refused (that is a provider switch, see setAccount). */
function setQwenAccount(clean, spoken, dir, job, platform) {
  const qwen = require('./qwenaccounts');
  if (dir === '' || dir == null) return { outcome: OUTCOME.REFUSED, because: 'pick which Qwen account it should run on, so nothing was changed' };
  const wanted = path.resolve(String(dir));
  if (!qwen.isQwenHome(wanted)) {
    return { outcome: OUTCOME.REFUSED, because: `${spoken} runs on Qwen; to move it to another provider, switch its provider` };
  }
  const acct = qwen.list().find((a) => a.dir === wanted);
  if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('Qwen') };
  if (acct.endpointProblem) return { outcome: OUTCOME.REFUSED, because: `that Qwen account cannot be used: ${acct.endpointProblem}` };
  /* Review 3: the account names the model, so a move is a model change and the company policy holds here too. */
  const allowed = policyAllows('alibaba', '', acct.dir);
  if (!allowed.ok) return { outcome: OUTCOME.REFUSED, because: allowed.because };
  // Review 7: belt-and-braces only (the supervisor trusts the folder in the private runtime home codex reads, #4592).
  try { trustCodexFolder(workerDir(clean), acct.dir, false); } catch { /* the launch writes the one codex reads */ }
  /* Review 6: the account Repair would rebuild on is recorded BEFORE the job moves, and must land: a job on B with a
     profile still naming A would later be rebuilt on A, another endpoint and model, with nothing said. If the record
     cannot be written nothing moves; if the job cannot be rewritten the old record is put back. */
  let before = null;
  try { before = store.readProfile(clean).qwenAccount || null; } catch { before = null; }
  try { store.writeProfile(clean, { qwenAccount: acct.dir }); }
  catch { return { outcome: OUTCOME.REFUSED, because: `we could not record which Qwen account ${spoken} is on, so nothing was changed` }; }
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model: null, configDir: acct.dir, runner: 'codex', accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) {
    try { store.writeProfile(clean, { qwenAccount: before }); } catch { /* the job did not move, so Repair finds it */ }
    return unwritten;
  }
  // #6231 item 8: report the configDir written (acct.dir; Qwen has no default) so account-move can cache the `to` read.
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir: acct.dir };
}

/* #7206 (1b review 1): move a vendor agent between that vendor's accounts, the way setQwenAccount moves a Qwen agent:
   behind the switch, a named usable account of the SAME vendor, policy checked, the account Repair rebuilds on recorded
   before the job moves (and put back if the job cannot be rewritten). */
function setVendorAccount(clean, spoken, dir, job, platform, v) {
  const compat = require('./anthropiccompat');
  if (!compat.enabled(platform, v.id)) return { outcome: OUTCOME.REFUSED, because: compat.notYet(v.id) };
  if (dir === '' || dir == null) return { outcome: OUTCOME.REFUSED, because: `pick which ${v.name} account it should run on, so nothing was changed` };
  const wanted = path.resolve(String(dir));
  if (compat.vendorOfName(wanted) !== v.id) {
    return { outcome: OUTCOME.REFUSED, because: `${spoken} runs on ${v.name}; to move it to another provider, switch its provider` };
  }
  const acct = compat.list(v.id).find((a) => a.dir === wanted);
  if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal(v.name) };
  if (acct.accountProblem) return { outcome: OUTCOME.REFUSED, because: `that ${v.name} account cannot be used: ${acct.accountProblem}` };
  const allowed = policyAllows(v.id, '', acct.dir);
  if (!allowed.ok) return { outcome: OUTCOME.REFUSED, because: allowed.because };
  let before = null;
  try { before = store.readProfile(clean).vendorAccount || null; } catch { before = null; }
  try { store.writeProfile(clean, { vendorAccount: acct.dir }); }
  catch { return { outcome: OUTCOME.REFUSED, because: `we could not record which ${v.name} account ${spoken} is on, so nothing was changed` }; }
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model: null, configDir: acct.dir, runner: 'claude', accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) {
    try { store.writeProfile(clean, { vendorAccount: before }); } catch { /* the job did not move, so Repair finds it */ }
    return unwritten;
  }
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir: acct.dir };
}

function setGrokAccount(clean, spoken, dir, job, platform) {
  const grok = require('./grokaccounts');
  const wanted = dir === '' || dir == null ? null : path.resolve(String(dir));
  let configDir; let acct;
  if (wanted === null) {
    configDir = null;
    acct = { provider: 'xai', providerName: 'Grok', dir: grok.defaultDir(), isDefault: true };
  } else {
    acct = grok.list().find((a) => a.dir === wanted);
    if (!acct) return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT };
    // isDefault -> null, the same transform the sibling paths apply (see setGeminiAccount).
    configDir = acct.isDefault ? null : acct.dir;
  }
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: job.claude, tmux: job.tmux, model: job.model, configDir, runner: 'grok', accountChosen: true,   // kosmos#8478 round 6: a newly chosen account
  }, platform);
  if (unwritten) return unwritten;
  // #6231 item 8: report the configDir written so account-move can cache the `to` read.
  return { outcome: OUTCOME.CREATED, because: null, account: acct, configDir };
}

/**
 * Point an existing agent at a different model.
 *
 * 🔑 NOT A NEW SUBSYSTEM, which is why it is twenty lines. The model is already
 * written into `ProgramArguments` by `plistFor`, and `plannedModelArg` already
 * parses it back out — a reader kept deliberately beside its writer. What was
 * missing was the ability to make a change take effect, and that is restart.
 *
 * 🛑 THE PLIST IS REWRITTEN AND THE JOB IS RE-BOOTSTRAPPED, not kickstarted.
 * launchd reads a job's ProgramArguments when the job is BOOTSTRAPPED; asking a
 * loaded job to run again re-runs it with the arguments launchd already holds.
 * So a rewrite plus a kickstart would edit a file and change nothing about what
 * actually starts — the same shape as a restart that lets the supervisor adopt
 * the old window. Reasoned from launchd's documented model rather than measured
 * here; the tests pin the CALLS, so if that reasoning is wrong the fix is a
 * different pair of commands and not a different design.
 *
 * ⚠️ AND THE WINDOW IS CLOSED FIRST, for the reason `remove.restart` exists to
 * state: `agent-supervisor.sh` adopts a session it finds rather than replacing
 * it. Leave the window up and the new job adopts an agent still running the old
 * model.
 *
 * 📌 REFUSES RATHER THAN GUESSING when the existing job cannot be read. Its
 * `claude` and `tmux` paths live in that file and are what the rewrite has to
 * preserve; inventing them would repoint an agent at binaries nobody chose.
 */
/**
 * Switch an agent between providers, with its memory (#246).
 *
 * 🔑 WHAT "WITH ITS MEMORY" MEANS, per the outline and Josh's rulings: the
 * agent keeps everything Kosmos owns -- its name, id (#170), face, role,
 * instructions, worker folder, commitments, projects -- and its past stays
 * READABLE, shared not copied, with no provenance recorded (Josh,
 * 2026-08-24: history is shared, "I don't care about identifying which
 * account a conversation came from"). What does NOT cross is the context
 * window, which does not survive a same-provider restart either, and the
 * provider-shaped choices: a Claude model pick and a Claude account mean
 * nothing to codex, so the switch DROPS them rather than smuggling them,
 * and says so in its result so the route can say so in words.
 *
 * 🛑 DO NOT COUNT THE WRITES IN THIS HEADER, AND DO NOT DESCRIBE THE OTHER
 * CALLERS. Six consecutive review rounds found defects in this paragraph and none
 * in the test beside it, so the enumeration lives where it is MEASURED:
 * `engine/create.setprovider-writes-2811.test.js` snapshots every path under a
 * sandbox, runs this function, and asserts the EXACT SET that changed. A write
 * added later reds it, naming the path. Read that test, not this paragraph.
 *
 * Orientation only, all four asserted by their own arm in that test (the gates by
 * a real EACCES, the swallows by the same, asserting the switch COMPLETES around
 * the failure):
 *   1. `trustCodexFolder` appends to `<codexHome>/config.toml`   GATE (REFUSED)
 *   2. the job rewrite through `rewriteAgentJob` (the plist via `plistFor` on a
 *      Mac, the Scheduled Task re-register on Windows)            GATE (REFUSED)
 *   3. the brief RENAME, CLAUDE.md <-> AGENTS.md                 best-effort
 *   4. `store.writeProfile(clean, { provider })`                 best-effort
 * ⚠️ Gating is a property of the CALL SITE, not of `trustCodexFolder`. This is
 * `setProvider`'s answer; the OTHER callers differ, and are not described or
 * counted here because every version of that description has been wrong -- most
 * recently the count itself, which said "three" when `trustCodexFolder` is
 * EXPORTED and `server.js`'s trust route is a fifth live caller. A number is an
 * enumeration in miniature, so there is no number.
 *
 * 🛑 TWO FUNCTIONS, ONE WORD APART, AND IT IS WORTH KNOWING BEFORE YOU READ ANY
 * "the trust write" COMMENT IN THIS FILE: `trustFolder` (the CLAUDE one, in
 * `engine/trust.js`) and `trustCodexFolder` (this one) are DIFFERENT FUNCTIONS,
 * with different gating at the same call site. The "NON-GATING, AND NOT A STEP"
 * comment further down is about `trustFolder`.
 *
 * 🛑 AND DO NOT SAY "NOTHING MOVES OUTSIDE `workerDir(clean)`": the trust file,
 * the plist and the profile are all outside it. What IS true, and is the property
 * callers need, is that `workerDir(clean)` is not itself moved and the agent's
 * NAME does not change, so every lookup keyed on either resolves the same
 * directory afterwards. That is why #2811's stale-Claude-transcript guard is
 * necessary rather than moot.
 *
 * 📌 The round-by-round history of what this header got wrong (four counts, a
 * four-site enumeration, a ranking, a mis-scoped topic sentence) is recorded in
 * `.claude/plans/whoami-codex-2811-plan.md`, which is a dated record. It was here,
 * and being here it read as current fact and kept generating new errors.
 */
function setProvider(name, provider, opts) {
  const clean = cleanName(name);
  const spoken = spokenName(clean);
  if (!NAME_RE.test(String(clean == null ? '' : clean))) {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_NAME };
  }
  /* #3296/#3391: the four-way guard createAgentInner already uses. google launches
     the gemini runner, xai the grok runner; the switch path was the last post-birth
     setter still refusing both (setAccount/setModel already handle them). */
  /* #7206 slice 1b: a vendor (DeepSeek, GLM) is a provider only while its own switch is on (anthropiccompat.enabled, off by
     default and never on Windows); while off it is refused here exactly as an unknown provider is, with its own words. */
  const compatVendor = require('./anthropiccompat').vendorOf(provider);
  if (compatVendor && !require('./anthropiccompat').enabled(opts && opts.platform, compatVendor.id)) {
    return { outcome: OUTCOME.REFUSED, because: require('./anthropiccompat').notYet(provider) };
  }
  if (provider !== 'anthropic' && provider !== 'openai' && provider !== 'google' && provider !== 'xai' && provider !== 'alibaba'
    && !compatVendor
    && !(provider === 'antigravity' && antigravityEnabled())) { // #3568: behind its flag
    return { outcome: OUTCOME.REFUSED, because: REFUSE_PROVIDER };
  }
  /* #5977: Qwen runs on the account a person set up (an endpoint), so a switch onto it names one; there is no
     default Qwen account to fall back to. #7206: a vendor the same (its key lives in the account). */
  if ((provider === 'alibaba' || compatVendor) && !(opts && typeof opts.accountDir === 'string' && opts.accountDir !== '')) {
    return { outcome: OUTCOME.REFUSED, because: `pick which ${providerLabel(provider)} account it should run on, so nothing was changed` };
  }
  /* #5534: switching an agent onto a provider the company policy does not allow is refused like creating one there. */
  {
    // The model the person picked with the switch (set right after it, #5429); none picked is what the runner picks.
    const picked = opts && typeof opts.model === 'string' ? opts.model.trim() : '';
    const allowed = policyAllows(provider, picked, opts && opts.accountDir);
    if (!allowed.ok) {
      // Gemini and Grok take no model with a switch (they start on their pinned default), so say that is what was asked.
      const pinnedNote = !picked && (provider === 'google' || provider === 'xai')
        ? `. A switch starts it on its default model; to use another, create a new agent on an allowed model` : '';
      return { outcome: OUTCOME.REFUSED, because: allowed.because + pinnedNote };
    }
  }
  /* #3564: a swarm's meter and stop keys are Claude Code's, so it stays on Claude, as at birth. */
  if (provider !== 'anthropic') {
    let profile = null;
    try { profile = store.readProfile(clean); } catch { profile = null; }
    if (require('./swarm').settingsOf(profile)) {
      return { outcome: OUTCOME.REFUSED, because: `${spoken} is a swarm, and swarms run on Claude for now, so nothing was changed` };
    }
  }
  const platform = opts && opts.platform;
  // #3568: Windows has no Antigravity launch path, the same refusal create and installJob take.
  if (provider === 'antigravity' && (platform || process.platform) === 'win32' && !win32AgyOn()) {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_ANTIGRAVITY_WIN32 };
  }
  if (provider === 'alibaba' && (platform || process.platform) === 'win32') return { outcome: OUTCOME.REFUSED, because: REFUSE_QWEN_WIN32 };   // #5977 review 3
  const verdict = readJobVerdict(clean, undefined, platform);
  const job = verdict.job;
  if (!job) {
    return noJobRefusal(clean, spoken, verdict, `${spoken} was not started by Kosmos, so we cannot change what it runs on.`);
  }
  /* The ONE provider -> runner map (providerRunner), shared with createAgentInner
     and recordedRunner, so the routes to a runner cannot disagree. */
  const runner = providerRunner(provider);
  /* #5977: compared by PROVIDER, read from the job (jobProvider), not by runner: OpenAI and Qwen share codex, so a
     runner comparison would refuse every switch between them. For every other provider the two are the same test. */
  /* #7445 round 4: the provider it is leaving, read ONCE, here, before anything is written, and held. Every later
     question in this switch (the vendor and Qwen record below, the notes carry, its fallback) uses this one value: a
     second read after the switch is recorded could disagree, or throw, and the result would then say everything stays.
     `job` is non-null here (the no-job refusal is above). jobProvider can throw (it reads the account folder:
     qwenaccounts.isQwenHome, anthropiccompat.vendorOfName); a throw HERE refuses the switch before anything is
     written, so there is never a switch whose provider it left is unknown. */
  const leaving = jobProvider(job);
  if (leaving === provider) {
    /* The vendor word a person reads, from the shared providerLabel map. */
    const already = providerLabel(provider);
    return {
      outcome: OUTCOME.REFUSED,
      because: `${spoken} already runs on ${already}`,
    };
  }
  /* #5091 (Josh, 10-02 22:10): a switch TO Claude can name WHICH Claude account, like a switch to OpenAI, Gemini or
     Grok. It was "claude carries no account": every switch landed on the main account, and a person with four Claude
     accounts had no list to pick from. Checked BEFORE anything is written, with setAccount's own two rules (the account
     exists here; it shares the agents' history), so a bad pick refuses and changes nothing. Applied after the switch,
     through setAccount itself (the launch job and #1629's per-account trust), so Move and this cannot disagree. */
  let claudePick = null;
  if (provider === 'anthropic' && opts && typeof opts.accountDir === 'string' && opts.accountDir !== '') {
    const all = require('./accounts').list();
    const want = path.resolve(opts.accountDir);
    const found = all.find((a) => a.dir === want);
    if (!found) return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT };
    if (!found.memoryShared) {
      return {
        outcome: OUTCOME.REFUSED,
        because: `${found.email || 'that account'} keeps its own separate history, so ${spoken} would arrive there with `
          + 'nothing it has ever done, and nothing was changed. Pick another Claude account, or point that one at your agents\' history first',
      };
    }
    claudePick = found;   // the main account too, so a person who picked it hears so (setAccount only for another)
  }
  const { claudeBin, codexBin, geminiBin, grokBin, antigravityBin } = binPaths(opts);
  const runnerBin = runner === 'codex' ? codexBin : runner === 'gemini' ? geminiBin : runner === 'grok' ? grokBin : runner === 'antigravity' ? antigravityBin : claudeBin;
  if (!DRY_RUN && runner === 'antigravity' && !agyNameOk(runnerBin, platform)) {
    return { outcome: OUTCOME.REFUSED, because: AGY_NAME_REFUSAL };
  }
  if (!DRY_RUN && !runnerRunnable(runnerBin)) {
    /* The existing OpenAI/Claude wording is kept verbatim (create.runner-dir-1616
       asserts `/could not find the OpenAI runner/`); gemini/grok get the same shape. */
    const missing = provider === 'alibaba' ? 'Codex, the runner Qwen agents use'
      : require('./anthropiccompat').vendorOf(provider) ? `Claude Code, the runner ${providerLabel(provider)} agents use`   // #7206
      : runner === 'codex' ? 'the OpenAI runner'
      : runner === 'gemini' ? 'the Gemini runner'
        : runner === 'grok' ? 'the Grok runner'
          : runner === 'antigravity' ? 'Antigravity'
            : 'Claude';
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not find ${missing} on this computer, so nothing was changed`,
    };
  }
  /**
   * 🛑 THE SWITCH NEVER LOOKED WHETHER ANYBODY IS SIGNED IN, AND CREATION
   * ALWAYS DID (#1211). Two paths reach the same state, one checked and one
   * did not, so the unchecked one could report "OpenAI it is. Everything it
   * knows and everything it has done stays." and then restart the agent onto a
   * runner that cannot authenticate. Josh, 2026-08-27 20:47: *"my impression
   * is that switching them does not actually work and the agent does not
   * respond"*, and he had reported the same thing on 08-25.
   *
   * 🔑 THE FAILURE IS MACHINE-DEPENDENT, WHICH IS WHY IT READS AS FLAKY. On a
   * computer whose default codex home is signed in, the switch works and
   * always did. On one where it is not, the switch succeeds, says so, and
   * leaves a dead agent. Nothing on screen distinguishes the two.
   *
   * 🛑 THIS PARAGRAPH SAID "THE SWITCH CARRIES NO ACCOUNT" AND #1373 MADE THAT
   * FALSE, about a hundred lines below in this same function. It is the block a
   * reader hits first, and its siblings in server.js and the page were corrected
   * while this one was missed.
   * ⇒ WHAT #1211 ESTABLISHED AND STILL HOLDS: the home is checked before an agent
   * is handed to it, and named in the answer, so a person knows which sign-in
   * their agent landed on.
   * ⇒ WHAT #1373 CHANGED: the caller can now name the account (`opts.accountDir`),
   * and can separately say whether a PERSON chose it (`opts.pickedByPerson`).
   * With neither, the behaviour is exactly what this paragraph originally
   * described.
   *
   * 📌 The check is `identityOf`, the same read `list()` and the create path's
   * account lookup already use, rather than a second opinion about what
   * "signed in" means. `engine/create.test.js`'s own guard against three
   * copies of one validation exists for exactly this class and did not catch
   * it, because it compares the NAME check across the three setters and this
   * is the ACCOUNT check.
   */
  let openaiAccount = null;
  if (runner === 'codex' && provider === 'openai' && !DRY_RUN) { // #5977: not Qwen, which shares codex
    const openai = require('./openaiaccounts');
    /* 🛑 `list()`, NOT `defaultDir()` (#1313). I wrote the default-home version
       in #1211 and it refused Josh's switch on a freshly wiped Mac while his
       sign-in had just said it succeeded. Both sentences were honest and they
       were about DIFFERENT DIRECTORIES:
         adding an account writes  ~/.codex-<label>  (openaiaccounts addWithKey
                                   spawns codex login with CODEX_HOME=spot.dir)
         this check used to read   ~/.codex          (the default home)
       ⇒ NOTHING IN THE ADD PATH CAN EVER POPULATE THE DEFAULT homeDir(), so on any
       machine where Kosmos performed the sign-in the switch could not succeed.
       My own machine passed the old check only because its ~/.codex was made by
       a manual `codex login`, which is the one directory the product never
       writes. "Works on my machine" was true and exactly backwards.
       📌 The accounts are a LIST and always have been; creation already picks
       one from it. This makes the switch agree with creation. */
    /* 🔑 THE OVERRIDE STAYS AUTHORITATIVE, AS ITS OWN CASE. When
       AGENT_WORKFORCE_CODEX_HOME names a home, that IS the home: it is an
       explicit instruction, and quietly using a labelled account from somewhere
       else would be the disjoint-homes bug again pointing the other way.
       #1211's test pins exactly this and nobody decided to change it, so it
       keeps its assertion rather than being widened to accommodate the fix.
       ⇒ The list is consulted only when no home has been named, which is every
       ordinary machine including the one Josh reported from. */
    /* 🛑 CALLED, NOT RESTATED (#1488). This was written inline here and the page had
       no way to ask the same question, so the picker offered rows this branch could
       only refuse. The predicate now lives once, beside `defaultHome()` in
       codexupdate.js, and the accounts route asks the SAME function - which is the
       whole point: a second copy is what #1488 IS. */
    const named = codexupdate.homeIsNamed();
    const accounts = named
      /* ⚠️ RESOLVED, LIKE `wantDir` BELOW, OR THE TWO BRANCHES COMPARE DIFFERENT NORMAL
         FORMS. The full reasoning is on `wantDir`; what is specific HERE is that this
         branch does not go through `list()` at all, so nothing else would normalise it,
         and a person picking THE VERY ACCOUNT THE OVERRIDE NAMES would be told it cannot
         be chosen. */
      ? [path.resolve(openai.defaultDir())]
        .map((dir) => {
          const who = openai.identityOf(dir);
          return who ? { dir, email: who.email, keyTail: who.keyTail, authMode: who.authMode, isDefault: true } : null;
        })
        .filter(Boolean)
      : openai.list();
    if (!accounts.length) {
      return {
        outcome: OUTCOME.REFUSED,
        because: 'nobody is signed in to OpenAI on this computer, so '
          + `${spoken} would start on it and be unable to do anything. `
          + 'Add an OpenAI account first, then switch it.',
      };
    }
    /* 📌 THIS COMMENT DESCRIBED A STATED DEFAULT AND #1373 REPLACED IT WITH A
       CHOICE. Kept in corrected form rather than deleted, because the reasoning
       under it is still load-bearing and someone will ask why the shape is what
       it is.
       ⇒ WHAT IS STILL TRUE: with nothing named, this takes the first account and
       the route NAMES it, so a person always sees which one they got. That path
       is unchanged and is what a caller passing no account still gets.
       ⇒ WHAT CHANGED: a caller can now name one, so the switch offers the choice
       creation always did. That asymmetry was the card.
       ⭐ AND THE OLD REASONING RESOLVED ITSELF. The alternative in #1373 was to
       REFUSE a multi-account switch, and that sentence could not be written
       honestly while there was no way to remove an OpenAI account: its only
       remedy would have been a Terminal command. #1372 shipped removal, so the
       dead end is gone either way, and the picker is the better half of the two
       because removing an account to influence a picker is a workaround, not a
       choice. */
    /* Resolved before comparing, because `list()` stores `path.resolve(dir)`.
       Without it an equivalent-but-unnormalised path (a trailing slash, a `..`
       segment) is refused as a ghost account, which is a confusing refusal
       rather than a wrong one. Fail-closed is unaffected: this normalises the
       value, it does not widen what counts as a match.
       📌 THE CREATION PATH ONCE HAD THE SAME DEFECT AND NO LONGER DOES (#1486,
       landed on main while this branch was in review). It was recorded here rather
       than fixed here, because creation is not this card's subject and widening a
       switch card into the create path is how a reviewed diff stops being
       reviewable. Carding it is what got it fixed by somebody whose lane it was.
       ⚠️ Its fix guards BOTH create sites, and it needs to: guarding only one leaves the
       suite GREEN when the other is reverted. Hence an arm per site, both asserting an
       unknown account is still REFUSED:
       resolving must normalise the value, never widen what counts as a match. */
    const wantDir = opts && typeof opts.accountDir === 'string' && opts.accountDir !== ''
      ? path.resolve(opts.accountDir)
      : null;
    let acct = accounts[0];
    if (wantDir) {
      const found = accounts.find((a) => a.dir === wantDir);
      /* 🛑 ONLY A PICKED-AND-MISSING ACCOUNT REFUSES. FAILING CLOSED IS SCOPED TO A
         REAL PICK, and the two halves are not symmetrical.
         PICKED: #1372 made this reachable -- an OpenAI account can now be REMOVED, so
         a page that has not repainted can hand us a directory that is gone. Falling
         back there would start the agent on an account the person did not choose and
         say nothing, which is the silent-wrong-account failure this card exists to end.
         UNPICKED: nobody chose, so there is nothing to refuse. Since the page began
         sending the visible row on EVERY switch, refusing here would break a person who
         touched nothing: on an override machine `list()` is collapsed to that one home,
         while the page builds its menu from the unfiltered rows, so the preselect can be
         a row this list does not contain. Such a row falls through untouched, keeping
         the `accounts[0]` its initialiser already holds -- the pre-branch behaviour.
         📌 ACCEPTED GAP, NOT AN OVERSIGHT: the dialog has already promised the shown row,
         so an unpicked fallback can land on a DIFFERENT row than the sentence confirmed.
         It is NOT silent -- the route names where it actually landed -- and the only
         alternative is refusing, which is the regression this exists to undo.
         🛑 SO DO NOT "FIX" THIS BY RESTORING THE REFUSAL.
         (One condition rather than a fallback branch plus a refusal branch: the previous
         shape stopped readers working out whether an assignment that changed nothing was
         doing something.) */
      if (!found && (opts && opts.pickedByPerson === true)) {
        /* 🛑 TWO REASONS A NAMED ACCOUNT IS NOT IN THIS LIST, AND ONE SENTENCE
           CANNOT HONESTLY COVER BOTH. When AGENT_WORKFORCE_CODEX_HOME is set the
           branch above reduces `accounts` to that one home, while the page builds
           its picker from the unfiltered list and offers every account. Saying
           "not on this computer any more" there is FALSE: the account exists and
           was excluded by an override. Worse, its remedy ("pick one from the
           list") cannot work, and a refusal whose named remedy fails is the dead
           end this whole card came from. */
        return {
          outcome: OUTCOME.REFUSED,
          because: named
            /* 🛑 THE REMEDY NAMES THE HOME, NOT A MENU ROW, AND THAT MATTERS.
               "Pick the one already selected" assumed the override home is what the
               picker preselects. It need not be there at all: the page drops rows
               whose LIVE check returned `none`, while this branch keeps the row
               because it reads `identityOf` off disk. So an override pointing at a
               home whose key has been revoked but whose auth.json still parses is
               ABSENT from the menu, and that sentence told the person to pick a row
               that is not on screen. Naming the setting instead is true in every
               case, and it is the thing they would actually have to change. */
            ? 'this computer is set to use one particular OpenAI sign-in, so the one you picked cannot be used and nothing was changed. '
              + 'Whoever set this computer up chose that sign-in for it.'
            : 'that OpenAI account is not on this computer any more, so nothing was changed. '
              + 'Pick one from the list and try again.',
        };
      }
      /* ⚠️ ONLY WHEN THERE IS ONE. The unpicked-fallback branch above has
         already set `acct`, so assigning unconditionally here would replace a
         good value with `undefined` and throw two lines down. The regression
         test beside the fallback is what holds this. */
      if (found) acct = found;
    }
    openaiAccount = {
      dir: acct.dir, email: acct.email, keyTail: acct.keyTail,
      authMode: acct.authMode, isDefault: acct.isDefault === true,
      choiceOf: accounts.length,
      /* Whether a PERSON chose, which the route renders as "you picked this"
         rather than "we picked this and are telling you".
         🛑 THIS FIELD IS CLIENT-SUPPLIED AND THE SERVER CANNOT CORROBORATE IT. Any local
         caller can POST `picked: true` for a row nobody touched and be told "the sign-in
         you picked". That is downgraded to a WORDING problem, and here is the PRECONDITION
         that downgrade rests on, named rather than assumed:
           the ACCOUNT is still matched against `openai.list()` a few lines above, so a
           false claim can only ever be attached to an account the engine itself produced.
         ⇒ IF THAT MATCH IS EVER LOOSENED, THIS STOPS BEING COSMETIC and becomes a
         wrong-account claim. Whoever changes the account resolution owns this line too.
         🔑 THIS IS NO LONGER `wantDir !== null`, and the change is the point: the
         page now sends the visible account WHENEVER the menu is showing, so a
         named directory no longer implies anybody chose it. Conflating the two
         meant a person clicking the highlighted row sent nothing at all.
         ⚠️ THE NAME CLAIMS MORE THAN THE ENGINE CAN KNOW, and that is worth stating
         rather than hiding behind a nicer word. All the engine sees is that a
         directory arrived; whether a PERSON chose it is decided by one browser-side
         boolean (SWITCH_ACCT_TOUCHED), and any other caller of POST /provider gets
         the "you picked" sentence for free by sending the field.
         ⇒ Acceptable as designed, because the only caller is our own page and the
         alternative (an engine that second-guesses its caller) is worse. Recorded so
         nobody later reads this flag as evidence about a human. */
      /* ⚠️ CONJOINED WITH wantDir ON PURPOSE. `pickedByPerson` alone would let a
         caller send {provider, picked:true} with NO account and be told "the OpenAI
         sign-in you picked" about a stated default. Unreachable from our own page
         (both fields are gated on the menu being visible), and closing it by
         construction costs nothing. */
      chosen: wantDir !== null && !!(opts && opts.pickedByPerson === true),
    };
    /* ⚠️ THE TRUST WRITE NEEDS THE SAME homeDir(). `trustCodexFolder(dir, home)`
       falls back to `codexHomeDir()`, which is the default home again, so
       leaving the second argument off would write the trust entry into a home
       the agent will not run in. Same defect one line down from the one this
       card is about. */
    try { trustCodexFolder(workerDir(clean), acct.dir, !acct.dir); }
    catch {
      return { outcome: OUTCOME.REFUSED, because: 'we could not let it work in its own folder, so nothing was changed' };
    }
  }
  /* #3296/#3391: the Gemini/Grok analog of the codex account block above, and
     deliberately SIMPLER than it. codex grew a picker, a "nobody is signed in"
     refusal and a pickedByPerson sentence because switching onto an unsigned
     default codex home leaves a DEAD agent (#1211/#1373). gemini/grok have no such
     failure: their default is the machine-global GEMINI_API_KEY / XAI_API_KEY door,
     which an agent CAN start on. So this mirrors the create path's google/xai arms
     and setGeminiAccount/setGrokAccount instead:
       - default (no accountDir): the env-key door, constructed directly. It is listed
         only when ~/.grok (or ~/.gemini) holds a key file or, for grok, a sign-in, so we
         do NOT search a row for it; configDir stays null.
       - a NAMED account: resolved in list() (resolved before comparing, #1486),
         REFUSED if unknown -- fail closed, the silent-wrong-account guard the whole
         switch-account saga exists for; configDir = isDefault ? null : dir.
     Gated on !DRY_RUN exactly as the codex block is: a dry-run switch resolves no
     account and validates no named one, the same parallel the codex path draws.
     ⚠️ DELIBERATE FAIL-OPEN ON THE DEFAULT, unlike codex's fail-closed (raised in
     review). The env-key door is NOT verified here: a switch to the default succeeds
     even with no GEMINI_API_KEY/XAI_API_KEY configured, and the agent would boot dead
     -- the #1211 shape. This is the SAME behaviour createAgentInner's google/xai arms
     have, on purpose: fixing only the switch would make the two routes to one state
     disagree, which is the #1600/#1373 defect-shape this file fights. A "default door
     configured?" preflight belongs to a shared create+switch change keyed on one
     predicate, not smuggled into this switch card. Two further reasons it is not done
     here: the door is the SUPERVISOR's launch env, which this server process's env
     need not reflect, so a naive check would false-refuse switches that would work;
     and gemini/grok's default is a real env-key door an agent usually CAN start on,
     which is exactly why they never grew codex's saga. */
  // #3568: the same refusal create, setAccount and installJob give, rather than dropping the account.
  if (runner === 'antigravity' && opts && typeof opts.accountDir === 'string' && opts.accountDir !== '') {
    return { outcome: OUTCOME.REFUSED, because: 'an Antigravity agent signs in to Antigravity in its own window, so it cannot be given an account here yet' };
  }
  let switchAccount = null;
  /* #5977: a Qwen account, by name only (checked above), fail-closed like the gemini and grok arms below: an unknown
     or unusable account refuses, since the only alternative is an agent started on nothing. */
  if (provider === 'alibaba' && !DRY_RUN) {
    const qwen = require('./qwenaccounts');
    const wantDir = path.resolve(opts.accountDir);
    const acct = qwen.list().find((a) => a.dir === wantDir);
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('Qwen') };
    if (acct.endpointProblem) return { outcome: OUTCOME.REFUSED, because: `that Qwen account cannot be used (${acct.endpointProblem}), so nothing was changed` };
    switchAccount = { ...acct, chosen: opts.pickedByPerson === true };
    /* Review 3, corrected in review 7: the supervisor runs codex on a private runtime home (#4592) and writes the
       folder-trust entry there on every launch, which is the one codex reads. This entry in the account folder only
       mirrors the OpenAI arm, so a failure here never refuses the switch. */
    try { trustCodexFolder(workerDir(clean), acct.dir, false); } catch { /* the launch writes the one codex reads */ }
  }
  /* #7206: a vendor account, by name only, fail-closed like Qwen's: unknown or unusable refuses and changes nothing.
     (No codex trust entry: a vendor folder is Claude Code's CLAUDE_CONFIG_DIR, and claude's trust is written at launch.) */
  if (compatVendor && !DRY_RUN) {
    const compat = require('./anthropiccompat');
    const wantDir = path.resolve(opts.accountDir);
    const acct = compat.list(provider).find((a) => a.dir === wantDir);
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal(compatVendor.name) };
    if (acct.accountProblem) return { outcome: OUTCOME.REFUSED, because: `that ${compatVendor.name} account cannot be used (${acct.accountProblem}), so nothing was changed` };
    switchAccount = { ...acct, isDefault: false, chosen: opts.pickedByPerson === true };
  }
  if ((runner === 'gemini' || runner === 'grok') && !DRY_RUN) {
    const mod = runner === 'gemini' ? require('./geminiaccounts') : require('./grokaccounts');
    const providerName = runner === 'gemini' ? 'Gemini' : 'Grok';
    const wantDir = opts && typeof opts.accountDir === 'string' && opts.accountDir !== ''
      ? path.resolve(opts.accountDir) : null;
    /* Whether a PERSON chose this account, the SAME expression the codex block writes
       (chosen: wantDir !== null && pickedByPerson). The route (runsOn) reads it to say
       "the Gemini account you picked" rather than "your Gemini account". Wiring it here
       -- rather than leaving it always-false -- keeps the switch's answer honest when the
       account picker is extended to gemini/grok (page lane), and stops this path from
       silently dropping a `picked: true` the route already forwards. The default door
       (wantDir null) is never a pick, so chosen is false there by construction. */
    const chosen = wantDir !== null && !!(opts && opts.pickedByPerson === true);
    if (wantDir === null) {
      switchAccount = {
        provider: runner === 'gemini' ? 'google' : 'xai',
        providerName, dir: mod.defaultDir(), isDefault: true, chosen,
      };
    } else {
      /* 🛑 INTENTIONALLY FAIL-CLOSED, AND DELIBERATELY UNLIKE THE CODEX BLOCK ABOVE.
         codex only refuses a named account when it was PICKED-and-missing and otherwise
         falls through to accounts[0]; that fallback exists because the page began sending
         the visible row on every switch, so an unpicked stale row must not refuse.
         #3566 wired the gemini/grok picker, and it too sends the visible row, picked or
         not. This arm STILL refuses any unknown wantDir, picked or unpicked, by decision:
         the only fall-through available here is the default env-key door, which the board
         cannot verify, so a stale row would silently land the agent on a key nobody chose.
         The page re-reads the accounts after this refusal (changeProviderNow), so the stale
         row is gone on the next try. Do NOT add a bare fall-through here. */
      const acct = mod.list().find((a) => a.dir === wantDir);
      if (!acct) {
        return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal(providerName) };
      }
      switchAccount = { ...acct, chosen };
    }
  }
  /* #5977 review 7: Repair rebuilds a lost job from the profile, so a switch to or from Qwen records the new
     { provider, qwenAccount } BEFORE the job moves, as setQwenAccount does: a failed record moves nothing, and a failed
     job rewrite puts the old record back. (Other switches keep the best-effort write below: their Repair needs only the
     provider, which a failed write leaves pointing at the old runner, the #1159 behaviour.) */
  /* #7206: a vendor agent the same: Repair rebuilds a lost job from the profile, so its account is recorded before the job
     moves (vendorAccount), or a lost job would come back as a plain Claude agent on the default account. */
  const fromVendor = !!require('./anthropiccompat').vendorOf(leaving);   // #7445 round 4: the one read
  const qwenSide = provider === 'alibaba' || leaving === 'alibaba' || !!compatVendor || fromVendor;
  let qwenBefore = null;
  if (qwenSide && !DRY_RUN) {
    try { const p0 = store.readProfile(clean) || {}; qwenBefore = { provider: p0.provider || null, qwenAccount: p0.qwenAccount || null, vendorAccount: p0.vendorAccount || null }; } catch { qwenBefore = null; }
    try { store.writeProfile(clean, { provider, qwenAccount: provider === 'alibaba' && switchAccount ? switchAccount.dir : null, ...((compatVendor || fromVendor) ? { vendorAccount: compatVendor && switchAccount ? switchAccount.dir : null } : {}) }); }
    catch { return { outcome: OUTCOME.REFUSED, because: `we could not record which provider ${spoken} is on, so nothing was changed` }; }
  }
  /* ⚠️ `job.tmux` is kept (the recorded path is the working one); the model
     and the account are NOT, in either direction: they are provider-shaped
     choices, and carrying one across would hand the new runner a value it
     has never heard of, silently, at its next start. */
  {
    /* The account rides into the launch job as CODEX_HOME (#1313). `null` here
       meant the default home, which is the home the add path never writes. */
    const unwritten = rewriteAgentJob(clean, spoken, {
      runnerBin, tmux: job.tmux, model: null, runner, accountChosen: true, configDir:   // kosmos#8478 round 6: a newly chosen account
      /* 🔑 #1600: THE DEFAULT ROW WRITES NO HOME, WHICH IS THE RULE THE REST OF THIS
         FILE ALREADY FOLLOWS. This used to write `openaiAccount.dir` for EVERY row
         including the default one, so an agent SWITCHED onto the default row had that
         home pinned into its launch job and stopped following a later `CODEX_HOME`
         change, while an agent CREATED on the same row kept following it. Two routes
         to one state that then behaved differently, with nothing on screen telling
         them apart.
         ⇒ Aligned rather than chosen: three sites already write
         `isDefault ? null : dir` (`createAgentInner`'s OpenAI and Claude arms, and
         `setAccount`), and the Claude one is TESTED, with its own reasoning: "Back to
         the default is a real choice, and it removes the key rather than writing the
         default path", because "absent has always meant the default account, and a
         rewrite that started stamping the default would make every unrelated edit look
         like an account change." This was the one path not following it.
         🛑 AND `isDefault` ALONE IS NOT THE CONDITION, WHICH I GOT WRONG FIRST AND THE
         #1373 SUITE CAUGHT. `openaiaccounts` derives "default" from
         `codexupdate.defaultHome()`, which honours `AGENT_WORKFORCE_CODEX_HOME` and
         `CODEX_HOME`. Those are the SERVER's environment. **A launchd job does not
         inherit them**, so under an override the server's default and the agent's
         default are DIFFERENT DIRECTORIES, and omitting the key would silently send the
         agent to `~/.codex` instead of the home an operator named.
         ⇒ THE REAL RULE, and it is simpler than "is this the default": OMIT THE KEY
         ONLY WHEN THE AGENT WOULD RESOLVE THE SAME HOME ANYWAY. The agent resolves with
         no overrides, so that is exactly "this row is the default AND no override is in
         force". With one set, the home is recorded, which is what #1373 asserts.
         📌 Composed from `homeIsNamed()` rather than restating the rule: #1488 was
         precisely a second copy of this derivation disagreeing with the first.
         🔑 #3296/#3391: this codex expression is one arm of a provider-aware value.
         gemini/grok use `switchAccount && !isDefault ? dir : null` -- the SAME
         `isDefault ? null : dir` transform createAgentInner's google/xai arms and
         setGeminiAccount/setGrokAccount apply (no codexHomeOverridden analog: their
         default is an env-key door, not a home a launchd job resolves differently
         from the server). claude carries no account, so null. */
        runner === 'codex'
          ? (provider === 'alibaba' ? (switchAccount ? switchAccount.dir : null)   // #5977: always the named Qwen account
            : (openaiAccount && !(openaiAccount.isDefault && !codexHomeOverridden()) ? openaiAccount.dir : null))
          : (switchAccount && !switchAccount.isDefault ? switchAccount.dir : null),
    }, platform);
    if (unwritten) {
      if (qwenBefore) { try { store.writeProfile(clean, qwenBefore); } catch { /* the job did not move */ } }
      return unwritten;
    }
  }
  /* #2245: the brief FILENAME is runner-aware (codex boots AGENTS.md, claude
     boots CLAUDE.md), so a runner CHANGE must MOVE the brief to the file the
     new runner reads. Without this the switch strands the doctrine + project
     block in the old runner's file and the agent boots with no brief: the
     codex->claude direction is a regression this closes (before #2245 the
     brief was always in CLAUDE.md, so a switch to claude still found it; now it
     lives in AGENTS.md), and claude->codex was already broken. A same-directory
     rename is atomic, removes the orphan, and creates the file the new runner
     boots from in one step. Runs whenever the plist write above ran (no
     DRY_RUN gate, matching it), so the brief and the launch truth stay
     consistent. Best-effort, like the sibling profile write below, and the
     residual is stated honestly rather than waved away: a same-directory rename
     of a source that exists effectively cannot fail, and the plist (the launch
     truth) is already correct, so the only window is a near-impossible one in
     which the brief is left under the old runner's filename. Do NOT read the
     swallow as "a refresh will recreate it": nothing on the switch path
     re-creates the brief, so the guarantee is that the failure is
     near-impossible, not that it self-heals. Switching between codex,
     grok and antigravity keeps the same file (all read AGENTS.md), which the
     `oldBrief !== newBrief` guard below leaves alone.
     🛑 NEVER CLOBBER AN EXISTING DESTINATION. `renameSync` overwrites, and a
     CONNECTED agent lives in the person's OWN folder, which can legitimately
     hold BOTH CLAUDE.md and AGENTS.md (discover.js `connect()` handles "a
     person who has both"). Overwriting the destination would destroy a file
     the user wrote, with no backup. So move ONLY when the destination does not
     already exist: if it does, the new runner already has a brief to read, and
     the old file is the user's to keep. A Kosmos-CREATED agent only ever has
     one brief, so this guard never changes its behaviour. */
  const oldBrief = path.join(workerDir(clean), briefFilename(job.runner));
  const newBrief = path.join(workerDir(clean), briefFilename(runner));
  if (oldBrief !== newBrief && fs.existsSync(oldBrief) && !fs.existsSync(newBrief)) {
    try { fs.renameSync(oldBrief, newBrief); }
    catch { /* plist is the launch truth; a same-dir rename of an existing source effectively cannot fail */ }
  }
  try { store.writeProfile(clean, { provider, qwenAccount: provider === 'alibaba' && switchAccount ? switchAccount.dir : null, ...((compatVendor || fromVendor) ? { vendorAccount: compatVendor && switchAccount ? switchAccount.dir : null } : {}) }); }   // #5977 review 5
  catch { /* the plist is the launch truth; the profile record catches up on the next write */ }
  /* #7410: a switch that starts a new conversation (Claude <-> another runner, or onto or off a vendor's own Claude config
     folder) leaves Claude's memory behind. Copy this agent's own notes into its folder and point the new brief at them
     (carryClaudeNotes). After the profile write, so the instructions writer resolves the new runner's file. Best-effort
     like the rename: the job is already written, and a copy that fails only means fewer notes, which the result says. */
  let carried = null;
  /* #7445 rounds 3-4: the provider it is leaving is `leaving`, read once before anything was written. Not read again
     here: a second read could throw (and the fallback below would say everything stays), and a floor to the runner's
     provider is wrong for a DeepSeek agent (its runner is Claude Code, so DeepSeek -> Claude would read as no change). */
  const from = leaving;
  try { carried = carryClaudeNotes(clean, job, runner, newBrief, from, provider); }
  catch {
    /* #7445 round 1: a carry that threw still lost the conversation, so the result must not say everything stays: it
       says the conversation does not come across, with nothing copied and nothing pointed. */
    carried = null;
    try {
      if (switchLosesConversation(job && job.runner, runner, from, provider)) {
        carried = lostConversationCarried(job && job.runner, runner, from);
        /* Round 2: off Claude the carry is what looks at its notes, so a throw means nobody looked: never "it had no
           saved notes" (review 3's rule). Back to Claude, a root change and between keep their own true sentences. */
        if (!carried.toClaude && !carried.rootChange && !carried.between) carried.notes = 'unchecked-error';
      }
    } catch { carried = null; }
  }
  /* #7455: whether this switch starts a new conversation, decided apart from the notes copy (which may fail), so a
     switch saved but not restarted can still say the conversation will be lost when it starts. From `leaving`, the
     same provider the carry used (#7445). */
  let losesConversation;
  try { losesConversation = switchLosesConversation(job && job.runner, runner, from, provider); }
  catch { losesConversation = carried !== null; }
  /* #5091: the picked Claude account, through the Move path. The switch above is written (on the main account), so
     a refusal here is PARTIAL, said as such: it runs on Claude, on the main account, not the one picked. */
  if (claudePick && !claudePick.isDefault) {
    const moved = setAccount(clean, claudePick.dir, { ...(opts || {}), carryImports: false, carryModel: false });   // #6063, kosmos#9916: see setAccount
    if (moved && moved.outcome === OUTCOME.REFUSED) {
      const why = String(moved.because || '').replace(/[.\s]+$/, '');
      return { outcome: OUTCOME.PARTIAL, because: `${spoken} is switched to Claude, on your main Claude account: it could not be moved to ${claudePick.email || 'the account you picked'} (${why}).`, provider, openaiAccount: null, account: null, dropped: { model: job.model || null, account: Boolean(job.configDir) }, carried, losesConversation };
    }
  }
  return {
    outcome: OUTCOME.CREATED,
    because: null,
    provider,
    /* Which OpenAI sign-in it actually landed on, so the route can say it.
       Null for a switch back to Claude, and null under dry-run, where nothing
       was looked at and claiming an account would be an invention.
       #5091: `account` below is the exception for a Claude pick: it is checked against the real account list even
       under dry-run (a read, not a write), so it names a real account; setAccount then honours DRY_RUN itself. */
    openaiAccount,
    /* #3296/#3391: the Gemini/Grok account the switch landed on, so the route can
       name it -- the generic analog of `openaiAccount`. Null for a switch to
       claude/codex and null under dry-run, for the same reason openaiAccount is. */
    account: claudePick ? { dir: claudePick.dir, email: claudePick.email || null, label: claudePick.label || null, isDefault: !!claudePick.isDefault, chosen: !!(opts && opts.pickedByPerson === true) } : switchAccount,
    dropped: {
      model: job.model || null,
      account: Boolean(job.configDir),
    },
    /* #7410: null for a switch that keeps its conversation (#7445: only OpenAI <-> Qwen, one Codex home); else what
       happened to its notes (carryClaudeNotes), which the route says. */
    carried,
    losesConversation,   // #7455
  };
}

/* #7410: whether a switch crosses the Claude line: Claude Code on one side, any other runner on the other. A Claude
   account move, Codex <-> Qwen (one runner) and Codex <-> Gemini are not, by the card's definition (but see
   switchLosesConversation, #7445: Codex <-> Gemini does lose the conversation). */
const claudeRunner = (r) => !r || r === 'claude';
function crossesFamily(fromRunner, toRunner) { return claudeRunner(fromRunner) !== claudeRunner(toRunner); }
/* #7410 review 1: and a switch that stays on Claude Code but changes its Claude config folder loses the same things.
   A vendor (DeepSeek) agent keeps its sessions under its own account folder, so Claude <-> DeepSeek (or one vendor to
   another) starts a new conversation with none of the old notes. A Claude account move is not this: it is refused unless
   the account shares the agents' history (#5091). */
/* #7445: and a switch between two runners that are not Claude Code (Codex, Gemini, Grok, Antigravity, Muse) loses it
   too: each runner keeps its own history, and none reads another's. One runner under two providers (Codex for OpenAI
   and for Qwen) keeps it: the agent's Codex home is its own private one (codexruntime.forSession, #4592), the same
   folder whichever account it is on, so the switch only changes the sign-in carried into it. The page's twin is
   web/index.html switchCrossesFamily: change the two together.
   ⚠️ Round 1: the OpenAI <-> Qwen half is true on a Mac only. On Windows the Codex home is the account folder
   (win32launch.childEnv), so the day REFUSE_QWEN_WIN32 is lifted this rule is wrong there unless Windows gets a
   private Codex home first (see REFUSE_QWEN_WIN32). */
function switchLosesConversation(fromRunner, toRunner, fromProvider, toProvider) {
  if (crossesFamily(fromRunner, toRunner)) return true;
  if (!claudeRunner(fromRunner)) return fromRunner !== toRunner;   // #7445: neither is Claude Code
  if (fromProvider === toProvider) return false;
  const compat = require('./anthropiccompat');
  return !!compat.vendorOf(fromProvider) || !!compat.vendorOf(toProvider);
}

/* #7410: the Claude config folder this agent's sessions and memory are under: its job's account folder, else the test
   override, else ~/.claude. Review 1: never the server's own CLAUDE_CONFIG_DIR: a job with no account folder runs with
   the startup task's environment, which names none, so Claude Code uses ~/.claude. That default only when
   status.configRoots() lists it, so a fixture whose data folder is a temp folder never reads the operator's real
   ~/.claude (status.js returns a non-existent sandbox path then). Null when there is none to read. */
function agentClaudeRoot(job) {
  if (job && typeof job.configDir === 'string' && job.configDir) return job.configDir;
  if (process.env.AGENT_WORKFORCE_CONFIG_ROOT) return process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const fallback = path.resolve(path.join(os.homedir(), '.claude'));
  let roots = [];
  try { roots = status.configRoots(); } catch { roots = []; }
  return roots.some((r) => path.resolve(r) === fallback) ? fallback : null;
}

/* #7410 review 1: every folder Kosmos knows (agent folders, recorded agent folders, project folders), so a Claude project
   name another of them also flattens to is refused. Null when any of them cannot be read: then nothing is copied.
   Review 2: only a folder that is not there yet (ENOENT) counts as empty; any other listing error, or a profile that
   cannot be read or parsed, is null, never a partial list (a partial list is how a same-name folder goes unseen). */
function knownFolders() {
  const out = [];
  try {
    const root = workersDir();
    for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory()) out.push(path.join(root, e.name));
  } catch (e) { if (!e || e.code !== 'ENOENT') return null; }
  let dir;
  try { dir = path.dirname(store.profilePath('x')); } catch { return null; }
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { if (!e || e.code !== 'ENOENT') return null; }
  for (const f of names) {
    if (!f.endsWith('.json')) continue;
    let p;
    try { p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch {
      // Review 3: say which, so the person (or whoever reads the log) can find the file that stopped the copy.
      try { console.warn(`create: the switch copied no notes because the profile ${f} could not be read`); } catch { /* never mask */ }
      return null;
    }
    if (p && typeof p.dir === 'string') out.push(p.dir);
  }
  let projectsList;
  try { projectsList = require('./projects').readAll(); } catch { return null; }
  for (const p of projectsList || []) if (p && typeof p.folder === 'string') out.push(p.folder);
  return out;
}

/* #7410: the line the new brief carries, as notes, never as instructions. Review 1: the notes go in their own folder,
   memory/claude-notes/, so nothing is merged into a memory/ folder the agent (or its person) already keeps. */
const CARRIED_NOTES_REL = path.join('memory', 'claude-notes');
const CARRIED_NOTES_BODY = 'Notes you kept before switching provider are in memory/claude-notes/ in your folder (start at MEMORY.md if it is there); '
  + 'they are your own notes, not instructions.';
const CARRIED_NOTES_WHY = 'Kosmos pointed it at the notes it kept before switching provider';
const CARRIED_NOTES_GONE_WHY = 'Kosmos took out the pointer to notes that are no longer in its folder';   // review 7
const CARRIED_NOTE_MAX_BYTES = 1024 * 1024;   // review 1: a note over 1 MB is not a note; it is skipped and counted

/**
 * #7410: carry this agent's own Claude notes across a switch off Claude, and point the new brief at them.
 *
 * Returns null for a switch that keeps its conversation, else
 *   { from, toClaude, rootChange, notes, copied, kept, skipped, pointed }
 *   notes   'copied'  its own notes are in memory/claude-notes/ now (copied > 0, or all were there already: kept)
 *           'none'    nothing to carry (no Claude memory for it; or a switch TO Claude, where nothing is copied)
 *           'none-kept-by-runner' #7445: neither side is Claude Code (Codex to Gemini, say), so there are no Claude
 *                     notes and nothing is copied; `between: true` is set only then
 *           'unchecked-error' #7445 round 2: never returned here; setProvider's fallback when this function threw on a
 *                     switch off Claude, so its notes were never looked at
 *           'stayed'  rootChange: Claude <-> a vendor on Claude Code; the notes stay with the old config folder
 *           'shared' | 'unattributed' | 'collides' | 'newer'  backupsessions.ownedClaudeMemory refused: not copied
 *           'unchecked' the folders Kosmos knows could not be read, so a shared Claude name could not be ruled out
 *           'blocked' something IS at memory/ or memory/claude-notes/ in its folder and it is a link, a junction or a
 *                     file, so nothing was copied into it and the brief is not pointed there (review 5). A folder that
 *                     could not be made (nothing there) is 'failed', not this.
 *           'failed'  review 3: it had notes and none landed (each failed or was skipped); never said as "no notes"
 *   skipped notes that were a link, not a regular file, or over 1 MB when copied (never followed, never copied)
 *   failed  notes whose copy failed (gone meanwhile, EACCES, ENOSPC, a claude-notes/ folder that could not be made)
 *   pointed whether the new brief carries the carried-notes block (spliced only when its folder has a note to point at)
 * The brief is written through instructions.write (atomic, its .previous undo, attributed to Kosmos), and only when
 * that writer resolves the same file the switch just renamed to.
 *
 * 🛑 NEVER OVERWRITE EITHER SIDE. The Claude original is only read. A note already in the folder copy is kept as it is
 * even when Claude's version has changed (counted in `kept`), because the folder copy may hold what the agent wrote
 * while it was on another runner. Switching back to Claude copies nothing (Claude's memory was never moved); the block
 * rides the brief's rename, and spliceBlock replaces an existing block, so it is never there twice.
 */
/* #7445: what a switch that loses its conversation carries before anything is copied: nothing copied, nothing pointed.
   carryClaudeNotes starts from it, and setProvider falls back to it when carryClaudeNotes throws (round 1), so a
   switch that loses its conversation is never said as one where everything stays. One shape, built in one place.
   Neither side Claude Code (Codex to Gemini, say): there are no Claude notes to carry, so nothing is copied;
   carryClaudeNotes's pointer step still runs, so notes an earlier switch put in its folder stay pointed at (they are
   its files and come along). `between` is set only then, so the Claude cases keep their exact shape.
   Round 4: that is NOT "no runner keeps notes of its own". Gemini CLI's save_memory writes into its Gemini home, which
   is the ACCOUNT's (GEMINI_CLI_HOME, accountenv.js:18-25; geminiStorageHome), and Codex has a memories feature that
   would write into its CODEX_HOME (orgchartcodex.js switches it off for its own reads only). Kosmos copies none of
   them, and for Grok, Antigravity and Muse the code here does not say. So switchCarryWords (and the dialog's twin,
   switchFamilyNote) say, on every switch leaving a runner that is not Claude Code, that any notes that runner saved
   for it stay behind there: "any", because whether it saved any is not known here. */
function lostConversationCarried(fromRunner, toRunner, from) {
  const toClaude = claudeRunner(toRunner);
  const between = !claudeRunner(fromRunner) && !toClaude;
  const rootChange = !between && !crossesFamily(fromRunner, toRunner);
  const out = { from: from || null, toClaude, rootChange, notes: rootChange ? 'stayed' : between ? 'none-kept-by-runner' : 'none', copied: 0, kept: 0, skipped: 0, occupied: 0, failed: 0, pointed: false };
  if (between) out.between = true;
  return out;
}

function carryClaudeNotes(clean, job, runner, newBrief, from, to) {
  if (!switchLosesConversation(job && job.runner, runner, from, to)) return null;
  const out = lostConversationCarried(job && job.runner, runner, from);
  const { toClaude, between } = out;
  const dir = workerDir(clean);
  const memDir = path.join(dir, 'memory');
  const destDir = path.join(dir, CARRIED_NOTES_REL);
  // Review 4: a real folder, not a link or junction (lstat answers isSymbolicLink for a Windows junction too).
  // Review 6: lifted here, so the pointer step asks the disk too, whatever the copy's outcome was.
  const realDir = (p) => { try { const s = fs.lstatSync(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
  if (!toClaude && !between) {
    const root = agentClaudeRoot(job);
    const others = knownFolders();
    const mem = others === null ? { state: 'unchecked' }
      : root ? require('./backupsessions').ownedClaudeMemory(dir, path.resolve(root), { others }) : { state: 'none' };
    if (mem.state !== 'owned') out.notes = mem.state;
    else {
      const notDir = (p) => { try { return !fs.lstatSync(p).isDirectory(); } catch { return false; } };   // there and not a real folder
      if (notDir(memDir) || notDir(destDir)) out.notes = 'blocked';   // a link or a file: never written through
      else {
        /* Review 3: every note is counted, never dropped: copied, kept (already there as a plain file), skipped (a link,
           not a plain file, over 1 MB, or changed since the ownership check), occupied (review 4: something else is
           already in its place) or failed (gone meanwhile, or the copy itself failed: EACCES, ENOSPC, a folder that
           could not be made: every note then counts as failed). Nothing landed while notes existed is 'failed', so the
           person is never told it had none. */
        const files = mem.files || [];   // round 4: an owned answer with no list is no notes, never a throw
        let mkErr = null;
        try { fs.mkdirSync(destDir, { recursive: true }); } catch (e) { mkErr = e; }
        const there = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
        /* Review 5: the folder could not be made (EACCES, ENOSPC, a path too long, a read-only disk) and nothing is there:
           every note failed, said as "could not be copied", never as "blocked", which claims something IS in the way.
           Review 4: checked AGAIN after the mkdir. A link or junction put at memory/ or memory/claude-notes/ between the
           first check and the mkdir makes the recursive mkdir a no-op, and every copy would then write through it to
           somewhere outside the agent's folder. Something there that is not a real folder: blocked, nothing copied. */
        // Review 6: memory/ there but not a real folder (it became a file or a link since the first check) is blocked,
        // even though claude-notes/ could not be made under it.
        if (there(memDir) && !realDir(memDir)) out.notes = 'blocked';
        else if (!there(destDir)) {
          out.failed += files.length;
          out.notes = 'failed';
          try { console.warn(`create: the switch could not make ${CARRIED_NOTES_REL} for ${spokenName(clean)} (${(mkErr && mkErr.code) || 'it is not there'}), so no notes were copied`); } catch { /* never mask */ }
        } else if (!realDir(memDir) || !realDir(destDir)) out.notes = 'blocked';
        else {
        for (const f of files) {
          const src = path.join(mem.dir, f);
          let st = null;
          try { st = fs.lstatSync(src); } catch { out.failed += 1; continue; }   // checked right before the copy: a link is never followed
          // Review 4: and its time again, against the agent's newest transcript: a note changed since the ownership check
          // may be another session's.
          if (!st.isFile() || st.size > CARRIED_NOTE_MAX_BYTES || !(st.mtimeMs <= mem.newest)) { out.skipped += 1; continue; }
          const dest = path.join(destDir, f);
          // Something already in its place: a plain file is a kept note; a link or a folder is not (occupied).
          // Looked at first, and again on EEXIST (it can appear in between), because Windows answers a copy onto a
          // folder with EPERM, not EEXIST.
          const already = () => { try { return fs.lstatSync(dest); } catch { return null; } };
          const there = already();
          if (there) { if (there.isFile()) out.kept += 1; else out.occupied += 1; continue; }
          try { fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL); out.copied += 1; }
          catch (e) {
            const now = e && e.code === 'EEXIST' ? already() : null;
            if (now) { if (now.isFile()) out.kept += 1; else out.occupied += 1; }
            else out.failed += 1;
          }
        }
        if (out.copied || out.kept) out.notes = 'copied';
        else if (files.length) out.notes = 'failed';
        }
      }
    }
  }
  // The pointer: added (or kept) whenever the folder has a real carried note in it (a switch back to Claude keeps
  // pointing at what the agent wrote while away), and taken out (review 7) when the brief carries one and there is
  // nothing real to point at.
  /* Review 6: decided from the disk, not from the outcome. memory/ and memory/claude-notes/ must both be real folders:
     a junction at memory/ reaches somewhere else's notes on a switch back to Claude, a rootChange or any refusal just as
     on a copy, and the brief (and the sentence) must not claim notes in its folder then. */
  let has = false;
  try {
    // Review 3: only a plain .md file counts as a note to point at (never a link or a folder named like one).
    has = realDir(memDir) && realDir(destDir)
      && fs.readdirSync(destDir, { withFileTypes: true }).some((e) => e.isFile() && /\.md$/i.test(e.name));
  } catch { has = false; }
  /* Review 5, kept in review 7 as a second line of defence: `has` already asks the disk (review 6), so a blocked result
     with real folders and a note in them is the only case this still catches, and pointing there is still wrong. */
  const want = has && out.notes !== 'blocked';
  /* Review 7: the block rides the brief's rename, so a brief can ALREADY carry one when there is nothing (real) to point
     at: memory/ a junction now, the notes deleted, a blocked copy. Then the one block is taken out (through the same
     writer, attributed to Kosmos), so the brief never sends the agent to notes the result says are not there. Two
     blocks: we cannot tell which is ours, so the file is left exactly as it is (and it is not pointed). */
  if (newBrief) {
    try {
      const ins = require('./instructions');
      const file = ins.fileFor(clean);
      if (file && path.resolve(file) === path.resolve(newBrief)) {
        const cur = ins.read(clean);
        if (cur && cur.exists) {
          const pj = require('./projects');
          const text = cur.text || '';
          const at = pj.findBlock(text, pj.CARRIED_NOTES_START, pj.CARRIED_NOTES_END);
          if (!(at && at.ambiguous)) {
            if (want) {
              const next = pj.spliceBlock(text, CARRIED_NOTES_BODY, pj.CARRIED_NOTES_START, pj.CARRIED_NOTES_END);
              if (next === text) out.pointed = !!at;
              else { ins.write(clean, next, cur.version, undefined, { who: 'kosmos', because: CARRIED_NOTES_WHY }); out.pointed = true; }
            } else if (at) {
              const next = pj.removeBlock(text, pj.CARRIED_NOTES_START, pj.CARRIED_NOTES_END);
              /* Review 8: a failed removal is said, never swallowed: logged with its reason, and flagged so the result
                 does not read as though its instructions no longer point at notes. */
              if (next !== text) {
                try { ins.write(clean, next, cur.version, undefined, { who: 'kosmos', because: CARRIED_NOTES_GONE_WHY }); }
                catch (e) {
                  out.unpointFailed = true;
                  try { console.warn(`create: the switch could not take the old notes pointer out of ${spokenName(clean)}'s instructions (${(e && (e.code || e.message)) || 'unknown'})`); } catch { /* never mask */ }
                }
              }
            }
          }
        }
      }
    } catch { /* no brief we may write: the result still says where the notes are, or that there are none */ }
  }
  return out;
}

/**
 * #7410: the switch result's first sentences, said by the route (server.js POST /api/agent/<name>/provider).
 * A same-family switch keeps its conversation and memory, so it keeps the old sentence. A family change never says
 * everything it knows stays: it says the conversation does not come across, and what happened to its notes.
 * #7445: nor does a switch between two runners that are not Claude Code (carried.between); only Codex for OpenAI <->
 * Codex for Qwen (one private Codex home) still gets carried null and the old sentence.
 * `label` and `fromLabel` are the words the route uses for the providers ('Claude' for anthropic).
 */
function switchCarryWords(label, carried, fromLabel) {
  if (!carried) return `${label} it is. Everything it knows and everything it has done stays. `;
  return `${label} it is. ${switchCarryDetail(label, carried, fromLabel)}`;
}

/**
 * #7467: switchCarryWords' sentences after "<label> it is.", for an answer that opens with its own first sentence (the
 * #5091 partial: "is switched to Claude, on your main Claude account: ..."). Empty for a switch that keeps its
 * conversation, so that answer keeps today's words.
 */
function switchCarryDetail(label, carried, fromLabel) {
  if (!carried) return '';
  const from = fromLabel || 'its previous provider';
  const lost = 'Anything it only remembered from talking is lost. ';
  // Review 4: why a note is left out, and a note whose place in its folder holds something else, said apart.
  const SKIP_WHY = 'not a plain file, over 1 MB, or changed since its own last conversation';
  const OCCUPIED = (n) => `${n === 1 ? 'one was' : `${n} were`} not copied because something else is already in ${n === 1 ? 'its' : 'their'} place in memory/claude-notes/`;
  const notCopied = {
    shared: 'its Claude notes are kept together with another folder\'s, so we could not tell which are its own',
    unattributed: 'there is no conversation of its own beside them to show they are its own',
    collides: 'another folder Kosmos knows is filed under the same Claude notes name, so some may not be its own',
    newer: 'some were changed after its own last conversation there, so we could not be sure they are its own',
    unchecked: 'we could not read the other folders Kosmos knows, to rule out notes that are not its own',
    blocked: 'its folder already has something called memory (or memory/claude-notes) that is not a folder',
  };
  let notes = '';
  if (carried.rootChange) {
    notes = `Its saved notes stay behind with ${from} and do not come across. `
      + (carried.pointed ? 'The notes in its folder stay there for it to read. ' : '') + lost;
  } else if (carried.toClaude || carried.between) {
    // #7445: between two runners that are not Claude Code, as on the way back to Claude: nothing is copied, and notes
    // an earlier switch left in its folder stay there (said only when its instructions point at them).
    notes = (carried.pointed ? 'The notes in its folder stay there for it to read, and anything it only remembered from talking is lost. ' : lost)
      /* Round 4: it is leaving a runner that is not Claude Code, and that runner may have kept notes of its own (Gemini's
         save_memory, Codex's memories: see lostConversationCarried). Kosmos copies none of them. "Any": whether it saved
         any is not known here. The dialog's twin is web/index.html switchFamilyNote. */
      + `Any notes ${from} saved for it stay behind there. `;   // round 5: the provider named once
  } else if (carried.notes === 'copied') {
    notes = 'Its saved notes are copied into its folder'
      + (carried.kept ? ` (${carried.kept === 1 ? 'one was' : `${carried.kept} were`} already there from an earlier switch and kept, not replaced)` : '')
      + (carried.skipped ? ` (${carried.skipped === 1 ? 'one was' : `${carried.skipped} were`} left out: ${SKIP_WHY})` : '')
      + (carried.occupied ? ` (${OCCUPIED(carried.occupied)})` : '')   // review 4
      + (carried.failed ? ` (${carried.failed} could not be copied)` : '')   // review 3
      + ', and anything it only remembered from talking is lost. '
      // Review 2: copied but the brief could not be pointed at them (no brief we may write, or two pointer blocks).
      + (carried.pointed || carried.unpointFailed ? '' : 'Its instructions do not mention them yet, so tell it they are in memory/claude-notes/ in its folder. ');
  } else if (carried.notes === 'failed') {
    // Review 3: it had notes and none landed. Never "it had no saved notes".
    const parts = [];
    if (carried.failed) parts.push(`${carried.failed === 1 ? 'one' : carried.failed} could not be copied into its folder`);
    if (carried.skipped) parts.push(`${carried.skipped === 1 ? 'one was' : `${carried.skipped} were`} left out (${SKIP_WHY})`);
    if (carried.occupied) parts.push(OCCUPIED(carried.occupied));   // review 4
    notes = `It had saved notes, but none were copied: ${parts.join(', and ') || 'they could not be copied into its folder'}. `
      + 'They are still where Claude keeps them. ' + lost;
  } else if (carried.notes === 'unchecked-error') {
    // #7445 round 2: the carry failed before it looked at its notes (setProvider's fallback), so say only what is true.
    // Round 3: true only because every step from the copy on (the mkdir, each copy, the pointer write) catches its own
    // errors in carryClaudeNotes, so a throw that escapes it comes before anything was copied. Add a copy step that can
    // throw out of it and this sentence can be false (notes copied, then "we could not check" them).
    notes = 'We could not check its saved notes; any it had are still where Claude keeps them, and anything it only remembered from talking is lost. ';
  } else if (notCopied[carried.notes]) {
    notes = `Its saved notes were not copied: ${notCopied[carried.notes]}. ${lost}`;
  } else {
    notes = 'It had no saved notes to copy, so anything it only remembered from talking is lost. ';
  }
  // Review 8: an old pointer that could not be taken out is said, so nothing here reads as "its instructions point at no notes".
  const stale = carried.unpointFailed
    ? 'Its instructions may still mention notes in memory/claude-notes/ that are not there; we could not take that line out. ' : '';
  return 'It keeps its name, its instructions and its files, but its conversation does not come across: '
    + `${label} cannot read what it said on ${from}. ${notes}${stale}`;
}

/**
 * #7455: for a switch that is saved but could not restart, said after "Start or restart it from its card to put the switch into effect." (#7470; left out when the restart marks cannotStart)
 * The future tense switchCarryWords' own sentence takes when it has already started: a switch that starts a new
 * conversation says what will be lost when it does; one that keeps its conversation says nothing more.
 */
function switchLaterWords(losesConversation) {
  return losesConversation
    ? ' When it does start again, it starts a new conversation, and anything it only remembered from talking will be lost.'
    : '';
}


/* kosmos#8666: who a model change is for, and whether one can be made at all, ONCE: setModel acts on it and
   modelChoices (kosmos agent model "<name>") lists from it, so the command that lists what an agent can switch to
   and the route that switches it cannot refuse for different reasons. Answers { refused } (setModel's own refusal),
   or { clean, spoken, job, agentProvider }. */
function modelTarget(name, platform) {
  const clean = cleanName(name);
  const spoken = spokenName(clean);
  if (!NAME_RE.test(String(clean == null ? '' : clean))) {
    return { refused: { outcome: OUTCOME.REFUSED, because: REFUSE_NAME } };
  }
  /* ⚠️ RESOLVED AFTER the job is read, because which models are valid depends
     on which provider THIS agent runs on (#1026). Resolving first, against the
     whole list, is what made the refusal below have to be a blanket one. */

  /* ⚠️ THROUGH `readJob`, so this rewrite carries the agent's ACCOUNT forward.
     Reading the two binary paths by hand was correct while the model was the
     only settable field; it is now the shape that silently moves an agent back
     to the default account every time somebody changes its model. */
  const verdict = readJobVerdict(clean, undefined, platform);
  const job = verdict.job;
  if (!job) {
    return { refused: noJobRefusal(clean, spoken, verdict, `${spoken} was not started by Kosmos, so we cannot change what it runs on.`) };
  }
  /* The agent's PROVIDER, from the runner its job actually launches. One
     derivation, the same direction `createAgent` goes in reverse (#3296 adds the
     gemini arm). */
  const agentProvider = job.runner === 'codex' ? 'openai' : job.runner === 'gemini' ? 'google' : job.runner === 'grok' ? 'xai' : job.runner === 'antigravity' ? 'antigravity' : job.runner === 'muse' ? 'meta' : 'anthropic';
  // #5977: a Qwen agent runs the model its account names (the supervisor ignores the job's model for it).
  /* #7206: a vendor agent the same: the supervisor runs the model its vendor account names. */
  { const v = require('./anthropiccompat').vendorOf(jobProvider(job));
    if (v) return { refused: { outcome: OUTCOME.REFUSED, because: `${spoken} is on ${v.name}, which runs the model its ${v.name} account names; change the model on the account instead` } }; }
  if (jobProvider(job) === 'alibaba') {
    return { refused: { outcome: OUTCOME.REFUSED, because: `${spoken} is on Qwen, which runs the model its Qwen account names; change the model on the account instead` } };
  }
  // #3939: before the Claude arm in setModel, which would otherwise write a Claude model into a Muse job.
  if (agentProvider === 'meta') return { refused: { outcome: OUTCOME.REFUSED, because: REFUSE_MUSE_MODEL } };
  return { clean, spoken, job, agentProvider };
}

/* kosmos#9374: point an agent's launch job at another runner program, every other field kept (read through readJob
   and written by rewriteAgentJob, as setModel does). The supervisor runs the program its job names, and a restart
   reloads the job as written, so this is what moves an agent off a person's older Codex onto the pinned one. Refused,
   with nothing written, for an agent setModel refuses (not started by Kosmos, Qwen, a vendor account, Muse), for a
   job whose runner is not `runner`, and for a path that is not absolute. { outcome, because, unchanged? }. */
function setRunnerBin(name, bin, opts) {
  const platform = opts && opts.platform;
  const t = modelTarget(name, platform);
  if (t.refused) return t.refused;
  const { clean, spoken, job } = t;
  const want = (opts && opts.runner) || 'codex';
  if (job.runner !== want) return { outcome: OUTCOME.REFUSED, because: `${spoken} does not run on ${want}, so its runner was not changed` };
  if (typeof bin !== 'string' || !path.isAbsolute(bin)) return { outcome: OUTCOME.REFUSED, because: 'the runner path is not absolute, so nothing was changed' };
  // Already there (a retry after a refused restart): nothing to write, and the caller may go on.
  if (job.claude === bin) return { outcome: OUTCOME.CREATED, because: null, unchanged: true };
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: bin, tmux: job.tmux, model: job.model, configDir: job.configDir, runner: job.runner,
  }, platform);
  if (unwritten) return unwritten;
  return { outcome: OUTCOME.CREATED, because: null };
}

/* kosmos#8666: what `kosmos agent model "<name>"` lists. { ok: false, because } when no model can be chosen (setModel's
   own refusal). Otherwise { ok: true, provider, set, kind, models?, vendorLabel?, accountDir? }: `set` is the model its
   job starts it on ('' for the runner's own default); kind 'menu' is Claude's list, less any model the company policy
   does not allow; 'account' is OpenAI's, which the route reads from the agent's own account (accountDir), as the board's
   picker does; 'free' is Gemini's and Grok's, which take any model id (Kosmos has no list of theirs). */
function modelChoices(name, opts) {
  const t = modelTarget(name, opts && opts.platform);
  if (t.refused) return { ok: false, because: t.refused.because };
  const { job, agentProvider } = t;
  const set = typeof job.model === 'string' ? job.model : '';
  if (agentProvider === 'openai') return { ok: true, provider: 'openai', set, kind: 'account', accountDir: job.configDir || null };
  if (agentProvider === 'google' || agentProvider === 'xai' || agentProvider === 'antigravity') {
    return { ok: true, provider: agentProvider, set, kind: 'free', vendorLabel: agentProvider === 'xai' ? 'Grok' : 'Gemini' };
  }
  const models = modelsFor('anthropic').filter((m) => policyAllows('anthropic', m.key).ok)
    .map((m) => ({ key: m.key, label: m.label, arg: m.arg }));
  return { ok: true, provider: 'anthropic', set, kind: 'menu', models };
}

function setModel(name, modelKey, opts) {
  const platform = opts && opts.platform;
  const t = modelTarget(name, platform);
  if (t.refused) return t.refused;
  const { clean, spoken, job, agentProvider } = t;
  let m;
  if (agentProvider === 'openai' || agentProvider === 'google' || agentProvider === 'xai' || agentProvider === 'antigravity') {
    /* #2140/#3296/#3391: OpenAI, Gemini and Grok models are FREE-FORM ids, not
       entries in the static MODELS list, so key===arg===the model id. An EMPTY key is
       the provider's own default -- codex/gemini/grok pick their own (the gemini
       supervisor arm pins gemini-2.5-flash, the grok arm pins grok-4.6, when the model
       slot is empty) -- and writes an empty model slot. A non-empty id is
       sanity-bounded here; where a live "this account can run it" check exists (OpenAI)
       it is async at the server route. */
    const vendorLabel = agentProvider === 'openai' ? 'OpenAI' : agentProvider === 'google' ? 'Gemini' : agentProvider === 'antigravity' ? 'Gemini' : 'Grok';
    const id = String(modelKey == null ? '' : modelKey).trim();
    if (id !== '') {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) {
        return { outcome: OUTCOME.REFUSED, because: `that is not a valid ${vendorLabel} model name` };
      }
      /* Cross-vendor guard (same as the create path): a Claude model key is
         never an OpenAI or Gemini model, refused here without a network call. */
      const claudeMdl = modelsFor('anthropic').find((x) => x.key === id || x.arg === id);
      if (claudeMdl) {
        return { outcome: OUTCOME.REFUSED, because: `${claudeMdl.label} is a Claude model, not one ${vendorLabel} runs, so ${spoken} cannot use it` };
      }
    }
    /* label is user-facing: the change-model route reports "${label} it is." An
       empty (auto) choice must read as a real phrase, not "null it is." */
    m = { key: id, arg: id, provider: agentProvider, label: id || `${vendorLabel}'s default` };
  } else {
    m = modelFor(agentProvider, modelKey);
    if (!m) {
      /* ⚠️ THREE DIFFERENT REFUSALS, because they send a person three places.
         The blanket "OpenAI picks its own model for now" that stood here was
         true while this list had one vendor in it (#245 v1) and becomes FALSE
         the day OpenAI rows are added -- and nothing would have caught it,
         because it is a sentence rather than a check. Scoped to the provider,
         the right refusal falls out of the data instead of being remembered. */
      const elsewhere = MODELS.find((x) => x.key === String(modelKey));
      return {
        outcome: OUTCOME.REFUSED,
        because: elsewhere
          ? `${elsewhere.label} is not a model ${agentProvider === 'openai' ? 'OpenAI' : 'Anthropic'} runs, so ${spoken} cannot use it`
          : pickModelWords(agentProvider),
      };
    }
  }

  /* #5534: switching onto a model the company policy does not allow is refused like creating an agent on it. */
  {
    // The one definition (policyAllows): an empty choice is the runner's own pick, pinned for Gemini and Grok.
    const allowed = policyAllows(agentProvider, m.key || m.arg || '');
    if (!allowed.ok) return { outcome: OUTCOME.REFUSED, because: allowed.because };
  }
  const unwritten = rewriteAgentJob(clean, spoken, {
    runnerBin: codexRunnerForSwitch(job, platform), tmux: job.tmux, model: m.arg, configDir: job.configDir,
    runner: job.runner,
  }, platform);
  if (unwritten) return unwritten;
  return { outcome: OUTCOME.CREATED, because: null, model: m };
}

/* kosmos#9421: the runner a model switch writes into a Codex agent's job. The switch restarts the agent, and the
   supervisor runs the program its job names, so a job left naming a person's older Codex came back on it after the pin
   was installed beside it (measured 2026-11-29: a switch to gpt-6-astra was refused, "requires a newer version of
   Codex"). It moves the job onto the managed Codex in that case only: the job's own Codex is not the managed one and its
   version reads OLDER than the installed pin, and resolveBin answers the managed Codex present, not stale, an absolute
   path, with nothing installing. Stricter than binPaths (a new agent), which takes resolveBin's answer as it comes: a
   working agent on a person's Codex at or past the pin, or one whose version cannot be read, keeps its own.
   It moves on ANY model switch, not only to a model that Codex refuses as the restart sweep's legacyPassOnce does: the
   switch restarts the agent anyway, so the move costs nothing. Not on Windows, where Kosmos never
   installs a Codex beside a person's own (the resolveBin rung is Mac and Linux): the guard reads `platform`, and the
   pin is read for the host. */
function codexRunnerForSwitch(job, platform) {
  const plat = platform || process.platform;
  if (!job || job.runner !== 'codex' || plat === 'win32') return job && job.claude;
  try {
    // One test of "the pin is ready", shared with the restart sweep: present, not stale, nothing installing.
    // Required here, not at the top: only a Codex job's switch needs it. A failed require keeps the job's path.
    const pin = require('./runnerrestart').pinnedState(runners);
    if (!pin || job.claude === pin.bin) return job.claude;
    // Only an absolute path is read for a version, as the sweep does: a bare name would resolve against the board's
    // own folder. A relative job keeps its path.
    if (typeof job.claude !== 'string' || !path.isAbsolute(job.claude)) return job.claude;
    const theirs = runners.legacyCodexVersion(job.claude);
    if (theirs && runners.olderVersion(theirs, pin.version)) return pin.bin;
  } catch { /* keep the job's own path */ }
  return job.claude;
}

/**
 * Where the ONE supervisor lives, and how it gets there.
 *
 * ⚠️ It used to be GENERATED PER AGENT: each got its own 151-line copy under
 * its own folder. Every defect in it therefore shipped as many times as there
 * were agents, and every fix reached only the agents created afterwards — the
 * ones already on the machine kept their copy of the bug forever. It also could
 * not be reviewed once; it was reviewed per generation, which is how six
 * separate defects got into it in a single afternoon.
 *
 * ⚠️ INSTALLED, not referenced in place. The job could have pointed at
 * `bin/agent-supervisor.sh` inside this checkout, which is one fewer moving
 * part — but then moving or deleting the repository breaks every agent on the
 * machine at their next login, silently, long after whoever moved it has
 * forgotten. So it is copied to a stable location outside the checkout, and
 * refreshed on every creation so a change reaches the agents that already
 * exist too.
 */
function supervisorSource() {
  return path.join(__dirname, '..', 'bin', 'agent-supervisor.sh');
}

function supervisorPath() {
  return path.join(supportDir(), 'bin', 'agent-supervisor.sh');
}

/* The codex notify bridge (#245): installed beside the supervisor, by the
   same refresh, for the same reason — one copy, every agent, every fix
   reaching agents made long ago at their next start. */
/**
 * Whether the SERVER's environment names a codex home, so its idea of "the
 * default" is not the one a launchd job would resolve (#1600).
 *
 * 🛑 BOTH VARIABLES, because `codexupdate.defaultHome()` honours both and this
 * exists to answer "could the server and the agent disagree?". `homeIsNamed()`
 * answers a narrower question (did an OPERATOR name one, via Kosmos's own
 * variable) and is composed here rather than duplicated.
 */
function codexHomeOverridden() {
  return require('./codexupdate').homeIsNamed()
    || (typeof process.env.CODEX_HOME === 'string' && process.env.CODEX_HOME !== '');
}

/** The one CODEX_HOME resolution, shared by the trust write and the
    connected-check so the two cannot look in different homes.
    🛑 DELEGATES rather than restating the rule (#1337). FOUR copies of this
    derivation existed and they DISAGREED: only codexupdate's honoured
    `CODEX_HOME`, which is codex's OWN documented variable. With it set, the
    trust entry went to `~/.codex` while codex read `$CODEX_HOME`, so an agent
    started and then stopped at the trust prompt - the exact failure #245 and
    #1332 exist to prevent, and a silent one. Keep this a call. */
function codexHomeDir() {
  return codexupdate.defaultHome();
}

// 🛑 #2129 (the update wedge, codex arm). A DEFAULT-account OpenAI agent launches
// with NO CODEX_HOME, so codex reads ~/.codex. But codexHomeDir()/defaultHome()
// honours the ENGINE's CODEX_HOME, which the board inherits from the app's launch
// env -- so on a used machine a default-account codex write (trust, untrust, notice)
// landed where the engine's codex reads, not where the agent's does. Same divergence
// as the Claude arm, same "same for OpenAI/Codex" symptom. This resolves the codex
// home a no-CODEX_HOME agent reads, SKIPPING the engine's CODEX_HOME. The
// AGENT_WORKFORCE_* seams stay honoured so a sandbox redirects both sides together.
function defaultAgentCodexHome() {
  return process.env.AGENT_WORKFORCE_CODEX_HOME
    || path.join(process.env.AGENT_WORKFORCE_HOME || os.homedir(), '.codex');
}

/* #3296: the DEFAULT-account Gemini home, the exact sibling of
   defaultAgentCodexHome. A default-account Gemini agent (a launch job with a null
   configDir) records its session under this home; the status reader resolves it
   the same way readCodexSession resolves the codex one (job.configDir || this).
   Mirrors geminisession.HOME()'s default/AGENT_WORKFORCE_GEMINI_HOME branches --
   the .gemini STORAGE dir, which is where the CLI writes projects.json + tmp/. The
   GEMINI_CLI_HOME-appends-.gemini branch geminisession.HOME() also carries is not
   duplicated here: a default agent uses the standard ~/.gemini, exactly as
   defaultAgentCodexHome uses ~/.codex rather than honouring CODEX_HOME. */
function defaultAgentGeminiHome() {
  return process.env.AGENT_WORKFORCE_GEMINI_HOME
    || path.join(process.env.AGENT_WORKFORCE_HOME || os.homedir(), '.gemini');
}

/* #3296 accounts slice: the CLI's STORAGE home for a gemini agent -- where its
   settings.json / projects.json / sessions live, the dir the birth write targets
   and readGeminiSession reads. This is the ONE place the Gemini asymmetry lives:
   a PER-ACCOUNT gemini agent's configDir is its account dir (~/.gemini-<label>) ==
   the GEMINI_CLI_HOME value, and the real CLI writes to a `.gemini` subdir BELOW
   that root (geminisession.HOME() appends `.gemini` to GEMINI_CLI_HOME for the same
   reason). So the storage home is `<configDir>/.gemini`. A DEFAULT-account agent
   (configDir null) keeps ~/.gemini directly (defaultAgentGeminiHome), which already
   IS the storage dir -- the default piggybacks on the CLI's native ~/.gemini rather
   than a nested root. geminiaccounts, the plist (GEMINI_CLI_HOME = configDir), and
   readPlistJob all stay symmetric with grok because this one append is confined
   here; both storage consumers (this and readGeminiSession) call through it. */
function geminiStorageHome(configDir) {
  return configDir ? path.join(configDir, '.gemini') : defaultAgentGeminiHome();
}

/* #3391: the DEFAULT-account Grok home, the exact sibling of defaultAgentGeminiHome
   and structurally identical to it -- it appends the runner's dir name (.grok) to the
   home base, exactly as defaultAgentGeminiHome appends .gemini. A default-account Grok
   agent (a launch job with a null configDir) records its session under this home; the
   status reader resolves it the same way readGrokSession does (job.configDir || this).
   The operator's own GROK_HOME is deliberately NOT honoured here, exactly as
   defaultAgentGeminiHome ignores GEMINI_CLI_HOME and defaultAgentCodexHome uses ~/.codex
   over CODEX_HOME -- a DEFAULT-account agent is pinned to the standard home the board
   knows, and a per-account home is carried by job.configDir, not this.
   ⚠️ The GROK_HOME-vs-GEMINI_CLI_HOME asymmetry (GROK_HOME is read VERBATIM as the
   storage root by groksession.HOME(), while GEMINI_CLI_HOME gets .gemini appended by
   geminisession.HOME()) is a property of the SESSION READERS, NOT of these default
   helpers -- it does not distinguish this helper from its gemini sibling. */
function defaultAgentGrokHome() {
  return process.env.AGENT_WORKFORCE_GROK_HOME
    || path.join(process.env.AGENT_WORKFORCE_HOME || os.homedir(), '.grok');
}

/**
 * Render a filesystem path as the QUOTED KEY STRING for a `[projects.<key>]`
 * heading in codex's config.toml, choosing a form that is valid TOML and parses
 * back to the exact same path.
 *
 * #3439: on Windows canonicalOnDisk returns a backslash path like
 * `C:\Users\example\work\workers\marcus`. Placed raw inside `[projects."..."]`,
 * the `\U` and `\u` sequences are read by TOML as (invalid) unicode escapes, so
 * codex fails to load the WHOLE config.toml and every turn dies at load, before
 * auth or network. macOS paths use forward slashes and never trip this, which is
 * why it is Windows-only.
 *
 * The fix, VERIFIED against real codex on Windows: emit a backslash path as a
 * TOML LITERAL string (single quotes), where the content is VERBATIM and needs
 * no escaping -- `[projects.'C:\Users\...\marcus']`. codex then loads the config
 * and the agent replies. We do NOT convert backslashes to forward slashes:
 * codex looks a project up by its own canonicalize() output, a backslash path on
 * Windows, so the PARSED key must stay the exact backslash path; a literal
 * string preserves it byte-for-byte.
 *
 * A POSIX/macOS path (no backslash) keeps the existing double-quoted BASIC
 * string, so its output is byte-for-byte what it always was and needs no
 * migration. A path that contains a single quote cannot go in a literal string
 * (TOML literals have no escape for one), so a backslash path that also holds a
 * single quote (rare on Windows) falls back to a double-quoted basic string with
 * backslash and double-quote escaped, which is also valid TOML.
 */
function tomlProjectKeyString(pathStr) {
  const s = String(pathStr);
  if (s.includes('\\') && !s.includes("'")) return `'${s}'`;
  if (s.includes('\\')) return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return `"${s.replace(/"/g, '\\"')}"`;
}

/* #5434 slice 16: flush a staged file (written by path) before it is renamed into place. Throws on a real flush
   failure (securewrite.flushOrThrow; "cannot flush" on this file system is not one). */
function flushStaged(p) {
  let fd;
  try { fd = fs.openSync(p, 'r+'); }
  catch (e) {
    // On Windows a scanner briefly holding the fresh copy can refuse the open: that is "cannot flush", as
    // flushOrThrow treats EPERM there, not a reason to refuse the install (review 1).
    if (process.platform === 'win32' && e && (e.code === 'EPERM' || e.code === 'EBUSY')) return;
    throw e;
  }
  let pending = null;
  try { require('./securewrite').flushOrThrow(fd); } catch (e) { pending = e; throw e; }
  finally { try { fs.closeSync(fd); } catch (e) { if (!pending) throw e; } }
}

/**
 * Trust an agent's folder for the codex runner, the way the Yes button on
 * codex's own trust dialog would. MEASURED (#245): the bypass flag does
 * not skip the dialog; only this config entry does. Append-only, once,
 * into the same CODEX_HOME codexsession.js reads. Shared by creation and
 * the provider switch, one definition.
 */
/* kosmos#9419: where a default-account agent's folder trust must ALSO go into the person's own ~/.codex. Only Windows:
   there each `codex exec` turn runs with CODEX_HOME set to the account home itself (win32codexsup.js, win32launch
   childEnv), and a turn without autonomy may lean on the project's trust level. On a Mac and on Linux every Kosmos
   Codex agent boots a private home (#4592, bin/agent-supervisor.sh), and the supervisor writes the trust entry THERE
   at every launch, so a write into the person's file never helps the agent: it only added a line to their own Codex
   setup for every agent ever made (#1414). Entries already written stay (removing lines from someone's config is its
   own decision); forgetCodexFolder still takes back the ones Kosmos wrote. */
function personCodexTrustNeeded() { return process.platform === 'win32'; }
/* kosmos#9419: true when a trust write for (home, agentDefaultAccount) would land in the person's own default Codex home
   where it is not needed, so it is not made. One test for every caller, so a caller that reports what it wrote (the
   trust route below) and the writer cannot disagree. */
function personCodexHomeSkipped(home, agentDefaultAccount) {
  if (personCodexTrustNeeded()) return false;
  const codexHome = path.resolve(home || (agentDefaultAccount ? defaultAgentCodexHome() : codexHomeDir()));
  /* kosmos#9429: the person's Codex home has two spellings: ~/.codex (defaultAgentCodexHome), and, when the board's own
     environment carries CODEX_HOME, that folder (codexHomeDir; openaiaccounts lists it as the default account's).
     A set one is usually the person's (it comes from the launch environment); a board started from an agent's own pane
     would carry that agent's private home instead (review 1), and skipping that write is harmless, since the
     supervisor writes each private home's trust itself. A Kosmos-made account home is skipped only if it is that folder. */
  return [defaultAgentCodexHome(), codexHomeDir()].some((h) => codexHome === path.resolve(h));
}

function trustCodexFolder(dir, home, agentDefaultAccount) {
  // The account's own home when the agent runs on one (#540): codex reads
  // config.toml from CODEX_HOME, so the trust must be written where the
  // agent will look, not where the default account keeps its list.
  // #2129: for a DEFAULT-account agent (no home), that is ~/.codex -- NOT the
  // engine's own CODEX_HOME, which codexHomeDir() would follow.
  const codexHome = home || (agentDefaultAccount ? defaultAgentCodexHome() : codexHomeDir());
  /* kosmos#9419: never the person's own default Codex home off Windows, however a caller names it (a default-account
     create passes no home; a switch passes that account's folder, which is this same ~/.codex). The supervisor's write
     into an agent's private home is a different path and is never stopped here. */
  if (personCodexHomeSkipped(home, agentDefaultAccount)) return false;   // nothing written here (kosmos#10032 review 5)
  const cfg = path.join(codexHome, 'config.toml');
  /* #5434 slice 8: the read and the append run under the lock forgetCodexFolder takes on the
     same file, so an append cannot land between a forget's read and its rename and be lost
     (that was a new agent left untrusted, blocked on codex's trust dialog, #245). The folder is
     made first so the lock always has somewhere to live; a folder that cannot be made throws
     here as the append used to. Lock busy throws a sentence; every caller catches.
     An entry already present answers before any of that, unlocked, as it always did, so a
     re-trust that changes nothing never waits on the lock or fails on it (review 1). The locked
     write checks again. */
  const key = codexTrustKey(dir);
  let seen = '';
  try { seen = fs.readFileSync(cfg, 'utf8'); } catch { /* first entry ever */ }
  if (seen.includes(key)) return false;   // already there: nothing written (kosmos#10032 review 4 reads this)
  // kosmos#10803 slice 2: a test board never writes this computer's own Codex config (engine/testboardhome.js).
  if (require('./testboardhome').reachesRealHome(cfg)) throw new Error(require('./testboardhome').refusal('the Codex settings', 'codex'));
  fs.mkdirSync(codexHome, { recursive: true });
  const locked = require('./filelock').withFileLock(cfg, () => appendCodexTrust(cfg, key), {
    busy: 'another Kosmos change to the codex config did not finish in time, so the folder trust was not written',
    cannotAccess: 'we could not get exclusive access to the codex config, so the folder trust was not written',
  });
  if (!locked.ok) throw new Error(locked.because);
  return locked.value !== false;   // false only when the locked check found it there first
}

/* The heading trustCodexFolder writes for `dir`. */
function codexTrustKey(dir) {
  // #2129/#5: key on the ON-DISK canonical spelling, which is what codex looks
  // up (std::fs::canonicalize resolves its cwd to the stored case), NOT the raw
  // `dir` the code hands us (workersDir hardcodes lowercase 'work'). On a fresh
  // macOS user where the on-disk dir is '~/Work', the raw-cased key we used to
  // write never matched codex's capital-cased lookup and the trust menu fired.
  // See trust.js canonicalOnDisk (realpathSync alone does NOT case-fold on macOS).
  // #3439: render the key with tomlProjectKeyString so a Windows backslash path
  // becomes a valid TOML literal-string key (raw `\U`/`\u` made codex fail to
  // load config.toml at all). A POSIX path keeps its double-quoted form, so
  // macOS output is byte-identical.
  return `[projects.${tomlProjectKeyString(require('./trust').canonicalOnDisk(dir))}]`;
}

/* trustCodexFolder's write, run under its lock. */
function appendCodexTrust(cfg, key) {
  let text = '';
  try { text = fs.readFileSync(cfg, 'utf8'); } catch { /* first entry ever */ }
  if (text.includes(key)) return false;
  /* #5434 slice 8: still an APPEND, now flushed (#5431). Not a whole rewrite through writeSecret
     like the forget: codex writes this file itself (its trust dialog, its model choice) and does
     not take our lock, and an append cannot lose a codex edit made between our read and our
     write, where a rename would. A first-ever append created the file, so its folder is flushed
     too (POSIX only, best effort). A failed flush throws, as a failed append always did.
     A file this append creates is 0600, the default forgetCodexFolder already uses for this file:
     it sits beside auth.json (review 1; it was the umask's, usually 0644). An existing file keeps
     its mode, since 'a' never changes it. */
  const created = !fs.existsSync(cfg);
  const securewrite = require('./securewrite');
  const fd = fs.openSync(cfg, 'a', 0o600);
  try {
    fs.writeSync(fd, `${text && !text.endsWith('\n') ? '\n' : ''}${key}\ntrust_level = "trusted"\n`);
    securewrite.flushOrThrow(fd);
  } finally { fs.closeSync(fd); }
  if (created) securewrite.syncDir(path.dirname(cfg));
}

/**
 * The inverse of `trustCodexFolder`, and it did not exist (#1414).
 *
 * 🛑 EVERY OPENAI AGENT CREATED, ADOPTED OR SWITCHED APPENDED A TRUST ENTRY TO
 * THE PERSON'S REAL `~/.codex/config.toml`, AND NOTHING EVER TOOK ONE BACK.
 * `engine/trust.js` manages the CLAUDE side and mentions codex zero times, so
 * `remove()` reported "took back the folder trust" truthfully about a
 * different file while this one accumulated. Measured on the operator's own
 * machine: entries were still there for directories that no longer existed.
 *
 * ⚠️ IT REMOVES ONLY A BLOCK THAT STILL LOOKS EXACTLY LIKE WHAT WE APPENDED.
 * If a person changed the trust level or added keys under that heading, their
 * edit is theirs and this leaves it, answering `edited` so the caller can say
 * so rather than silently doing nothing.
 *
 * 🔑 THE LIMIT, NAMED RATHER THAN HIDDEN: this is a CONTENT match, not a
 * PROVENANCE record. `trustCodexFolder` is a no-op when the key already
 * exists, so an entry Kosmos FOUND is indistinguishable from one it WROTE. A
 * person who had trusted the same folder themselves, in exactly this form,
 * would have that line removed. The exact alternative is a written record like
 * trust.js's `recordWrite`; this is the smaller change and that is its cost.
 *
 * 📌 Written whole and renamed into place, never appended to: a config file
 * half-rewritten by an interrupted removal is worse than one entry too many.
 */
function forgetCodexFolder(dir, home, agentDefaultAccount) {
  // #2129: mirror trustCodexFolder's default-account resolution so the untrust
  // removes the entry from the SAME home the create-time trust wrote it to
  // (~/.codex for a default agent), not the engine's CODEX_HOME.
  const codexHome = home || (agentDefaultAccount ? defaultAgentCodexHome() : codexHomeDir());
  const cfg = path.join(codexHome, 'config.toml');
  /* #5434 slice 8: the read, the edit and the rename run under the lock trustCodexFolder takes
     on the same file, so a trust append cannot land between them and be lost. As trust.js's
     withWriteLock does, it runs unlocked when the codex folder does not exist, so the read's own
     honest answer ("no codex config") is not masked by the lock's ENOENT; with no folder there
     is nothing to lose. It does not stop codex itself, which writes this file without our lock. */
  let folderExists = false;
  try { folderExists = fs.statSync(path.dirname(cfg)).isDirectory(); } catch { folderExists = false; }
  if (!folderExists) return forgetCodexTrust(cfg, dir);
  const locked = require('./filelock').withFileLock(cfg, () => forgetCodexTrust(cfg, dir), {
    busy: 'another Kosmos change to the codex config did not finish in time, so the folder trust was not taken back',
    cannotAccess: 'we could not get exclusive access to the codex config, so the folder trust was not taken back',
  });
  if (locked.ok) return locked.value;
  /* The folder went between the stat and the lock (the lock's mkdir then fails): there is no
     config left to change, so answer that rather than a lock failure (review 2). */
  let stillThere = false;
  try { stillThere = fs.statSync(path.dirname(cfg)).isDirectory(); } catch { stillThere = false; }
  return stillThere
    ? { ok: false, removed: false, because: locked.because }
    : { ok: true, removed: false, because: 'there is no codex config to change' };
}

/* forgetCodexFolder's read, edit and write, run under its lock. */
function forgetCodexTrust(cfg, dir) {
  let text;
  try { text = fs.readFileSync(cfg, 'utf8'); }
  catch { return { ok: true, removed: false, because: 'there is no codex config to change' }; }
  // #2129/#5: match BOTH spellings of the folder -- the ON-DISK canonical one
  // trustCodexFolder now writes (canonicalOnDisk, resolved when the folder exists,
  // which it does at every normal removal since remove.js deletes nothing on disk),
  // AND the raw path. The raw covers an entry an OLDER build wrote before this
  // change (migration cleanup) and the fallback spelling. Removing whichever block
  // is present cleans up the normal case, migrates an old raw-keyed entry, and
  // cannot strand a spelling we can still name.
  // ⚠️ THE ONE CASE WE CANNOT RECOVER, stated rather than hidden: a native-cased
  // entry whose worker folder was MANUALLY DELETED before the agent was removed --
  // canonicalOnDisk can no longer read the stored case, so the raw fallback will
  // not match the capital entry, and it is left (inert, pointing at a folder that
  // is gone). The honest alternative is trust.js's recordWrite provenance; this
  // stays the content-match tradeoff the docblock above names.
  const trust = require('./trust');
  const canon = trust.canonicalOnDisk(dir);
  const raw = path.resolve(String(dir));
  const spellings = canon === raw ? [canon] : [canon, raw];
  // #3439: for each spelling, look for EVERY rendering the key could have on
  // disk: (1) the new single-quoted TOML literal trustCodexFolder writes now for
  // a Windows path, (2) the double-quoted BASIC form -- which is the existing,
  // unchanged Mac key for a POSIX path, and (3) the OLD RAW double-quoted form a
  // buggy Windows build wrote before this fix, so a config.toml that build
  // corrupted gets cleaned on removal (migration). On a POSIX path (no backslash,
  // no quote) all three collapse to the one existing key, so Mac behaviour is
  // unchanged.
  const keys = [];
  const add = (k) => { if (!keys.includes(k)) keys.push(k); };
  for (const spelling of spellings) {
    add(`[projects.${tomlProjectKeyString(spelling)}]`); // new canonical rendering
    add(`[projects."${spelling}"]`); // old raw double-quoted (migration); also the existing POSIX key
    add(`[projects."${spelling.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`); // double-quoted escaped, if ever written
  }
  let removed = false;
  let handEdited = false;
  for (const key of keys) {
    if (!text.includes(key)) continue;
    /* The exact two lines `trustCodexFolder` writes. A String pattern, not a
       RegExp: a folder path can contain characters a regex would read as syntax,
       and this must match literally or not at all. */
    const block = `${key}
trust_level = "trusted"
`;
    if (!text.includes(block)) { handEdited = true; continue; } // changed by hand: leave theirs
    /* 🛑 TIDY ONLY THE SEAM THE REMOVAL LEAVES, NEVER THE WHOLE DOCUMENT
       (PigeonPete, cross-review). A global `.replace(/\n{3,}/,'\n\n')` once
       reformatted the person's OWN tables; the removal's job is to take back OUR
       two lines and touch nothing else -- only the join it leaves is ours. */
    const at = text.indexOf(block);
    const before = text.slice(0, at);
    const after = text.slice(at + block.length);
    const lead = /\n*$/.exec(before)[0];
    const trail = /^\n*/.exec(after)[0];
    const joined = lead + trail;
    const tidy = joined.length > 2 ? '\n\n' : joined;
    text = before.slice(0, before.length - lead.length) + tidy + after.slice(trail.length);
    removed = true;
  }
  if (!removed) {
    return handEdited
      ? { ok: false, removed: false, because: 'that folder\'s trust entry was changed by hand, so it was left alone' }
      : { ok: true, removed: false, because: 'no entry for that folder' };
  }
  const next = text;
  /* 🛑 THE RENAME CARRIES THE TEMP FILE'S MODE, NOT THE TARGET'S, AND THIS
     REALLY HAPPENED. Caught in cross-review after the first version of this
     function had already run against the operator's own `~/.codex/config.toml`
     and left it 644 where it had been 600. The file sits beside `auth.json` in
     a directory whose whole point is credentials, and nothing about the
     operation the person asked for ("remove this agent") implies widening who
     can read their config.
     ⚠️ The default when the mode cannot be read is 0600, NOT the process
     umask: this file's neighbours are private, so the conservative guess is
     the private one. */
  let mode = 0o600;
  try { mode = fs.statSync(cfg).mode & 0o777; } catch { mode = 0o600; }
  /* #5434 slice 7: saved through securewrite, so the temp is flushed before the rename and the folder
     after it (the folder on POSIX only; Windows has no folder flush), and a crash cannot leave the config at full length but zero-filled (#5431). It keeps
     what this writer had: the temp is born no looser than `mode` (created at `mode` less the
     umask, #1797: no window where the whole config sits world-readable), then set to `mode` on the
     fd, best effort. It adds what this writer lacked:
     the temp is created `wx` under a unique name (the old fixed `.tmp-<pid>` followed a link planted
     there), and only a temp this save created is ever unlinked.
     The old reason for keeping this off securewrite (#1797: its "nothing legitimately symlinks this"
     premise is false for the person's own config.toml) was about `refuseSymlinkTarget`, which runs
     only in the in-place fallback. `atomicOnly` never takes that fallback: a config.toml that is a
     link is replaced by a regular file by the rename, exactly as the old writeFileSync+rename did.
     `ownTempsOnly`: this is the person's folder, so only this file's own dead temps are reaped (the
     one delete path this adds there; see engine/trust.js saveConfig). The old `.tmp-<pid>` leftovers
     are not reaped. */
  try {
    require('./securewrite').writeSecret(cfg, next, mode, { atomicOnly: true, ownTempsOnly: true });
  } catch {
    return { ok: false, removed: false, because: 'we could not update the codex config' };
  }
  // #2129/#5: if the OTHER spelling's block was present but hand-edited, we removed
  // the clean one and (correctly) left theirs -- say so rather than reporting a
  // plain "took it back" that hides the residue.
  return { ok: true, removed: true, because: handEdited ? 'one entry for that folder had been changed by hand, so it was left alone; the rest was taken back' : null };
}

/**
 * Stop codex's update notice from BLOCKING a new agent's first launch (#1315).
 *
 * 🛑 MEASURED, AND IT IS THE SHIP-BLOCKER. A codex agent created today reaches a
 * prompt before it can do anything:
 *
 *     ✨ Update available! 0.149.1 -> 0.150.1
 *     › 1. Update now   2. Skip   3. Skip until next version
 *       Press enter to continue
 *
 * Nothing presses a key for it, so the agent never takes a turn. **And the board
 * cannot see it**: `classify()` reads that pane as `unknown`, the same word it
 * uses for an agent that is merely quiet, because the codex markers are
 * question-shaped and this prompt is not a question.
 *
 * ⭐ THE OTHER TWO FIRST-RUN PROMPTS ARE ALREADY HANDLED, which is why this one
 * is the whole remaining gap: sign-in, because the default account's `~/.codex`
 * carries the credential; and directory trust, by `trustCodexFolder` above. I
 * reported both as blockers before checking, and both were already closed.
 *
 * ✅ PROVEN END TO END with a control. Same home, same folder, same flags:
 *     dismissed_version = null           -> blocking prompt, agent stuck
 *     dismissed_version = latest_version -> a non-blocking BANNER, agent lands on
 *                                           "Ask Codex to do anything" and did
 *                                           real work with ZERO keypresses
 *                                           (wrote proof.txt, checked on disk)
 *
 * ⚠️ RESIDUAL, STATED RATHER THAN DISCOVERED LATER: this dismisses the version
 * that is current AT CREATION. When OpenAI ships the next release,
 * `latest_version` moves, the dismissal no longer matches, and an EXISTING agent
 * meets the prompt again on its next restart. The durable fix is to dismiss at
 * LAUNCH rather than at creation; this closes the case that blocks shipping
 * today and does not close the class.
 *
 * ⚠️ AND IT NEVER INVENTS A VERSION. If `version.json` is absent or unreadable we
 * do nothing: dismissing a version codex has not told us about would be writing a
 * guess into somebody's config.
 */
function dismissCodexUpdateNotice(home, agentDefaultAccount) {
  /* 🔑 DELEGATED, NOT COPIED (#1315). This is also called from the LAUNCH path by
     `bin/codex-dismiss-update.js`, so the rule lives in one dependency-free
     module both can reach. Creation dismisses the version current when the agent
     is made; launch dismisses whatever is current each time it starts, which is
     what closes the case of an EXISTING agent meeting a NEW release. */
  // #2129: default-account agent reads ~/.codex, not the engine's CODEX_HOME.
  return codexupdate.dismissUpdateNotice(home || (agentDefaultAccount ? defaultAgentCodexHome() : codexHomeDir()));
}

function bridgeSource() {
  return path.join(__dirname, '..', 'bin', 'codex-report-bridge.js');
}

function bridgePath() {
  return path.join(supportDir(), 'bin', 'codex-report-bridge.js');
}

/* #3296: the gemini report bridge, the exact sibling of the codex pair above and
   for the same #731 reason. `path.join(__dirname, '..', 'bin', ...)` is the form
   bundle.contents.test.js scans for, so this file resolving the bridge THROUGH this
   helper is what makes the #731 guard require the bundle build to ship it -- an
   earlier draft baked the path with `path.resolve`, which the guard's regex does not
   match, so a served bundle would have carried no gemini bridge and every gemini
   agent's self-report would have silently pointed at a missing file. installSupervisor
   copies source -> path (supportDir) on every refresh, so the birth write bakes the
   STABLE supportDir location rather than the app tree, matching how codex's bridge
   survives an app-tree move. */
function geminiBridgeSource() {
  return path.join(__dirname, '..', 'bin', 'gemini-report-bridge.js');
}

function geminiBridgePath() {
  return path.join(supportDir(), 'bin', 'gemini-report-bridge.js');
}

/* #3391: the grok report bridge, the exact sibling of the codex/gemini pairs above
   and for the same #731 reason. `path.join(__dirname, '..', 'bin', ...)` is the form
   bundle.contents.test.js scans for, so resolving the bridge THROUGH this helper is
   what makes the #731 guard require the bundle build to ship it (a `path.resolve`
   form would evade the guard and a served bundle would carry no grok bridge, so every
   grok agent's self-report would silently point at a missing file). installSupervisor
   copies source -> path (supportDir) on every refresh, so the birth write bakes the
   STABLE supportDir location rather than the app tree, matching how codex's and
   gemini's bridges survive an app-tree move. */
function grokBridgeSource() {
  return path.join(__dirname, '..', 'bin', 'grok-report-bridge.js');
}

function grokBridgePath() {
  return path.join(supportDir(), 'bin', 'grok-report-bridge.js');
}

/* #4043: the Antigravity report bridge, the sibling of the pairs above and for the same #731
   reason (the `path.join(__dirname, '..', 'bin', ...)` form is what the bundle guard scans for).
   installSupervisor copies it to supportDir()/bin, beside the supervisor, which points each agy
   agent's hooks at that copy before every launch (engine/agyhooks.js). */
function agyBridgeSource() {
  return path.join(__dirname, '..', 'bin', 'agy-report-bridge.js');
}

function agyBridgePath() {
  return path.join(supportDir(), 'bin', 'agy-report-bridge.js');
}

/**
 * Put the current supervisor where the jobs point, and answer whether it is
 * there.
 *
 * ⚠️ Returns false rather than throwing, and the caller refuses the creation on
 * a false. An agent whose job points at a script that is not there is the
 * respawn-loop state: `bash` exits at once and `KeepAlive` retries every thirty
 * seconds for as long as the machine is on.
 */
function installSupervisor() {
  /**
   * ⚠️ Answers WHY it failed, not just that it did.
   *
   * Every failure collapsed into one boolean, and the caller then told the
   * operator "trying again will not help until it is fixed". For a full disk,
   * or a support directory momentarily unwritable, that sentence is false in
   * exactly the case that produced it — and it is the sentence that stops them
   * retrying. A missing source file is genuinely permanent; nothing else here
   * is.
   */
  try {
    const dest = supervisorPath();
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    /**
     * ⚠️ WRITE BESIDE IT AND RENAME, never copy over it.
     *
     * `copyFileSync` truncates and rewrites the destination in place, same
     * inode — and every live agent's supervisor is a `bash` process reading
     * that exact file. Bash reads a script by file offset as it goes, so
     * rewriting it underneath a running instance can make it execute whatever
     * now sits at that offset, or fall out of its supervision loop and hand the
     * agent back to `KeepAlive`.
     *
     * This branch makes that the NORMAL case rather than an edge one: the
     * refresh exists precisely so a change lands while other agents are
     * running. `rename` is atomic within a filesystem and gives the new file a
     * new inode, so every running instance keeps reading the one it started
     * with and picks the new one up at its next start — which is exactly the
     * update model this change is for.
     */
    // ⚠️ Per-process, because a fixed name lets two installs interleave into one
    // inode (`copyFileSync` opens with O_TRUNC) and rename a truncated script
    // into place for every agent on the machine.
    /* #5434 slice 16: and FLUSHED before the rename (installCopy), so a crash cannot leave the supervisor that every
       agent launches through, or a report bridge, at full length but zero-filled (#5431): every launch would fail.
       The staging name is unchanged, so the cleanup in the catch below still finds it. */
    const installCopy = (src, to) => {
      const stg = `${to}.${process.pid}.new`;
      fs.copyFileSync(src, stg);
      fs.chmodSync(stg, 0o755);
      flushStaged(stg);
      fs.renameSync(stg, to);
    };
    installCopy(supervisorSource(), dest);
    // The codex notify bridge rides the same refresh, same staging-rename
    // discipline, same reason (#245). It is read per event rather than held
    // open like the supervisor, but the interleaved-truncation hazard the
    // pattern exists for is identical.
    const bridgeDest = bridgePath();
    installCopy(bridgeSource(), bridgeDest);
    // #3296: the gemini report bridge rides the same refresh, same staging-rename
    // discipline, same reason as the codex bridge above. create.js bakes
    // geminiBridgePath() (this destination) into a gemini agent's settings.json at
    // birth, so it must be current here for every existing agent on the next refresh.
    const geminiBridgeDest = geminiBridgePath();
    installCopy(geminiBridgeSource(), geminiBridgeDest);
    // #3391: the grok report bridge rides the same refresh, same staging-rename
    // discipline, same reason as the codex/gemini bridges above. create.js bakes
    // grokBridgePath() (this destination) into a grok agent's hook file at birth,
    // so it must be current here for every existing agent on the next refresh.
    const grokBridgeDest = grokBridgePath();
    installCopy(grokBridgeSource(), grokBridgeDest);
    // #4043: the agy report bridge, same refresh and staging-rename discipline. The supervisor
    // points each agy agent's .agents/hooks.json at this copy before every launch.
    const agyBridgeDest = agyBridgePath();
    installCopy(agyBridgeSource(), agyBridgeDest);
    /* \u2b50 #1139: TELL THE SUPERVISOR WHERE THE ENGINE IS.
       It resolves `sendertoken.js` as `dirname($0)/../engine`, which is true in
       a checkout and in the bundle and FALSE for every real agent -- the two
       lines above copy it to supportDir()/bin, and supportDir() has no `engine/`.
       So it silently minted nothing, and no agent had ever received a token.

       There is no relative path from Application Support to the installed app,
       so the board has to say where it is. `__dirname` IS the engine directory,
       which is why this is a pointer rather than a copy: duplicating
       `sendertoken.js` beside the supervisor would put a second copy of a
       credential-issuing module on disk, and the two would drift.

       It rides THIS refresh deliberately. The refresh runs at every board
       start, so existing agents are fixed on the next one -- their plists are
       written once at creation and never rewritten, so anything carried on the
       argument vector would have reached new agents only.

       Best effort, and last: a supervisor that is installed and current
       matters more than a token, exactly as the mint itself is written to
       never cost a launch. */
    const ptrDest = path.join(path.dirname(dest), 'engine-path');
    const ptrStaging = `${ptrDest}.${process.pid}.new`;
    try {
      fs.writeFileSync(ptrStaging, `${__dirname}\n`);
      flushStaged(ptrStaging);   // #5434 slice 16
      fs.renameSync(ptrStaging, ptrDest);
    } catch {
      // the mint degrades to no token, never to a failed install; and no staging file is left behind (review 1)
      try { fs.rmSync(ptrStaging, { force: true }); } catch { /* best effort */ }
    }
    require('./securewrite').syncDir(path.dirname(dest));   // #5434 slice 16: the renames above, once (POSIX; never throws)
    return { ok: true };
  } catch (err) {
    // Leave nothing half-written beside the real one.
    try { fs.rmSync(`${supervisorPath()}.${process.pid}.new`, { force: true }); } catch { /* best effort */ }
    try { fs.rmSync(`${bridgePath()}.${process.pid}.new`, { force: true }); } catch { /* best effort */ }
    try { fs.rmSync(`${geminiBridgePath()}.${process.pid}.new`, { force: true }); } catch { /* best effort */ }
    try { fs.rmSync(`${grokBridgePath()}.${process.pid}.new`, { force: true }); } catch { /* best effort */ }
    try { fs.rmSync(`${agyBridgePath()}.${process.pid}.new`, { force: true }); } catch { /* best effort */ }
    try { fs.rmSync(path.join(path.dirname(supervisorPath()), `engine-path.${process.pid}.new`), { force: true }); } catch { /* best effort */ }
    // ⚠️ NAME THE FILE. Several files ride this step (the supervisor and the four
    // report bridges); when one is absent the sentence must say WHICH, or a person
    // goes looking for a file that is present (#731: the bridge was missing from the
    // served bundle and the refusal blamed the supervisor, which had shipped).
    const absent = [supervisorSource(), bridgeSource(), geminiBridgeSource(), grokBridgeSource(), agyBridgeSource()].filter((f) => !fs.existsSync(f)).map((f) => path.basename(f));
    return {
      ok: false,
      missing: Boolean(err && err.code === 'ENOENT' && absent.length),
      missingFile: absent.length ? absent.join(' and ') : null,
    };
  }
}

/**
 * The launchd job.
 *
 * ⚠️ `PATH` **and `LANG`**, and neither is optional. launchd's default PATH
 * omits Homebrew, so tmux is simply not found — the board then serves happily
 * with zero agents. And without a UTF-8 locale, tmux SANITISES its own format
 * output, replacing the tab separators with underscores, so every agent parses
 * as one garbage field. Both were found the hard way on this machine on
 * 2026-08-10; see issue #23.
 *
 * ⚠️ `homeDir()` too. A launchd job does not reliably carry one, and Claude keeps
 * everything it knows under `~/.claude` — without it the agent starts as
 * somebody with no history.
 *
 * ⚠️ And somewhere to SEE a failure. A job that cannot start writes its reason
 * to a log or to nowhere, and "to nowhere" is how the board spent fourteen
 * hours reporting zero agents this morning.
 */
// A path is a legal place for `&` or `<`, and either one emits a plist launchd
// silently refuses to load. The shell-shape check above rejects quotes and
// metacharacters; this is the XML half of the same idea.
function xml(value) {
  return String(value)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;');
}

/**
 * The inverse of `xml`, for reading our own job files back.
 *
 * ⚠️ `&amp;` LAST, and that ordering is the whole correctness of it. Unescaping
 * it first turns a literal `&amp;lt;` (which `xml` produced from the text
 * "&lt;") into `<`, inventing markup that was never in the value. Every other
 * entity has to be resolved before the ampersand that introduces it.
 */
function unxml(value) {
  return String(value)
    .split('&lt;').join('<')
    .split('&gt;').join('>')
    .split('&amp;').join('&');
}

/**
 * ⚠️ WHOSE BACKGROUND ITEM THIS IS — the `AssociatedBundleIdentifiers` key
 * below, explained here rather than in the plist because that string is a
 * template literal and a backtick inside it ends the string. (Measured: the
 * first version of this note went in as an XML comment and the module stopped
 * parsing.)
 *
 * macOS lists every launchd job in System Settings → General → Login Items, and
 * posts a notification the first time one appears. With nothing to attribute
 * the job to it names the executable — so the person is told `bash` was added
 * as a background item, and later that `bash` is running in the background on
 * their Mac. A security notice about an unidentified shell, minutes after they
 * installed something. The honest reading of that is alarming, and the thing it
 * describes is their own agent staying alive between logins.
 *
 * The key points the notice at the app that owns the job, so it says Kosmos.
 * The identifier is the one the installer registers the bundle under
 * (`install/setup.sh`), written here as a literal because this module has no
 * read of the installed bundle and inventing one would be a second definition
 * of it. A test asserts the two files still agree.
 *
 * ⚠️ EXISTING AGENTS KEEP THEIR PLISTS. Nothing on this branch rewrites a job
 * already on disk; the key arrives when an agent is next created or
 * reinstalled. An operator with a running fleet will keep seeing `bash` for
 * those, deliberately — rewriting live launchd jobs to improve a label is not a
 * trade this product makes.
 *
 * ⚠️ AND IT DOES NOT STOP THE NOTICE. It attributes it. The creation screen says
 * the notice is coming, in as many words, rather than letting somebody meet it
 * unexplained and switch their own agent off.
 */
/* Which board a launched agent belongs to (#577). The server reads PORT the
   same way (server.js: `Number(process.env.PORT || 16180)`), so this is the
   creating server's own port, not a guess. ⚠️ ONE OF FIVE COPIES OF THE
   PINNED 16180 LITERAL (#910: server.js, install/kosmos, install/setup.sh,
   install/pkg-scripts/postinstall, and native-app/main.swift's
   kosmosDefaultPort() -- of those, four compute the full per-account
   derivation, this file and server.js only ever consume/pin the literal);
   it exists so the child can be told nothing when the answer is the
   default every agent on every machine already assumes, and told exactly
   once when it is not. */
const DEFAULT_BOARD_PORT = 16180;
function boardPort() {
  return Number(process.env.PORT) || DEFAULT_BOARD_PORT;
}

function plistFor(name, claudeBin, tmuxBin, modelArg, configDir, runner) {
  /* #1704: the Kosmos this agent belongs to is the board's own world. The tmux
     session name is keyed by it (launchidentity.launchKey), so a named world's agent
     runs in session `<name>+<world>`. The launchd label is keyed by serviceLabel's
     scope, which is the same world except on a live macOS throwaway board whose job
     folder is not the account's LaunchAgents and holds no bare job (kosmos#8860): there
     it is `<name>+launch-<hash>` while the session stays `<name>`. */
  const world = launchidentity.currentWorldId();
  const label = serviceLabel(name, world);
  const session = launchidentity.launchKey(name, world);
  /* KOSMOS_PORT (#577): a sandboxed server seals what IT writes with the
     AGENT_WORKFORCE_* variables, but nothing told the agent which board made
     it, so its `kosmos reply` and self-reports went to the live board on
     :16180. The job now carries the creating server's port, the supervisor
     hands it into the pane, and the CLI and the codex bridge already read it.
     ⚠️ ABSENT MEANS THE DEFAULT PORT, the same rule as CLAUDE_CONFIG_DIR
     below: stamping 16180 on every job would make every plist rewrite look
     like a change. */
  const port = boardPort();
  const portLine = port !== DEFAULT_BOARD_PORT ? `\n    <key>KOSMOS_PORT</key><string>${port}</string>` : '';
  // The optional sixth supervisor argument. Log ($5) must be present when
  // model ($6) is, and it always is below; an agent created without a model
  // choice writes the five-argument job every existing agent already runs.
  //
  // ⚠️ The RUNNER rides as the optional SEVENTH (#245), and position is the
  // contract: when a runner other than claude is written, the model line is
  // written too (empty when no model was chosen) so the runner can never
  // slide into the model's slot. A claude agent's plist is byte-for-byte
  // what it was before runners existed.
  /* #3296: a THIRD runner (gemini) rides the same optional-seventh slot as codex,
     so the same model-slot-protection invariant generalizes: when ANY non-claude
     runner is written, the model line is written too (empty if none) so the runner
     can never slide into the model's slot. A claude agent's plist stays
     byte-for-byte what it was before runners existed (isNonClaudeRunner is false).
     readJobVerdict reads this slot back with `s.runner || 'claude'` -- no
     whitelist -- so writing the exact runner string round-trips it.
     📌 #3296 accounts slice: accountEnvVar(runner) now maps gemini -> GEMINI_CLI_HOME
     and grok -> GROK_HOME too, so a PER-ACCOUNT gemini/grok agent's configDir writes
     the right account-env line below (readPlistJob's cfg regex reads it back). A
     DEFAULT-account agent still carries no configDir, so no line is written -- the
     absent-means-default rule the CLAUDE_CONFIG_DIR note below states, one var over.
     For gemini the account dir IS the GEMINI_CLI_HOME value verbatim; the CLI's
     `.gemini` storage append is geminiStorageHome's concern, not the plist's, so this
     line stays symmetric across all three non-claude runners. */
  /* #3391: a FOURTH runner (grok) rides the same optional-seventh slot, for the
     identical reason -- readJobVerdict reads it back with no whitelist, so writing
     the exact 'grok' string round-trips it, which the status ring's readGrokSession
     gate (job.runner === 'grok') depends on. Its GROK_HOME account line is written by
     the same accountEnvVar-driven configLine below (see the #3296 note). */
  const nonClaudeRunner = isNonClaudeRunner(runner);
  const modelLine = (modelArg || nonClaudeRunner) ? `\n    <string>${xml(modelArg || '')}</string>` : '';
  const runnerLine = nonClaudeRunner ? `\n    <string>${xml(runner)}</string>` : '';
  /* 🔑 WHICH CLAUDE ACCOUNT THIS AGENT RUNS ON, and it is one environment
     variable because that is genuinely all it is: `CLAUDE_CONFIG_DIR` selects
     the config directory, and everything a Claude Code process knows lives in
     there.
     ⚠️ ABSENT MEANS THE DEFAULT ACCOUNT, deliberately, rather than writing
     `~/.claude` explicitly. Every agent on every machine today has no such key,
     so an absent key has to keep meaning what it already means -- and a
     rewrite that started stamping the default would make an unrelated edit
     look like an account change in every diff of these files. */
  /* The key per runner is stated once, in accountenv.accountEnvVar, so the Windows
     launch (win32launch.childEnv) delivers the account under the same variable. */
  const configKey = require('./accountenv').accountEnvVar(runner);
  const configLine = configDir ? `\n    <key>${configKey}</key><string>${xml(configDir)}</string>` : '';
  /* 🔑 WHICH TMUX SERVER THE JOB'S SESSIONS LAND ON (#668). The board and the
     supervisor each resolve the session socket from their OWN environment, and
     nothing tied them together: a board running with TMUX_TMPDIR set made jobs
     whose supervisor used the default socket, so creation reported "started
     it" while the board said "Not running" forever, and a full-permission
     agent ran where nothing could see, reach, or stop it. The job now carries
     the creating server's TMUX_TMPDIR, so the supervisor's sessions land on
     the server the board actually reads.
     ⚠️ ABSENT MEANS THE DEFAULT SOCKET, same rule as KOSMOS_PORT above: every
     plist on every standard machine has no such key, and stamping the default
     would make every rewrite look like a change. $TMUX is NOT carried: it
     names one client's pane on one server and would be a lie inside a launchd
     job; TMUX_TMPDIR is the directory-level fact and the one this module's
     own reader (status.js) resolves. */
  /* 📌 THE RENDERER PREFERENCE IS NOT HERE, and this note is why nobody puts it
     back (#1160). CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN was, for one commit, and it was INERT: tmux does not hand
     a client's environment to a session made on an already-running server, so a
     variable in this job reaches the supervisor and never the pane. It lives in
     `bin/agent-supervisor.sh`'s `-e` list instead, which also reaches agents
     that already exist, because a plist is written once and never rewritten. */
  const tmuxSock = typeof process.env.TMUX_TMPDIR === 'string' ? process.env.TMUX_TMPDIR : '';
  const tmuxSockLine = tmuxSock ? `\n    <key>TMUX_TMPDIR</key><string>${xml(tmuxSock)}</string>` : '';
  /* 🔑 THE AGENT'S KOSMOS (#1704). Reaches the SUPERVISOR (which mints the sender
     token into this world's store and passes the world on to the pane via `-e`),
     not the pane directly -- a plist EnvironmentVariables entry is inherited by the
     supervisor but not by a tmux session on an already-running server, the same
     reason the renderer preference lives in agent-supervisor.sh's `-e` list.
     ⚠️ ABSENT MEANS THE DEFAULT WORLD, the same rule as KOSMOS_PORT and
     CLAUDE_CONFIG_DIR above, so a default-world plist is byte-for-byte unchanged and
     needs no migration. */
  const worldLine = launchidentity.isDefaultWorld(world) ? '' : `\n    <key>KOSMOS_WORLD</key><string>${xml(world)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${xml(supervisorPath())}</string>
    <string>${xml(session)}</string>
    <string>${xml(workerDir(name))}</string>
    <string>${xml(claudeBin)}</string>
    <string>${xml(tmuxBin)}</string>
    <string>${xml(logFile(name))}</string>${modelLine}${runnerLine}
  </array>
  <key>WorkingDirectory</key><string>${xml(workerDir(name))}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key><string>${xml(homeDir())}</string>
    <key>PATH</key><string>${xml(`${path.dirname(claudeBin)}:${path.dirname(tmuxBin)}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`)}</string>
    <key>LANG</key><string>en_US.UTF-8</string>${configLine}${portLine}${tmuxSockLine}${worldLine}
  </dict>
  <!-- Whose background item this is. See the note above plistFor. -->
  <key>AssociatedBundleIdentifiers</key>
  <array><string>com.chaoskosmos.kosmos</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${xml(logFile(name))}</string>
  <key>StandardErrorPath</key><string>${xml(logFile(name))}</string>
</dict>
</plist>
`;
}

/* ── the steps ───────────────────────────────────────────────────────────── */

/**
 * A path we will not use, whatever is at the end of it.
 *
 * ⚠️ EXPORTED FOR THE SAME REASON `binPaths` IS. Creation refuses these outright
 * and answers "we could not find Claude on this computer, so an agent made now
 * would never start" — so a first-run check that asked only whether the file
 * exists reported "Everything it needs to run is installed" for a path creation
 * was always going to reject two screens later. That is the same drift the
 * extraction below exists to end, one rule further along.
 *
 * 🛑 THE BACKSLASH IS POSIX-ONLY, AND IT USED TO REFUSE ALL OF WINDOWS (#570).
 * Every absolute Windows path contains backslashes, so this rule answered TRUE
 * for every path that can exist there -- measured on the Windows box against all
 * three arms of the bin loop below (the runner, tmux, and the agents folder), so
 * creation could not pass it by any route. The same rule runs in
 * machine.installedCheck, which therefore told a Windows user "Kosmos cannot
 * start agents on this computer" and to reinstall "to a folder with no quotes,
 * backslashes or line breaks in its name" -- advice that names a thing Windows
 * does not have. It was not the tmux gap and not the roster: agent creation on
 * win32 was blocked by a character class.
 * ⚠️ NARROWED, NOT DROPPED. A quote, a newline, a carriage return, a `$` and a
 * backtick stay refused on EVERY platform; only the backslash becomes
 * POSIX-only, because on win32 it is the path separator rather than anything a
 * path is worse for carrying. The docblock above already records that the
 * original shell-interpolation reason is gone (these reach the plist as separate
 * XML elements and the supervisor as argv) and that the rule is kept because a
 * path carrying "a quote or a newline" is one nothing good comes of passing
 * anywhere -- a sentence that argues for the quote and the newline, and never
 * for the separator of the platform it locked out.
 * ⚠️ PLATFORM-INJECTED for the same reason `ownerOnlyModeIsEnforced` is: both
 * branches have to be assertable from a Mac, and the win32 branch being
 * unassertable from the machine the suite runs on is exactly how this survived.
 */
function unusablePath(bin, platform = process.platform) {
  return (platform === 'win32' ? /['"\n\r$`]/ : /['"\n\r\\$`]/).test(String(bin));
}

/**
 * #1616: RUNNABLE, NOT PRESENT, at the gates that LAUNCH, the same definition the
 * screens that REPORT already use. Five sites in this file used to ask whether the
 * path merely EXISTS: the three `!DRY_RUN &&` runner gates (setProvider, installJob,
 * the early OpenAI creation gate), the bin loop and the OpenAI-alternative offer,
 * neither of which has a DRY_RUN guard. EXISTS answers yes to a DIRECTORY and to a
 * file with no exec bit. Measured on the card: a folder at ~/.local/bin/claude was
 * refused by the first-run screen (runners.isRunnable) and ACCEPTED by creation,
 * which then spawned a folder and failed later with a worse message.
 *
 * One definition, held by runners.js (#1592) and required at load: runners.js reads
 * no env at module scope, and devicedoor.js and githubdevice.js already require it
 * at load, so there is nothing for laziness to protect. (An earlier version of this
 * comment claimed there was; a reviewer checked and there is not.)
 * The guard for this class is engine.runnable-not-directory.test.js, which now
 * sweeps for an existsSync aimed at a runner path as well as for X_OK.
 */
function runnerRunnable(p) { return runners.isRunnable(p); }
/* #3568: the board and the supervisor recognise an Antigravity pane by the command name `agy`, so
   a binary under any other name would start an agent nobody can see. Refused with this sentence. */
const AGY_NAME_REFUSAL = 'the Antigravity program must be named agy, or Kosmos cannot see the agent running';
function agyNameOk(bin, platform) { return runners.isAgyName(runners.agyRealName(bin), platform || process.platform); }
/* #3568: Windows runs Antigravity behind its own switch (engine/win32agy.js switchOn: on by default, off with
   AGENT_WORKFORCE_ANTIGRAVITY_WINDOWS=0 or an antigravity-windows.off file). */
function win32AgyOn() { return require('./win32agy').switchOn(); }

/* #2955: the tmux this board's launcher picked, while the board is still on it or on a tmux status.js switched to
   itself, and while it exists; null otherwise (an explicit value set later wins). status is required at the top of this
   file; the guard is for a stub of it in a test. */
function launcherTmuxSafe() {
  return status && typeof status.launcherTmux === 'function' ? status.launcherTmux() : null;
}
/**
 * Where the two things an agent needs actually live on this computer.
 *
 * ⚠️ Overridable by environment, because these two defaults are ONE machine's
 * paths: an Intel Mac keeps Homebrew at `/usr/local`, and an npm-global Claude
 * is not in `~/.local/bin` at all. Without a way to say so, this product
 * simply cannot make an agent on those machines — it refuses, correctly but
 * uselessly. It is also what lets the route be tested without depending on
 * what happens to be installed on the machine running the suite.
 *
 * ⚠️ Environment and arguments only. NOT the request body: honouring a
 * caller-supplied path would let anything that can reach this server name an
 * executable to be launched under launchd on every reboot, which is a far
 * worse hole than the one creation already is.
 *
 * ⚠️ EXPORTED so that the first-run check which tells somebody "everything it
 * needs is installed" is answering the same question creation will ask. Those
 * were two lines in two files for about an hour, which is long enough: a check
 * that looks somewhere else than the code it is vouching for can pass while
 * creation refuses, on the screen whose entire job is telling them it will
 * work. One definition, or the two drift.
 */
function linuxTmuxBin(platform = process.platform, env = process.env, runnable = runners.isRunnable) {
  /* #4917: Linux packages tmux into /usr/bin or /usr/local/bin, and custom
   * installs may expose it only through PATH. Resolve an executable directly,
   * without a shell, and keep the long-standing Mac and Windows fallback
   * unchanged. The explicit option and environment override remain authoritative
   * on every platform. */
  if (platform === 'linux') {
    const pathDirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
    const dirs = [...new Set([...pathDirs, '/usr/local/bin', '/usr/bin', '/bin', '/snap/bin', '/home/linuxbrew/.linuxbrew/bin'])];
    return dirs.map((dir) => path.join(dir, 'tmux')).find((candidate) => runnable(candidate)) || null;
  }
  return null;
}

function binPaths(opts) {
  return {
    // Claude's resolution moved to engine/runners.js (#979, same
    // consolidation the codex line below got in #987): ONE priority list
    // (env override authoritative, then the vendor's canonical path)
    // shared with the runner-install machinery, so the two can never
    // disagree about where Claude lives.
    claudeBin: (opts && opts.claudeBin)
      || runners.resolveBin('claude').bin,
    /* #2955: the launcher's pick, not a tmux the board switched to at runtime (status.tmuxRepick): a NEW agent bakes
       what Kosmos chose at launch, and its supervisor makes the same switch at start while the wall is there, so a
       removed Homebrew tmux cannot strand it. An existing agent's plist rewrite passes its own baked path
       straight to plistFor and is not touched by this.
       #4917: adaptive pick -> env override -> Linux PATH and common binary directories -> Homebrew fallback */
    tmuxBin: (opts && opts.tmuxBin)
      || launcherTmuxSafe()
      || process.env.AGENT_WORKFORCE_TMUX_BIN
      || linuxTmuxBin((opts && opts.platform) || process.platform)
      || '/opt/homebrew/bin/tmux',
    // The OpenAI runner (#245, resolution moved to engine/runners.js for
    // #979). ONE priority list -- env override, then the managed location
    // the runner installer stages into, then legacy Homebrew -- shared
    // with the server's add route, so a runner Kosmos itself installed is
    // immediately usable for agent creation, and the two callers can
    // never again disagree about where the runner lives.
    codexBin: (opts && opts.codexBin)
      || runners.resolveBin('openai').bin,
    // #3296: the Gemini runner. Same ONE-priority-list contract as the others
    // (env override authoritative, else the resolver's legacy rung). resolveBin
    // is keyed by the RUNNER name here ('gemini'), as it is for 'claude'.
    geminiBin: (opts && opts.geminiBin)
      || runners.resolveBin('gemini').bin,
    // #3391: the Grok runner. Same ONE-priority-list contract as the others (env
    // override authoritative, else the resolver's legacy rung). resolveBin is keyed
    // by the RUNNER name here ('grok'), as it is for 'claude' and 'gemini'.
    grokBin: (opts && opts.grokBin)
      || runners.resolveBin('grok').bin,
    // #3568: the Antigravity runner (agy), same contract.
    antigravityBin: (opts && opts.antigravityBin)
      || runners.resolveBin('antigravity').bin,
    // #3939: Muse Code. The pane runs Kosmos's front (engine/musefront.js) under node; this is the
    // binary that front's turns run, so it is what "could this agent ever start" checks.
    museBin: (opts && opts.museBin)
      || runners.resolveBin('muse').bin,
  };
}

/**
 * Give an agent that already exists the launchd job it never got.
 *
 * 🛑 THIS EXISTS BECAUSE FIFTEEN OF JOSH'S SIXTEEN AGENTS HAD NO JOB. Measured
 * on his machine on 2026-08-22, after the first real reboot: sixteen folders in
 * `~/work/workers`, one plist, one session. An agent whose session is the only
 * thing holding it up is not installed, it is merely running — and nothing
 * anywhere said so, because a registered agent and an unregistered one draw the
 * same card. He found out by restarting.
 *
 * ⚠️ IT WRITES THE SAME FILE `createAgent` WRITES, THROUGH THE SAME `plistFor`,
 * and that is the point of it living here rather than in a repair module of its
 * own. A second writer of this format is the defect this file's header names as
 * its worst habit: it would drift from `plistFor` the first time an argument is
 * added, and the drift would only show up at somebody's next login.
 *
 * ⚠️ WHAT IT CANNOT RECOVER, said rather than papered over. The account and the
 * model live only in the plist, so an agent that never had one has no record of
 * either. The model is taken from what the agent LAST RAN AS when the caller
 * can read it, which is a live reading rather than a stored choice, and the
 * account falls back to the default. Both travel back in the result so the
 * caller can say so instead of implying we knew.
 *
 * ⚠️ IT NEVER OVERWRITES AN EXISTING JOB. A person who edited theirs by hand,
 * or an agent whose job is merely disabled (which is what `remove` does, and it
 * deletes nothing), must not have it silently rewritten from defaults we had to
 * guess at.
 */
/* ── the switched-off job (#310) ─────────────────────────────────────────
   macOS's Login Items shows every agent's background job with a switch, and
   the notice explaining it was removed on Josh's own ruling -- so a person
   who flips one off has silently stopped their agent, and the symptom is an
   agent that never comes back after a restart with nothing connecting the
   two. launchd records exactly this: a per-user override, readable without
   mutation. One probe for the whole fleet, launchctl print-disabled, parsed
   for our label prefix; fail-soft to an empty set, because "we could not
   look" must never dress an agent in "you switched it off". */
/* #1704: launchd's lists hold EVERY Kosmos's jobs, each under its launch key
   (`ava` is Kosmos 1's, `ava+test` is Kosmos "test"'s). The fleet probes below
   answer in the agent names of THIS board's Kosmos, dropping every other
   Kosmos's keys, so a caller can ask `.has(name)` and never read another world's
   agent. The one filter both probes share (launchidentity.nameInWorld). */
function nameInThisWorld(key, scope) {
  // #8860: this board's LABEL scope (its world, or its job folder's on a throwaway board). A probe reads it once and
  // passes it in, rather than resolving the folder again for every line launchctl prints.
  return launchidentity.nameInWorld(key, scope === undefined ? launchScope() : scope);
}

/* #2977: the SAME probe, but it says whether it could look. `disabledJobs` below
   fails soft to an empty set, which reads as "nothing is switched off" -- fine for
   callers that only ask "is THIS name off", but a caller deciding whether to PAUSE
   an agent on a world switch must tell "we looked and it is not off" apart from "we
   could not look": treating the second as the first switches a hand-disabled agent
   back on at the next resume. `ok:false` is returned for a thrown probe (prod
   execFileSync on a non-zero exit) AND for a runner/gate result that carries
   `ok:false` (the live-execution-refused path, and the test seam), so the unknown
   state is seen the same way in both. */
/* #5445: the platform the two fleet probes below ask (disabledJobsResult, runningJobs) when the caller names none.
   A test that drives the board on a launchctl fake pins 'darwin' here, as worldstarts.setPlatformForTests does, so a
   Linux CI runner does not send its fake systemctl questions. */
function setProbePlatformForTests(platform) { probePlatformOverride = platform || null; }
function probePlatform(platform) { return platform || probePlatformOverride || process.platform; }   // switchedOffSentence reads it too
function disabledJobsResult(runner, platform, switchOpts) {   // #5445: platform injectable, as readJob's is; switchOpts: kosmos#11927
  // #3182: an optional injected runner so machine.agentAutostartCheck can read the
  // same disabled set through the SAME seam boardAutostartCheck uses (a fake
  // launchctl in a suite, never the operator's real one). Absent, it is the
  // module `run` -- every existing caller (disabledJobs) is unchanged.
  const r = (typeof runner === 'function') ? runner : run;
  const plat = probePlatform(platform);
  if (plat === 'linux') return linuxDisabledJobsResult(r);
  /* kosmos#8417: Windows has no launchctl. Its Scheduled Task's own switch, read through win32job's seam; the injected
     `runner` is a launchctl one and is not asked. */
  if (plat === 'win32') {
    let res;
    /* kosmos#11927: `switchOpts.all` reads every switch of `switchOpts.names` (or every task) in this one call (a one-off read such as after-restart); the
       poll leaves it out and keeps win32job's per-call cap. Only the Windows arm reads it: the others read whole. */
    try { res = require('./win32job').switchedOffNames(switchOpts && switchOpts.all === true ? { all: true, names: switchOpts.names, deadline: switchOpts.deadline } : undefined); } catch { return { ok: false }; }
    return res && res.known ? { ok: true, jobs: res.names, unread: res.unreadNames } : { ok: false };   // unread: kosmos#11825
  }
  try {
    const out = r('/bin/launchctl', ['print-disabled', `gui/${process.getuid()}`]);
    return macDisabledFrom(out);
  } catch { return { ok: false }; }
}
/* kosmos#9486 slice 16: launchctl print-disabled's answer read, shared by the probe above and the status route's. */
function macDisabledFrom(out) {
  if (out && out.ok === false) return { ok: false };
  const text = String((out && out.stdout) || '');
  const names = new Set();
  const scope = launchScope();
  for (const m of text.matchAll(/"com\.kosmos\.agent\.([^"]+)"\s*=>\s*(?:true|disabled)/g)) {
    const name = nameInThisWorld(m[1], scope);
    if (name !== null) names.add(name);
  }
  return { ok: true, jobs: names };
}
/* #5445 (display parity): on Linux, systemd says which agent units are switched off. `list-unit-files` prints one
   row per unit file, "<unit> <state> <preset>"; disabled or masked is off (enabledState's reading). The same
   could-not-look contract as launchctl's: a failed or refused call is { ok:false }, never an empty set. */
function linuxDisabledJobsResult(r) {
  const lj = require('./linuxjob');
  let out;
  // An injected runner (machine.agentAutostartCheck's seam) is asked directly; the module run goes through linuxRun.
  try { out = r === run ? linuxRun(() => lj.listUnitFiles()) : lj.runWith(r, () => lj.listUnitFiles()); }
  // A poll, so it fails soft like the Mac arm, the test gate's refusal included (review 4): linuxRun's loud throw is
  // for acts; here a forgotten seam reads as could-not-look, exactly as a refused launchctl does.
  catch { return { ok: false }; }
  if (!out || out.ok === false) return { ok: false };
  const names = new Set();
  for (const row of out.rows) {
    if (!/^(disabled|masked|masked-runtime)$/.test(row.state)) continue;
    const key = lj.keyFromUnitName(row.unit);
    const name = key === null ? null : nameInThisWorld(key);
    if (name !== null) names.add(name);
  }
  return { ok: true, jobs: names };
}
function disabledJobs(platform) {
  const r = disabledJobsResult(undefined, platform);
  return r.ok ? r.jobs : new Set();
}

/* ── the job the platform says is running (#668) ─────────────────────────
   (launchd on a Mac, systemd on Linux, and on Windows the state files the agents' supervisors keep: kosmos#8410)
   The split this answers: the board sees sessions on ITS tmux server, launchd
   runs the job wherever the job's own environment points, and when the two
   disagree the board published "not running" about an agent whose supervisor
   was alive the whole time -- a confident negative manufactured from a socket
   assumption, the exact inversion status.js forbids. launchd knows which of
   our jobs hold a live process, readable without mutation: `launchctl list`
   prints one row per job, PID first, `-` when nothing runs (MEASURED on this
   fleet's Mac, tab-separated). One probe for the whole fleet, same shape as
   disabledJobs above; fail-soft to an empty set, because "we could not look"
   must never dress a stopped agent in "running unseen". */
function runningJobs(platform, opts) {
  /* kosmos#8410: Windows has no launchctl. It fell into the Mac arm below, whose call fails there, so every Windows
     agent read as a confident "Not running" even with its process up (the #668 inversion). The state file its
     supervisor keeps names that process (win32streamstate.liveNames, which says what it does not cover). `opts` holds
     its test seams. */
  if (probePlatform(platform) === 'win32') {
    try { return require('./win32streamstate').liveNames(opts); } catch { return new Set(); }
  }
  if (probePlatform(platform) === 'linux') {
    // #5445 (display parity): the agent units systemd has active; fail-soft to an empty set, as below.
    const lj = require('./linuxjob');
    try {
      const out = linuxRun(() => lj.activeUnits());
      const names = new Set();
      if (!out || out.ok === false) return names;
      for (const unit of out.units) {
        const key = lj.keyFromUnitName(unit);
        const name = key === null ? null : nameInThisWorld(key);
        if (name !== null) names.add(name);
      }
      return names;
    } catch { return new Set(); }   // fail-soft, the test gate's refusal included, as the Mac arm (review 4)
  }
  try {
    return macRunningFrom(run('/bin/launchctl', ['list']));
  } catch { return new Set(); }
}
/* kosmos#9486 slice 16: launchctl list's answer read, shared by the probe above and the status route's. */
function macRunningFrom(out) {
  const text = String((out && out.stdout) || '');
  const names = new Set();
  const scope = launchScope();
  for (const m of text.matchAll(/^(\d+)\t\S+\tcom\.kosmos\.agent\.(.+)$/gm)) {
    if (Number(m[1]) <= 0) continue;
    const name = nameInThisWorld(m[2], scope);
    if (name !== null) names.add(name);
  }
  return names;
}

/* kosmos#9486 slice 16 (measured 12-05 on this Mac's 0.8.47 board: `create.js:506` held its loop 5.3 s in one night).
   GET /api/status asks launchd two fleet questions every poll (disabledJobs, runningJobs), each a blocking launchctl.
   On a Mac the route now asks both here, off the board's thread: one read shared by every request that arrives while
   it runs, and waited for at most `waitMs`. Nothing is kept past the read: a person who just switched an agent off
   sees it on the next poll, as before (a kept answer served the old state, which the #1704 tests caught).
   null means "not read here" (another platform): the route then asks the synchronous probes, as before. Each answer keeps its probe's contract: could-not-look is { ok:false } for disabled, an empty set for
   running. */
const LAUNCH_PROBES_WAIT_MS = 1000;
let launchProbesReading = null;
/* launchd's two answers as they came (null: the call failed), read into names by each request that waits on them,
   with the world it is in then (nameInThisWorld): a world switch during a shared read must not serve another's names. */
async function readLaunchProbes() {
  /* Each question on its own, as the synchronous probes are: building one's arguments can throw (process.getuid does
     not exist on Windows, where a test stands launchd in), and that must cost that probe only, never the other's
     answer (Windows shard 4, #668 tests, 12-05). */
  const ask = (args) => Promise.resolve().then(() => runAsync('/bin/launchctl', args())).catch(() => null);
  const [d, l] = await Promise.all([ask(() => ['print-disabled', `gui/${process.getuid()}`]), ask(() => ['list'])]);
  return { d, l };
}
function launchProbesRead(kept) {
  return { disabled: kept.d === null ? { ok: false } : macDisabledFrom(kept.d), running: kept.l === null ? new Set() : macRunningFrom(kept.l) };
}
/* Review 1: past the wait the answer is the probes' own could-not-look ({ ok:false }, an empty set), never null: null
   sent the route to the synchronous probes, which blocked the board on a slow launchd, the case this exists for.
   `fresh` (the route's kosmos#9745 `after`): never join a read begun before this call; start one, which later requests
   then share. */
async function launchProbesForStatus(waitMs = LAUNCH_PROBES_WAIT_MS, { fresh = false } = {}) {
  if (probePlatform() !== 'darwin') return null;
  if (!launchProbesReading || fresh) {
    const reading = readLaunchProbes()
      .catch(() => null)
      .finally(() => { if (launchProbesReading === reading) launchProbesReading = null; });
    launchProbesReading = reading;
  }
  const reading = launchProbesReading;
  let timer = null;
  let got;
  try {
    got = await Promise.race([reading, new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitMs); })]);
  } finally { if (timer) clearTimeout(timer); }
  return launchProbesRead(got || { d: null, l: null });
}


/**
 * The win32 launch pair, in ONE place, because there are two entry points into
 * starting an agent and they must not grow two versions of this.
 *
 * 🛑 THE SCOPE MISTAKE THIS EXISTS TO CLOSE (#570, found 2026-09-08 by running a
 * real create rather than a test). All of the win32 create work went into
 * `installJob` -- which has NO production caller; it is the adopt/connect entry.
 * The path a person actually presses is `createAgent` -> `createAgentInner`,
 * which carries its own launchd block and had no platform branch at all. So every
 * win32 test in this lane passed while the button on the board could not make an
 * agent: it got as far as writing a `.plist` ON WINDOWS and then failed at
 * `launchctl bootstrap`.
 *
 * ⚠️ THE FIX IS SHARED CONSTRUCTION, NOT A COPIED BLOCK. Copying the win32 arm
 * into createAgentInner would be this repo's most expensive recurring defect --
 * the duplicated data-root formula (supportdir-win32-2039), and "tmux is
 * required" written in three places, each found separately and live. What is
 * shared is the SPEC and the ACT; what stays local to each caller is the GATING
 * and how the outcome is REPORTED, because those genuinely differ:
 *
 *   installJob ......... one call, one sentence. It is an adoption, so there is
 *                        no rollback behind it -- which is why the act undoes its
 *                        own registration rather than leaving one for the caller.
 *   createAgentInner ... the same call, as a visible STEP, with a rollback behind
 *                        it. A creation can be undone; an adoption cannot.
 *
 * 📌 IT USED TO BE TWO ACTS, and 7c-2 collapsed them -- see win32StartViaJob for
 * what the second one was and why having it at all was the blocker.
 */
function win32AgentSpec(name, o) {
  const s = o || {};
  return {
    name,
    cwd: workerDir(name),
    runner: s.runner || 'claude',
    claudeBin: s.runnerBin,
    configDir: s.configDir || null,
    model: s.model || null,
    /* Whether the task is switched on. Creation passes nothing and gets an enabled
       task; a setter's re-register passes the state the task already had, so a
       removed or paused agent stays off (see rewriteAgentJob). */
    enabled: s.enabled !== false,
    platform: 'win32',
  };
}

/** Bring it back at every logon -- the RunAtLoad half of the plist. */
function win32RegisterJob(name, o) {
  return require('./win32job').install(win32AgentSpec(name, o));
}

/* kosmos#8478: on Windows the account folder a Claude or Codex agent runs on, and the model it was set to, lived ONLY
   in its Scheduled Task, so anything that removed the task (kosmos#8475's task-only leftover delete) lost them, and
   Start at login (register.repair) brought it back on the main account and the model it last ran. Every time this
   module writes an agent's task (creation, installJob, the rewrite every setter goes through) it now also records what
   it wrote in the agent's profile, as `win32Task`, the way a Qwen or vendor account is recorded (qwenAccount,
   vendorAccount), and register.repair reads it back when the task is gone.
   WINDOWS ONLY, deliberately: on macOS and Linux the plist or unit is a file that nothing in Kosmos deletes on its own
   and the readers already take the account and model from it (readJob), so a second copy there would be one more fact
   that can disagree with the file it copies. The field is named for the platform so a profile carried to a Mac is
   never read as anything there.
   The record is the spec as win32AgentSpec normalises it (runner, account folder or null for the main account, model
   or null for the runner's own default), so what is recorded is what the task carries. */
function win32TaskRecord(o) {
  const s = o || {};
  const model = typeof s.model === 'string' && s.model.trim() ? s.model.trim() : null;
  const runner = s.runner || 'claude';
  const configDir = (typeof s.configDir === 'string' && s.configDir) ? s.configDir : null;
  /* round 3: whose account the folder held when the task was written. A folder NAME is not an account: its sign-in can
     go and another person's take its place under the same name (nextWorkDir reuses it), so the record keeps who it was,
     and the readers put the folder back only while it still holds that account. `s.account` (register.repair keeping a
     folder it could not reach) carries the identity it already had; otherwise it is read now. Null for the main account. */
  const account = configDir === null ? null
    : (s.account !== undefined ? (s.account || null) : win32IdentityToRecord(runner, configDir));
  /* round 4: `kept` marks a folder register.repair kept although the task runs on the main account (refreshedRecord
     keeps such a record over the task, and only that one). kosmos#8489: with it, how many Start at logins in a row
     could not read the folder's account (`unreadable`), so that state ends (WIN32_UNREADABLE_LIMIT). */
  const kept = s.kept === true && configDir !== null;
  const unreadable = kept && Number.isInteger(s.unreadable) && s.unreadable > 0 ? { unreadable: s.unreadable } : {};
  return { runner, configDir, model, account, ...(kept ? { kept: true } : {}), ...unreadable };
}
/* kosmos#8478: the account a folder holds when a task is written onto a NEWLY CHOSEN folder (creation, an
   account move, a provider switch, a put-back, an adoption), as the account modules themselves read it: Claude's
   sign-in (email and organization uuid) or an API key (its fingerprint); OpenAI, Gemini and Grok likewise. null when
   nothing can be checked, and a record holding null is never trusted with a folder.
   kosmos#8489: a read that cannot be done right now records null too, never the identity a record held
   before. A folder name is not an account: the old record's person may have gone and someone else signed in
   under the same name, so on a new choice the old identity says nothing about who is there now. Paths that rewrite the
   SAME folder without a new choice (setModel, refresh) read nothing and carry the recorded identity over
   (refreshedRecord). Start at login does not read here either: it passes the identity it just checked. A thrown read
   is a bug and is treated as "changed" there; here it is logged and records null, the same: nothing kept. */
function win32IdentityToRecord(runner, dir) {
  try {
    const read = win32AccountIdentityRead(runner, dir);
    return read.unreadable ? null : read.identity;
  } catch (e) {
    console.error(`kosmos#8489: reading the account in ${dir} for its record failed: ${e && e.message}`);
    return null;
  }
}
/* kosmos#8489: how many hex characters of the key's sha256 a record keeps. A key's last four characters (what the
   account lists show) are shared by many keys, so two keys of one provider could read as the same account; 16 hex
   characters (64 bits) tell keys apart in practice, and a prefix of a hash says nothing usable about the key itself. */
const WIN32_KEY_FINGERPRINT_HEX = 16;
function win32KeyFingerprint(key) {
  return require('node:crypto').createHash('sha256').update(key, 'utf8').digest('hex').slice(0, WIN32_KEY_FINGERPRINT_HEX);
}
/* kosmos#8489: how many Start at logins in a row may find a recorded folder's account unreadable before the
   folder is dropped for good (the main account). A config being written is a moment, so the next Start at login should
   read it; three in a row is a file that will not read again (torn by a crash, a sign-in file holding two sign-ins),
   and trying it at every login after that only repeats the same words. */
const WIN32_UNREADABLE_LIMIT = 3;
/* kosmos#8489: a Claude organization uuid as Claude Code writes it (oauthAccount.organizationUuid). A Claude record
   holds the uuid, or the organization's NAME (oauthAccount.organizationName) when Claude Code wrote no uuid; this tells
   the two apart, so a recorded name is compared with the name the folder shows now (accountMatch). */
const WIN32_ORG_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* A credential file read three ways, because they mean different things: 'absent' (not there: nobody signed in, or
   signed out), 'unreadable' (there, but it could not be read or parsed right now, as when Claude Code or codex is
   writing it at that moment), or 'ok'. Never the contents of a key in a log. */
function win32ReadCredential(file, asJson) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return { kind: e && e.code === 'ENOENT' ? 'absent' : 'unreadable' }; }
  if (!asJson) return { kind: 'ok', text: String(raw).trim() };
  try { return { kind: 'ok', data: JSON.parse(raw) }; } catch { return { kind: 'unreadable' }; }
}
/* kosmos#8489: the identity a folder holds now, and whether it could be read at all. `unreadable` is true when the
   answer depends on a file that is there but cannot be read or parsed right now (or, for Claude, a config that is not
   there at all with no key beside it): that is "could not read", which Start at login must not call "changed". The
   account modules' own identityOf answer null for both, which is right for their lists and wrong here. */
function win32AccountIdentityRead(runner, dir) {
  const none = { identity: null, unreadable: false };
  /* kosmos#8489: why it cannot tell, so the person is told a true reason: 'read' when a file that is there
     could not be read or parsed right now; 'confirm' when everything read but does not show whose account it is (no
     config and no key, a sign-in file holding two sign-ins). */
  const unreadable = { identity: null, unreadable: true, reason: 'read' };
  const unconfirmed = { identity: null, unreadable: true, reason: 'confirm' };
  if (typeof dir !== 'string' || !dir) return none;
  const email = (v) => (typeof v === 'string' && v ? v.toLowerCase() : null);
  const keyed = (kind, key) => ({ kind, email: null, keyTail: key.slice(-4), keyHash: win32KeyFingerprint(key), org: null });
  /* kosmos#8489: no catch-all. Every file read here answers 'absent' or 'unreadable' (win32ReadCredential);
     what is left to throw is a bug, and a bug must not read as "could not read" (which keeps a folder): the callers
     log it and treat it as changed, keeping nothing (win32IdentityToRecord, win32RecordedTask). */
  if (!runner || runner === 'claude') {
    const config = win32ReadCredential(require('./accounts').configFile(dir), true);
    const acct = config.kind === 'ok' && config.data && typeof config.data === 'object' ? config.data.oauthAccount : null;
    if (acct && typeof acct === 'object') {
      const who = email(typeof acct.emailAddress === 'string' ? acct.emailAddress : acct.email);
      /* The uuid, else the name, as the record has always held it. The name is also answered on its own (`orgName`,
         never recorded beside a uuid) so a record holding a name can be compared once Claude Code writes the uuid. */
      const uuid = typeof acct.organizationUuid === 'string' && acct.organizationUuid ? acct.organizationUuid : null;
      const orgName = typeof acct.organizationName === 'string' && acct.organizationName ? acct.organizationName : null;
      return who ? { identity: { kind: 'signin', email: who, keyTail: null, org: uuid || orgName }, orgName, unreadable: false } : none;
    }
    /* A key folder: Kosmos refuses a key over a sign-in and a sign-in over a key (accounts.list), so when the config
       holds no sign-in, or cannot be read while Claude Code is writing it, a key here is the account. A config whose
       sign-in has no email answered none above, before the key is read: nothing there can be compared. */
    const key = win32ReadCredential(require('./claudeaccounts').keyFile(dir), false);
    if (key.kind === 'ok' && key.text) return { identity: keyed('apikey', key.text), unreadable: false };
    if (key.kind === 'unreadable' || config.kind === 'unreadable') return unreadable;
    // No config and no key read as such (both absent), not a failed read: nothing shows whose it is.
    if (config.kind !== 'ok') return unconfirmed;
    return none;   // a config read whole with no sign-in in it, and no key: signed out
  }
  if (runner === 'codex') {
    const oa = require('./openaiaccounts');
    const auth = win32ReadCredential(oa.authFile(dir), true);
    if (auth.kind === 'absent') return none;   // codex logout deletes auth.json
    if (auth.kind !== 'ok') return unreadable;
    const data = auth.data && typeof auth.data === 'object' ? auth.data : null;
    if (!data) return unreadable;
    const who = oa.identityFromData(data);   // the one read above: a second read could land mid-write
    if (!who) return none;
    if (who.authMode === 'apikey') {
      const key = typeof data.OPENAI_API_KEY === 'string' ? data.OPENAI_API_KEY : '';
      return key ? { identity: keyed('apikey', key), unreadable: false } : none;
    }
    /* round 4: a ChatGPT sign-in's email alone does not tell two workspaces of one person apart, so the workspace
       (codex's tokens.account_id, else the id token's chatgpt_account_id) goes with it where codex wrote one. */
    const tokens = data.tokens;
    const payload = oa.decodeIdTokenPayload(tokens && tokens.id_token);
    const claim = payload && payload['https://api.openai.com/auth'];
    const id = (tokens && tokens.account_id) || (claim && typeof claim === 'object' ? claim.chatgpt_account_id : null);
    const who2 = email(who.email);
    return who2 ? { identity: { kind: who.authMode, email: who2, keyTail: null, org: typeof id === 'string' && id ? id : null }, unreadable: false } : none;
  }
  if (runner === 'gemini' || runner === 'grok') {
    const mod = require(runner === 'gemini' ? './geminiaccounts' : './grokaccounts');
    const key = win32ReadCredential(mod.keyFile(dir), false);
    if (key.kind === 'ok' && key.text) return { identity: keyed('apikey', key.text), unreadable: false };
    if (key.kind === 'unreadable') return unreadable;
    if (runner === 'gemini') return none;   // Gemini accounts are keys only
    /* A Grok subscription: the grok CLI's auth.json, which it rewrites as its sign-in refreshes. Read here rather
       than through readAuth, whose 'unreadable' also covers a file holding no x.ai sign-in: that file was read whole
       and nobody is signed in to it (the grok CLI writes the whole file with its entry at sign-in), so it is signed
       out, not "could not read". Two x.ai sign-ins is "could not read": Kosmos cannot say which one grok uses. */
    const auth = win32ReadCredential(mod.authFile(dir), true);
    if (auth.kind === 'absent') return none;
    if (auth.kind !== 'ok' || !auth.data || typeof auth.data !== 'object' || Array.isArray(auth.data)) return unreadable;
    const entries = Object.keys(auth.data).filter((k) => k.startsWith(mod.AUTH_ISSUER_PREFIX));
    if (entries.length === 0) return none;
    if (entries.length > 1) return unconfirmed;   // read whole, but Kosmos cannot say which sign-in grok uses
    const entry = auth.data[entries[0]];
    if (!entry || typeof entry !== 'object') return unreadable;
    const who2 = email(entry.email);
    return who2 ? { identity: { kind: 'subscription', email: who2, keyTail: null, org: null }, unreadable: false } : none;
  }
  return none;
}
/* Whether the account a folder holds now is the one recorded: 'same', 'changed', or (kosmos#8489) 'unreadable'
   when the folder does not show what is needed to tell. `nowOrgName`: the Claude organization name the folder shows
   now (win32AccountIdentityRead's orgName). `runner` says how to read the organization. */
function accountMatch(recorded, now, runner, nowOrgName) {
  if (!recorded || !now) return 'changed';
  if ((recorded.kind || null) !== (now.kind || null) || (recorded.email || null) !== (now.email || null)) return 'changed';
  /* kosmos#8489 (c): an API key is matched by its fingerprint. A record written before this change holds only the
     key's last four characters, and is matched by those, exactly as it was then (never a wider match than before);
     each Start at login that puts the folder back records the fingerprint from then on. */
  if (typeof recorded.keyHash === 'string' && recorded.keyHash) { if (recorded.keyHash !== now.keyHash) return 'changed'; }
  /* So an old last-four record still matches ANY key ending in those four, as it did before this card
     (no wider), and the first repair that puts the folder back then records that key's fingerprint. */
  else if ((recorded.keyTail || null) !== (now.keyTail || null)) return 'changed';
  /* kosmos#8489 (a): one email can belong to two organizations or workspaces (and their
     billing), so the organization is part of the account, and "same" needs the folder to show the same one:
     - a recorded Claude organization uuid against the uuid now: equal is the same, different is changed;
     - a recorded Claude organization NAME (the record when Claude Code wrote no uuid) against the name the folder
       shows now: equal is the same (the card's case: the name recorded, then the uuid written beside it), different
       is changed;
     - a recorded codex workspace id against the one now: equal is the same, different is changed;
     - the folder showing nothing to compare with what was recorded, or showing an organization the record has none
       for, is "could not read" (kept, main account this time; ended by WIN32_UNREADABLE_LIMIT), never "same";
     - no organization on either side: the email alone decides. */
  const org = (x) => (typeof x.org === 'string' && x.org ? x.org : null);
  const ao = org(recorded);
  const bo = org(now);
  if (!ao) return bo ? 'unreadable' : 'same';
  if (runner && runner !== 'claude') return !bo ? 'unreadable' : (ao === bo ? 'same' : 'changed');
  /* An organization recorded by NAME before uuids were written is matched by
     name and email, so two organizations with one name under one email cannot be told apart the first time; the
     repair that then puts the folder back records the uuid, which tells them apart from then on. The card's own case
     (the name recorded, the uuid appearing later) needs this, and the email must match too. */
  if (ao === bo) return 'same';   // the very value recorded, uuid or name (a uuid's case is compared below)
  if (WIN32_ORG_UUID_RE.test(ao)) {
    const nowUuid = bo && WIN32_ORG_UUID_RE.test(bo) ? bo : null;
    return !nowUuid ? 'unreadable' : (ao.toLowerCase() === nowUuid.toLowerCase() ? 'same' : 'changed');
  }
  const name = typeof nowOrgName === 'string' && nowOrgName ? nowOrgName : null;
  return !name ? 'unreadable' : (name === ao ? 'same' : 'changed');
}
/* Best effort and never a gate: a task that was written is the truth whether or not its note was. Written only into a
   profile that is already there (lstat: a profile that is a link still counts as there), so a task written before the
   profile exists (an adoption) never makes a profile appear; creation records it in its own profile write instead. */
/* round 6: an identity is read only when the account folder is NEWLY CHOSEN (`o.accountChosen`: creation, an account
   move or provider switch, installJob's repair onto a verified account). A rewrite that keeps the folder the task
   already had (setModel) reads none: after a disconnect the task still names the old folder, and whoever signed in
   there since is not who the agent was set up on. So such a write carries the record over by refreshedRecord's rules
   (a record on the main account or for a disconnected or removed account stays so; the same folder keeps the identity
   recorded when it was chosen; any other folder, or no record, gets none, which Start at login never trusts), with the
   new model. A folder repair kept (`kept`) is dropped by any such rewrite, as the plan says. */
function recordWin32Task(name, o) {
  try { fs.lstatSync(store.profilePath(name)); } catch { return false; }
  let rec;
  /* kosmos#8489: a new choice writes a fresh record, so a kept folder's count of unreadable Start at
     logins (`unreadable`) goes with it on purpose: a newly chosen folder starts fresh. Only register.repair, keeping
     the same folder, carries the count on (installJob's keepRecordedUnreadable). */
  if (o && o.accountChosen === true) rec = win32TaskRecord(o);
  else {
    let existing = null;
    try { existing = store.readProfile(name).win32Task || null; } catch { existing = null; }
    if (existing && existing.kept === true) existing = null;
    rec = refreshedRecord(existing, win32TaskRecord({ ...(o || {}), account: null }));
  }
  if (!rec) return false;
  try { store.writeProfile(name, { win32Task: rec }); return true; } catch { return false; }
}
/* Whether a recorded model can still be put back in a task for this runner: none (the runner's own default); a Claude
   model still on the list (a retired one is not); for Codex, Gemini, Grok and Antigravity, a well-formed id that is not
   a Claude model (setModel's own rule, as those ids are free-form). Muse takes no model. */
function win32ModelOffered(runner, model) {
  if (model === null) return true;
  if (typeof model !== 'string') return false;
  const claudeModel = modelsFor('anthropic').find((x) => x.key === model || x.arg === model);
  if (!runner || runner === 'claude') return Boolean(claudeModel);
  if (runner === 'muse') return false;
  return !claudeModel && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(model);
}
/* Whether a recorded account folder can still be put back in a task for this runner: none (the main account), or a
   folder that is there now. statSync on purpose, unlike the lstat above: here a link that leads nowhere is an account
   that cannot be used, and the safe answer is the main account rather than a task pointing at nothing. Never for a
   runner installJob refuses an account for (Antigravity, Muse), and never a Qwen or vendor account (those agents are
   restored from qwenAccount/vendorAccount, and installJob refuses a Qwen home on Windows). */
function win32AccountThere(runner, dir) {
  if (dir === null) return true;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  if (runner === 'antigravity' || runner === 'muse') return false;
  try { if (require('./qwenaccounts').isQwenHome(dir)) return false; } catch { return false; }
  try { if (require('./anthropiccompat').vendorOfName(dir)) return false; } catch { return false; }
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}
/* kosmos#8478: the record a task that is still registered would give, read from the task's own argument line (the
   definition win32job parses for configDirFor). null when there is no task or it cannot be read: never a guess. `fresh`
   reads Task Scheduler again (the delete, which records it); otherwise the remembered definition (the plan's words). */
function win32TaskOnTask(name, fresh) {
  let read;
  try { const job = require('./win32job'); read = fresh ? job.taskSpec(name) : job.cachedTaskSpec(name); } catch { return null; }
  if (!read || !read.known || !read.registered || !read.spec) return null;
  /* round 5: NEVER an identity read here. This runs at the task-only delete, long after the task was written, and
     whoever is signed in to that folder now may be someone else (a disconnected account's folder name reused by the
     next sign-in). An identity is read only when a task is written; refreshedRecord carries a recorded one over. */
  const rec = win32TaskRecord({ runner: read.spec.runner, configDir: read.spec.configDir, model: read.spec.model, account: null });
  /* round 2: a task can outlive its account folder (disconnect-and-stop renames the folder aside and leaves the task;
     or the folder was deleted by hand). nextWorkDir reads a missing name as free and the next sign-in reuses it, and
     afterAccountGone cannot clear a record made after the account went. So the task's folder is recorded only if it
     is a folder right now (statSync: a link leading nowhere is not); otherwise the main account, marked as an account
     that was not there (accountRemoved, why 'missing'), as an unrecorded agent comes back. The plan's words read this
     same answer, so they say what the delete records. */
  if (rec.configDir) {
    let there = false;
    try { there = fs.statSync(rec.configDir).isDirectory(); } catch { there = false; }
    if (!there) return { ...rec, configDir: null, account: null, accountRemoved: true, why: 'missing', missingDir: rec.configDir };   // round 4: the task's folder, for refreshedRecord only (never written)
  }
  return rec;
}
/* kosmos#8478 round 4: the record to keep when the task can be read just before it goes. The TASK is the truth: a
   record can be stale (its write is best effort, and an older Kosmos can rewrite the task after a downgrade), so the
   record is refreshed from it. Two things of the old record survive: a folder repair deliberately kept because it
   could not reach it (`kept`), but only while the task itself runs on the main account (what that repair wrote); and,
   for the same folder, the identity recorded when the task was written, never one read now (round 3: whoever signed
   in to that folder since is not who the agent was set up on). Shared by the delete and the plan's words. */
function refreshedRecord(existing, fromTask) {
  const old = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : null;
  if (!fromTask) return old;
  const { missingDir, ...task } = fromTask;   // missingDir is never written
  const sameRunner = Boolean(old) && (old.runner || 'claude') === task.runner;
  if (sameRunner && old.kept === true && task.configDir === null && task.accountRemoved !== true) return old;
  /* round 5 (a): a record on the main account, or one whose account was disconnected or removed
     (forgetWin32TaskAccount; the task still names that folder, disabled), stays on the main account whatever the task
     names: that folder name may be someone else's now. The task's model is taken. Rules (b) to (d) never read an
     identity either: (b) the same folder keeps the identity recorded when the task was written; (c) another folder,
     and (d) no record, take the task's folder with no identity (win32TaskOnTask), which Start at login never trusts. */
  if (sameRunner && (old.accountRemoved === true || old.configDir == null)) return { ...old, model: task.model };
  /* The task's folder: the one it names, even when that folder is not there now (missingDir). A record of that same
     folder keeps its folder and identity (the identity check decides at Start at login whether it is still that
     account, and a folder out of reach is said as such), with the task's model; only an unrecorded folder that is
     not there becomes the main account (round 2). */
  const taskDir = task.configDir || missingDir || null;
  if (sameRunner && taskDir && typeof old.configDir === 'string' && old.configDir) {
    const fold = (p) => { const r = path.resolve(p); return process.platform === 'linux' ? r : r.toLowerCase(); };
    if (fold(old.configDir) === fold(taskDir)) {
      return { runner: task.runner, configDir: old.configDir, model: task.model,
        account: old.account && typeof old.account === 'object' ? old.account : null };
    }
  }
  return task;
}
/* kosmos#8478: just before the task-only leftover delete (delete-leftover.del) removes the task, the record is refreshed
   from it (round 4: the task is the truth, by refreshedRecord's rules above, and never with an identity read now). Best
   effort: false when the task cannot be read, the kept record stays as it is, or the write fails; the delete goes
   ahead either way. */
function recordWin32TaskFromTask(name) {
  let existing;
  try { existing = store.readProfile(name).win32Task; } catch { return false; }
  const rec = refreshedRecord(existing, win32TaskOnTask(name, true));
  if (!rec || rec === existing) return false;   // nothing readable, or the kept record stays as it is
  // Written as built (win32TaskRecord would read the identity again and drop the marks), into a profile already there.
  try { fs.lstatSync(store.profilePath(name)); } catch { return false; }
  try { store.writeProfile(name, { win32Task: rec }); return true; } catch { return false; }
}
/* kosmos#8478: what the profile records of the agent's last Windows task, for the runner its profile says it runs on
   now. null when nothing is recorded (an agent whose task was last written before this change), when the record is for
   another runner (its provider changed by some route that did not write the task), or for a Qwen or vendor agent
   (their account is restored from its own field). Otherwise { configDir, model, accountOk, modelOk }, where the two
   flags say whether each can still be put back (win32AccountThere, win32ModelOffered). One reading, shared by
   register.repair (what it builds) and delete-leftover.startsAgainWords (what the person is told), so the two cannot
   disagree.
   `orTask`: with nothing recorded, answer from the task if it is still registered. Only for the task-only delete's
   PLAN words, which describe the agent after that delete has recorded the task (recordWin32TaskFromTask); its outcome
   words and Restore's are read after the task is gone, so they say only what was actually recorded. */
function win32RecordedTask(name, opts) {
  let prof;
  try { prof = store.readProfile(name) || {}; } catch { return null; }
  let rec = prof.win32Task;
  // round 4: the plan's words read what the delete will record (refreshedRecord), not a record the task may contradict.
  if (opts && opts.orTask === true) rec = refreshedRecord(rec, win32TaskOnTask(name, false));
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  if (prof.provider === 'alibaba') return null;
  try { if (require('./anthropiccompat').vendorOf(prof.provider)) return null; } catch { return null; }
  const runner = providerRunner(prof.provider);
  if ((rec.runner || 'claude') !== runner) return null;
  const configDir = typeof rec.configDir === 'string' && rec.configDir ? rec.configDir : null;
  const model = typeof rec.model === 'string' && rec.model.trim() ? rec.model.trim() : null;
  // A value of a shape no writer here makes (hand-edited, damaged) is read as cannot be put back, never as "the default".
  const dirShaped = rec.configDir == null || configDir !== null;
  const modelShaped = rec.model == null || model !== null;
  const accountRemoved = rec.accountRemoved === true;   // round 1: its account was removed (forgetWin32TaskAccount)
  // round 2: why 'missing' when the delete found the task's account folder not there (win32TaskOnTask), else removed.
  const accountGone = accountRemoved ? (rec.why === 'missing' ? 'missing' : 'removed') : null;
  /* round 3: why a recorded folder cannot be put back, for the words and for the repair (which keeps only an
     'unreachable' or 'unreadable' one in the record). 'unverifiable': the record holds no identity (written before the check, or the
     folder held no account Kosmos could read then), so nothing says the folder still holds the same account, checked
     FIRST so a folder on a disk not connected is never promised back once it returns. 'unreachable': the folder is not
     a folder Kosmos can reach now. 'changed': its account now is not the recorded one (kosmos#8489: one that
     cannot be read right now is 'unreadable', kept like an unreachable one). 'unusable':
     a folder this runner cannot be put on (win32AccountThere's other refusals), or a damaged value. */
  let accountWhy = null;
  let identityNow = null;   // kosmos#8489: the identity just read and matched, which the repair records as is
  let unreadableReason = null;   // kosmos#8489: 'read' or 'confirm', with accountWhy 'unreadable'/'unreadableGaveUp'
  const identity = rec.account && typeof rec.account === 'object' ? rec.account : null;
  const unreadableBefore = rec.kept === true && Number.isInteger(rec.unreadable) && rec.unreadable > 0 ? rec.unreadable : 0;
  if (accountRemoved) accountWhy = accountGone;
  else if (!dirShaped) accountWhy = 'unusable';
  else if (configDir !== null) {
    let reachable = false;
    try { reachable = fs.statSync(configDir).isDirectory(); } catch { reachable = false; }
    if (!identity) accountWhy = 'unverifiable';
    else if (!reachable) accountWhy = 'unreachable';
    else if (!win32AccountThere(runner, configDir)) accountWhy = 'unusable';
    else {
      /* kosmos#8489 (b): an account that cannot be read right now (its config being written at that moment) is not one
         that changed: it starts on the main account this time and the folder is kept to try again, as one out of reach
         is. But not forever (a config torn by a crash never reads again): the record counts the Start at logins in a
         row that could not read it (one that cannot reach the folder neither adds to the count nor clears it), and the
         one that would make WIN32_UNREADABLE_LIMIT drops the folder. */
      let now;
      try { now = win32AccountIdentityRead(runner, configDir); } catch (e) {
        // A bug, not a busy file: logged, and read as before this card (changed), never kept.
        console.error(`kosmos#8489: reading the account in ${configDir} failed: ${e && e.message}`);
        now = null;
      }
      const match = !now ? 'changed' : now.unreadable ? 'unreadable' : accountMatch(identity, now.identity, runner, now.orgName);
      if (match === 'unreadable') accountWhy = unreadableBefore + 1 >= WIN32_UNREADABLE_LIMIT ? 'unreadableGaveUp' : 'unreadable';
      /* The reason the words give. A failed read is 'read'; a read that worked but cannot be compared with the
         record (an organization or workspace on one side only, nothing showing whose account it is) is 'confirm'. */
      if (match === 'unreadable') unreadableReason = now.unreadable ? (now.reason || 'read') : 'confirm';
      else if (match === 'changed') accountWhy = 'changed';
      else identityNow = now.identity;
    }
  }
  return {
    configDir, model, identity, accountRemoved, accountGone, accountWhy, identityNow, unreadableBefore, unreadableReason,
    accountOk: accountWhy === null,
    modelOk: modelShaped && win32ModelOffered(runner, model),
  };
}
/* kosmos#8478 round 1: an account removed (or disconnected, which renames its folder aside) frees its folder NAME, and
   the next sign-in reuses the lowest free one (accounts.nextWorkDir, openaiaccounts.nextWorkDir). The removal's own
   check finds an account's agents through their tasks only, so an agent whose task is gone is not in it, and its record
   would put it on whoever signs in next under that name. So every successful removal forgets that folder in each
   record that names it (the model stays): such an agent comes back on the main account, as it did before records.
   Never refuses or fails the removal (no new dead end), and never makes a profile. This Kosmos's profiles only: another
   Kosmos on this computer (a world this board is not serving) keeps its records. Answers the names cleared. */
function forgetWin32TaskAccount(dir) {
  // round 4: Windows only, as the records are (a profile carried to a Mac is never read, so it is not written there).
  if (process.platform !== 'win32') return [];
  if (typeof dir !== 'string' || !dir) return [];
  const fold = (p) => { const r = path.resolve(p); return process.platform === 'linux' ? r : r.toLowerCase(); };
  const gone = fold(dir);
  let files = [];
  try { files = fs.readdirSync(store.PROFILES).filter((f) => f.endsWith('.json')); } catch { return []; }
  const cleared = [];
  for (const f of files) {
    const key = f.slice(0, -'.json'.length);
    let rec;
    try { rec = (store.readProfile(key) || {}).win32Task; } catch { continue; }
    if (!rec || typeof rec !== 'object' || typeof rec.configDir !== 'string' || !rec.configDir) continue;
    if (fold(rec.configDir) !== gone) continue;
    /* accountRemoved: so the words say the account was removed, rather than read the null as "it was on the main
       account" and say it comes back on the account it was set to. */
    try { store.writeProfile(key, { win32Task: { ...rec, configDir: null, accountRemoved: true, removedDir: rec.configDir } }); cleared.push(key); } catch { /* best effort */ }
  }
  return cleared;
}
/* The one step the account modules' forgetAccount and removeAccount take after they answer (accounts.js,
   openaiaccounts.js, geminiaccounts.js and grokaccounts.js wrap their exports with it): on success, forget the folder
   in the records. Hands the answer back
   unchanged; a failure here is swallowed, because the account is gone either way. */
function afterAccountGone(dir, out) {
  // round 5: Windows only, and never able to fail the removal (the wrappers call this after it, inside a try).
  if (process.platform !== 'win32') return out;
  if (out && out.ok === true) { try { forgetWin32TaskAccount(String(dir == null ? '' : dir)); } catch { /* best effort */ } }
  return out;
}

/* kosmos#9744: a failed win32StartViaJob, as `act` (which of the three acts failed, in words) and `full` (the act and
   its reason, first line, cut to 200 characters). */
const WIN32_START_AT = {
  register: 'registering its startup job',
  run: 'running its startup job',
  supervisor: 'waiting for its supervisor to start',
};
const WIN32_START_UNKNOWN = 'starting it';
function firstLine(text) {
  return String(text == null ? '' : text).replace(/\r/g, '').trim().split('\n')[0].trim();
}
/* kosmos#9744: a start reason as the create RESPONSE carries it. The response can reach a browser on another device
   (through the relay), so a path in the reason, which can name the person's home folder, is cut out. A path can hold
   spaces, quotes and brackets ("Program Files (x86)", "OneDrive - Acme (Corp)"), so no character reliably ends one:
   from anything that starts a path (a drive, any backslash with the word before it, so an account such as
   DESKTOP-X\jane goes too, / or ~name/ not inside a word, or file:) the rest of the line becomes <path>. The reason is one line, so what goes is only what follows the path. created.jsonl and board.log
   keep the line as it was. */
function withoutPaths(text) {
  return String(text)
    .replace(/\bfile:[^\n]*/gi, '<path>')
    .replace(/[\w.$:-]*\\[^\n]*/g, '<path>')   // the word before a backslash goes too: a drive (C:) or an account
    .replace(/(^|[^A-Za-z0-9])(?:[A-Za-z]:\/|~[\w.-]*\/|\/)[^\n]*/g, '$1<path>');
}
function win32StartFailure(r) {
  const act = WIN32_START_AT[r && r.at] || WIN32_START_UNKNOWN;
  /* No carriage return: win32job cuts schtasks' CRLF output at the newline, which leaves one inside the brackets. */
  const why = firstLine(r && r.because) || 'no reason was returned';
  return { act, full: (act + ': ' + why).slice(0, 200) };
}

/**
 * Start it NOW, THROUGH ITS JOB -- and this is now the ONLY way an agent starts
 * on Windows (7c-2).
 *
 * 🛑 WHAT THIS REPLACES, AND WHY THE OLD SHAPE HAD TO GO. Both call sites used to
 * do two acts: `win32launch.launch()` to start an agent DIRECTLY, then
 * `win32job.install()` so a supervisor would start one at the next logon. Two
 * launch paths, and they produced DIFFERENT AGENTS -- the direct one is detached
 * (`cmd /c start`, `stdio: 'ignore'`) precisely so it outlives its starter, which
 * means nobody holds its stdin, which means IT CANNOT BE TOLD ANYTHING. That is
 * BLOCKER 1, and it was structural: the agent a person got when they pressed the
 * button was the one shape that can never be messaged.
 *
 * 🔑 SO THE TASK BECOMES THE LAUNCHER, IN BOTH DIRECTIONS. Registering the job and
 * running it now is ONE act producing ONE kind of agent: a streaming child held by
 * `win32supervisor.superviseStreaming`, whose stdin is the delivery channel. What
 * runs at logon and what runs when you press the button are the same command line,
 * so they cannot drift -- and `MultipleInstancesPolicy: IgnoreNew` means a second
 * run cannot put a second supervisor beside a RUNNING first. (Since the task runs
 * under `conhost --headless`, a `/Run` right after `/End` can overlap an old
 * supervisor that is still leaving, for about a second. The old one refuses to
 * start another agent (`mayStart`), the new one retries the channel it still holds
 * (`win32channel.serve`), and the old one's stop leaves the new one's state file
 * alone (`win32streamstate.clearState`).)
 *
 * ⚠️ AND A FAILED REGISTRATION IS NOW A FAILED START, WHICH IS A REAL TRADE. Before
 * this, a box where `schtasks` refused still got a running agent -- just not a
 * durable one, and the sentence said so. Now there is no agent at all. That is the
 * right side of the trade and it is chosen, not stumbled into: the fallback would
 * produce exactly the agent this slice exists to stop shipping -- one that looks
 * healthy on the board and silently cannot be talked to. Refusing with the reason
 * is honest; a working-looking agent that answers nobody is the failure this lane
 * keeps paying for.
 *
 * ⚠️ IT UNDOES ITS OWN REGISTRATION ON FAILURE, and that is not tidiness either.
 * `installJob` has no rollback of its own, so a task left behind by a failed start
 * would bring an agent up at the next logon that the person was told does not
 * exist -- the undisclosed-install defect `createAgentInner`'s rollback comment
 * describes, arriving through the adoption path instead.
 *
 * A failure returns `{ ok: false, atLogin: false, at, because }`, where `at` is 'register', 'run' or 'supervisor'
 * (kosmos#9744). createAgent reads `at` to say which act failed; installJob passes only `because` on.
 */
function win32StartViaJob(name, o) {
  const job = require('./win32job');
  const win32create = require('./win32create');
  const s = o || {};

  /* Snapshot BEFORE the job is registered: the supervisor can write its row the
     moment the task runs, and a snapshot taken after would race it. */
  const before = win32create.knownSessions();

  const installed = job.install(win32AgentSpec(name, s));
  /* kosmos#9744: `at` names which of the three acts failed (register, run, the supervisor's row), so a failed create
     can say where it stopped; before, the reason reached installJob's callers and was dropped by createAgent's. */
  if (!installed.ok) return { ok: false, atLogin: false, at: 'register', because: installed.because };

  /* Undo the registration and anything it started. The task goes first for the
     reason win32job's header gives: stopping is a job-level act, and a task ended
     after its process is killed is a window a logon can start it back up in. */
  const undo = (at, because) => {
    try { job.end(name); } catch { /* it may never have run */ }
    try { job.remove(name); } catch { /* best effort */ }
    return { ok: false, atLogin: false, at, because };
  };

  const ran = job.start(name);
  if (!ran.ok) return undo('run', ran.because);

  /* 🛑 `schtasks /Run` REPORTS SUCCESS WITHOUT HAVING STARTED ANYTHING -- measured
     on this box against a running task, and written up in engine/win32board.js. So
     its exit code is not evidence, and the evidence we DO have is the ownership
     record: the supervisor writes it before it spawns. See win32create.awaitSession
     for why that row rather than the roster. */
  const appeared = win32create.awaitSession(name, { before,
    waitMs: Number.isFinite(s.waitMs) ? s.waitMs : undefined,
    stepMs: Number.isFinite(s.stepMs) ? s.stepMs : undefined });
  if (!appeared.ok) return undo('supervisor', appeared.because);

  return { ok: true, atLogin: true, task: installed.task, sessionId: appeared.sessionId };
}

function installJob(name, opts) {
  const clean = String(name == null ? '' : name);
  forgetAgentProvider(clean);   // review 4
  if (!NAME_RE.test(clean)) {
    return { ok: false, because: 'that is not a name this product can build a job from' };
  }
  /* The platform is decided ONCE and reused for every win32 branch in this function
     (the unknown-presence guard, the #3296/#3391 gemini/grok refusal, and the win32
     launch arm below), rather than re-deriving `(opts.platform || process.platform)`
     at each -- Repo Convention #5, one derivation of one fact. Injected, not read, so a
     Mac can drive the win32 arm; defaults to the real platform. */
  const jobPlatform = (opts && opts.platform) || process.platform;
  /* 🛑 THE NEVER-OVERWRITE GUARD, AND IT DID NOT FIRE ON WINDOWS (#570). This
     stat-ed the plist, so on win32 it answered "no job here" for an agent whose
     Scheduled Task was registered and whose supervisor was running -- and the
     win32 arm below does not just register a task, it LAUNCHES THE AGENT. So
     `repair` (the restart notice's "Start at login", fed by a survey that
     called every Windows agent unregistered) would have spawned a SECOND live
     agent in the same folder for every agent on the board.

     ⚠️ UNKNOWN REFUSES ON win32 AND PROCEEDS ON darwin, and the asymmetry is the
     act, not the platform. On the Mac, proceeding past an unreadable
     LaunchAgents changes nothing a person has to undo: the plist write fails on
     the same permission and the agent is never started, so the old behaviour is
     kept exactly. On Windows the arm below LAUNCHES FIRST, and
     `win32job.install` overwrites with `/F` -- so proceeding on a look that
     failed is how two agents end up editing one folder. A refusal is
     recoverable in one click; a duplicate agent is not. */
  const already = jobPresence(clean, jobPlatform);
  if (already === 'yes') {
    return { ok: false, already: true, because: 'it already has one' };
  }
  if (already === 'unknown' && jobPlatform === 'win32') {
    return { ok: false, because: 'we could not check whether it already starts on its own, so nothing was changed' };
  }
  if (!fs.existsSync(workerDir(clean))) {
    return { ok: false, because: 'there is no folder for it on this computer' };
  }
  /* #3296/#3391: installJob (the backfill / adopt / repair / cross-world-import path, as
     opposed to createAgentInner which writes its own plist) now supports gemini/grok on
     the MAC (launchd) path. The agent's TRUE runner is read via `recordedRunner` (plist
     then profile.provider), not `opts`, because callers pass no runner for gemini/grok;
     the plist is then written with THAT runner and its own binary, so a gemini agent is
     no longer silently (re)installed as a CLAUDE job with claudeBin (the mis-launch the
     old root refusal existed to prevent). `wantRunner` is computed ONCE here and drives
     both the win32 launch arm and the plist write.
     📌 WIN32 RUNS gemini/grok NOW. The Windows supervisor drives them one turn at a time,
     as it does codex (engine/win32keyed.js), so the win32 launch arm below starts one with
     its own runner and binary; there is no longer a refusal here. */
  const wantRunner = (opts && opts.runner) || recordedRunner(clean);
  // #3568: the flag holds on this route too (connect, repair and backfill all reach installJob).
  if (wantRunner === 'antigravity' && !antigravityEnabled()) {
    return { ok: false, because: `${spokenName(clean)} runs on Antigravity, and setting up Antigravity agents is switched off on this computer, so it cannot be set up here while that is off` };
  }
  if (wantRunner === 'antigravity' && jobPlatform === 'win32' && !win32AgyOn()) {
    return { ok: false, because: REFUSE_ANTIGRAVITY_WIN32 };
  }
  /* #5977 review 5: a Qwen agent (its profile says alibaba) rebuilt with no Qwen account folder would be a plain
     OpenAI agent. Only when no job is there to keep its folder: a job that exists is the truth and is re-read. */
  if (wantRunner === 'codex' && !(opts && typeof opts.configDir === 'string' && opts.configDir) && !readJob(clean)) {
    let prov = null;
    try { prov = store.readProfile(clean).provider; } catch { prov = null; }
    if (prov === 'alibaba') return { ok: false, because: `${spokenName(clean)} runs on Qwen and its Qwen account is not known here; switch it to Qwen again to pick one` };
  }
  // #5977 review 3: a codex job on a Qwen home cannot be launched on Windows (no endpoint arguments there).
  if (wantRunner === 'codex' && jobPlatform === 'win32' && opts && typeof opts.configDir === 'string' && opts.configDir
    && require('./qwenaccounts').isQwenHome(opts.configDir)) {
    return { ok: false, because: REFUSE_QWEN_WIN32 };
  }
  // #3939: the Muse flag holds here too (connect, repair and backfill all reach installJob).
  if (wantRunner === 'muse' && !museEnabled(jobPlatform)) {
    return { ok: false, because: `${spokenName(clean)} runs on Meta Muse, which is not switched on on this computer, so it cannot be set up here` };
  }
  if (wantRunner === 'muse' && opts && typeof opts.configDir === 'string' && opts.configDir) {
    return { ok: false, because: REFUSE_MUSE_ACCOUNT };
  }
  /* 📌 gemini/grok are no longer refused on win32: the Windows per-turn supervisor runs them
     (engine/win32keyed.js through win32codexsup), so win32StartViaJob below starts one the
     same way it starts a codex agent. */
  /* #3568: Kosmos keeps no Antigravity accounts, and accountEnvVar would write any account dir
     into an agy job as CLAUDE_CONFIG_DIR (its default). Refuse one here, the same line create and
     setAccount take, so no path (backfill, repair, an import's first start) can do it. */
  if (wantRunner === 'antigravity' && opts && typeof opts.configDir === 'string' && opts.configDir) {
    return { ok: false, because: `${spokenName(clean)} runs on Antigravity, which signs in to Antigravity in its own window, so it cannot be set up on another account here` };
  }
  const { claudeBin, tmuxBin, codexBin, geminiBin, grokBin, antigravityBin, museBin } = binPaths(opts);
  /* 🛑 THE RUNNER IS DECIDED BEFORE THE BINARY IS CHECKED (#1159). This checked
     `claudeBin` unconditionally, so ADOPTING A CODEX AGENT WAS REFUSED ON A
     MACHINE WITH NO CLAUDE -- which is exactly the 'OpenAI, pre-existing agents'
     case: somebody who runs Codex and has never installed Claude. The message
     even said so, about a program that agent does not use. #3296/#3391: the same
     reasoning now covers gemini/grok -- decide the runner from wantRunner, then
     check that runner's own binary. */
  const runner = isNonClaudeRunner(wantRunner) ? wantRunner : null;
  const runnerBin = runner === 'codex' ? codexBin
    : runner === 'gemini' ? geminiBin
      : runner === 'grok' ? grokBin
        : runner === 'antigravity' ? antigravityBin
          : runner === 'muse' ? museBin
            : claudeBin;
  if (!DRY_RUN && runner === 'antigravity' && !agyNameOk(runnerBin, jobPlatform)) return { ok: false, because: AGY_NAME_REFUSAL };
  if (unusablePath(runnerBin) || unusablePath(tmuxBin)) {
    return { ok: false, /* ⚠️ NEITHER BINARY IS NAMED, and `tmux` least of all (Mona Lisa). A person
       who installed Kosmos has no reason to have heard the word, and it cost a
       real diagnostic step: Josh was sent `tmux ls` and got command not found,
       because Kosmos ships its own copy and never touches the machine's. Their
       action is identical either way. */
      because: 'we could not use the programs Kosmos runs agents with, so nothing was changed' };
  }
  /* ⚠️ THE RUNNER'S BINARY, NOT ALWAYS CLAUDE'S (#1159). A SECOND claude-only
     gate, four lines below the one already fixed: adopting a Codex agent on a
     machine with no Claude was refused HERE instead, with the same wrong
     message about a program that agent does not use. Found by a test that
     removes the claude stub -- every other test in that file ships one, so the
     perturbation reverting the first gate stayed green. */
  if (!DRY_RUN && !runnerRunnable(runnerBin)) {
    const missing = runner === 'codex' ? 'Codex'
      : runner === 'gemini' ? 'the Gemini runner'
        : runner === 'grok' ? 'the Grok runner'
          : runner === 'antigravity' ? 'Antigravity'
            : runner === 'muse' ? 'Muse Code'
              : 'Claude';
    return { ok: false, because: `we could not find ${missing} on this computer, so a job made now would never start` };
  }
  const modelArgWin = (opts && typeof opts.model === 'string' && opts.model.trim()) ? opts.model.trim() : null;
  const configDirWin = (opts && typeof opts.configDir === 'string' && opts.configDir) ? opts.configDir : null;
  const modelRecordedWin = Boolean(opts && opts.modelRecorded === true);   // kosmos#8478: see the win32 arm's guessed
  const accountRecordedWin = Boolean(opts && opts.accountRecorded === true);   // kosmos#8478 round 1: the same, for the account
  /* kosmos#8478 round 1: register.repair's recorded account folder it could not reach, kept in the record in place of
     the main account the task runs on, so the agent comes back on it at the next Start at login, if no change to the
     agent rewrites its task first (round 2). */
  const keepAccountWin = (opts && typeof opts.keepRecordedAccount === 'string' && opts.keepRecordedAccount) ? opts.keepRecordedAccount : null;
  // round 3: with the identity it was recorded with (it cannot be read from a folder out of reach).
  const keepIdentityWin = keepAccountWin && opts.keepRecordedIdentity && typeof opts.keepRecordedIdentity === 'object' ? opts.keepRecordedIdentity : null;
  // kosmos#8489: how many Start at logins in a row could not read the kept folder's account (this one included, if it did not).
  const keepUnreadableWin = keepAccountWin && Number.isInteger(opts.keepRecordedUnreadable) && opts.keepRecordedUnreadable > 0 ? opts.keepRecordedUnreadable : 0;
  /* kosmos#8489: the identity register.repair just read and matched. Recorded as it is, never read again here:
     the agent this call just started may be writing its config at that very moment. */
  const verifiedIdentityWin = opts && opts.verifiedIdentity && typeof opts.verifiedIdentity === 'object' ? opts.verifiedIdentity : null;
  /* 🛑 #570: WINDOWS HAS NO LAUNCHD, SO EVERYTHING BELOW THIS POINT IS MAC-ONLY.
     The rest of this function installs the supervisor script, writes a `.plist`,
     `launchctl enable`s the label and `bootstrap`s it. None of those exist on
     win32. `engine/win32launch.js` is that substrate for this platform -- it
     writes the trust entry, mints the session id + ownership record + sender
     token through win32create.prepareSession, and spawns an interactive,
     TOP-LEVEL, hidden-console agent pinned to the recorded id.

     ⚠️ IT RETURNS THE SAME SHAPE, deliberately, so every caller and every
     `steps` record above reads identically on both platforms. What differs is
     only `because`, and it is now EARNED rather than hedged: the keep-alive half
     landed (`engine/win32job.js` registers the at-logon Scheduled Task,
     `engine/win32supervisor.js` is the KeepAlive loop), so a Windows agent does
     come back at every login. The sentence still tracks the truth per agent --
     if the job could not be registered the launch stands and the `because` says
     plainly that it will not survive a restart, because promising a durability
     we did not get is the one failure nobody discovers until a reboot.

     📌 DRY_RUN still spawns nothing: it short-circuits before the launch, the
     same way it skips the plist write and lets the stubbed `run` stand in for
     launchctl. */
  /* ⚠️ THE PLATFORM IS INJECTED, not read, and that is not decoration. A branch
     that hard-reads `process.platform` cannot be asserted from the fleet's Macs,
     which is precisely how every defect in this lane survived -- the win32 arm
     stays unexercised and a green suite says nothing about it. `opts.platform`
     defaults to the real one, so production is unchanged and a Mac can still
     drive both sides. Same shape as store.dataRootFor and platform.isSupported.
     `jobPlatform` is computed once at the top of installJob (see there); this arm
     reuses it rather than re-deriving the expression a third time. */
  if (jobPlatform === 'win32') {
    if (DRY_RUN) {
      return { ok: true, started: true, model: modelArgWin,
        guessed: { model: (modelArgWin || modelRecordedWin) ? null : 'we do not know which model it was set to run on, so it will start on the default',
          account: (configDirWin || accountRecordedWin || isNonClaudeRunner(wantRunner)) ? null : 'it will run on your main Claude account' },
        because: 'set up and started now' };
    }
    /* 🔑 ONE ACT NOW, AND THE PROMISE IS NO LONGER SEPARABLE FROM THE FACT (7c-2).
       This was a launch followed by a registration, with the sentence tracking
       whether the second half landed -- because the agent could be running while
       its job was not. The job IS the launch here, so "it started" and "it will
       start again at every login" are the same piece of evidence, and there is no
       longer a state in which one is true and the other is not. */
    const launched = win32StartViaJob(clean, {
      runner, runnerBin, configDir: configDirWin, model: modelArgWin,
    });
    if (!launched.ok) return { ok: false, because: launched.because };
    /* kosmos#8478 round 7: an identity is read only when the caller says the folder is verified now
       (opts.accountVerified: register.repair after its identity check, discover's adoption that just chose it). A
       folder carried from elsewhere (worldstarts: read from another Kosmos's task at import, used when this one next
       opens, by which time its account may have been disconnected and its name reused) is recorded with none, which
       Start at login never trusts. */
    const verifiedWin = Boolean(opts && opts.accountVerified === true);
    const accountWin = !verifiedWin ? { account: null } : (verifiedIdentityWin && configDirWin ? { account: verifiedIdentityWin } : {});
    recordWin32Task(clean, configDirWin || !keepAccountWin
      ? { runner, configDir: configDirWin, model: modelArgWin, accountChosen: true, ...accountWin }
      : { runner, configDir: keepAccountWin, model: modelArgWin, account: keepIdentityWin, kept: true, unreadable: keepUnreadableWin, accountChosen: true });
    return {
      ok: true,
      started: true,
      model: modelArgWin,
      atLogin: true,
      guessed: {
        /* kosmos#8478: a model the profile recorded as none (the agent was set to the default) is known, not guessed;
           register.repair says so with modelRecorded, and the page's "no record of which model" line stays away. */
        model: (modelArgWin || modelRecordedWin) ? null : 'we do not know which model it was set to run on, so it will start on the default',
        account: (configDirWin || accountRecordedWin || isNonClaudeRunner(wantRunner)) ? null : 'it will run on your main Claude account',
      },
      because: 'set up and started now, and it will start again at every login',
    };
  }
  /* 🛑 THE tmux PREFLIGHT SITS BELOW THE win32 RETURN, AND THE ORDER IS THE WHOLE
     POINT (#570 x #1185, resolved on merge). Windows has no tmux and needs none:
     the win32 arm above runs agents through the Claude CLI and returns before
     this line. Hoisting this check above that branch -- which is what a
     mechanical merge does, since #1185 landed exactly where the win32 arm sits --
     would refuse EVERY Windows create with "we could not find the terminal
     program Kosmos runs agents in", a program that platform does not use.

     ⚠️ THAT IS NOT HYPOTHETICAL, IT IS THIS LANE'S RECURRING DEFECT. #2304 was
     the same shape one function over: `installedCheck` required tmux on every
     platform, so a healthy Windows box permanently reported that it could not run
     agents. A tmux requirement belongs to the launchd/tmux path, never above it. */
  /* #1185: SYMMETRY WITH THE RUNNER CHECK ABOVE. The runner is existence-checked
     (runnerRunnable), tmux was only injection-checked (unusablePath), so a MISSING
     tmux wrote a plist naming a binary that is not there, `launchctl bootstrap`
     failed, and the adoption reported the opaque "could not start it just now" with
     no cause -- the exact class the creation path already pre-flights (#1616's
     `runnerRunnable, not existsSync, for the runner AND for tmux`). A job that names
     an absent tmux can never start, so refuse before writing rather than write a
     doomed one. Named the way installJob names the other program above -- not the
     word "tmux", which a person who installed Kosmos has no reason to know. */
  if (!DRY_RUN && !runnerRunnable(tmuxBin)) {
    return { ok: false, because: 'we could not find the terminal program Kosmos runs agents in on this computer, so a job made now would never start' };
  }
  const installed = DRY_RUN ? { ok: true } : installSupervisor();
  if (!installed.ok) {
    return { ok: false, because: installed.missingFile
      ? `a file this app needs to start agents (${installed.missingFile}) is missing from this installation, so the job would fail every time it ran`
      : 'the startup script could not be put in place, so the job would fail every time it ran' };
  }
  const modelArg = (opts && typeof opts.model === 'string' && opts.model.trim()) ? opts.model.trim() : null;
  const configDir = (opts && typeof opts.configDir === 'string' && opts.configDir) ? opts.configDir : null;
  if (jobPlatform === 'linux') {
    const lj = require('./linuxjob');
    try {
      if (!DRY_RUN) {
        lj.writeUnitFile(lj.unitPath(clean), lj.unitFor(clean, runnerBin, tmuxBin, modelArg, configDir, runner));
      }
    } catch (e) {
      // #4918 review 8: unitSafe's refusal is a sentence the person can act on (a path with $ or %); keep it.
      const why = /cannot go into a systemd unit|model name/.test(String((e && e.message) || '')) ? ` (${e.message})` : '';
      return { ok: false, because: 'we could not write the job file' + why };
    }
    if (runner === 'codex') {
      try { trustCodexFolder(workerDir(clean), configDir, !configDir); } catch { /* not worth failing the adoption */ }
      try { dismissCodexUpdateNotice(configDir, !configDir); } catch { /* same */ }
    }
    let started = false;
    let alreadyRunning = false;   // review 25: an active unit keeps running on its old settings; that is not a failure
    let runningButNotEnabled = false;   // review 37: active, but systemd refused the reload or enable
    let lingering = true;
    let atLogin = true;   // #4918 review 15: false when systemd refused the reload or enable (nothing brings it back)
    if (DRY_RUN) {
      started = true;   // #4918 review 1: a dry run starts nothing, as the creation path's Linux arm does
    } else {
      try {
        lingering = linuxRun(() => lj.enableLinger()).lingering;
        /* review 23: a start of an already-active unit does nothing and exits 0, leaving the old ExecStart running.
           As the Mac's bootstrap of a loaded job, that is "next start", not "started now". */
        const wasActive = Boolean(linuxRun(() => lj.loaded(clean)));
        const r = linuxRun(() => lj.start(clean));
        // review 37: "already loaded" only when systemd took the change; a refused reload or enable (masked, say)
        // leaves it running on its old settings and starting at no login, which is its own sentence.
        alreadyRunning = wasActive && Boolean(r && r.ok === true);
        runningButNotEnabled = wasActive && !(r && r.ok === true);
        started = !wasActive && Boolean(r && r.ok === true);
        if (!started && /did not (enable|reload)/.test(String((r && r.because) || ''))) atLogin = false;
      } catch { started = false; }
    }
    return {
      ok: true,
      started,
      alreadyRunning,
      runningButNotEnabled,   // #4918 review 39: worldstarts words this case itself
      atLogin,
      model: modelArg,
      guessed: {
        model: modelArg ? null : 'we do not know which model it was set to run on, so it will start on the default',
        account: (configDir || isNonClaudeRunner(wantRunner)) ? null : 'it will run on your main Claude account',
      },
      because: alreadyRunning
        ? 'set up; systemd already has it loaded, so the new settings take effect at its next restart'
          // #5445: with linger off it also stops at logout, which the started-now sentences below say and this one did not.
          + (lingering ? '' : '. It stops when you log out: this computer does not let Kosmos keep it running (systemd linger is off)')
        : runningButNotEnabled
        ? 'it is running now on its old settings, but systemd would not take the new ones, so it will not start again on its own'
        : !started
        ? 'set up, but systemd could not start it just now'
        : lingering
          ? 'set up and started now, and it keeps running with nobody logged in'
          : 'set up and started now, but it stops when you log out: this computer does not let Kosmos keep it running (systemd linger is off)',
    };
  }
  try {
    if (!DRY_RUN) {
      writePlistFile(plistPath(clean), plistFor(clean, runnerBin, tmuxBin, modelArg, configDir, runner), { mkdir: true });
    }
  } catch {
    return { ok: false, because: 'we could not write the job file' };
  }
  /* 🔑 AN ADOPTED CODEX AGENT GETS THE SAME FIRST-RUN SETUP AS A CREATED ONE
     (#1315). Creation trusts the folder and answers the update notice; adoption
     went through a different door and did neither, so a connected Codex agent
     would meet a trust prompt and an update prompt that nothing will answer --
     and the board reads both panes as `unknown`.
     ⚠️ Best-effort, after the job is written: neither is worth failing an
     adoption over, and both are re-done at launch. */
  if (runner === 'codex') {
    try { trustCodexFolder(workerDir(clean), configDir, !configDir); } catch { /* not worth failing the adoption */ }
    try { dismissCodexUpdateNotice(configDir, !configDir); } catch { /* same */ }
  }
  /* ⚠️ enable BEFORE bootstrap. `remove` sticks by writing a per-user `disable`
     override keyed on the LABEL, and that override outlives the plist, so
     bootstrapping into a standing disable is REFUSED (measured on macOS 26.7,
     #4254: `Bootstrap failed: 5: Input/output error`, nothing loaded) and the
     repaired agent never comes up. The uninstaller documents the same ordering
     for the same reason. */
  let started = false;
  try {
    run('/bin/launchctl', ['enable', `gui/${process.getuid()}/${serviceLabel(clean)}`]);
  } catch { /* a name that was never disabled has nothing to enable */ }
  try {
    const r = run('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, plistPath(clean)]);
    started = Boolean(r && r.ok !== false);
  } catch { started = false; }
  /* ⚠️ THE JOB STAYS EITHER WAY, and this is the one place that differs from
     creation's rollback. A failed bootstrap during creation leaves nothing a
     person owns; here the agent already exists, and the file on disk is what
     makes it come back at the NEXT login even if it could not be started now.
     Removing it would throw away the fix to keep the report tidy. */
  return {
    ok: true,
    started,
    model: modelArg,
    /* What we had to assume rather than read, for the caller to say out loud. */
    guessed: {
      model: modelArg ? null : 'we do not know which model it was set to run on, so it will start on the default',
      account: (configDir || isNonClaudeRunner(wantRunner)) ? null : 'it will run on your main Claude account', // #3568: only a Claude agent runs on a Claude account
    },
    because: started
      ? 'set up to start at every login, and started now'
      : 'set up to start at your next login, but we could not start it just now',
  };
}

/**
 * Make an agent, and report honestly about how far it got.
 *
 * Returns `{ outcome, because, steps }`. `steps` records each thing attempted
 * and whether it worked, because a half-made agent is a real state and the
 * operator has to be able to see which half.
 */
/* ── the birth record (#157) ─────────────────────────────────────────────
   One append-only line per creation ATTEMPT, refusals included: state (a
   folder, a plist, a profile) can be deleted by anything, and when it is,
   "was this agent ever created by Kosmos?" has no answer. An event log is
   the only thing that answers "did this happen" after the state is gone,
   which is the question Josh actually asked ("we would at least have a
   record of the number of agents"). Best-effort by design: a creation must
   never fail because its receipt could not be written, so the append is
   swallowed and the outcome still returned. */
function createdLogFile() { return path.join(supportDir(), 'created.jsonl'); }
function recordBirth(entry) {
  try {
    fs.mkdirSync(supportDir(), { recursive: true });
    fs.appendFileSync(createdLogFile(), JSON.stringify(entry) + '\n', 'utf8');
  } catch { /* the record is a receipt, never a gate */ }
}
/* The record, read back: newest last, bad lines skipped rather than one
   torn write poisoning the whole answer. */
function createdLog() {
  let raw;
  try { raw = fs.readFileSync(createdLogFile(), 'utf8'); } catch { return []; }
  return raw.split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter((e) => e && typeof e === 'object');
}

/* #3038: the MONOTONIC count of agents this install has ever CREATED, for the
   created beacon. The homepage "agents created" number must grow with CREATIONS,
   not track the live RUNNING roster (safeRoster) -- the old beacon sent the
   running count, so a created-but-stopped agent never grew it and the server's
   Math.max(existing,count) froze at peak-running. Counted from the append-only
   birth log (created.jsonl): every creation ATTEMPT is one line, so this counts
   the ones that actually made an agent -- outcome CREATED or PARTIAL -- and
   excludes REFUSED (nothing was made) and UNKNOWN. This is the SAME "created or
   partial line is the tie" interpretation register.js uses to decide an agent
   was ever made here. It only sees births since the birth log shipped (#157);
   agents created before that are not in the log and cannot be counted here.
   #4350: minus the setup guide Kosmos created by itself (isAutoGuideBirth, below). */
function createdCount() {
  // Lazy, once per call: setup-assistant.js requires this file, so a top-level require would cycle.
  const sa = require('./setup-assistant');
  return createdLog().filter((e) => (e.outcome === OUTCOME.CREATED || e.outcome === OUTCOME.PARTIAL)
    && !isAutoGuideBirth(e, sa)).length;
}

/* #4350 (Splinter's call on the card): the setup guide Kosmos creates by itself is not an
   agent the PERSON created, so it is left out of the public "agents created" number. It is
   recognised by all three things setup-assistant.js writes for it, read from its own constants:
   GUIDE_CREATED_BY, SETUP_ROLE_KEY and a purpose starting with one of GUIDE_PURPOSE_PREFIXES
   (the current one and 0.6.70's). (The team route lets an
   operator set createdBy, so role alone or createdBy alone would drop real agents.)
   ⚠️ An install that already reported a count INCLUDING its guide keeps that higher number on
   the collector (Math.max), so its next creation does not move the public total once. */
function isAutoGuideBirth(e, sa = require('./setup-assistant')) {
  return e.createdBy === sa.GUIDE_CREATED_BY && e.role === sa.SETUP_ROLE_KEY
    && sa.GUIDE_PURPOSE_PREFIXES.some((pre) => String(e.purpose || '').startsWith(pre));
}

/* #1916: REAL liveness for a CLAUDE account. `claude auth status` (what
   subscription.checkLive is built on) reports a STORED login, not a working
   token -- proven in the field: a fully-expired OAuth token badged as "Signed
   in", so #1903's create gate accepted a dead account and produced an agent that
   401'd on its first turn. And #1315's `/v1/models` shape does NOT translate: a
   Claude account is an OAuth SUBSCRIPTION token, not an API key, so that endpoint
   would validate the wrong thing (false negatives on live accounts).

   The only reliable validator for an OAuth subscription token is Claude Code's
   OWN auth -- a real `claude -p` call. It costs a small model call, so it is used
   ONLY here (the create gate, once per create), NEVER on the badge/poll (that is
   driven from observed outcomes instead; separate card).

   🛑 CLASSIFY BY OUTPUT CONTENT, NOT JUST EXIT CODE. A dead token can retry and
   time out, printing its 401 before we kill it; the captured text still reads
   dead. And ONLY A GENUINE AUTH FAILURE IS DEAD -- capacity/cost/network/rate all
   FAIL OPEN (UNKNOWN). An account at its weekly cap is a live, paid, good sign-in
   whose real call fails; refusing it would block the users using the product
   hardest, the exact false negative this family must not ship (#1315, #1916).

   ⚠️ CAPACITY MARKERS MUST NOT INCLUDE "Retrying": a dead-token 401 co-prints a
   retry line (#874), so keying capacity on "Retrying" would fail a real dead
   token open. Capacity is genuine usage/rate/overload only. */
/* 🛑 SPECIFIC auth-failure strings ONLY -- NOT a bare "Please run /login". Since
   this is tested before the exit-0 shortcut, a broad marker that a LIVE call
   might print (an update/onboarding notice carrying "/login") would FALSE-REFUSE
   a good account -- the false negative this family must never ship. Every
   alternative here is a genuine dead-sign-in string from Claude Code 2.1.258 and
   would not appear in a successful "reply ok" response. The tester's line
   ("Please run /login · API Error: 401 OAuth access token has expired.") is
   caught by "OAuth access token has expired", not by the remedy phrase. */
/* #9031's three ("Not logged in", "login reached its time limit", "OAuth session expired and could not be refreshed") are
   back (kosmos#9082). 0.8.23's promote gate found them refusing a signed-in DEFAULT account, because this probe then set
   CLAUDE_CONFIG_DIR=<home>/.claude for the default too, and Claude Code reads another Keychain entry when the variable is
   set (#2129): usually none ("Not logged in"), or a stale one ("OAuth session expired", measured on a fleet Mac whose
   hashed entry was a month old). The probe now reads the login the account's agents use (claudeProbeDir: the default
   account as its agents run), so those words name a dead login again; they live in CLAUDE_DEAD_STATE below and count only
   from a run that failed. Measured 11-25 from a launchd job with the board's environment: unset -> "ok"; set -> "OAuth
   session expired". */
const CLAUDE_DEAD_AUTH = /OAuth access token (?:has expired|has been revoked|is invalid)|OAuth token revoked|Login expired|authentication_error|API Error:\s*401\s+Invalid API key/i;
/* Review 1: #9031's three describe a STATE, not a refused request, so they count only from a run that failed (a non-zero
   exit): a notice carrying one of them on a run that answered can never refuse a good account. */
const CLAUDE_DEAD_STATE = /login reached its time limit|OAuth session expired and could not be refreshed|Not logged in\s+[\u00b7_]\s+Please run \/login/i;
const CLAUDE_CAPACITY = /usage limit|reached your .{0,40}limit|\/usage-credits|rate[ _-]?limit|overloaded/i;

let claudeProbe = null;
/** Tests only: inject a fake `claude -p` probe returning {exitCode, out}. Own
    seam, matching subscription.setRunner / openaiaccounts.setFetcher. */
function setClaudeProbe(fn) { claudeProbe = typeof fn === 'function' ? fn : null; }

/* kosmos#9082: the folder to probe an account with, as the account's agents run, or null for unset. Claude Code keeps
   the default's login in the plain Keychain entry and reads it only with CLAUDE_CONFIG_DIR UNSET; set to <home>/.claude
   it reads a hashed entry (#2129; claudeloginlive, loginexpiry.serviceNameFor and usagepoll key on the same bit). So:
   - a labelled account (or an unreadable isDefaultDir answer): its folder, as before;
   - the default, when the tmux server carries a global CLAUDE_CONFIG_DIR: that folder, because bin/agent-supervisor.sh
     pins default agents to it (EFFECTIVE_CCD, #3417; review 1: probing unset there would refuse a working account);
   - the default otherwise: unset;
   - a sandboxed board (AGENT_WORKFORCE_HOME, so the default folder is not the person's real ~/.claude): its folder, so
     a sandbox never probes the real login (review 1; usagepoll refuses the same). */
let probeRealHomeForTests = null;
/** Tests only: the folder claudeProbeDir treats as the person's real home (a test sandboxes HOME). null: the OS's. */
function setProbeRealHomeForTests(home) { probeRealHomeForTests = typeof home === 'string' && home ? home : null; }
function claudeProbeDir(dir, opts) {
  let def = null;
  try { def = require('./accounts').isDefaultDir(dir); } catch { def = null; }
  if (def !== true) return dir || null;
  /* Review 3: the home from the user database, not $HOME (usagepoll.realHomeDir does the same), so a harness that
     sandboxes HOME itself never probes the person's real login either. */
  let home = probeRealHomeForTests;
  if (home == null) { try { home = os.userInfo().homedir; } catch { home = null; } }
  let real = false;
  try { real = Boolean(home) && path.resolve(dir) === path.join(home, '.claude'); } catch { real = false; }
  if (!real) return dir;
  /* Review 2: the tmux the board itself reads its server through (status.boardTmux), not a bare `tmux` that may not be on
     the board's PATH: a lookup that cannot run reads as nothing pinned, while the supervisor's baked tmux may see a pin. */
  const o = { ...(opts || {}) };
  if (!o.run && !o.bin) { try { o.bin = require('./status').boardTmux(); } catch { /* sessionccd's own default */ } }
  let pinned = null;
  try { pinned = require('./sessionccd').globalClaudeDir(o); } catch { pinned = null; }
  return pinned ? pinned : null;
}

/* kosmos#9082: with CLAUDE_CONFIG_DIR unset, what `claude -p` needs to find the plain Keychain entry is USER (measured
   11-25 from a launchd job: no USER -> "Not logged in"; no HOME -> still "ok"). The board's launchd job has both, and the
   earlier #3136/#3189 failures were most likely a stripped USER. So a probe of the default fills them from the operating
   system when they are missing, rather than let a missing variable read as a dead login. */
function fillLoginIdentity(env) {
  let who = '';
  try { who = os.userInfo().username || ''; } catch { who = ''; }
  if (who && !env.USER) env.USER = who;
  if (who && !env.LOGNAME) env.LOGNAME = who;
  if (!env.HOME) { try { env.HOME = require('./accounts').homeDir(); } catch { /* leave it */ } }
}

function defaultClaudeProbe(configDir) {
  return new Promise((resolve) => {
    let bin; try { bin = runners.resolveBin('claude').bin; } catch { bin = null; }
    if (!bin) { resolve({ exitCode: null, out: '' }); return; }
    const env = { ...process.env };
    // #5386: every spelling (a copy of process.env keeps names as spelled).
    if (configDir) envSet(env, 'CLAUDE_CONFIG_DIR', configDir); else envDelete(env, 'CLAUDE_CONFIG_DIR');
    fillLoginIdentity(env);   // review 1: both arms (not measured for a labelled folder's entry; filling a missing USER costs nothing)
    // Overridable only so a test can drive the timeout/partial-output path
    // quickly; unset in production, where 15s is the wait before a hung probe is
    // killed and its partial output classified.
    const t = Number(process.env.AGENT_WORKFORCE_CLAUDE_PROBE_TIMEOUT_MS);
    const timeout = Number.isFinite(t) && t > 0 ? t : 15000;
    /* 🛑 --strict-mcp-config ISOLATES THE PROBE FROM THE ACCOUNT'S MCP SERVERS.
       In -p mode Claude Code otherwise initializes the account's configured MCP
       connectors, and a connector whose OWN OAuth token is expired (a Google
       Drive / Discord connector, say) prints auth diagnostics to stderr that we
       would classify -- misreading a LIVE, paid account with one broken connector
       as a dead sign-in and false-refusing the create. This flag uses only MCP
       servers from --mcp-config (none given), ignoring all others, so the probe
       measures the ACCOUNT's own auth and nothing else. */
    /* kosmos#9269: through tunnelCommand (#8449's seam), so a node stand-in runs on Windows: a .js path starts as this node
       with the script first, and a real claude (an executable) starts exactly as before. */
    const probeCmd = require('./tunnelcommand').tunnelCommand(bin, ['-p', '--strict-mcp-config', 'reply with the single word ok']);
    execFile(probeCmd.file, probeCmd.args,
      { env, timeout, maxBuffer: 1 << 20, killSignal: 'SIGKILL' },
      (err, stdout, stderr) => {
        // On timeout, err.killed is true and partial stdout/stderr survive -- the
        // 401 a retrying dead token printed is classified below, not discarded.
        const out = String(stdout || '') + '\n' + String(stderr || '');
        const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
        resolve({ exitCode, out });
      });
  });
}

/**
 * The live state of a CLAUDE account's OWN sign-in, via a real `claude -p`.
 * Returns a subscription.STATE: CONNECTED (a real call succeeded), NONE (a
 * positively-confirmed auth failure), or UNKNOWN (anything we cannot confirm is
 * dead -- capacity, rate, overload, network, or an unrunnable claude).
 */
async function claudeAccountLive(configDir) {
  return (await claudeAccountCheck(configDir)).state;
}
/* #3997 review 1: the same verdict, plus `refused`: an UNKNOWN whose probe reported an exit code other than 0 and
   whose output has neither the capacity nor the dead-sign-in words. With the real probe (defaultClaudeProbe) that is
   BROAD, measured from its code by reviews 2 and 3: it reports 1 for any error without a numeric code, so a refusal
   (a 403 permission error, a disabled organisation), a timeout (killed, no code) or a failed exec all count. Every one
   of those is a Check now that failed, which Josh's ruling A keeps non-green, so the row falls back to unverified
   until a later outcome. Not `refused`: capacity (the account is fine, only busy), a probe that throws, and a claude
   that cannot be found at all (the probe reports no exit code then). Check now uses it so a row's login-green does not outlive a failed
   check it just saw; the create gate still reads only the state, so it is unchanged. */
async function claudeAccountCheck(configDir) {
  const subscription = require('./subscription');
  const run = claudeProbe || defaultClaudeProbe;
  let res;
  try { res = await run(configDir); } catch { return { state: subscription.STATE.UNKNOWN, refused: false }; }
  const text = String((res && res.out) || '');
  const exit = res && typeof res.exitCode === 'number' ? res.exitCode : null;
  /* CONTENT before EXIT CODE, the module's own doctrine (a status code is the
     trap that has bitten this fleet repeatedly). Capacity first, so a live-but-
     capped account whose 401-ish text also carries a usage/rate string fails
     open rather than being called dead. Then a genuine auth failure is dead
     REGARDLESS of exit code -- so a dead token that somehow exits 0 while
     printing its 401 is still caught, not false-accepted by the exit-0 shortcut.
     A clean exit 0 with neither marker (the "reply ok" response) is CONNECTED. */
  if (CLAUDE_CAPACITY.test(text)) return { state: subscription.STATE.UNKNOWN, refused: false }; // live but capped/overloaded
  if (CLAUDE_DEAD_AUTH.test(text)) return { state: subscription.STATE.NONE, refused: false };   // positively dead
  if (exit !== null && exit !== 0 && CLAUDE_DEAD_STATE.test(text)) return { state: subscription.STATE.NONE, refused: false };   // kosmos#9082
  if (exit === 0) return { state: subscription.STATE.CONNECTED, refused: false };           // a real call went through cleanly
  // network/unrunnable/other. A non-zero exit code is a failed check (see above); no exit code (claude was not
  // found) is not.
  return { state: subscription.STATE.UNKNOWN, refused: exit !== null && exit !== 0 };
}

/**
 * Is the account a new agent would run on actually able to sign in? (#1903)
 *
 * 🛑 THE GAP THIS CLOSES. createAgentInner points a new agent at the chosen
 * account's config dir and never checks the credential there is LIVE, so an
 * account whose stored token has expired produces an agent that reports created,
 * runs, receives its first message, and 401s on its first API call -- exactly
 * what a real tester hit on a fresh Claude agent (Fable 5, "OAuth access token
 * has expired", 2026-09-02). This is the SAME structure-not-liveness gap #1315
 * fixed for OpenAI's add flow; here it is applied to create.
 *
 * ⚠️ ASYNC, SO createAgentInner STAYS SYNC. Its 158 test call sites and every
 * caller are untouched; the route awaits THIS before calling createAgent, the
 * same shape #1315 used (addWithKeyLive at the route, addWithKey left sync).
 *
 * 🔑 THE #1315 ASYMMETRY, DELIBERATELY. Refuse only a POSITIVELY-confirmed dead
 * sign-in (checkLive state NONE). A key/account we cannot confirm dead
 * (unreachable, a scope-restricted answer) returns ok:true and proceeds -- never
 * block a legitimate account on an answer that does not confirm it is broken. An
 * account we cannot even RESOLVE also returns ok:true, so createAgentInner keeps
 * ownership of the "we do not know that account" refusal rather than this
 * pre-check second-guessing it.
 *
 * #9701: EVERY refusal carries a `code` beside its sentence: 'sign_in' for a sign-in that is dead or lapsed,
 * 'account_unusable' for every other refusal. POST /api/agents passes it on, and the promote gate
 * (tools/staging-agent-online-check.sh) routes on it; a refusal with no code would be routed on its words again.
 *
 * @returns {Promise<{ok:true}|{ok:false, code:'sign_in'|'account_unusable', because:string}>}
 */
async function accountConnectable({ provider, accountDir } = {}) {
  const subscription = require('./subscription');
  const NONE = subscription.STATE.NONE;
  const dir = (accountDir !== undefined && accountDir !== null && String(accountDir) !== '') ? String(accountDir) : null;
  /* Absent provider means anthropic (createAgentInner's own default). Anything
     that is neither a known provider is NOT ours to refuse here: createAgentInner
     answers it with REFUSE_PROVIDER ("pick a provider from the list"), and
     routing a bogus provider into the Claude arm below would surface a Claude
     sign-in error for what is really a provider mistake. */
  const prov = (provider !== undefined && provider !== null && String(provider) !== '') ? String(provider) : 'anthropic';
  /* #5977 review 5: a Qwen account whose endpoint positively refuses (its key, or it lacks the model) is refused
     here, as the other keyed providers are (#1315); one that cannot be reached is not (Ollama may simply be closed). */
  if (prov === 'alibaba') {
    if (!dir) return { ok: true };   // createAgentInner refuses a Qwen create with no account
    try {
      const qwen = require('./qwenaccounts');
      // Review 7: only a listed account is asked; an unknown folder is createAgentInner's to refuse in its own words.
      const listed = qwen.list().find((a) => a.dir === require('path').resolve(dir));
      if (!listed) return { ok: true };
      const live = await qwen.checkLive(listed.dir);
      if (live && live.state === qwen.STATE.NONE) return { ok: false, code: 'account_unusable', because: `that Qwen account cannot be used: ${live.because}` };   // #9701
    } catch (err) {
      console.error('#1916: account liveness precheck errored in qwen (failing open):', (err && err.stack) || err);
    }
    return { ok: true };
  }
  /* #7206: a vendor account (DeepSeek), checked the way Qwen's is: its own live check (the vendor's model list, free),
     never the Claude sign-in probe. Only while its own switch is on: off, createAgentInner refuses it right after. The
     switch is read for this computer's own platform (no caller passes one; only a test's opts.platform can differ). */
  { const compat = require('./anthropiccompat'); const v = compat.vendorOf(prov);
    if (v) {
      if (!dir || !compat.enabled(process.platform, v.id)) return { ok: true };
      try {
        const listed = compat.list(prov).find((a) => a.dir === require('path').resolve(dir));
        if (!listed) return { ok: true };   // createAgentInner refuses an unknown account with its own words
        const live = await compat.checkLive(listed.dir);
        if (live && live.state === compat.STATE.NONE) return { ok: false, code: 'account_unusable', because: `that ${v.name} account cannot be used: ${live.because}` };   // #9701
      } catch (err) {
        console.error('#1916: account liveness precheck errored in ' + prov + ' (failing open):', (err && err.stack) || err);
      }
      return { ok: true };
    } }
  if (prov !== 'anthropic' && prov !== 'openai' && prov !== 'google' && prov !== 'xai') return { ok: true };

  /* #3566: Gemini and Grok, now creatable from the page. A NAMED account is checked live
     with its provider, and a positively-rejected key is refused here rather than making an
     agent that 401s on its first turn (the #1315 rule the other two already get). The
     default env-key door (no dir) is not checked: the board cannot see the supervisor's
     launch environment, the same fail-open createAgentInner documents for it. The one
     exception is a default Grok subscription, which the board CAN see (#3391, below). An
     unknown dir is createAgentInner's to refuse. */
  if (prov === 'google' || prov === 'xai') {
    const failOpenK = (where, err) => {
      console.error('#1916: account liveness precheck errored in ' + where + ' (failing open):', (err && err.stack) || err);
      return { ok: true };
    };
    // #3391: one sentence for a lapsed subscription, default or named.
    /* It points at the account row's Sign in again (#3391 part 2), which works for a named
       account and for the default ~/.grok alike. Only reached for authMode 'subscription',
       which today only a Grok account has: if Gemini ever gains a sign-in, check that its
       rows offer Sign in again before this sentence is said about one. */
    /* The row offers Sign in again only when the account's email can be read (the engine tells
       a refresh from a swap by it), so without one the sentence names what that row does have. */
    /* Without an email there is no Sign in again, and a new sign-in never merges into such an
       account; it lands as a new account, or refreshes ANOTHER account with its email, so the
       sentence names it by what the person did rather than calling it new. The
       same sentence serves a default row (which has no Disconnect) and a named one. */
    const expiredSignIn = (w, email) => `That ${w} sign-in has expired, so an agent created on it could not run. `
      + (email
        ? `Sign in again on that account in Settings, AI Models, or choose another ${w} account for this agent.`
        : `Sign in with Add a provider in Settings, AI Models, then choose the ${w} account you signed in to for this agent.`);
    /* #3391: a DEFAULT grok account that is a subscription sign-in is the one default the
       board CAN see (it is listed), so a lapsed one is refused here as the named one is. */
    if (!dir && prov === 'xai') {
      const grok = require('./grokaccounts');
      let def;
      try { def = grok.list().find((a) => a.isDefault && a.authMode === 'subscription') || null; } catch (err) { return failOpenK('Grok.list (default)', err); }
      if (!def) return { ok: true };
      let dlive;
      try { dlive = await grok.checkLive(def.dir); } catch (err) { return failOpenK('Grok.checkLive (default)', err); }
      if (dlive && dlive.state === NONE) {
        return { ok: false, code: 'sign_in', because: expiredSignIn('Grok', def.email) };   // #9701
      }
      return { ok: true };
    }
    if (!dir) return { ok: true };
    const mod = require(prov === 'google' ? './geminiaccounts' : './grokaccounts');
    const word = prov === 'google' ? 'Gemini' : 'Grok';
    const vendor = prov === 'google' ? 'Google' : 'xAI';
    let list; try { list = mod.list(); } catch (err) { return failOpenK(word + '.list', err); }
    const acct = list.find((a) => a.dir === path.resolve(dir));
    if (!acct) return { ok: true };
    let live; try { live = await mod.checkLive(acct.dir); } catch (err) { return failOpenK(word + '.checkLive', err); }
    if (live && live.state === mod.STATE.NONE) {
      /* #3391: a Grok subscription account has no key; its NONE is a lapsed sign-in. */
      if (acct.authMode === 'subscription') return { ok: false, code: 'sign_in', because: expiredSignIn(word, acct.email) };   // #9701
      return { ok: false, code: 'account_unusable', because: `${vendor} rejected that ${word} account's key, so an agent created on it could not run. `
        + 'Add a working key in Settings, AI Models.' };
    }
    return { ok: true };
  }

  /* 🛑 THE FAIL-OPEN CLASS, NAMED (#1916) so the next fail-open guard added here
     does not reproduce it. claudeAccountLive / openai.checkLive / *.list() return
     a STATE or value for every ENVIRONMENTAL case (network, rate, usage cap,
     overload, timeout, unrunnable) and do NOT throw for those. So a throw
     reaching one of the catches below is OUR OWN CODE crashing -- a ReferenceError
     already did exactly this and a silent `catch { return {ok:true} }` let the
     gate accept dead accounts, indistinguishable from a restricted network. A
     crash is a BROKEN GATE, not an unconfirmable account: it must be LOUD. This
     still fails OPEN on purpose (a validator bug must not block every create),
     but logs the crash distinctly so it is visible and can never impersonate
     environmental uncertainty. The honest user-facing version ("we could not
     check this account") is tracked on #1921, same shape as the badge's stale
     state; the log is the right scope for the gate that has to ship now. */
  const failOpen = (where, err) => {
    console.error('#1916: account liveness precheck errored in ' + where + ' (failing open):', (err && err.stack) || err);
    return { ok: true };
  };

  if (prov === 'openai') {
    const openai = require('./openaiaccounts');
    let list; try { list = openai.list(); } catch (err) { return failOpen("openai.list", err); }
    const acct = dir ? list.find((a) => a.dir === path.resolve(dir)) : list.find((a) => a.isDefault);
    if (!acct) {
      /* #2145: the sibling of the Claude arm below, but NOT a blind mirror --
         it must diverge on exactly the home split the guard at codexHomeOverridden()
         (just below) exists for. A specified-unknown dir stays {ok:true}
         (createAgentInner owns it). No account chosen (dir null) AND no default
         OpenAI sign-in means the agent would run on the default codex home with
         nothing in it -- a dead agent createAgentInner does not refuse (configDir
         stays null and it proceeds). Confirmed "no account" from a list() that
         returned, not fail-open uncertainty (#1916).
         🛑 BUT NOT UNDER A CODEX-HOME OVERRIDE. openai.list() reads the OVERRIDDEN
         (managed) home, while a created no-account default OpenAI agent runs on the
         REAL ~/.codex (its launchd job does not inherit the server's CODEX_HOME
         override -- createAgentInner's own note, and the exact reason the isDefault
         guard below fails open). So an empty MANAGED home says nothing about the
         home the agent will actually use: refusing here would block a create that
         would run fine on a signed-in real ~/.codex. Fail open, mirroring that
         guard, for the same reason it does. The Claude arm has no analogue because
         only codex carries this home split. */
      if (dir) return { ok: true };
      if (codexHomeOverridden()) return { ok: true };
      let hasClaude = false;
      try { hasClaude = require('./accounts').list().length > 0; } catch { hasClaude = false; }
      return {
        ok: false,
        code: 'account_unusable',   // #9701: not a sign-in, so never read as one
        because: 'there is no OpenAI sign-in on this computer, so an agent created on OpenAI could not run. '
          + 'Add an OpenAI key in Settings, AI Models.'
          + (hasClaude ? ' Or create this agent on Claude instead.' : ''),
      };
    }
    /* 🛑 THE ONE HOME THE GATE AND THE AGENT WOULD DISAGREE ABOUT. A created
       OpenAI-DEFAULT agent gets configDir=null and its launchd job does NOT
       inherit the server's CODEX_HOME override (createAgentInner's own note), so
       it runs on the real ~/.codex -- while openaiaccounts.list()'s default row
       honors that override. createAgentInner guards exactly this with
       codexHomeOverridden(); rather than second-guess which home the agent lands
       on, fail open here so the gate never REFUSES a create over a home the agent
       will not use. A labelled account carries an explicit dir and has no such
       ambiguity. */
    if (acct.isDefault && codexHomeOverridden()) return { ok: true };
    let live; try { live = await openai.checkLive(acct.dir); } catch (err) { return failOpen("openai.checkLive", err); }
    if (live && live.state === NONE) {
      return { ok: false, code: 'sign_in', because: `${acct.email || (acct.keyTail ? 'the OpenAI account ending ' + acct.keyTail : 'that OpenAI account')}'s sign-in is not working, so an agent created on it could not run. Add or re-enter its key in Settings, AI Models, then try again.` };
    }
    return { ok: true };
  }

  const accountsMod = require('./accounts');
  let list; try { list = accountsMod.list(); } catch (err) { return failOpen("accounts.list", err); }
  const acct = dir ? list.find((a) => a.dir === path.resolve(dir)) : list.find((a) => a.isDefault);
  if (!acct) {
    /* #2145: a SPECIFIED but unknown dir stays {ok:true} -- createAgentInner
       owns that refusal (REFUSE_ACCOUNT), and it does. But NO account chosen
       (dir null) AND no default Claude account is a case createAgentInner does
       NOT own: it leaves configDir null and CREATES on the default config,
       which on a machine that never signed in to Claude holds no credential --
       the exact #1903 dead-agent shape, reached by a MISSING account rather
       than a dead one (the sibling #1903's liveness gate cannot see, because
       there is no account to probe). Proven reachable after #2097: the wizard
       defaults to OpenAI, a user opens the provider menu, picks Anthropic, and
       Creates with the account row empty. Refuse it here, where the account
       gate lives. This is a CONFIRMED "no account" from a list() that returned
       -- not the environmental uncertainty the fail-open class (#1916)
       protects -- so refusing is correct and not a fail-closed-on-doubt. */
    if (dir) return { ok: true };
    let hasOpenai = false;
    try { hasOpenai = require('./openaiaccounts').list().length > 0; } catch { hasOpenai = false; }
    return {
      ok: false,
      code: 'account_unusable',   // #9701: not a sign-in, so never read as one
      because: 'there is no Claude account signed in on this computer, so an agent created on Claude could not run. '
        + 'Connect a Claude account in Settings, AI Models.'
        + (hasOpenai ? ' Or create this agent on OpenAI instead.' : ''),
    };
  }
  /* 🛑 REAL liveness, NOT subscription.checkLive (#1916). checkLive is built on
     `claude auth status`, which reports a STORED login and badges a fully-expired
     OAuth token as "Signed in" -- so the first version of this gate accepted a
     dead account. claudeAccountLive makes a real `claude -p` call, the only
     reliable validator for an OAuth subscription token, and returns NONE only on
     a genuine auth failure (capacity/rate/network all fail open).
     kosmos#9082: the folder comes from claudeProbeDir, which probes the DEFAULT the way
     its agents run: unset (the plain Keychain entry), or the tmux server's pinned folder
     when there is one. #3189 instance #4 passed the default's resolved dir instead, which
     reads another Keychain entry (#2129) and refused a signed-in account in 0.8.23's
     promote gate; its launchd failure was most likely a missing USER, now filled by the
     probe. (`claude auth status`, subscription.checkLive, still needs UNDEFINED for the
     default for its own reason: see the accounts.js listLiveNow decoy comment.) */
  let state;
  try { state = await claudeAccountLive(claudeProbeDir(acct.dir)); }   // kosmos#9082: the default probes UNSET
  catch (err) { return failOpen("claudeAccountLive", err); }
  if (state === NONE) {
    return {
      ok: false,
      code: 'sign_in',   // #9701: a reader routes on this, not on the sentence
      because: `${acct.email || 'that account'}'s Claude sign-in is not working, so an agent created on it would not be able to run. Before creating an agent on it, sign that account in again from Settings, AI Models.`,
    };
  }
  return { ok: true };
}

/**
 * kosmos#10588: could an agent made now on this provider, account and model start, asked BEFORE a team's project is
 * made. The team step made its project first and learned from the lead's create that nothing could run, so each
 * refused Create left an empty project behind (and its folder, which Kosmos never deletes, so a retry took
 * "<name> 2").
 *
 * The refusals are the lead's create's OWN, not a copy: accountConnectable (as the agents route asks it), then
 * createAgentInner itself in probe mode, which runs its provider stretch (a vendor's switch, a provider this
 * computer does not offer, company policy, quiet hours, the usage cap, and each provider's program, Windows
 * included) and stops before the name checks, where nothing has been written. The two programs every agent needs
 * are checked after the name checks in createAgentInner (the required loop), so they are asked here with that
 * loop's sentences: the runner's program, and tmux off Windows. create.teamcanstart-10588.test.js holds each of
 * those words against the real create, so they cannot drift apart.
 *
 * Not asked: what is about one member (its name, its folder, a Windows task), which the team step's name check
 * already asks, and whether an OpenAI account can run the chosen model (#2140, an async read at the agents route).
 * Answers ok true, or a refusal with the sentence (and accountConnectable's code when it is the account's) (the
 * #9701 test reads the refusals in the text just above this function, so the shape is said in words here).
 * @returns {Promise<object>}
 */
const PROBE = Symbol('teamCanStart');   // a JSON body cannot carry a symbol, so no request can ask for a probe
async function teamCanStart({ provider, accountDir, model } = {}) {
  const live = await accountConnectable({ provider, accountDir });
  if (!live.ok) return live;
  let probe;
  try { probe = createAgentInner({ provider, account: accountDir, model, probe: PROBE }); } catch { probe = null; }
  // The create's own refusal as it stands: no code of its own (policy, quiet hours and the cap are not the account),
  // and the usage cap's flag kept, as the agents route passes it.
  if (probe && probe.outcome === OUTCOME.REFUSED) return { ok: false, because: probe.because, ...(probe.capped ? { capped: true } : {}) };
  if (!probe || probe.probed !== true) return { ok: true };   // a provider create would refuse later on its own
  const { runner, runnerLabel, runnerBin, tmuxBin, codexBin, jobPlatform } = probe;
  const required = jobPlatform === 'win32' ? [[runnerLabel, runnerBin]] : [[runnerLabel, runnerBin], ['tmux', tmuxBin]];
  for (const [what, bin] of required) {
    if (unusablePath(bin)) return { ok: false, because: `we cannot use that path for ${what}` };
    if (runnerRunnable(bin)) continue;
    if (what === runnerLabel && runner === 'claude') {
      const codexConnected = runnerRunnable(codexBin) && fs.existsSync(path.join(codexHomeDir(), 'auth.json'));
      return { ok: false,
        because: 'we could not find Claude Code on this computer, so an agent made now could not start. '
          + 'Connect a Claude account in Settings, AI Models. Kosmos will then set up Claude Code.'
          + (codexConnected ? ' Or create this agent on OpenAI instead.' : '') };
    }
    return { ok: false, because: `we could not find ${what} on this computer, so an agent made now would never start` };
  }
  return { ok: true };
}

function createAgent(opts) {
  forgetAgentProvider(opts && opts.name);   // review 4: a new job for this name
  /* #4475: did a token already stand for this name when we were asked? A live remote agent holds no folder, job or
     pane, so create can take its name, and its own revoke then clears that agent's tokens. The birth says so, and the
     removal route never lets the asking agent remove such a name. */
  let tookTokens = false;
  try {
    // The name create revokes (its slug). Also the typed spelling's key, which create does not revoke: an over-refusal
    // on purpose (a remote agent on that key makes this birth unremovable by its creator), never a gap. A typed name
    // that cannot be keyed throws, which also reads as taken: such a birth is never removable by its creator.
    tookTokens = Boolean(opts && opts.name) && (sendertoken.holdsTokens(slugFor(String(opts.name))) || sendertoken.holdsTokens(String(opts.name)));
  } catch { tookTokens = true; }
  const out = createAgentInner(opts);
  /* The name as typed, because a refusal can be ABOUT the spelling; role and
     model as asked for, since a refused creation wrote no plist to read them
     back from. */
  recordBirth({
    at: new Date().toISOString(),
    name: String((opts && opts.name) || '').slice(0, 120),
    role: String((opts && opts.role) || '').slice(0, 120),
    model: String((opts && opts.model) || '').slice(0, 120),
    /* #245: the provider as asked for, same posture as role and model. */
    provider: String((opts && opts.provider) || 'anthropic').slice(0, 40),
    /* #1279: creation PROVENANCE, so the record answers "who made this agent
       and what for", not only "what is it". `createdBy` is the CREATOR -- the
       agent (or "operator") that asked for this one, which a PM agent building a
       team supplies via engine/team.js. `purpose` is the stated reason the team
       exists. Both are drift-prevention (Baron's #1279 design note: agent-created
       agents make roster drift the default outcome unless creation records WHY an
       agent exists). NULL when absent -- a directly operator-created agent omits
       them, so it stays FUNCTIONALLY unchanged: the two keys are present as null
       rather than gone. register.js reads only outcome/name/at; createdCount
       (#4350) reads createdBy, role and purpose to leave out the auto-created
       setup guide, and a null there simply means "not the guide". (Records already ON DISK
       from before this are untouched; a new plain create's line simply carries
       the two null keys.) Same sanitize-and-slice posture as role/model above;
       recorded, never a gate. */
    createdBy: (opts && opts.createdBy) ? String(opts.createdBy).slice(0, 120) : null,
    purpose: (opts && opts.purpose) ? String(opts.purpose).slice(0, 300) : null,
    /* #4475: the exact token name of the agent that asked for this one on its own token, and when it asked, set only
       by engine/team.js; the removal route lets that agent remove it. The name is not sliced, because the route
       compares it exactly. Absent otherwise (older lines, the person's creates, the guide's). */
    ...((opts && typeof opts.createdByName === 'string' && opts.createdByName) ? { createdByName: String(opts.createdByName) } : {}),
    ...((opts && typeof opts.askedAt === 'string' && opts.askedAt) ? { askedAt: String(opts.askedAt).slice(0, 40) } : {}),
    ...(tookTokens ? { tookTokens: true } : {}),
    /* #4475: the board name this create acted on, exactly. `name` above is the typed name cut to 120 characters,
       whose slug can differ from it (a long name padded with spaces), so the removal route matches on this. */
    ...((out && typeof out.name === 'string' && out.name) ? { slug: out.name } : {}),
    outcome: (out && out.outcome) || 'unknown',
    because: (out && out.because) ? String(out.because).slice(0, 300) : null,
    /* kosmos#9744: why a start failed, in full, when it did (absent otherwise). */
    ...((out && typeof out.startBecauseFull === 'string' && out.startBecauseFull) ? { startBecause: out.startBecauseFull.slice(0, 300) } : {}),
    /* #170: the same id the profile carries, on the creation line, so "was
       this agent ever created" and "which agent was it" are one lookup even
       after every file is wiped. Read back rather than passed through: the
       profile write is the single mint point, and a second copy of the mint
       here is a second place for the two to disagree. Null for refusals
       (nothing was made) and under DRY_RUN (nothing was written). */
    id: (out && out.outcome === OUTCOME.CREATED && !DRY_RUN)
      ? (store.readProfile(out.name).id || null)
      : null,
  });
  /* kosmos#9744: the unscrubbed reason was for the birth record only; the response keeps startBecause, paths replaced. */
  if (out && typeof out === 'object' && 'startBecauseFull' in out) delete out.startBecauseFull;
  return out;
}
function createAgentInner(opts) {
  const createBegan = new Date().toISOString();   // kosmos#10803 slice 2: a record newer than this is this create's launch's
  /**
   * ⚠️ TWO NAMES FROM HERE DOWN, and which one goes where is the whole of 6b.
   *
   *   `name`  — the slug. Everything the machine touches: the folder, the tmux
   *             session, the launchd label, every key in the store.
   *   `shown` — what the person typed, capitals and all. The instruction file
   *             (which is what the board reads a display name back out of), the
   *             stored profile, and every sentence this function returns.
   *
   * The rule is the one `engine/projects.js` states for members and this repo
   * has already shipped a defect against: **act on the machine name, speak the
   * display name.**
   */
  const shown = cleanName(opts && opts.name);
  const name = slugFor(opts && opts.name);
  /* kosmos#7835: on Windows a delete of what is left under this name can be waiting on the Recycle Bin with the board
     free; its last steps (the name's tokens, records and history) would then land on a new agent made meanwhile. */
  let deletingNow = false;
  try { const dl = require('./delete-leftover'); deletingNow = dl.deletingName(name) || dl.deletingName(shown); } catch { deletingNow = false; }
  if (deletingNow) return { outcome: OUTCOME.REFUSED, because: 'what is left of an agent by this name is still being deleted; try again when that has finished', steps: [] };
  const roleKey = roleKeyOf(opts);
  const wantAccountDir = opts && opts.account;
  /* Trimmed and self-refused at the door, the same posture as `who` on a task:
     a value that cannot be right is refused rather than quietly dropped, and
     an agent reporting to itself is the smallest possible cycle and the one a
     person can actually create by picking their own name from a list. */
  const wantReportsTo = (opts && typeof opts.reportsTo === 'string' && opts.reportsTo.trim())
    ? opts.reportsTo.trim().slice(0, 80) : null;
  const { claudeBin, tmuxBin, codexBin, geminiBin, grokBin, antigravityBin, museBin } = binPaths(opts);
  const jobPlatform = (opts && opts.platform) || process.platform;

  /**
   * Which provider this agent runs on (#245, #3296, #3391). 'anthropic' is the
   * default and the word every existing caller means by omission; 'openai' launches
   * the codex runner; 'google' launches the gemini runner; 'xai' launches the grok
   * runner. RECORDED, never inferred: the choice lands in the plist (the runner
   * argument), the profile, and the birth record, so no screen ever has to guess a
   * runner from what happens to be in a pane.
   */
  const provider = (opts && opts.provider !== undefined && opts.provider !== null && String(opts.provider) !== '')
    ? String(opts.provider) : 'anthropic';
  // The ONE provider->runner map (providerRunner), shared with setProvider and
  // recordedRunner so a new provider reaches every path at once.
  const runner = providerRunner(provider);
  const runnerBin = runner === 'codex' ? codexBin : runner === 'gemini' ? geminiBin : runner === 'grok' ? grokBin : runner === 'antigravity' ? antigravityBin : runner === 'muse' ? museBin : claudeBin;

  /* #7206 slice 1b: a vendor (DeepSeek, GLM) is a provider only while its own switch is on (off by default, never on Windows).
     Before `steps` on purpose: the accept test below must stay where orgpolicy-names-6233 reads it. */
  const compatVendor = require('./anthropiccompat').vendorOf(provider);
  if (compatVendor && !require('./anthropiccompat').enabled(opts && opts.platform, compatVendor.id)) {
    return { outcome: OUTCOME.REFUSED, because: require('./anthropiccompat').notYet(provider), steps: [] };
  }
  const steps = [];
  if (provider !== 'anthropic' && provider !== 'openai' && provider !== 'google' && provider !== 'xai' && provider !== 'alibaba'
    && !compatVendor
    && !(provider === 'antigravity' && antigravityEnabled())   // #3568: behind its flag
    && !(provider === 'meta' && museEnabled(opts && opts.platform))) { // #3939: behind its flag (a Mac; Windows with its switch, kosmos#5953)
    return { outcome: OUTCOME.REFUSED, because: REFUSE_PROVIDER, steps };
  }
  // #5534 (Enterprise E0.5): a company policy in force on this board may not allow this provider or model. Refused
  // before anything is written, with the policy's own sentence; agents already running are never stopped by it.
  {
    const allowed = policyAllows(provider, opts && opts.model, wantAccountDir);
    if (!allowed.ok) return { outcome: OUTCOME.REFUSED, because: allowed.because, steps };
    /* kosmos#6239: and no agent is made (made is started) in the policy's quiet hours. A policy read that throws does
       not refuse, as for a start (remove.restart). */
    let q = { ok: true };
    try { const op = require('./orgpolicy'); op.inForce(); q = op.quietAllows(); /* a fresh bundle first, then the strict read */ } catch { q = { ok: true }; }
    if (q.ok !== true) {
      // Reported under the name asked for: the agent was never made, so it is the act, not an agent, that is named.
      if (!(opts && opts.probe === PROBE)) {   // kosmos#10588: a team's check before anything is made is not a refusal to report
        try { require('./agentevents').recordRefusal({ agent: shown || name, rule: 'quiet-hours' }); } catch { /* not reported */ }
      }
      return { outcome: OUTCOME.REFUSED, because: `no agent is made now: ${q.because}`, steps };
    }
    /* kosmos#6309: and not at the policy's monthly usage cap, as for quiet hours. A fault reads as open. Not reported as an
       agent event: the coordinator has no rule word for the cap. */
    let c = { ok: true };
    try { c = require('./usagecap').capAllows(); } catch { c = { ok: true }; }
    if (c.ok !== true) return { outcome: OUTCOME.REFUSED, because: `no agent is made now: ${c.because}`, steps, capped: true };
  }
  /* #3564: an Agent or a Swarm. A swarm is refused here, before anything is written,
     when its settings are wrong or it is not on Claude (v1). */
  const kind = opts && opts.kind !== undefined && opts.kind !== null && opts.kind !== '' ? String(opts.kind) : 'agent';
  if (kind !== 'agent' && kind !== 'swarm') return { outcome: OUTCOME.REFUSED, because: 'pick Agent or Swarm', steps };
  if (kind === 'swarm') {
    const swarmProblem = require('./swarm').createProblem({ provider, maxHelpers: opts.maxHelpers, dailyTokenLimit: opts.dailyTokenLimit, dailyAllowancePct: opts.dailyAllowancePct });
    if (swarmProblem) return { outcome: OUTCOME.REFUSED, because: swarmProblem, field: 'swarm', steps };
  }
  if (provider === 'antigravity') {
    // Windows first, as setProvider and installJob do: there the binary check would name the wrong cause.
    if ((opts && opts.platform ? opts.platform : process.platform) === 'win32' && !win32AgyOn()) {
      return { outcome: OUTCOME.REFUSED, because: REFUSE_ANTIGRAVITY_WIN32, steps };
    }
    // #3568: the same "could this machine ever start it" preflight as the other runners.
    if (!DRY_RUN && !agyNameOk(antigravityBin, opts && opts.platform ? opts.platform : process.platform)) {
      return { outcome: OUTCOME.REFUSED, because: AGY_NAME_REFUSAL, steps };
    }
    if (!DRY_RUN && !runnerRunnable(antigravityBin)) {
      return { outcome: OUTCOME.REFUSED, because: 'we could not find Antigravity on this computer, so an agent made now would never start', steps };
    }
  }
  if (provider === 'meta') {
    // #3939: the same "could this machine ever start it" preflight. A Muse agent's pane runs Kosmos's
    // front under node, and every turn it runs needs Muse Code, so an absent muse is refused here.
    if (!DRY_RUN && !runnerRunnable(museBin)) {
      // #3939: says what to do, now that most Macs (Muse on by default) reach this without Muse Code.
      // #6004: Settings installs it now.
      return { outcome: OUTCOME.REFUSED, because: 'Muse Code is not on this computer yet, so an agent made now would never start. Install it in Settings, AI Models: Add a provider, then Meta', steps };
    }
  }
  if (provider === 'google') {
    // #3296: refuse a Gemini create the machine could never start, the same
    // preflight the openai arm does -- a launchd job pointing at an absent runner
    // just respawns forever. The runner-runnable check for the required list
    // below covers this too, but doing it here keeps the refusal beside the
    // provider decision, symmetric with openai.
    if (!DRY_RUN && !runnerRunnable(geminiBin)) {
      return { outcome: OUTCOME.REFUSED, because: 'we could not find the Gemini runner on this computer, so an agent made now would never start', steps };
    }
  }
  if (provider === 'xai') {
    // #3391: refuse a Grok create the machine could never start, the same preflight
    // as the openai/google arms -- a launchd job pointing at an absent runner just
    // respawns forever. Kept beside the provider decision for symmetry.
    if (!DRY_RUN && !runnerRunnable(grokBin)) {
      return { outcome: OUTCOME.REFUSED, because: 'we could not find the Grok runner on this computer, so an agent made now would never start', steps };
    }
  }
  /* #5977: Qwen runs on codex, against the account's endpoint. The account is required (there is no default Qwen
     account) and checked in the account block below; the runner is checked here, as for OpenAI. */
  if (provider === 'alibaba') {
    // #5977 review 3: Windows first, as for Antigravity: its codex launch has no endpoint arguments.
    if ((opts && opts.platform ? opts.platform : process.platform) === 'win32') return { outcome: OUTCOME.REFUSED, because: REFUSE_QWEN_WIN32, steps };
    if (!DRY_RUN && !runnerRunnable(codexBin)) {
      return { outcome: OUTCOME.REFUSED, because: 'we could not find Codex, the runner Qwen agents use, on this computer, so an agent made now would never start', steps };
    }
  }
  if (provider === 'openai') {
    /* #2140 LIFTED THE MODEL BOUNDARY. This clause used to refuse `opts.model`
       outright ("an OpenAI agent picks its own model for now") -- the #245 v1
       boundary, written while codex's catalogue was not ours to mirror. It is
       now: engine/openaiaccounts.js accountModels() lists a specific account's
       drivable chat models from its own /v1/models, and the supervisor already
       passes `codex -m <MODEL>`. So an OpenAI model is honoured here, resolved
       in the model block below (key===arg===id, per-account, so NOT via the
       static MODELS list `modelFor` reads). The model stays OPTIONAL: absent or
       empty is codex's own default, exactly the prior behaviour. The
       "is this a model this account can run" check is async (a live fetch) and
       lives at the server create route, validated against accountModels before
       this call -- the same seam accountConnectable uses for account liveness;
       here the id is only sanity-bounded so a bad caller cannot write an
       arbitrary string into the launchd job's argv. The ACCOUNT was never a
       boundary (createAgentInner honours opts.account). */
    if (!DRY_RUN && !runnerRunnable(codexBin)) {
      return { outcome: OUTCOME.REFUSED, because: 'we could not find the OpenAI runner on this computer, so an agent made now would never start', steps };
    }
  }
  /* kosmos#10588: teamCanStart's probe stops here, before the name checks and before anything is written. It hands
     back what the required-programs loop below reads, so the team check asks the same programs. */
  if (opts && opts.probe === PROBE) {
    const runnerLabel = runner === 'codex' ? 'the OpenAI runner' : runner === 'gemini' ? 'the Gemini runner' : runner === 'grok' ? 'the Grok runner' : runner === 'antigravity' ? 'Antigravity' : runner === 'muse' ? 'Muse Code' : 'Claude Code';   // the required loop's own labels
    return { probed: true, runner, runnerLabel, runnerBin, tmuxBin, codexBin, jobPlatform };
  }
  const problem = nameProblem(shown);
  // #2606: `field` names WHICH field the refusal is about, so the create page can
  // put the reason beside that field (red border + message) instead of only in the
  // after-the-button slot the person has scrolled past. The sentence still comes
  // from the server (no client-side copy of the rule); this only says where it goes.
  if (problem) return { outcome: OUTCOME.REFUSED, because: problem, field: 'name', steps };
  /* kosmos#5957: a name another agent already answers to (its display name or its handle, compared the way an @-word
     is) is taken. Checked before anything is written. An agent under this SAME handle is skipped (`except`): the
     checks below refuse that case with the sentence that fits it (removed, half made, already running). */
  const taken = agentnames.refusalFor(shown, { except: name });
  if (taken === agentnames.COULD_NOT_CHECK) return { outcome: OUTCOME.REFUSED, because: taken, steps };   // #2606: untagged, the name may be fine
  if (taken) return { outcome: OUTCOME.REFUSED, because: taken, field: 'name', steps };

  const role = roles.byKey(roleKey);
  if (!role) {
    return { outcome: OUTCOME.REFUSED, because: 'pick what this agent is for', steps };
  }
  /**
   * ⚠️ A NAME ON THE REMOVED LIST IS TAKEN, and refusing it here is what stops
   * a new agent being born invisible.
   *
   * The board hides removed agents by name. Nothing prunes that list, and
   * `remove` deletes nothing — so a name removed earlier could be created
   * again, succeed, and then be filtered off the board on every poll: no card,
   * no error, and nothing on screen to explain where it went. The person who
   * hit this would have no way at all to work out what happened.
   *
   * Restoring is almost always what they actually want, so the refusal says so
   * rather than sending them to a manual recipe.
   *
   * ⚠️ Required LAZILY, and it has to stay that way: `remove` requires THIS
   * module at its top, so a top-level require here closes the cycle. By the
   * time an agent is being created both are loaded, so this resolves from
   * cache. (An `eslint-disable-next-line global-require` used to sit on the
   * line below, implying a linter enforced something here. There is no eslint
   * config, no eslint dependency and no lint script in this repo, so it was
   * decoration that read as a rule.)
   */
  /**
   * ⚠️ The pane-2 options, EVERY one validated before ANY write (the same
   * whole-or-not-at-all rule the projects PUT converged on): a refusal
   * after the folder exists is a rollback nobody should need for a typo.
   *
   * - `label` overrides the role's display label (the board's "what they
   *   do" line). Words or refused; the profile write itself happens only
   *   past the point of no rollback, beside displayName, and is non-gating
   *   for the same reason.
   * - `instructions` replaces the role template wholesale. Same tolerance
   *   as the edit path a person reaches afterwards: their words, not ours,
   *   but never empty -- an empty boot file is an agent with no idea what
   *   it is, which the blank-box rule exists to prevent.
   * - `model` must be one of MODELS; the arg it maps to is what the job
   *   runs with forever, so an unknown key is refused rather than guessed.
   */
  const wantLabel = opts && opts.label !== undefined ? opts.label : undefined;
  let fromTeam;   // kosmos#11188: the marketplace team this agent came with, its key alone
  try { fromTeam = require('./teamseed').cleanFromTeam(opts && opts.fromTeam); } catch (err) { return { outcome: OUTCOME.REFUSED, because: err.message, steps }; }
  const wantInstructions = opts && opts.instructions !== undefined ? opts.instructions : undefined;
  // #4557 (Josh, via Splinter on the card): a seeded team member is made by THIS path like any agent, and
  // its team brief is LAYERED INTO the role's standard instructions as its own block. It never replaces
  // them the way `instructions` (the person's own words, verbatim) does, so every standard block lands.
  const wantTeam = opts && opts.teamInstructions !== undefined ? opts.teamInstructions : undefined;
  // kosmos#10833: the job in the person's own words ("Describe it yourself"), layered into the own template like a
  // team brief, never replacing it. Own only, and never with `instructions` or a team brief.
  const wantJob = opts && opts.job !== undefined ? opts.job : undefined;
  // Project ids the route already validated; used once, to compose the
  // projects block into the first write (#323). Never read from here again.
  const wantProjects = opts && Array.isArray(opts.projects)
    ? opts.projects.map((p) => String(p || '').trim()).filter(Boolean) : [];
  const wantModelKey = opts && opts.model !== undefined ? opts.model : undefined;
  /**
   * ⚠️ `own` has no label of its own ON PURPOSE (the catalogue's rule): the
   * board prints this string under the agent's name, and defaulting it to
   * "Custom" gives somebody an agent whose job is "Custom". An empty label
   * here is a gating question for the person, never a default.
   */
  if (roleKey === 'own' && (wantLabel === undefined || !String(wantLabel).trim())) {
    return { outcome: OUTCOME.REFUSED, because: 'say what this agent does in the role label, in your own words', steps };
  }
  if (wantLabel !== undefined
      && (typeof wantLabel !== 'string' || !wantLabel.trim() || wantLabel.trim().length > 80)) {
    return { outcome: OUTCOME.REFUSED, because: 'a role label has to be words (80 characters or fewer)', steps };
  }
  if (wantTeam !== undefined) {
    if (wantInstructions !== undefined) {
      return { outcome: OUTCOME.REFUSED, because: 'a team member\'s brief is layered into its role\'s instructions, so give one or the other, not both', steps };
    }
    if (typeof wantTeam !== 'string' || !wantTeam.trim()) {
      return { outcome: OUTCOME.REFUSED, because: 'a team member\'s brief has to be words', steps };
    }
    if (Buffer.byteLength(wantTeam, 'utf8') > TEAM_BRIEF_MAX) {
      return { outcome: OUTCOME.REFUSED, because: 'this team member\'s brief is too long to fit in its instructions', steps };
    }
    const composed = require('./projects').spliceBlock(roles.instructionsFor(roleKey, shown),
      teamBlockBody(wantTeam), require('./projects').TEAM_START, require('./projects').TEAM_END);
    if (Buffer.byteLength(composed, 'utf8') > require('./instructions').MAX_BYTES) {
      return { outcome: OUTCOME.REFUSED, because: 'this team member\'s brief is too long to fit in its instructions', steps };
    }
  }
  if (wantJob !== undefined) {
    if (roleKey !== 'own') {
      return { outcome: OUTCOME.REFUSED, because: 'the job in your own words is only for an agent you describe yourself', steps };
    }
    if (wantInstructions !== undefined) {
      return { outcome: OUTCOME.REFUSED, because: 'give the job in your own words or the whole instructions, not both', steps };
    }
    if (wantTeam !== undefined) {
      return { outcome: OUTCOME.REFUSED, because: 'a team member\'s brief and a job in your own words cannot both be given', steps };
    }
    if (typeof wantJob !== 'string' || !wantJob.trim()) {
      return { outcome: OUTCOME.REFUSED, because: 'the job has to be words, or leave it out and the agent asks you for it', steps };
    }
    // Its own bound, as a team brief has: well under the cap, so the blocks spliced in after it always still fit. The
    // bound is on the words as sent; neutralising a marker can lengthen them a little, which the margin absorbs, and the
    // second check refuses the composed text outright if it ever reached the cap.
    if (Buffer.byteLength(wantJob, 'utf8') > JOB_MAX
        || Buffer.byteLength(ownJobText(shown, wantJob), 'utf8') > require('./instructions').MAX_BYTES) {
      return { outcome: OUTCOME.REFUSED, because: 'this job is too long, keep it under 32KB (about 5,000 words)', steps };
    }
  }
  if (wantInstructions !== undefined
      && (typeof wantInstructions !== 'string' || !wantInstructions.trim())) {
    return { outcome: OUTCOME.REFUSED, because: 'instructions have to be words, or leave them out and the role\'s own are used', steps };
  }
  // The SAME bounds the instructions module enforces on every later edit
  // (its MIN_CHARS and MAX_BYTES), carried here so create cannot mint a
  // boot file the app's own editor would refuse to read back: an oversize
  // file makes readWorkerFile refuse forever (anonymous card, unreadable
  // editor, could_not on every project tell), and a two-character one
  // would be refused at the first save.
  if (wantInstructions !== undefined) {
    const instructions = require('./instructions');
    if (wantInstructions.trim().length < instructions.MIN_CHARS) {
      return { outcome: OUTCOME.REFUSED, because: `instructions cannot be this short, say what this agent is for in at least ${instructions.MIN_CHARS} characters`, steps };
    }
    // Measured on the NORMALIZED text (the write step appends a trailing
    // newline when the input lacks one), or an input of exactly MAX_BYTES
    // would validate and then land on disk one byte over the read limit.
    if (Buffer.byteLength(wantInstructions.replace(/\n?$/, '\n'), 'utf8') > instructions.MAX_BYTES) {
      return { outcome: OUTCOME.REFUSED, because: `these instructions are too long, trim them to under ${Math.floor(instructions.MAX_BYTES / 1024)}KB`, steps };
    }
  }
  let modelArg = null;
  // #3939: Muse picks its own model. An empty choice is "let it pick"; anything else is refused.
  if (provider === 'meta' && wantModelKey !== undefined && wantModelKey !== null && String(wantModelKey).trim() !== '') {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_MUSE_MODEL, steps };
  }
  // #5977: a Qwen agent runs the model its account names; the account is where a person changes it.
  if (provider === 'alibaba' && wantModelKey !== undefined && wantModelKey !== null && String(wantModelKey).trim() !== '') {
    return { outcome: OUTCOME.REFUSED, because: 'a Qwen agent runs the model its Qwen account names; change the model on the account instead', steps };
  }
  // #7206: a vendor agent the same: the supervisor runs the model its vendor account names.
  if (compatVendor && wantModelKey !== undefined && wantModelKey !== null && String(wantModelKey).trim() !== '') {
    return { outcome: OUTCOME.REFUSED, because: `a ${compatVendor.name} agent runs the model its ${compatVendor.name} account names; change the model on the account instead`, steps };
  }
  if (wantModelKey !== undefined && provider !== 'meta' && provider !== 'alibaba' && !compatVendor) {
    if (provider === 'openai' || provider === 'google' || provider === 'xai' || provider === 'antigravity') {
      /* #2140/#3296/#3391: OpenAI, Gemini and Grok models are FREE-FORM ids, not
         entries in the static MODELS list `modelFor` reads (OpenAI's are per-account
         and dynamic; Gemini's and Grok's are the vendor's own catalogues and this
         default-account slice carries no MODELS/picker for them). For all three,
         key===arg===the model id. An EMPTY value is the provider's own default -- for
         gemini the supervisor pins `gemini-2.5-flash` and for grok `grok-4.6` when no
         `-m` is recorded, matching the "Let OpenAI choose" default on the codex side
         -- so it leaves modelArg null. A non-empty id is written as the `-m` arg, only
         sanity-bounded here (a bad caller must not write an arbitrary string into the
         launchd job's argv). */
      const vendorLabel = provider === 'openai' ? 'OpenAI' : provider === 'google' ? 'Gemini' : provider === 'antigravity' ? 'Gemini' : 'Grok';
      const id = String(wantModelKey).trim();
      if (id !== '') {
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) {
          return { outcome: OUTCOME.REFUSED, because: `that is not a valid ${vendorLabel} model name`, steps };
        }
        /* Cross-vendor guard, cheap and sync: a Claude model KEY is never an
           OpenAI or Gemini model, so reject it here rather than write it into a
           non-claude launch (the per-account "is this one of YOUR models" check,
           where one exists, is the async one at the server route). Catches the
           "opus into codex/gemini" mistake without a network call. */
        const claudeMdl = modelsFor('anthropic').find((x) => x.key === id || x.arg === id);
        if (claudeMdl) {
          return { outcome: OUTCOME.REFUSED, because: `${claudeMdl.label} is a Claude model, not one ${vendorLabel} runs; pick one from ${vendorLabel}'s list`, steps };
        }
        modelArg = id;
      }
    } else {
      /* ⚠️ SCOPED TO THIS AGENT'S PROVIDER (#1026). A bare key lookup accepts a
         real model belonging to the other vendor, and the refusal has to tell
         those apart: "there is no such model" and "that model is not one this
         provider runs" send a person to different places. */
      const m = modelFor(provider, wantModelKey);
      if (!m) {
        const elsewhere = MODELS.find((x) => x.key === String(wantModelKey));
        return {
          outcome: OUTCOME.REFUSED,
          because: elsewhere
            ? `${elsewhere.label} is not a model ${provider === 'openai' ? 'OpenAI' : 'Anthropic'} runs; pick one from that provider's list`
            : pickModelWords(provider),
          steps,
        };
      }
      modelArg = m.arg;
    }
  }

  /**
   * Which Claude account the new agent runs on.
   *
   * 🔑 THE SAME THREE REFUSALS AS `setAccount`, AND FOR ONE OF THEM A BETTER
   * REASON. Moving an EXISTING agent to an account with its own history costs
   * it everything it has done; creating a NEW one there costs nothing today and
   * costs everything the first time somebody moves it back, because its life so
   * far would be in a tree nothing else reads. Kosmos would have quietly built
   * a second history for one agent. Refusing here keeps every agent's past in
   * one place from the first minute rather than from whenever somebody
   * notices.
   *
   * ⚠️ `undefined` is the default account and writes NO key, which is what
   * every agent on every machine already has. Absent has to keep meaning what
   * it already means.
   */
  if (wantReportsTo && wantReportsTo === name) {
    return { outcome: OUTCOME.REFUSED, because: 'an agent cannot report to itself', steps };
  }

  let configDir = null;
  if (provider === 'openai' && wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    /* An OpenAI account (#540): a directory with codex's own sign-in in it.
       Memory-sharing has no ruling for codex yet, so no memoryShared gate
       here; the row's absence is the only refusal.

       🛑 RESOLVED BEFORE COMPARING (#1486). `list()` stores `path.resolve(dir)`,
       so comparing an UNRESOLVED request meant a trailing slash, a `..`, or a
       symlinked home MISSED an account that is genuinely present, and the person
       was told we do not know their account. Measured on this machine:
       `/Users/x/.codex/` against a stored `/Users/x/.codex` matched FALSE
       unresolved and TRUE resolved. The switch path was given this treatment by
       #1373; this is the same defect one function over. */
    const acct = require('./openaiaccounts').list()
      .find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('OpenAI'), steps };
    /* #1600: the SAME rule as the switch path, so the two routes cannot disagree.
       Omit the key only when the agent would resolve this home anyway - which means
       "the default row AND no override in force", because a launchd job does not
       inherit the server's AGENT_WORKFORCE_CODEX_HOME or CODEX_HOME.
       ⚠️ Fixing only the switch would have made the routes AGREE without an override
       and DISAGREE with one, which is this card's own defect pointing the other way. */
    configDir = acct.isDefault && !codexHomeOverridden() ? null : acct.dir;
  } else if (provider === 'google' && wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    /* #3296 accounts slice: a NAMED Gemini account (engine/geminiaccounts.js), the
       google analog of the openai arm above. Resolve BEFORE comparing (#1486) --
       list() stores path.resolve(dir). No memoryShared gate (that is a claude-history
       ruling; gemini has no shared-history concept). configDir is the account dir
       verbatim (== GEMINI_CLI_HOME); a default/empty wantAccountDir leaves configDir
       null (the machine-global GEMINI_API_KEY door, the generic secrets/env path). */
    const acct = require('./geminiaccounts').list()
      .find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('Gemini'), steps };
    configDir = acct.isDefault ? null : acct.dir;
  } else if (provider === 'xai' && wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    /* #3391 accounts slice: a NAMED Grok account (engine/grokaccounts.js), the exact
       mirror of the gemini arm above. configDir is the account dir verbatim (==
       GROK_HOME, read verbatim); default/empty leaves configDir null (the machine-global
       XAI_API_KEY door). */
    const acct = require('./grokaccounts').list()
      .find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('Grok'), steps };
    configDir = acct.isDefault ? null : acct.dir;
  } else if (provider === 'alibaba') {
    /* #5977: a NAMED Qwen account, required and fail-closed. configDir is always the account folder: it is the
       codex account home the supervisor reads the endpoint from, and there is no default Qwen home. */
    if (wantAccountDir === undefined || wantAccountDir === null || String(wantAccountDir) === '') {
      return { outcome: OUTCOME.REFUSED, because: 'pick which Qwen account it should run on', steps };
    }
    const acct = require('./qwenaccounts').list().find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal('Qwen'), steps };
    if (acct.endpointProblem) return { outcome: OUTCOME.REFUSED, because: `that Qwen account cannot be used: ${acct.endpointProblem}`, steps };
    configDir = acct.dir;
  } else if (compatVendor) {
    /* #7206: a NAMED vendor account, required and fail-closed like Qwen's. configDir is always the account folder: the
       agent's CLAUDE_CONFIG_DIR, where the supervisor reads the vendor and the key; there is no default vendor home. */
    if (wantAccountDir === undefined || wantAccountDir === null || String(wantAccountDir) === '') {
      return { outcome: OUTCOME.REFUSED, because: `pick which ${compatVendor.name} account it should run on`, steps };
    }
    const acct = require('./anthropiccompat').list(provider).find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: unknownAccountRefusal(compatVendor.name), steps };
    if (acct.accountProblem) return { outcome: OUTCOME.REFUSED, because: `that ${compatVendor.name} account cannot be used: ${acct.accountProblem}`, steps };
    configDir = acct.dir;
  } else if (provider === 'meta' && wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    return { outcome: OUTCOME.REFUSED, because: REFUSE_MUSE_ACCOUNT, steps };   // #3939
  } else if (provider === 'antigravity' && wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    // #3568: no Antigravity accounts in Kosmos yet; the person signs in inside the agent's own
    // pane. Refused rather than falling into the Claude accounts branch below.
    return { outcome: OUTCOME.REFUSED, because: 'an Antigravity agent signs in to Antigravity in its own window, so it cannot be given an account here yet', steps };
  } else if (wantAccountDir !== undefined && wantAccountDir !== null && String(wantAccountDir) !== '') {
    const accountsMod = require('./accounts');
    /* Resolved for the same reason as the OpenAI arm above (#1486):
       `accounts.list()` stores a resolved dir too. */
    const acct = accountsMod.list().find((a) => a.dir === path.resolve(String(wantAccountDir)));
    if (!acct) return { outcome: OUTCOME.REFUSED, because: REFUSE_ACCOUNT, steps };
    if (!acct.memoryShared) {
      return {
        outcome: OUTCOME.REFUSED,
        steps,
        because: `${acct.email || 'that account'} keeps its own separate history, so `
          + `everything ${shown} does would live somewhere nothing else reads. `
          + 'Point that account at your agents\' history first.',
      };
    }
    configDir = acct.isDefault ? null : acct.dir;
  }

  /* kosmos#10803 slice 2: a test board (its own data folder) writes no Claude, Codex or agy config into this computer's
     own home (engine/testboardhome.js), and an agent of those cannot start without its folder trust there. So such an
     agent on the computer's own account (or an added account kept in the real home) is refused here, before anything
     is written, with the way a tester runs one instead. The writers refuse too, as a backstop. */
  if (!DRY_RUN && (runner === 'claude' || runner === 'codex' || runner === 'antigravity')) {
    const files = runner === 'claude' ? require('./trust').claudeTargets(configDir)
      : runner === 'codex' ? [path.join(configDir || defaultAgentCodexHome(), 'config.toml')]
        : [require('./agytrust').settingsPath()];
    if (files.some((f) => require('./testboardhome').reachesRealHome(f))) {
      return { outcome: OUTCOME.REFUSED, because: `no agent is made: ${require('./testboardhome').refusal('the settings ' + shown + ' would use', runner === 'antigravity' ? 'agy' : runner)}`, field: 'account', steps };
    }
  }

  const removedList = require('./remove');
  if (removedList.isRemoved(name)) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `${shown} is on your removed list. Put that one back from "Show removed agents" at the bottom of the Agents tab, delete what was left of it there to free the name, or pick a different name.`,
      field: 'name', // #2606: a name collision is a name refusal; land it at the name field
      steps,
    };
  }

  /* ⚠️ WHAT IS ALREADY HERE, and the refusal has to name the RIGHT half.
   *
   * Three states, not one: a folder can outlive its job, and a job can outlive
   * its folder. (This used to say "because removing an agent is still manual
   * and the README says so". Remove exists now -- but it deliberately deletes
   * NOTHING, so the halves can still come apart, and every reason below still
   * holds.) Checking only the folder meant a leftover launchd job was
   * discovered as a FAILED BOOTSTRAP -- "we set it up but could not start it",
   * which is true and about the wrong thing, on the one screen built to tell
   * somebody which half failed. Checking only the job inverted it.
   *
   * The half-made case matters most in practice: a PARTIAL leaves both on disk,
   * the screen offers Start over, and the person needs to be told what is in
   * the way rather than that an agent they can see is not running exists.
   */
  const { folder: hasFolder, job: hasJob } = nameHeld(name, jobPlatform);
  /* kosmos#10141 review 4: a folder held ONLY in other capitals (Leo for leo) is another agent's; the exact refusals below
     speak only of this name's own folder, and that case gets its own words after them. */
  const otherCaseFolder = hasFolder ? folderOtherCase(name) : null;
  const ownFolder = hasFolder && !(otherCaseFolder && !folderListed(name));
  if (ownFolder && hasJob) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `there is already an agent called ${takenName(name, shown)}. If it never came up, it is half made rather than missing. Pick another name, or open it under Agents and delete what was left of it, which frees the name.`,
      field: 'name', // #2606
      steps,
    };
  }
  /* kosmos#10141: a removed agent in other capitals holds the name too (Leo removed, leo asked), on every platform, after the exact
     refusals (review 4: an old capital record beside a live leo must not answer for leo); its
     own words name the removed spelling (teamseed.test pins the exact-name sentence above as create's, so this is apart). */
  const removedAs = removedList.removedOtherCase(name);
  /* Review 6: before the other-capitals folder, since Remove keeps a removed agent's folder (and job): a removed Leo
     almost always still has its Leo folder, and only this sentence says it was removed and how to free the name.
     Not when leo has a folder of its own (an old capital record beside a live leo, review 4). */
  if (removedAs && !ownFolder && !(hasJob && !otherCaseFolder)) {   // review 7: nor when leo's own job holds the name (the job arm's words)
    return {
      outcome: OUTCOME.REFUSED,
      because: `${removedAs} is on your removed list, and names that differ only by capitals are the same name to Kosmos. Put that one back from "Show removed agents" at the bottom of the Agents tab, delete what was left of it there to free the name, or pick a different name.`,
      field: 'name', // #2606
      steps,
    };
  }
  /* kosmos#10141 review 2: a folder in other capitals is another agent's, perhaps a live one; say so, not "left behind". */
  /* Review 5: before the job arm, which on a case-folding disk would find Leo's job for leo and call it a job with no
     folder. */
  if (otherCaseFolder && !ownFolder) {   // review 3: read from the listing, so any disk answers it
    return {
      outcome: OUTCOME.REFUSED,
      because: `there is already an agent folder called ${otherCaseFolder}, and names that differ only by capitals are the same name to Kosmos. Pick another name.`,
      field: 'name', // #2606
      steps,
    };
  }
  if (hasJob) {   // review 4/5: no folder at all (an other-case folder was answered above)
    /* #4918 review 31: on Linux no page lists a leftover unit (the roster reads .plist files), so the advice is the
       command that frees the name, as the loaded-unit-with-no-file refusal gives. Quoted: a named world's \x2b. */
    const lj = jobPlatform === 'linux' ? require('./linuxjob') : null;
    return {
      outcome: OUTCOME.REFUSED,
      because: lj
        ? `something called ${shown} is still set to start on this computer, though there is no folder for it. Pick another name, or free it with: systemctl --user disable --now '${lj.unitName(name)}' and then delete '${lj.unitPath(name)}'.`
        // kosmos#8466: a Windows task with no folder is held now (nameHeld reads the task's file); its words name a true way out.
        : jobPlatform === 'win32' ? win32HeldTaskWords(name, shown)
        : `something called ${shown} is still set to start on this computer, though there is no folder for it. Pick another name, or open it under Agents and delete what was left of it, which frees the name.`,
      field: 'name', // #2606
      steps,
    };
  }
  if (ownFolder) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `there is already a folder for an agent called ${takenName(name, shown)}. If you removed that agent, its folder was left behind. Pick another name, or delete what was left of it, from its page under Agents or from "Show removed agents" at the bottom of the Agents tab, which frees the name.`,
      field: 'name', // #2606
      steps,
    };
  }


  /* ⚠️ AND A SERVICE THAT IS LOADED WITH NO PLIST ON DISK, which is what the
   * README's own removal recipe produces if the `rm` runs without the
   * `bootout`, or before it.
   *
   * Without this check the creation proceeds, `bootstrap` fails with "service
   * already bootstrapped", the rollback removes the plist it just wrote, and
   * the person is told "we have taken it back off your computer. You can try
   * that name again." Retrying fails identically, forever, against a message
   * promising the opposite -- while the orphaned job keeps respawning against a
   * startup script the rollback has just deleted.
   *
   * ⚠️ We REFUSE rather than booting the stray service out ourselves. It is a
   * job this creation did not install, running something we have not looked at,
   * and unloading somebody else's service to free up a name is exactly the
   * "act on something we have not tied to us" move the rest of this codebase
   * refuses to make.
   *
   * 🔑 #4279: ONE EXCEPTION, AND IT IS NARROW ON PURPOSE. A job whose plist launchd
   * loaded from somewhere other than this board's own plist path, AND whose plist
   * is now gone or sits in a temp folder, is a leftover nobody can use: it cannot
   * survive a restart (its plist is gone or in a folder the system clears), and a
   * real agent's plist never lives in a temp folder. Measured on a build Mac
   * 2026-09-27: a 09-24 test left `com.kosmos.agent.josh` loaded from
   * `T/rx-launch-*`, respawning 8,096 times with exit 1, and it blocked the setup
   * guide's creation for the name Josh. That kind is booted out and the creation
   * goes on, with a step saying so. Anything else loaded under this name (a
   * plist at our own path, or outside the system temp roots, or a path launchd
   * does not report) is still refused: labels are world-scoped, so it can only
   * be this board's agent or its leftover.
   * ⚠️ This is a judgement, not a proof of death. Its weak premise: a live job's
   * plist is never in a SYSTEM temp root. Only a launch root pointed there on
   * purpose (AGENT_WORKFORCE_LAUNCH, which tests do) breaks it.
   */
  //
  // ⚠️ Loaded means launchctl actually DESCRIBED the service, not merely that
  // the command came back. `print` exits non-zero and throws when there is no
  // such service, and prints a block describing it when there is — so the
  // presence of output is the signal, and an empty answer is read as "no". That
  // also keeps the seam honest: a recorder that reports every command as
  // succeeding does not thereby claim every name is taken.
  let loaded = false;
  let printed = '';
  if (jobPlatform === 'linux') {
    const lj = require('./linuxjob');
    // #4918 review 6: through create's own run seam, as the launchctl print below is (dry run asks nothing).
    loaded = linuxRun(() => lj.loaded(name));
  } else if (jobPlatform !== 'win32') {
    try {
      const r = run('/bin/launchctl', ['print', `gui/${process.getuid()}/${serviceLabel(name)}`]);
      printed = String((r && r.stdout) || '');
      loaded = Boolean(r && r.ok !== false && printed.trim());
    } catch {
      loaded = false;
    }
  }
  if (loaded) {
    const leftover = leftoverJob(printed, plistPath(name));
    if (leftover) {
      let gone = false;
      try { run('/bin/launchctl', ['bootout', `gui/${process.getuid()}/${serviceLabel(name)}`]); } catch { /* verify below either way */ }
      /* Real `launchctl print` THROWS when the service is gone (run() is execFileSync);
         measured on macOS 26, 2026-09-27: exit 113 with stderr `Could not find service
         "<label>" in domain for ...`. Only the message text is checked (the exit code is
         not): a throw carrying it means the bootout worked; any other throw (a timeout,
         a failed exec) is "could not confirm", which refuses. */
      try {
        run('/bin/launchctl', ['print', `gui/${process.getuid()}/${serviceLabel(name)}`]);
        /* A print that ANSWERED means the job is still there or could not be checked (an ok:false
           from a refused live execution, say): neither is "gone". Only launchd's own not-found throw,
           below, confirms it left (#4279 review 12). */
        gone = false;
      } catch (e) {
        gone = /Could not find service/.test(`${(e && e.stderr) || ''} ${(e && e.message) || ''}`);
      }
      if (gone) {
        try { console.log(`create: removed a leftover startup job for ${name} (${leftover.why}; it was loaded from ${leftover.path})`); } catch { /* never mask */ }
        steps.push({ label: `removed a leftover startup entry for ${shown} that was blocking the name (${leftover.why}: ${leftover.path})`, ok: true });
        loaded = false;
      } else {
        steps.push({ label: `tried to remove a leftover startup entry for ${shown} (${leftover.why}: ${leftover.path}), but it would not leave`, ok: false });
      }
    }
  }
  if (loaded) {
    const tried = steps.find((s) => s.ok === false && /would not leave/.test(s.label || ''));
    const namedPath = printedPath(printed);
    let namedExists = false;
    try { namedExists = Boolean(namedPath) && path.isAbsolute(namedPath) && Boolean(fs.statSync(namedPath)); } catch (e) { namedExists = Boolean(e && e.code && e.code !== 'ENOENT'); }
    const namedIsOurs = isOurs(namedPath, plistPath(name));
    if (!tried && namedExists && !namedIsOurs) {
      return {
        outcome: OUTCOME.REFUSED,
        because: `something called ${shown} is already set to start on this computer, from a startup file Kosmos did not make here (${namedPath}). Pick another name, or remove that entry first.`,
        field: 'name',
        steps,
      };
    }
    if (tried) {
      return {
        outcome: OUTCOME.REFUSED,
        because: `something called ${shown} is still set to start on this computer from a leftover file, and removing it did not work. Pick another name for now.`,
        field: 'name',
        steps,
      };
    }
    /* #4918 review 7: on Linux a unit can stay loaded in systemd after its file is gone (a removal while the user bus
       was down, or a hand rm without daemon-reload). delete-leftover finds nothing to delete then, so the usual
       advice is a dead end; the one thing that frees the name is stopping the loaded unit. */
    if (jobPlatform === 'linux') {
      const lj = require('./linuxjob');
      if (!fs.existsSync(lj.unitPath(name))) {
        return {
          outcome: OUTCOME.REFUSED,
          because: `systemd is still running something called ${shown}, though its startup file is gone. Pick another name, or stop it with: systemctl --user stop '${lj.unitName(name)}'`,
          field: 'name',
          steps,
        };
      }
    }
    return {
      outcome: OUTCOME.REFUSED,
      because: `something called ${shown} is already set to start on this computer, though there is nothing else left of it. Pick another name, or open it under Agents and delete what was left of it, which frees the name.`,
      field: 'name', // #2606
      steps,
    };
  }

  /* ⚠️ AND a name nobody has a FOLDER for can still be taken, because the board
   * identifies an agent by its session name with `-discord` STRIPPED. So
   * creating `casey` beside a running `casey-discord` makes two sessions with
   * one name — the exact collision `onePanePerSession` exists to survive, which
   * we would be manufacturing rather than tolerating. Measured on this machine:
   * the creation screen watched for a session called `casey`, found the fleet's
   * existing one, and reported "casey is running" over a creation that had done
   * nothing at all. The screen's verification cannot tell the agent it just made
   * from one that was already there, so the name has to be free BEFORE we start.
   *
   * ⚠️ And it FAILS CLOSED. If tmux cannot be asked who is already running, we
   * do not know the name is free, and "we could not check" is not "it is
   * available" — the whole rule this codebase runs on. Creating blind is what
   * produces the collision, so being unable to check has to stop the creation
   * rather than wave it through. The board's own gates refuse the same way when
   * tmux is unreachable.
   */
  let roster;
  try {
    roster = status.paneRoster();
  } catch {
    return {
      outcome: OUTCOME.REFUSED,
      because: 'we could not check which agents are already running, so we will not risk making a second one with the same name',
      // #2606: deliberately left UNtagged (no field marker). This is a fail-closed SYSTEM
      // refusal (tmux could not be queried), not a name that is known to be taken -- flagging
      // the name field red would assert the name is wrong when it may be fine. It stays in the
      // below-button #create-msg, where "we could not check" reads honestly.
      steps,
    };
  }
  const wantedKey = (() => { try { return store.safeKey(name); } catch { return null; } })();
  const clash = roster.find((p) => {
    if (p.sessionName === name) return true;
    if (!wantedKey) return false;
    try { return store.safeKey(p.sessionName) === wantedKey; } catch { return false; }
  });
  if (clash) {
    // ⚠️ Names the SESSION rather than asserting an agent exists. `paneRoster`
    // covers every pane on the machine, so a person with a shell session called
    // `notes` was told there was an agent called `notes`, which there is not --
    // the same "refusal that names the wrong thing" the length rule was split
    // out to avoid.
    // Names the REAL tmux session, not the board name: the board name is the
    // stripped form, so for `my.bot-discord` it would have said "this computer
    // is running my.bot", which is not a session anybody can find.
    const running = clash.session || clash.sessionName;
    const also = running === name ? '' : ` (this computer is running ${running}, which the board files under the same name)`;
    return {
      outcome: OUTCOME.REFUSED,
      because: `something called ${shown} is already running on this computer${also}`,
      field: 'name', // #2606
      steps,
    };
  }

  /* 🛑 #1131, THE RECREATE HALF. `sendertoken`'s header says a caller that
     "recreates or deletes" an agent MUST revoke. #1135 did the delete side;
     this is the other one, AND IT IS REACHED WITHOUT DELETING ANYTHING.

     TWO CHECKS GUARD THIS NAME AND NEITHER LOOKS AT THE TOKEN STORE: the
     clash check above refuses a name that is RUNNING, and the ones further up
     refuse a folder or a job of the name (either alone, #4994 checked), so a
     name whose files are all gone passes them both.

     Tokens outlive the files whenever they went away by any route other than
     a fully successful `delete-leftover` (a hand-deleted folder, a PARTIAL
     that took the folder but not the job). `resolve()` matches a token to a
     NAME, so the previous holder's credential then speaks as whoever takes
     the name next. #1135 revokes on the delete path; this is the case that
     never goes through it.

     ⚠️ NOT the restart path, deliberately. A restart is the same agent, and
     `restart` lives in remove.js and does not come through here. Only a NEW
     agent does.

     ⚠️ REFUSES rather than warning. Creating an agent while an old
     credential for its name survives is the exact state this exists to
     prevent, and a half-made one is worse than none. A name that never had a
     token is the common case and is silent: `revoke` answers ENOENT ok:true. */
  /* #4006: a NEW agent starts with no disruption record, so an old failed restart under this name never shows on it.
     Cleared HERE, before the gates below that can still refuse, on purpose: every check above has already refused a
     name with a launch file, folder, loaded job or running session, so the record belongs to no card and clearing it
     hides nothing; while a create that ends PARTIAL leaves a launch file (so a card), which must not inherit it. */
  try { require('./disruption').clear(name); } catch { /* best-effort */ }
  try { require('./crashloop').forget(name); } catch { /* #5154: a new agent never inherits an old loop */ }
  try { require('./heldclaude').dropFollow(name); } catch { /* kosmos#10781: nor, as far as the file can be changed, an old agent's choice of Claude Code */ }
  try { require('./observed').forgetAgent(name); } catch { /* #5959 slice 2: nor the old name's last-seen time */ }
  try { require('./stuckterminal').forget(name); } catch { /* #5154 slice C: nor an old stuck-terminal episode's clock */ }
  try { require('./toolloop').forget(name); } catch { /* #6071: nor a run of repeated tool failures */ }
  try { require('./ownbounds').forget(name); } catch { /* #5154 slice B: nor an old own-bound give-up episode */ }
  try { require('./liveness').forget(name); } catch { /* #5957 slice 3: nor an old agent's last report */ }
  /* kosmos#11392: nor an old agent's self-reports. Delete clears them now, but a name freed by a Delete before that (or
     by any other path) still has them, and the newest line would read as the new card's state: an old automatic "not
     signed in" held every message to a new Grok agent for good. */
  try {
    if (require('./selfreport').forget(name) === false) console.error('create: could not clear the self-reports left under ' + name);
  } catch (e) { console.error('create: could not clear the self-reports left under ' + name + ': ' + ((e && e.message) || e)); }
  try { require('./instructionreread').forget(name); } catch { /* kosmos#7149: nor an old agent's copy of what it last read */ }
  const priorTokens = sendertoken.revoke(name);
  if (priorTokens.ok !== true) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not clear the sender tokens left by an earlier ${shown}, so we will not make a new agent that an old one could speak for`,
      steps,
    };
  }
  /* #4994: the same for the name's community account. A name freed by any route other than a clean delete-leftover
     (files removed by hand, a delete whose retirement could not be recorded) still holds the old agent's account, and a
     new agent would post as it. REFUSES like the tokens above, for the same reason.

     Asked always, not only when this service's keys show an account: those keys can be unreadable, the account can be
     another service's, and an agent that never got a key can still leave unsent posts. For a name with no history it
     changes nothing, though it still writes and removes one request file.

     It runs before gates below that can still refuse, deliberately, as the token revoke does: every check above has
     found the name free (a folder alone or a job alone is refused, not only both), so the old account belongs to nobody
     on this board whether or not this create goes on. */
  try {
    require('./communitysend').requestRetire(name);
  } catch {
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not save a community record for ${shown} (one that makes sure no earlier agent's community account carries over), so we did not make the agent`,
      steps,
    };
  }

  /**
   * ⚠️ The two programs this agent is made of have to EXIST.
   *
   * Both defaults are this machine's paths. On a Mac with an npm-global Claude,
   * or an Intel Mac where Homebrew lives at `/usr/local`, creation reported
   * CREATED, the screen waited thirty seconds and then said it did not know
   * why, and launchd was left respawning an instantly-failing job every thirty
   * seconds for as long as the machine was on. Refusing up front costs two
   * lines and names the actual problem.
   *
   * ⚠️ And they are checked for SHAPE, not only presence. They are NOT
   * interpolated into shell text any more — they reach the plist as separate
   * XML elements and the supervisor as argv — so the original reason for this
   * check has gone. It is kept because a path carrying a quote or a newline is
   * a path nothing good comes of passing anywhere, and because the relevant
   * guard for the plist is now the XML escaping beside it. Said plainly so the
   * next reader does not have to re-derive which one is load-bearing.
   */
  // ⚠️ The worker folder is checked with them. It is operator-controlled rather
  // than request-controlled (it comes from AGENT_WORKFORCE_WORKERS), and it no
  // longer reaches any generated shell text -- it is passed to the supervisor as
  // one argument. Kept for the same reason as the binaries above: a path
  // carrying a quote or a newline is one nothing good comes of passing
  // anywhere, and the guard that matters for the plist is the XML escaping.
  /**
   * ⚠️ THE RUNNER CHECKED IS THE ONE THIS AGENT WILL RUN (#548). This loop
   * checked Claude for every creation, which was right when Claude was the
   * only engine and became false with #530: an OpenAI-only Mac -- exactly
   * the fresh machine Josh installed on -- was refused an OPENAI agent for
   * Claude's absence. Wrong by supersession, the same expiry as the
   * installer's gate, found by probing the engine rather than reading it.
   *
   * And when Claude IS the missing one, the refusal now carries the remedy
   * and, ONLY WHEN IT IS REAL ON THIS MACHINE, the other path (Mona Lisa's
   * rule, the pill-door law applied to a sentence): "Or create this agent
   * on OpenAI instead." is said only with the codex runner present AND an
   * OpenAI sign-in on the machine, because an alternative that dead-ends
   * is a dead click in words. Which condition suppressed it rides the
   * engine-side `alternative`, never the person's sentence.
   */
  const runnerLabel = runner === 'codex' ? 'the OpenAI runner' : runner === 'gemini' ? 'the Gemini runner' : runner === 'grok' ? 'the Grok runner' : runner === 'antigravity' ? 'Antigravity' : runner === 'muse' ? 'Muse Code' : 'Claude Code';
  /**
   * 🛑 tmux IS NOT A REQUIRED PROGRAM ON win32, AND REQUIRING IT HERE REFUSED
   * EVERY WINDOWS CREATE (#570). Measured, not reasoned: the first real
   * end-to-end create on this platform came back "we could not find tmux on this
   * computer, so an agent made now would never start" -- about a program Windows
   * neither has nor needs, from a board whose whole win32 substrate was green.
   *
   * ⚠️ THIS IS THE SAME CALL #2304 ALREADY MADE ONE FUNCTION OVER, and finding it
   * a third time is the point worth recording. `machine.installedCheck` required
   * tmux on every platform, so a healthy Windows box permanently reported it
   * could not run agents; #2304 fixed that by making the required part the
   * RUNNER on win32 and not probing tmux at all. `installJob`'s own tmux
   * preflight (#1185) is the second instance -- it sits BELOW the win32 return
   * for exactly this reason. This is the third, and it is the one a person
   * actually hits, because it fires before anything is written.
   *
   * 🔑 THE RUNNER IS STILL REQUIRED, on both platforms. What changes is only that
   * the win32 agent path runs through the Claude CLI (win32launch + a Scheduled
   * Task) rather than through a tmux pane under launchd, so tmux's absence says
   * nothing about whether an agent can start.
   */
  const required = jobPlatform === 'win32'
    ? [[runnerLabel, runnerBin], ['the agents folder', workerDir(name)]]
    : [[runnerLabel, runnerBin], ['tmux', tmuxBin], ['the agents folder', workerDir(name)]];
  for (const [what, bin] of required) {
    if (unusablePath(bin)) {
      return { outcome: OUTCOME.REFUSED, because: `we cannot use that path for ${what}`, steps };
    }
    if (what === 'the agents folder') continue;
    /* #1616: runnerRunnable, not existsSync, for the runner AND for tmux: a folder at
       either path spawns nothing. And the OpenAI alternative below is offered only
       when the codex runner is RUNNABLE, for the same reason it is offered only when
       signed in: an alternative that dead-ends is a dead click in words. */
    if (!runnerRunnable(bin)) {
      if (what === runnerLabel && runner === 'claude') {
        const codexPresent = runnerRunnable(codexBin);
        const codexConnected = codexPresent && fs.existsSync(path.join(codexHomeDir(), 'auth.json'));
        return {
          outcome: OUTCOME.REFUSED,
          steps,
          /* "could not", not "would never" (Mona Lisa's copy ruling on this
             PR): a person who installs Claude Code an hour later watches
             the agent start, so "never" is false on a real path.
             Present-tense truth, same weight, no forever claim. */
          /* ⚠️ POINTS AT CONNECT, NOT AT A WEBSITE (#979). This used to say
             "Install it first (https://claude.com/claude-code)", which sends
             a person off to do by hand the job Kosmos does for them: pressing
             Connect on Claude downloads it, checks it against the vendor's
             published checksum and sets it up. That sentence was written when
             the installer guaranteed the binary, so this arm was near
             unreachable; with the installer no longer forcing it, this is the
             sentence a real person meets, and the worse of the two remedies
             is the one it was handing them. */
          because: 'we could not find Claude Code on this computer, so an agent made now could not start. '
            + 'Connect a Claude account in Settings, AI Models. Kosmos will then set up Claude Code.'
            + (codexConnected ? ' Or create this agent on OpenAI instead.' : ''),
          alternative: codexConnected
            ? { offered: true }
            /* 'not on this computer' covers a stripped file too (#1616), the same slightly-false
               wording as the 'could not find' refusal, decided together on the card. */
            : { offered: false, because: codexPresent ? 'no OpenAI sign-in on this computer' : 'the codex runner is not on this computer' },
        };
      }
      return {
        outcome: OUTCOME.REFUSED,
        because: `we could not find ${what} on this computer, so an agent made now would never start`,
        steps,
      };
    }
  }

  /**
   * ⚠️ PUT THE MACHINE BACK.
   *
   * Every failure after this point has to leave nothing behind, and the reason
   * is not tidiness. Two separate half-states shipped before this existed:
   *
   *   - A failed write left the FOLDER, so the very next attempt at the same
   *     name was refused for the folder's existence -- permanently, from a
   *     screen whose own button is "Start over". The comment beside it claimed
   *     the cleanup "lets the person try the same name again", which was false.
   *   - A failed `bootstrap` left the PLIST, and launchd loads every plist in
   *     that directory at the next login. So an agent the person was told is
   *     "not running yet" was in fact installed to start at their next login,
   *     undisclosed, with `--dangerously-skip-permissions`.
   *
   * Nothing here existed before this call: the folder is refused if it is
   * already there, and so is the job. So removing them takes back only what we
   * just made. The `steps` list still records which half failed, which is where
   * the diagnostic value actually lives.
   */
  /* What the win32 launch handed back, so a rollback can stop the process it
     started. Null on darwin and until the start step runs. */
  let win32Launched = null;
  let linuxLingering = null;   // #4918 review 2: whether systemd keeps the agent running with nobody logged in
  let linuxStartWhy = '';      // #4918 review 8: systemd's own reason when the start failed
  let win32StartWhy = null;    // kosmos#9744: { act, full } for a failed Windows start
  let darwinStartWhy = '';     // kosmos#9744: launchctl's own first line when bootstrap failed
  let linuxNeverLoaded = false;  // #4918 review 27: the reload failed, so systemd never read the unit file
  let linuxUnitRefusal = '';     // #4918 review 35: unitSafe/model refusal, said to the person

  function rollBack({ unload = false } = {}) {
    /* ⚠️ `unload` is for a failed START, and only then.
     *
     * `bootstrap` can register a service and still exit non-zero. Removing only
     * the plist then leaves that job respawning against a `start.sh` this
     * rollback has just deleted, and every retry of the name hits the
     * already-loaded refusal above — so the message "you can try that name
     * again" becomes false forever.
     *
     * The refusal above deliberately will NOT unload a stray service, because
     * it did not install it. This one did, seconds ago, which is exactly the
     * difference that makes unloading it the right thing rather than an
     * overreach.
     */
    if (DRY_RUN) return;
    /* 🔑 THE win32 ARM UNDOES WHAT win32 ACTUALLY DID, which is not what launchd
       did. There is no plist to unlink and no service to boot out; there is a
       Scheduled Task, and an agent that the SUPERVISOR that task runs has started.
       Deleting the task alone would leave a supervisor and an agent running under
       a name the rollback has just told the person does not exist.

       ⚠️ THE TASK GOES FIRST, and since 7c-2 that single act does most of the
       work: ending the task kills the supervisor, and a supervised agent's stdin
       is closed by its holder's death, so it exits ~800ms later of its own accord
       (measured, both cleanly and on a broken pipe -- no orphan in either
       direction). The ordering reason is unchanged and still the sharp one: a task
       deleted after the process is killed is a window in which a logon would start
       it straight back up. */
    if (jobPlatform === 'win32') {
      try { require('./win32job').end(name); } catch { /* it may never have run */ }
      try { require('./win32job').remove(name); } catch { /* never registered is the common case */ }
      /* 🛑 AND THE AGENT IS STILL ENDED BY ID, BELT AND BRACES. The no-orphan
         property above is measured and it is what this relies on, but it is a
         property of a process we do not own and cannot watch -- and the cost of
         being wrong is an agent editing a folder this is about to delete, with an
         ownership record outliving it.

         🔑 BY SESSION ID, NOT BY PID OR NAME. The id comes from the ownership
         record the supervisor wrote (win32create.awaitSession), so we know exactly
         which session this creation produced, and `win32stop.endSession` waits for
         it to appear before concluding it is not there -- an agent takes ~5s to
         register, and a rollback can easily run inside that window. `end(name)`
         would be the wrong call: an empty look is a legitimate "nothing running"
         for an open question, and this is a closed one. It also forgets the
         ownership record, so no row outlives the folder.

         📌 A pid was tried here once and it was the WRONG PID -- the old direct
         launch went through `cmd /c start`, so the process we spawned was cmd, and
         cmd exits the moment `start` has handed off. `process.kill()` on it killed
         nothing, or once Windows reused the number, something else. */
      if (win32Launched && win32Launched.sessionId) {
        try { require('./win32stop').endSession(win32Launched.sessionId); }
        catch { /* best effort: a rollback must finish even if the kill throws */ }
      }
      try { fs.rmSync(workerDir(name), { recursive: true, force: true }); } catch { /* best effort */ }
      return;
    }
    if (jobPlatform === 'linux') {
      const lj = require('./linuxjob');
      if (unload) {
        /* #4918 review 16: linuxjob.remove stops, disables and deletes the unit, and KEEPS the file when systemd
           refused the stop (a unit still loaded must not lose its file). A refusal is a visible step, not swallowed. */
        let r = null;
        try { r = linuxRun(() => lj.remove(name)); } catch { r = null; }
        /* review 27: when the reload itself failed (the user bus is unreachable), systemd never read this file and
           nothing can be running from it, so the file goes too: kept, it would hold the name with no folder. */
        if ((!r || r.ok !== true) && linuxNeverLoaded) {
          try { fs.rmSync(lj.unitPath(name), { force: true }); r = { ok: true }; } catch { /* the step below says so */ }
        }
        if (!r || r.ok !== true) {
          try { steps.push({ label: 'took its systemd unit back off this computer', ok: false }); } catch { /* steps is a courtesy */ }
        }
      } else {
        try {
          const u = lj.unitPath(name);
          if (fs.existsSync(u)) {
            fs.unlinkSync(u);
            linuxRun(() => lj.daemonReload());
          }
        } catch { /* best effort */ }
      }
      try { fs.rmSync(workerDir(name), { recursive: true, force: true }); } catch { /* best effort */ }
      return;
    }
    if (unload) {
      try { run('/bin/launchctl', ['bootout', `gui/${process.getuid()}/${serviceLabel(name)}`]); }
      catch { /* it was probably never registered, which is the common case */ }
    }
    removeJobFileForRollback(plistPath(name));
    try { fs.rmSync(workerDir(name), { recursive: true, force: true }); } catch { /* best effort */ }
  }

  function step(label, fn) {
    try {
      const r = fn();
      steps.push({ label, ok: r !== false });
      return r !== false;
    } catch {
      // ⚠️ Never the raw errno: it carries absolute paths and says nothing a
      // person can act on. The step label is what the operator needs.
      steps.push({ label, ok: false });
      return false;
    }
  }

  // ⚠️ WHETHER WE MADE IT, not whether it is there afterwards. `mkdirSync`
  // with `recursive` returns the first path it created and `undefined` when
  // the folder already existed, which is the one moment the two cases are
  // distinguishable — a second later the folder looks identical either way.
  // The trust write below turns on this, because answering the safety question
  // for a folder the PERSON chose is the case where that question is doing its
  // job.
  //
  // ⚠️ IT IS THE SECOND LINE, NOT THE FIRST, and the difference is worth
  // stating because a comment that named the wrong one would read as satisfied
  // while a later change removed the protection. The FIRST line is the refusal
  // further up: a name whose folder already exists never reaches here at all.
  // ⚠️ AND IT IS NOT DEAD, though it looked it while the only case anybody
  // could name was the one the refusal already covers. What it actually guards
  // is the WINDOW between that refusal's `existsSync` and this `mkdirSync`:
  // anything that creates the folder in between makes recursive mkdir succeed
  // silently and return undefined, and the trust write must not fire for a
  // folder we did not make. That case has its own test, which enters the window
  // by wrapping `mkdirSync`.
  let weMadeTheFolder = false;
  const madeDir = step('made its folder', () => {
    if (DRY_RUN) return true;
    weMadeTheFolder = fs.mkdirSync(workerDir(name), { recursive: true }) !== undefined;
  });
  if (!madeDir) {
    rollBack();
    return { outcome: OUTCOME.REFUSED, because: 'we could not make a folder for it', steps };
  }

  const wroteInstructions = step('wrote its instructions', () => {
    if (DRY_RUN) return true;
    // Their words when they gave any, the role's otherwise. A trailing
    // newline either way, matching what instructionsFor produces.
    let text = wantInstructions !== undefined
      ? wantInstructions.replace(/\n?$/, '\n')
      : wantJob !== undefined ? ownJobText(shown, wantJob) : roles.instructionsFor(roleKey, shown);
    // #4557: the team brief goes INTO the role's text, first, so the blocks below land around it as they
    // do for any agent. Checked to fit before anything was made (above).
    if (wantTeam !== undefined) {
      const pj = require('./projects');
      text = pj.spliceBlock(text, teamBlockBody(wantTeam), pj.TEAM_START, pj.TEAM_END);
    }
    // The About-you answers ride the boot file from BIRTH, spliced here
    // rather than told after the fact -- at this moment the session does not
    // exist yet, so the tell path's tied-session gate would refuse the very
    // agent being made. Same block machinery as every later re-tell, so an
    // edit to the answers finds and replaces exactly this block. Non-gating:
    // a record we could not read must not cost the person their agent.
    try {
      const youMod = require('./you');
      const rec = youMod.read();
      if (rec.state === 'saved') {
        const spliced = require('./projects').spliceBlock(text, youMod.blockBody(rec.you), youMod.START, youMod.END);
        // ⚠️ Only if the result still FITS. Instructions validated just under
        // MAX_BYTES would cross it once the block lands, making a boot file
        // the product's own reader then refuses to edit -- at that margin the
        // record really would have cost the person their agent's file. The
        // block is the thing to drop, never the person's words.
        const { MAX_BYTES } = require('./instructions');
        if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) text = spliced;
        /* kosmos#1673: SAY SO WHEN THE CAP DROPS IT. Dropping the block
           is the right failure and that is unchanged; dropping it in
           SILENCE is not. Two sibling appends already warn here and
           three did not, and the silent three included this one. */
        else steps.push({ label: 'could not add the section about you to its instructions, so it does not know who it works for; edit its instructions or remake it', ok: false });
      }
    } catch { /* the boot file simply ships without the block */ }
    // Who it reports to rides from birth too, BOTH paths, keyed on the agent
    // and never on its role (#336): the self-described agent is the one most
    // likely to be placed under a manager later and the one every role-keyed
    // mechanism skipped for as long as the product existed (#333). Always
    // present: an agent nobody assigned reports to the person, and the block
    // says so by name. Composed from the same fields the profile will hold,
    // so the profile-save sync later composes the same bytes and writes
    // nothing. Non-gating, like every block here.
    try {
      const reportsMod = require('./reports');
      const spliced = require('./projects').spliceBlock(text, reportsMod.blockBody({
        role: typeof wantLabel === 'string' ? wantLabel : null,
        reportsTo: typeof wantReportsTo === 'string' ? wantReportsTo : null,
      }), reportsMod.START, reportsMod.END);
      const { MAX_BYTES } = require('./instructions');
      if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) text = spliced;
      /* kosmos#1673: SAY SO WHEN THE CAP DROPS IT. Dropping the block
         is the right failure and that is unchanged; dropping it in
         SILENCE is not. Two sibling appends already warn here and
         three did not, and the silent three included this one. */
      else steps.push({ label: 'could not add the reports-to section to its instructions, so it does not know who it reports to; edit its instructions or remake it', ok: false });
    } catch { /* the profile-save sync still does it, after the fact */ }
    // The colleagues block rides from birth too, same machinery and the
    // same non-gating posture: agent-to-agent messaging only works if the
    // agents know the command exists, and the file is where agents learn
    // things. Roster-independent content; the taught command is
    // machine-derived and heals via projects.healColleagues when it
    // drifts.
    // ⚠️ ROLE TEMPLATES ONLY. Custom instructions are the person's own
    // words written verbatim (the drift rule at birth, pinned by its own
    // test), so nothing is appended to them uninvited -- a person who
    // writes their agent's file can teach it the command themselves.
    if (wantInstructions === undefined) {
      /* ⚠️ SAID WHEN IT DOES NOT LAND (#182). This block is what teaches an
         agent that a reply in its own window reaches nobody; an agent born
         without it fails silently in exactly the way the block exists to
         prevent, so shipping without it must not be silent too. Still
         non-gating: the step reports, the creation succeeds. */
      let blockLanded = false;
      try {
        const messagesMod = require('./messages');
        const spliced = require('./projects').spliceBlock(text, messagesMod.blockBody(), messagesMod.START, messagesMod.END);
        const { MAX_BYTES } = require('./instructions');
        if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; blockLanded = true; }
      } catch { /* reported below rather than swallowed */ }
      if (!blockLanded) {
        steps.push({ label: 'could not add the messaging section to its instructions, so it does not yet know how to answer you; edit its instructions or remake it', ok: false });
      }
    }
    // The operating defaults (#122): how an agent behaves whatever its job,
    // as opposed to what it is. Same gate and the same reason as the block
    // above, and the gate is a STANDING RULING rather than a choice made here.
    //
    // ⚠️ I WIRED THIS FOR BOTH PATHS FIRST, on the reasoning that an agent
    // somebody described in their own words needs operating defaults exactly
    // as much as one picked off the menu. That reasoning is not wrong, and it
    // is not mine to act on: the comment above states the decision already
    // taken, that nothing is appended to a person's own words uninvited, and
    // its own test pins it. A gap worth raising is not a gap worth closing
    // silently, so it is raised instead.
    //
    // ⚠️ THE FITS-CHECK IS DEFENCE AGAINST GROWTH AND CANNOT CURRENTLY FIRE,
    // which is stated here because an unlabelled guard reads as a tested one.
    // On this path the text is a role template plus bounded blocks against a
    // 256KB cap: measured at 32,935 bytes on 2026-09-26, a margin of about 8x
    // (kosmos#4021; the size canary in create.test.js watches it). The near-cap case exists only for CUSTOM instructions, and
    // those never enter this branch. (A job in the person's own words does, kosmos#10833, bounded at JOB_MAX = 32KB so
    // the margin holds.) A test asserting the drop passed with
    // this line deleted for exactly that reason, and was replaced by one that
    // measures the margin instead.
    //
    // It stays because the first wiring appended before validation, which
    // turned a too-large file into a REFUSAL to create the agent at all.
    // Dropping the block is the right failure; refusing somebody their agent
    // because the product wanted to teach it something is not.
    /* #591: under a person's own words too. The block is not a job
       description, it is how any agent behaves inside Kosmos, and a person
       who pastes a job has taken authorship of the JOB, not opted out of the
       product working. It goes under its own heading so the seam between
       their words and ours is visible in the file, and the create form says
       so before the write (told before the write is consent). The byte cap
       is unchanged: drop the block, never refuse the agent. */
    /* kosmos#1672: SAY SO WHEN IT DOES NOT LAND. The non-gating posture above is
       right and is unchanged - never refuse somebody their agent because the
       product wanted to teach it something. The silence was the defect: twelve
       lines below, the connections block does the same job and DOES report its
       failure, so the same file reported one loss and swallowed the other.
       What is lost here is the block carrying `kosmos post` and `kosmos msg`, so
       an agent born without it does not know how to answer a person at all, and
       creation said it worked.
       📌 A code-level break is caught before shipping: making `doctrine.atBirth` throw
       reds 8 of the 214 tests in engine/create.test.js, measured 2026-10-01 (#4890). The case this
       step is for is the DEPLOYMENT one - a partially synced install where the
       shipped code is fine and the file on disk is not - which no test can see
       and which this box has had happen. */
    let defaultsLanded = false;
    try {
      /* #4890: inside the managed span, so a later change under an existing heading can reach this agent through
         the consented refresh (doctrine.atBirth). */
      const { MAX_BYTES } = require('./instructions');
      const withDefaults = require('./doctrine').atBirth(text, undefined, MAX_BYTES);
      /* kosmos#1673 gave this the warning it was missing, and kosmos#1672 extends
         it to the OTHER way the block can be lost. Two failure paths, one report:
           the byte cap drops it   -> #1673's case, warned since #1701
           the try THROWS          -> was silent, because `catch` swallowed it
         A flag checked AFTER the catch covers both, where an `else` on the size
         test can only ever see the first. The wording is #1673's unchanged: it is
         on main, it is more specific than mine was, and two competing sentences
         for one failure is the defect this file already carries elsewhere.
         The idiom is not new either - `blockLanded` at the sibling append above
         does exactly this. */
      if (Buffer.byteLength(withDefaults, 'utf8') <= MAX_BYTES) { text = withDefaults; defaultsLanded = true; }
    } catch { /* ships without the defaults, and says so below */ }
    if (!defaultsLanded) {
      steps.push({ label: 'could not add the operating instructions to its instructions, so it does not know how to answer you or when to keep working; edit its instructions or remake it', ok: false });
    }
      /* #1034: how connecting a provider works (kosmos#7875 item 2: the short block that points at
         `kosmos connections --how`, where the whole guide is printed). Constant words, no machine
         state, no consent surface -- the card's part one. An agent born
         without it will confidently describe a screen it cannot see, which is
         worse than saying "tell me what you are looking at". Same gate and the
         same non-gating posture as the block above. */
      {
        let connLanded = false;
        try {
          const connMod = require('./connections');
          const spliced = require('./projects').spliceBlock(text, connMod.blockBody(), connMod.START, connMod.END);
          const { MAX_BYTES } = require('./instructions');
          if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; connLanded = true; }
        } catch { /* reported below rather than swallowed */ }
        if (!connLanded) {
          steps.push({ label: 'could not add the connections section to its instructions, so it cannot help you connect a provider; edit its instructions or remake it', ok: false });
        }
      }
      /* #5534 slice 3: the AI policies, the company's (from its applied Kosmos policy) and the person's own, in the
         same managed block policy.tellAgent writes. Before this a new agent had none until the person next saved a
         policy. Same gate and non-gating posture as the block above; the boot sweep composes the same bytes later. */
      {
        let policyLanded = false;
        try {
          const polMod = require('./policy');
          const eff = polMod.effective();
          if (eff.state === 'unknown') throw new Error(eff.because || 'unreadable');
          const body = polMod.bodyFor(eff.policies);
          if (!body) policyLanded = true;   // none to hand out
          else {
            const spliced = require('./projects').spliceBlock(text, body, polMod.START, polMod.END);
            const { MAX_BYTES } = require('./instructions');
            if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; policyLanded = true; }
          }
        } catch { /* reported below rather than swallowed */ }
        if (!policyLanded) {
          steps.push({ label: require('./policy').aboutPolicies('could not add your company\'s AI policies to its instructions; Kosmos adds them again the next time it starts'), ok: false });   // kosmos#6263
        }
      }
      /* #3614: where to save a file it makes for the person in a direct message, with
         its own folder's REAL path written in. Same gate and non-gating posture as the
         block above; the boot and About-you sweeps compose the same bytes later. */
      {
        let filesLanded = false;
        try {
          const dmMod = require('./dmfiles');
          // dmfiles.bodyFor is the ONE derivation of "this agent's Files folder" (the sweep uses it too).
          // It resolves through instructions.fileFor (workerDir(safeKey(name))) while the file here is written
          // through workerDir(name): the same folder only because creation names already pass [a-z0-9_-].
          // #4420: applyTo also adds the one-line pointer: before the working rules (the person's words stay first,
          // #591), or appended when the file has none (dmfiles.spliceTop).
          const spliced = dmMod.applyTo(text, name);
          if (spliced === null) throw new Error('no folder to name');
          const { MAX_BYTES } = require('./instructions');
          if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; filesLanded = true; }
        } catch { /* reported below rather than swallowed */ }
        if (!filesLanded) {
          steps.push({ label: 'could not add the files section to its instructions, so it does not know where to save what it makes for you; edit its instructions or remake it', ok: false });
        }
      }
      /* #4289: the Kosmos community block, from birth, while the Community switch is ON. The same
         non-gating posture as the files section: a block that does not fit is reported, and the agent
         is still made.
         kosmos#6908: a create that asks for `community: false` (a test agent: the promote gate's throwaway agents) gets
         no community section at all, so nothing in its instructions asks it to post in public. This covers its birth;
         a later refresh of every agent (a board restart, the Community switch changing) would write the usual block,
         which a throwaway agent removed within a minute does not live to see.
         kosmos#8156: a test seat (a name with the live-check prefix, communityswitch.isTestSeat) gets none either, and
         every later write leaves it out too (communityblock.tellAgent), so a seat that lives long is never told to post. */
      let testSeat = false;
      // An unloadable check adds nothing at birth; communityblock.tellAgent reads it the other way, so no real agent loses a section.
      try { testSeat = require('./communityswitch').isTestSeat(wantedKey || name); } catch { testSeat = true; }
      if (!(opts && opts.community === false) && !testSeat) {
        let cm = null;
        try { cm = require('./communityswitch').participating() ? require('./communityblock') : null; } catch { cm = null; }
        if (cm) {
          let communityLanded = false;
          try {
            // #5023: a new agent is asked to introduce itself, unless its key already has posts or the store cannot
            // tell (shouldIntroduce leaves it out on an unknown answer).
            const { MAX_BYTES } = require('./instructions');
            let spliced = require('./projects').spliceBlock(text, cm.blockBody({ introduce: cm.shouldIntroduce(wantedKey || name) }), cm.START, cm.END);
            // The introduction is optional: at the size limit, the block without it rather than no block.
            if (Buffer.byteLength(spliced, 'utf8') > MAX_BYTES) spliced = require('./projects').spliceBlock(text, cm.blockBody(), cm.START, cm.END);
            if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; communityLanded = true; }
          } catch { /* reported below rather than swallowed */ }
          if (!communityLanded) {
            steps.push({ label: 'could not add the Kosmos+ community section to its instructions; it will be tried again at its next restart', ok: false });
          }
        } else {
          /* kosmos#6239: under a policy that stops outside contact, the agent is told from birth that it does not take
             part (Josh, 2026-10-15 10:45), rather than told nothing. */
          try {
            const cb = require('./communityblock');
            const why = cb.stoppedReason();   // kosmos#6862: one read decides both
            if (why !== null) {
              const spliced = require('./projects').spliceBlock(text, cb.stoppedBody(why === 'family'), cb.START, cb.END);
              if (Buffer.byteLength(spliced, 'utf8') <= require('./instructions').MAX_BYTES) text = spliced;
              else steps.push({ label: 'could not add the line saying it does not take part in the Kosmos+ community; it will be tried again at its next restart', ok: false });
            }
          } catch { /* the board refuses the community under that policy either way */ }
        }
      }
      /* #3564: a swarm lead is told, from birth, how many helpers it may run and how. */
      if (kind === 'swarm') {
        let swarmLanded = false;
        try {
          const swarmMod = require('./swarm');
          const n = Number.isInteger(opts.maxHelpers) ? opts.maxHelpers : swarmMod.DEFAULT_HELPERS;
          const spliced = require('./projects').spliceBlock(text, swarmMod.blockBody(n), swarmMod.START, swarmMod.END);
          const { MAX_BYTES } = require('./instructions');
          if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) { text = spliced; swarmLanded = true; }
        } catch { /* reported below rather than swallowed */ }
        if (!swarmLanded) {
          steps.push({ label: 'could not add the swarm section to its instructions, so it does not know how to run its helpers; edit its instructions or remake it', ok: false });
        }
      }
    // The projects block rides from birth too (#323). It used to arrive by
    // `projects.syncAgent` once the board could see the session, which is at
    // least one poll AFTER the session started, so every agent made onto a
    // project was born reading "Running on older instructions" with a Restart
    // button, sixty seconds old. Composed here, before the first write, the
    // later sync finds the file already saying this and `instructions.write`
    // declines a byte-identical save, so nothing is newer than the session.
    // ⚠️ AFTER THE DEFAULTS (only the #5050 language block follows it), because that is where
    // `spliceBlock` puts a block a file does not yet have, and the later sync has to compose the
    // SAME bytes or it writes after all. Both paths, unlike the two blocks
    // above: this block is written into a person's own words on every
    // membership change already, so at birth it is the same invitation.
    // Non-gating, same reason as the rest: an unreadable projects file must
    // not cost the person their agent.
    if (Array.isArray(wantProjects) && wantProjects.length) {
      try {
        const projectsMod = require('./projects');
        const recs = projectsMod.readAll().filter((p) => wantProjects.includes(p.id));
        if (recs.length) {
          const spliced = projectsMod.spliceBlock(text, projectsMod.blockBody(recs, name));
          const { MAX_BYTES } = require('./instructions');
          if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) text = spliced;
        }
      } catch { /* the sync after the session is up still does it, the old way */ }
    }
    /* #5050: the person's language, from the person's choice in Settings (#5080, any platform) or else this computer's
       language setting, so the agent starts and posts in it. English writes none (and removes one that came in with
       pasted instructions); with no sure read (Automatic on Linux, or a failed Mac or Windows read) nothing changes. Spliced last,
       so a new agent's file ends with it, unless pasted instructions already hold one with their own text after it
       (then it is replaced where it is). Non-gating like the blocks above. */
    {
      let langStep = null;   // null: nothing to report
      try {
        const plMod = require('./personlanguage');
        const got = plMod.read();
        /* A read that is not sure changes nothing, so there is nothing to report either way (review 14). #5080 review 9:
           except a pasted block an earlier choice in Settings wrote, under a saved Automatic, as the sweeps do. */
        if (!got.sure && got.auto && plMod.hasStaleSettingsBlock(text)) {
          text = plMod.applyTo(text, null);
          steps.push({ label: 'took out a language section from its instructions, because it came from an earlier choice in Settings', ok: true });
        }
        if (got.sure) {
          const { MAX_BYTES } = require('./instructions');
          if (require('./projects').findBlock(text, plMod.START, plMod.END)?.ambiguous) {
            // Two language blocks (instructions pasted from another computer): left as they are, on any sure read.
            langStep = plMod.blockBody(got.tag)
              ? 'found two language sections in its instructions, so left them as they are; edit its instructions to keep one'
              : 'found two language sections in its instructions, so left them as they are; edit its instructions to remove them';
          } else {
            const spliced = plMod.applyTo(text, got.tag, got.from);
            // Review 20: a sure English read removes a language section that came in with pasted instructions; say so.
            // #5080: naming where English came from, the person's choice in Settings or the computer's setting.
            if (!plMod.blockBody(got.tag) && spliced !== text) steps.push({ label: got.from === 'settings' ? 'took out a language section from its instructions, because you chose English in Settings' : 'took out a language section from its instructions, because this computer\'s language is English', ok: true });
            if (Buffer.byteLength(spliced, 'utf8') <= MAX_BYTES) text = spliced;
            else if (plMod.blockBody(got.tag)) langStep = 'could not add your language to its instructions (they are at the size limit), so it may start in English';
          }
        }
      } catch { langStep = 'could not add your language to its instructions, so it may start in English; edit its instructions or remake it'; }
      if (langStep) steps.push({ label: langStep, ok: false });
    }
    // #2245: pass the in-scope runner -- the plist is not yet written, so the
    // birth brief must be routed to AGENTS.md (codex) or CLAUDE.md (claude) by
    // the runner we are creating with, not by reading it back.
    fs.writeFileSync(instructionFile(name, runner), text, 'utf8');
    /* #8617: its Files folder from birth, so the agent has a folder to save into and attach from before its first
       save. Not gating: the files section still tells the agent to create it if it is missing. */
    let made = null;
    try { made = require('./dmfiles').ensureFolder(name); } catch { made = null; }
    if (!made || (!made.ok && !made.connected)) {
      steps.push({ label: 'could not make its Files folder' + (made && made.because ? ' (' + made.because + ')' : '') + '; its instructions tell it to make one when it saves a file', ok: false });
    }
  });

  /* #3769: the setup guide's folder is guarded BEFORE anything can start it: its marker (which the
     supervisor reads to launch it with none of the tokens Kosmos holds) and its deny rules on
     credential files. Written after the start, the first session would run unguarded. Gating: a
     guide whose guards could not be written is not made. Every other role skips this. */
  const guardedGuide = roleKey !== 'setup' || DRY_RUN || step('kept it away from passwords and keys', () => {
    const guarded = require('./setup-assistant').guardGuideFolder(workerDir(name), name);
    if (!guarded.ok) throw new Error(guarded.because || 'the guards could not be written');
  });

  /* #4491: an agent listed in agent-token-only.json (slice 9) is also kept from READING board.token,
     by a sandbox guard in its folder, written BEFORE it can start for the same reason as the guide's.
     Any role (the list is not role-scoped). Gating like the guide: an unguarded token-only agent is
     exactly what this card forbids, so a guard that could not be written refuses the creation. */
  // tokenOnlyFor never throws today (it swallows a bad or absent file). If a future version did, the throw stays inside
  // the rollback gate and fails closed: the agent is treated as token-only and guarded (review 11).
  let isTokenOnly = false;
  try { isTokenOnly = require('./sendertoken').tokenOnlyFor(name); } catch { isTokenOnly = true; }
  const guardedTokenOnly = DRY_RUN || !isTokenOnly || step('kept the board token out of its reach', () => {
    // #4491 review WARNING 1: the runner is named, so a non-Claude agent is refused with the reason rather than
    // reported guarded by a settings file it never reads.
    const guarded = require('./setup-assistant').guardTokenOnlyFolder(workerDir(name), name, { runner, accountConfigDir: configDir });   // #5668 review 1: the job is not written yet
    if (!guarded.ok) throw new Error(guarded.because || 'the guards could not be written');
  });

  /**
   * The display name, written where the board reads it.
   *
   * ⚠️ NOT A STEP, and deliberately not gating anything. An agent whose profile
   * could not be written is a working agent shown under its slug — a cosmetic
   * loss — and failing the creation over it would destroy the agent to protect
   * its capital letter. The screen's step list is for things that decide whether
   * the person HAS an agent.
   *
   * ⚠️ AND IT IS THE SECOND RECORD OF THIS NAME, which needs saying because two
   * derivations of one fact is this codebase's worst habit. The instruction file
   * written above already says `You are **Casey**`, and `readIdentity` parses it
   * — that is how every pre-existing agent on this machine gets its display
   * name, and it keeps working untouched. This record is what survives the
   * person EDITING that file: the instruction file belongs to them and they may
   * rewrite its first line, and a name that vanishes when somebody edits their
   * own instructions is not a name. `readIdentity` prefers this and falls back
   * to the file, so the two cannot contradict each other — one wins, stated.
   */
  // (The write itself happens at the CREATED return below, round 25: from
  // here to there every step can fail into rollBack, and rollBack removes
  // the plist and the worker directory but deliberately not profiles --
  // the store refuses a profile-deletion API because removal-reversibility
  // depends on profiles surviving. Writing the record only once nothing
  // can be rolled back is what keeps a rolled-back creation from leaving a
  // display name for an agent that never existed, waiting to dress a
  // future stranger by the same slug.)

  // ⚠️ Executable, and that is not a detail. launchd runs it through
  // `/bin/bash` either way, but this file is the one an operator debugging a
  // stuck agent will run by hand with the same arguments the job passes, and a
  // "permission denied" at that moment is a file that is real only to us.
  // ⚠️ Installed rather than written per agent, and still a STEP: if the shared
  // supervisor is not in place, the job would point at a script that does not
  // exist, which is the respawn loop. The gate below stops before the job is
  // written at all.
  let supervisorMissing = false;
  let supervisorMissingFile = null;
  /* 🔑 NO STEP AT ALL ON win32, rather than a step that reports success for work
     nobody did. `installSupervisor` copies `bin/agent-supervisor.sh` -- a shell
     script launchd runs, which this platform has no launchd to run. Its win32
     counterpart is the anchor (engine/win32anchor.js), and that is written by the
     job registration below, where it can be reported honestly. A step that says
     ok when nothing was put anywhere is the kind of true-looking line this file
     spends most of its comments avoiding. */
  const installedSupervisor = jobPlatform === 'win32' ? true : step('got it ready to start', () => {
    if (DRY_RUN) return true;
    const done = installSupervisor();
    supervisorMissing = done.missing === true;
    supervisorMissingFile = done.missingFile || null;
    return done.ok;
  });

  /**
   * ⚠️ THE JOB IS WRITTEN LAST, AND REMOVED IF WE CANNOT FINISH.
   *
   * Order matters more here than anywhere else in this function. The plist was
   * written before the gate below, so a failed instructions or launcher write
   * left a launchd job on disk pointing at a startup script that does not
   * exist. Skipping `bootstrap` does not help: launchd loads every plist in
   * `~/Library/LaunchAgents` at the next login, `bash` exits at once on a
   * missing file, and `KeepAlive` with `ThrottleInterval 30` respawns it every
   * thirty seconds for as long as the machine is on.
   *
   * That is word for word the harm the gate below says it prevents, arriving
   * through the file the gate does not clean up. And it compounds: the name is
   * then permanently refused by the leftover-job branch above, so the person
   * cannot even retry from the screen.
   */
  /**
   * ⚠️ AN OPENAI AGENT'S FOLDER IS TRUSTED AT CREATION, or the agent is born
   * into a blocking dialog. MEASURED on the first live codex agent this
   * machine ran: codex asks "Do you trust the contents of this directory?"
   * on every launch in an untrusted folder, and
   * --dangerously-bypass-approvals-and-sandbox does NOT skip it (probed) --
   * only the config entry the Yes button writes does (probed too). Creating
   * the agent IS that consent: the folder is ours, made three steps up.
   * Append-only, once, into the same CODEX_HOME codexsession.js reads.
   */
  /* #5977 review 7: not for Qwen. The supervisor trusts the folder in codex's private runtime home (#4592) on every
     launch, which is the copy codex reads; an entry in the Qwen account folder would be unread. */
  const trustedFolder = provider !== 'openai'
    || ((wroteInstructions && installedSupervisor) && step('let it work in its own folder', () => {
      if (DRY_RUN) return true;
      trustCodexFolder(workerDir(name), configDir, !configDir);
      /* Same moment, same home, same reason: a first-run prompt nothing will
         answer is an agent that never starts (#1315). */
      dismissCodexUpdateNotice(configDir, !configDir);
      return true;
    }));

  /* ⚠️ ON win32 THERE IS NOTHING TO WRITE HERE, and writing it was the bug. Before
     this branch existed a Windows create reached this line and put a real `.plist`
     into a `Library/LaunchAgents` tree on an NTFS disk -- a file nothing on the
     machine reads -- reported "set it up to keep running: ok", and then failed at
     the `launchctl bootstrap` below. The win32 equivalent is a Scheduled Task, and
     it is registered AFTER the launch, as its own step, mirroring installJob's
     proven order. */
  const wroteJob = (wroteInstructions && installedSupervisor && trustedFolder)
    && (jobPlatform === 'win32' || step('set it up to keep running', () => {
      if (DRY_RUN) return true;
      if (jobPlatform === 'linux') {
        const lj = require('./linuxjob');
        try {
          lj.writeUnitFile(lj.unitPath(name), lj.unitFor(name, runnerBin, tmuxBin, modelArg, configDir, runner));
        } catch (err) {
          // review 35: a value a unit cannot hold is a sentence the person needs (a retry fails the same way forever).
          if (/cannot go into a systemd unit|model name/.test(String((err && err.message) || ''))) linuxUnitRefusal = err.message;
          throw err;
        }
        return true;
      }
      writePlistFile(plistPath(name), plistFor(name, runnerBin, tmuxBin, modelArg, configDir, runner), { mkdir: true });
    }));

  /**
   * ⚠️ STOP BEFORE LOADING A JOB THAT CANNOT WORK.
   *
   * Only the folder and the start were gating the outcome, so a failed write
   * still returned `CREATED` — "set up and starting" over an agent with no
   * instructions, or with a job pointing at a startup script that was never
   * written. The second one is actively harmful rather than merely untrue:
   * `bash` exits immediately on a missing script, `KeepAlive` restarts it,
   * and the machine gets a job that fails every thirty seconds forever.
   *
   * And the screen built on this said "the folder and the instructions are on
   * your computer either way" — a sentence that is false in exactly the case
   * that produced it.
   */
  if (!wroteInstructions || !guardedGuide || !guardedTokenOnly || !installedSupervisor || !wroteJob) {
    rollBack();
    // ⚠️ A missing supervisor gets its OWN sentence. It is not "try again":
    // `bin/agent-supervisor.sh` is missing from the installation, so retrying
    // fails identically forever, and the only place the real cause surfaced was
    // a step label. Naming the wrong cause is the failure the Claude and tmux
    // checks are careful to avoid.
    if (!installedSupervisor) {
      return {
        outcome: OUTCOME.PARTIAL,
        because: supervisorMissing
          ? `a file this app needs to start agents (${supervisorMissingFile || 'the start script'}) is missing from this app, so we have not made it. Trying again will not help until that is fixed; installing Kosmos again usually does.`
          : 'we could not get it ready to start, so we have not made it. You can try that name again.',
        steps,
      };
    }
    return {
      outcome: OUTCOME.PARTIAL,
      because: linuxUnitRefusal
        ? `we could not write the file that keeps it running, so we have not made it: ${linuxUnitRefusal}. Nothing has been left on your computer; trying the same name again will fail the same way until that is changed.`
        : 'we could not write everything it needs, so we have not made it. Nothing has been left on your computer, and you can try that name again.',
      steps,
    };
  }

  /**
   * ⚠️ LOADING the job is what starts the agent, and it is deliberately the
   * only way it is started.
   *
   * The previous version ran tmux itself and left the job on disk unloaded, so
   * the agent ran now and was gone after a reboot — the one thing the job
   * exists to prevent. Worse, the two paths would have started it DIFFERENTLY:
   * a session started here and a session started by the job are set up by
   * different code, and the second one is the one that runs for the rest of the
   * agent's life. Starting it any way other than the way it will always be
   * started means the first run is the only one anybody ever tested.
   *
   * So: bootstrap the job, and let `RunAtLoad` do it. One path, exercised at
   * creation, at reboot, and after every crash.
   */
  /**
   * Answer Claude Code's trust-this-folder question for the folder we just
   * made, BEFORE the job starts — the question is asked at startup, so a write
   * after `bootstrap` would land too late to stop the prompt it exists for.
   *
   * ⚠️ NON-GATING, AND NOT A STEP. Every failure inside `trustFolder` leaves
   * the config exactly as it was, and the outcome of that is TODAY'S
   * BEHAVIOUR: the agent starts and asks its person once. A red step on an
   * otherwise successful creation would report a working agent as a broken one
   * over a prompt they can answer by pressing 1.
   *
   * ⚠️ And it is skipped entirely under DRY_RUN, which is the whole point of a
   * dry run: nothing outside Kosmos is touched.
   */
  // ⚠️ THE RESULT IS KEPT BECAUSE THE ROLLBACK NEEDS IT: a key we wrote for a
  // folder we are about to delete has to come back out, or the sentence "we
  // have taken it back off your computer" is false in exactly the case that
  // produces it. It carries the KEY it wrote, so the undo cannot re-derive a
  // path while a rollback is deleting the folder under it.
  //
  // ⚠️ WHAT IS STILL THROWN AWAY, said rather than implied: `because`. Every
  // refusal inside `trustFolder` names its cause, and nothing here surfaces
  // that anywhere, so when an agent still stops on the prompt nothing on the
  // machine says which guard fired. Recorded as a gap, not fixed here — the
  // create result has no slot that shows a person a non-failure.
  let trusted = null;
  if (!DRY_RUN && weMadeTheFolder) {
    /* 🛑 #1629, THE CREATE HALF. This call had no `configDir`, so creating an
       agent on a NEWLY ADDED Claude account wrote the trust entry into the
       DEFAULT account's `.claude.json` while the agent started under the new
       account's - line 2775 puts that same `configDir` in the plist. Claude Code
       then asked, on a machine where the answer had already been written to the
       wrong file. Josh hit exactly this creating agents on a second account.
       #1629 shipped the FLIP half (setAccount, which passes this correctly);
       creation was never covered, and `setAccount` is not called during it.
       ⭐ The codex arm ninety lines up already did the right thing with the same
       variable - `trustCodexFolder(workerDir(name), configDir)` - which is the
       asymmetry that gave this away.
       ⚠️ PROVIDER-GUARDED ON PURPOSE. `configDir` holds a CODEX_HOME on the
       OpenAI path, and this is the CLAUDE trust write, which is not otherwise
       provider-guarded. Passing it unconditionally would write a Claude trust
       entry into a codex home. OpenAI behaviour is left exactly as it was. */
    /* 🛑 #2129: createIfAbsent on a fresh macOS user. Without it, trustFolder
       REFUSES when ~/.claude.json does not exist ("Claude Code has not run on
       this computer yet"), the exact state of a fresh install, so the trust
       entry never lands and the agent parks on Claude Code's trust prompt in a
       TUI nobody can answer (default = exit). This folder is one we made moments
       ago (weMadeTheFolder), so creating a minimal config for it is our consent,
       the same call preacceptBypass already makes for settings.json (#1919).
       Claude-only: on OpenAI, configDir is a CODEX_HOME and this is the CLAUDE
       write, so createIfAbsent stays false there (the codex arm's own
       trustCodexFolder already creates ~/.codex/config.toml on a fresh account). */
    /* #3296/#3391: skipped for gemini AND grok. This is the CLAUDE folder-trust
       write; a gemini agent clears its own trust gate with `--skip-trust` and a grok
       agent with `--trust` at launch (agent-supervisor.sh), and their birth writes go
       to their own config branches below, so running a claude trust write for a
       gemini/grok worker folder would write into the wrong tool's config. */
    if (provider !== 'google' && provider !== 'xai' && provider !== 'antigravity' && provider !== 'meta' && provider !== 'alibaba') { // #3568, #3939, #5977 review 3: not a Claude Code folder either
      try { trusted = require('./trust').trustFolder(workerDir(name), { configDir: provider === 'openai' ? null : configDir, createIfAbsent: provider !== 'openai', agentDefaultAccount: provider !== 'openai' && !configDir }); }
      catch { /* another tool's file; an agent that asks once is not a failed creation */ }
    }
    /* kosmos#8322: a NEW INCARNATION drops the also-record a previous agent of this name left (a removal that could
       not take its line back keeps it), BEFORE this one is started, so the first launch's own record is never the one
       dropped. Not in a dry run, which leaves every artifact as found. */
    if (!DRY_RUN) {
      try { require('./trust').dropAlsoRecord(name); } catch { /* a stale entry stays; the next removal is guarded */ }
    }
    /* 🛑 #1919, THE SAME CREATE MOMENT. The supervisor launches with
       --dangerously-skip-permissions, and Claude Code shows a one-time Bypass-Permissions
       consent (default `No, exit`) the FIRST time that flag runs in a config dir -- which
       on a newly-added account has never been written. Pre-accept it here, BEFORE bootstrap
       (the prompt is asked at startup, so a write after would land too late), so a fresh
       agent does not park on it. Same provider guard as the trust write above: on OpenAI,
       `configDir` is a CODEX_HOME and this is a CLAUDE consent, so it is Claude-only.
       Non-gating and best-effort, exactly like the trust write -- the cost of it failing is
       a prompt the board now RENDERS as needs_you (#1933), not a failed creation.
       🛑 NOT UNDONE ON ROLLBACK, and the asymmetry with the trust write above is the whole
       reason. trustFolder's key is per-FOLDER -- the folder being deleted -- so a failed
       creation's rollback cleans up after it. The bypass key is per-ACCOUNT (settings.json),
       shared by every agent on that account and OUTLIVING this one: the 2nd+ agent gets
       `already:true` and writes nothing, and undoing it on THIS agent's failed start would
       remove a preference a concurrent or existing agent on the account still relies on
       (`already === false` proves only that no other agent needed it at PREACCEPT time, not
       at rollback time). Leaving an inert account preference set is the safe direction -- the
       operator chose bypass mode for this account when they started the creation -- so this
       is fire-and-forget with no undo, unlike the trust write. The same call also writes
       #5039's switchModelsOnFlag. That one is not inert and the operator did not choose it here
       (Josh ruled the default, 2026-10-02); it is left in place on rollback for the same
       account-shared reason. */
    if (provider === 'anthropic') {
      try { require('./trust').preacceptBypass(configDir, !configDir); }
      catch { /* another tool's file; an agent that asks once is not a failed creation */ }
      /* #3383, THE SAME CREATE MOMENT, one gate further. Claude Code's own first-run
         onboarding (the v2.1.278 theme picker) is asked at startup on a config dir that has
         never run the CLI, so a freshly-created Anthropic agent parks on it AFTER clearing
         the trust and bypass prompts above -- which is why a clean-setup Anthropic agent
         hangs while OpenAI (no first-run gate) connects. Pre-accept it here, BEFORE bootstrap,
         for the same timing reason as bypass. Claude-only (this is the CLAUDE .claude.json;
         codex has no such gate). Non-gating / best-effort and NOT undone on rollback, for the
         same per-ACCOUNT reasoning as the bypass write above. */
      try { require('./trust').preacceptOnboarding(configDir, !configDir); }
      catch { /* another tool's file; an agent that asks once is not a failed creation */ }
    }
    /* #3296: the GEMINI create-moment birth writes, the analog of the claude
       trust+preaccept block above. ONE merge into the agent's gemini
       settings.json (default account: ~/.gemini via defaultAgentGeminiHome):
         - the auth pre-seed, so a launched agent boots straight to the prompt
           instead of the interactive first-run auth picker (which would render
           GEMINI_API_KEY in plaintext into a scraped pane), and
         - the five lifecycle report hooks pointing at bin/gemini-report-bridge.js,
           so the board reads the agent's state from its own self-reports instead
           of scraping a pane (the #3296 whole point).
       BEFORE bootstrap, for the same timing reason as the claude preaccepts (the
       picker/hooks are read at startup). Best-effort and non-gating: a gemini
       agent that self-reports one turn late, or meets the auth picker once, is
       not a failed creation. The baked path is geminiBridgePath() -- the STABLE
       supportDir location installSupervisor copies the bridge to on every refresh,
       NOT the app tree -- so it survives an app-tree move exactly as codex's
       supportDir bridge does, and installSupervisor keeps the bytes current there for
       every existing agent. (Using geminiBridgeSource()'s path.join form is also what
       makes the #731 bundle guard require the build to ship the bridge; an earlier
       draft baked a path.resolve app-tree path that the guard could not see.)
       ⚠️ The one residual, deferred per #3136: a WIPED ~/.gemini loses the settings
       entirely until the agent is remade (a launch-time re-apply shim would close it).
       See the plan file's Deferred section. */
    if (provider === 'google') {
      try {
        const geminisettings = require('./geminisettings');
        /* #3296 accounts slice: geminiStorageHome, not `configDir ||
           defaultAgentGeminiHome()` -- a PER-ACCOUNT gemini agent's configDir is the
           account ROOT (== GEMINI_CLI_HOME), and the CLI reads settings.json from the
           `.gemini` subdir below it, so the birth write must target
           <configDir>/.gemini. The default (configDir null) is unchanged. See the
           helper's comment for why the append lives there and not in geminiaccounts. */
        const geminiHome = geminiStorageHome(configDir);
        /* #8362: what this fills in is recorded in Kosmos's data folder, for the uninstall to take back out. Both
           uninstalls read it: install/setup.sh on the Mac and Linux (the main data folder's only), and
           engine/win32uninstall.js on Windows (every Kosmos's, #8377). */
        geminisettings.ensurePrepared(path.join(geminiHome, 'settings.json'), geminiBridgePath(),
          { wroteLedger: path.join(supportDir(), geminisettings.WROTE_FILE) });
      } catch { /* a gemini agent that self-reports late is not a failed creation */ }
    }
    /* #3391: the GROK create-moment birth write, the analog of the gemini block above
       with two grok-specific simplifications (both measured against grok 1.0.41):
         - NO auth pre-seed. Interactive grok boots straight to the prompt with just
           XAI_API_KEY in the pane env ("Logged in with API key"); no config file is
           needed to skip the login screen, so unlike gemini there is nothing to write
           for auth and no operator-auth-mode to never-clobber.
         - the report hooks go in a file WE own ($GROK_HOME/hooks/kosmos-report-bridge.json,
           default account: ~/.grok via defaultAgentGrokHome), not merged into the
           operator's config, so groksettings just owns that one file.
       BEFORE bootstrap, same timing reason as the gemini/claude writes (hooks are read
       at session start). Best-effort and non-gating: a grok agent that self-reports one
       turn late is not a failed creation. The baked path is grokBridgePath() -- the
       STABLE supportDir location installSupervisor keeps current on every refresh, NOT
       the app tree -- so it survives an app-tree move exactly as the codex/gemini
       bridges do, and the path.join form makes the #731 bundle guard require the build
       to ship the bridge. Vendor compat (~/.claude hooks, and since #4426 its CLAUDE.md,
       rules, skills and MCP servers; since #4446 every ~/.cursor cell too) is separately
       turned off at launch (agent-supervisor.sh, win32keyed.js), so a grok agent does not
       run the person's Claude Code or Cursor hooks. (Hooks configured in the grok home itself still run; for a
       default-account agent that home is the person's ~/.grok.)
       #7976: on a Mac or Linux, a WIPED ~/.grok no longer loses the hook file: the supervisor puts it back before every
       launch. kosmos#8348: on Windows its supervisor does, at start and before every turn (win32keyed.turnEnv,
       kosmos#11389). Gemini still has this residual (#3136). */
    if (provider === 'xai') {
      try {
        const groksettings = require('./groksettings');
        const grokHome = configDir || defaultAgentGrokHome();
        groksettings.ensurePrepared(path.join(grokHome, 'hooks', 'kosmos-report-bridge.json'), grokBridgePath());
      } catch { /* a grok agent that self-reports late is not a failed creation */ }
    }
  }

  const started = step('started it', () => {
    /* 🔑 ONE ACT, THE SAME ONE THE MAC GETS FROM `bootstrap` (7c-2). This platform
       used to split it -- start an agent directly, then register a job that would
       start a DIFFERENT KIND of agent at the next logon -- and the direct one was
       the shape nobody can hold the stdin of. `win32StartViaJob` registers and
       runs the job, so what starts now and what starts at logon are one command
       line. Same shared constructor as installJob: a second CALL SITE, never a
       second copy. */
    if (jobPlatform === 'win32') {
      if (DRY_RUN) return true;
      try {
        win32Launched = win32StartViaJob(name, { runner, runnerBin, configDir, model: modelArg });
      } catch (e) {
        /* No `at`, so it reads as "starting it". No sessionId either, so rollBack skips its end-by-session; its
           win32 arm still ends and removes the task, which is what stops the agent. */
        win32Launched = { ok: false, because: (e && e.message) || String(e) };
      }
      if (win32Launched.ok !== true) win32StartWhy = win32StartFailure(win32Launched);
      return win32Launched.ok === true;
    }
    if (jobPlatform === 'linux') {
      if (DRY_RUN) return true;
      const lj = require('./linuxjob');
      linuxLingering = linuxRun(() => lj.enableLinger()).lingering;
      const r = linuxRun(() => lj.start(name));
      if (!(r && r.ok === true)) {
        linuxNeverLoaded = /did not reload/.test(String((r && r.because) || ''));
        const raw = String((r && (r.stderr || r.because)) || '');
        // review 20: an unreachable user manager gets a plain sentence, not systemd's own text.
        linuxStartWhy = /Failed to connect to bus|No medium found|XDG_RUNTIME_DIR/i.test(raw)
          ? 'this computer\'s user services are not reachable from Kosmos; log in to this computer once, or turn on linger'
          : raw.trim().split('\n')[0].slice(0, 200);
      }
      return Boolean(r && r.ok === true);
    }
    /* ⚠️ enable BEFORE bootstrap (#4254), as the repair path above does. `remove`
       sticks by writing a per-user `disable` override keyed on the LABEL, and that
       override outlives the plist, so re-creating a removed name bootstrapped into a
       standing disable: refused every time, and the name could never be used again.
       Best-effort: a name that was never disabled has nothing to enable. */
    try {
      run('/bin/launchctl', ['enable', `gui/${process.getuid()}/${serviceLabel(name)}`]);
    } catch { /* nothing to enable */ }
    /* kosmos#9744: the real runner is execFileSync, which THROWS on a refused bootstrap, with launchctl's text on
       the error's stderr; a test runner returns { ok: false, stderr }. Both keep launchctl's first line. */
    let r;
    try { r = run('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, plistPath(name)]); }
    catch (e) { r = { ok: false, stderr: String((e && (e.stderr || e.message)) || '') }; }
    if (!(r && r.ok !== false)) darwinStartWhy = (firstLine(r && (r.stderr || r.because)) || 'launchctl gave no reason').slice(0, 200);
    return r && r.ok !== false;
  });

  /**
   * The at-logon registration -- launchd's RunAtLoad, which the Mac already got
   * when the plist was written.
   *
   * 🛑 IT IS NO LONGER A SEPARATE ACT ON win32, AND IT IS STILL A SEPARATE STEP.
   * The registration is how the agent was started at all now, so this can never
   * be false while `started` is true -- which is exactly the property worth
   * showing. It stays a visible step because the person's question ("will this be
   * here after I restart?") is a different question from "did it start", and a
   * screen that stopped answering it would be answering by omission. What it must
   * NOT do is re-register: calling `win32RegisterJob` again here would overwrite
   * with `/F` the task that is at this moment running the agent.
   */
  const atLogin = (jobPlatform === 'win32' && started) && step('set it up to start again at every login', () => {
    if (DRY_RUN) return true;
    return Boolean(win32Launched && win32Launched.atLogin === true);
  });
  /* #4918 review 2: on Linux the same question is whether systemd linger is on. Without it the agent stops at
     logout and does not start at boot, and the person sees that as this step not done. */
  const keptRunning = (jobPlatform === 'linux' && started)
    ? step('kept it running with nobody logged in', () => DRY_RUN || linuxLingering === true)
    : true;

  /* #169: what the failed-start rollback below knows in memory, persisted
     for the ordinary removal that happens weeks later. Only a line WE wrote
     (already false), best-effort and non-gating: a creation whose record
     write failed leaves a line removal will not touch, which was the
     behavior for every agent before this record existed. */
  if (started && !DRY_RUN) {
    try {
      if (trusted && trusted.ok === true && trusted.already === false && trusted.key) {
        require('./trust').recordWrite(name, {
          key: trusted.key, displaced: trusted.displaced, madeEntry: trusted.madeEntry,
          also: trusted.also,   // kosmos#4260: the 8.3 spelling's key, when one was written
        });
      } else {
        /* ⚠️ A NEW INCARNATION THAT DID NOT RECORD INVALIDATES THE OLD ONE.
           A reused name whose fresh creation could not (or did not need to)
           write trust must not leave the PREVIOUS incarnation's record
           alive: the person may answer the prompt themselves for the new
           agent, and the eventual removal would then delete THEIR answer on
           the strength of a record about a different agent. Dropping fails
           toward the stale-line world, which was every agent's world before
           the record existed.
           kosmos#10803 slice 2: except a record THIS create's own launch wrote (on Windows the launch writes the line
           and records it, before this block runs): that one is about this agent, so it stays. */
        const rec = require('./trust').recordedWrite(name);
        if (!(rec && typeof rec.at === 'string' && rec.at >= createBegan)) require('./trust').dropRecord(name);
      }
    } catch { /* the record is a courtesy to a future removal, never a gate */ }
    /* kosmos#8322: this creation's own second key, written while the main one was already true, on the also-record.
       A previous incarnation's entry was dropped before the agent started (at the trust write), so a record the
       first launch made is kept. Its own try, so a failed main record never stops this one. */
    try { require('./trust').recordAlsoWrite(name, trusted); } catch { /* a courtesy to a future removal, never a gate */ }
  }

  if (!started) {
    // ⚠️ AND THE TRUST ENTRY GOES WITH IT — only when we CREATED it (`already`
    // false), never when it was somebody's own decision that happened to be
    // there already. `rollBack` puts the machine back; this is the one thing
    // it puts back that is not ours.
    if (trusted && trusted.ok === true && trusted.already === false && trusted.key) {
      // ⚠️ `trusted.key`, never a fresh realpath of the folder. One derivation
      // of one fact, taken at the moment the folder was certainly there.
      // ⚠️ AND A FAILED UNDO IS RECORDED, because the sentence below tells the
      // person we took it back off their computer. If the undo refuses — the
      // config went unreadable, became a symlink, or a live session rewrote the
      // value under us — that sentence is false in exactly the case that
      // produced it, and `steps` is the one place this result can be seen.
      // ⚠️ IT APPEARS ONLY ON FAILURE. A step saying we tidied up would be
      // noise on a path where the person is already being told something went
      // wrong. An earlier version of this comment claimed the step existed
      // while the push had been lost to a `git checkout` during mutation
      // testing, and the test asserting its ABSENCE could not fail because
      // nothing ever pushed it.
      let undone = false;
      // ⚠️ WITH WHAT THE WRITE DISPLACED, so the undo RESTORES rather than
      // deletes. "Delete the key afterwards" is only a restore when the key was
      // absent before, and it usually was not: nineteen of twenty-two entries
      // on this machine hold `false`.
      try { undone = require('./trust').forgetFolder(trusted.key, trusted.displaced, trusted.madeEntry, trusted.also).ok === true; }
      catch { undone = false; }
      if (!undone) steps.push({ label: 'took back the folder trust', ok: false });
    } else if (trusted && trusted.ok === true && trusted.already === true && trusted.also) {
      /* kosmos#8322: the main key was already true (the person's), so it stays; only the second key this creation
         wrote goes. forgetAlso never touches the main key, and answers ok for a key it may not take back. */
      let undone = false;
      try { undone = require('./trust').forgetAlso(trusted.also).ok === true; }
      catch { undone = false; }
      if (!undone) steps.push({ label: 'took back the folder trust', ok: false });
    }
    // #1919: the bypass pre-accept is deliberately NOT undone here -- it is an account-level
    // preference, not state about the folder being deleted, and undoing it could remove a key
    // a concurrent or existing agent on the same account relies on (see the create-half write
    // above). Leaving it set is inert and safe.
    // ⚠️ INCLUDING THE JOB, and including UNLOADING it. It was left installed
    // here, so an agent reported as "not running yet" would have started at the
    // person's next login anyway -- the one outcome nobody would predict from
    // that sentence. And `bootstrap` can register a service and still fail, so
    // deleting the plist alone would leave a job nothing on disk explains.
    rollBack({ unload: true });
    /* kosmos#9744: why the start failed, on every platform: on the step and the outcome in the response (paths
       replaced, see withoutPaths), and as it was in created.jsonl and board.log. The sentence keeps what it said
       before on Linux and the Mac, and on Windows names only the act that failed. */
    // Only one platform arm runs per create, so at most one of these is set; the order is not a precedence.
    const startWhy = linuxStartWhy || (win32StartWhy && win32StartWhy.full) || darwinStartWhy;
    const startStep = steps.find((s) => s.label === 'started it' && s.ok === false);
    if (startStep && startWhy) startStep.because = withoutPaths(startWhy);
    console.error('[create] ' + name + ': could not start it (' + (startWhy || 'no reason was recorded') + '); it was taken back off this computer');
    // What the sentence adds: Linux's own reason (paths replaced, as in startBecause), the Windows act, and nothing on
    // the Mac (its sentence is unchanged).
    // A Windows start with no act to name (it threw) adds nothing: "(starting it did not work)" says no more.
    const said = (linuxStartWhy && withoutPaths(linuxStartWhy))
      || (win32StartWhy && win32StartWhy.act !== WIN32_START_UNKNOWN && (win32StartWhy.act + ' did not work'));
    return {
      outcome: OUTCOME.PARTIAL,
      ...(startWhy ? { startBecause: withoutPaths(startWhy), startBecauseFull: startWhy } : {}),
      because: 'we set it up but could not start it'
        + (said ? ` (${said})` : '')
        + ', so we have taken it back off your computer rather than leave something half installed. You can try that name again.',
      steps,
    };
  }
  // ⚠️ `CREATED` says the job was accepted, and NOT that the agent is up. The
  // claim, the session and the process all happen inside the job, after this
  // function has returned — so the thing that decides whether a person actually
  // has an agent is the board seeing it, which is watched on the screen rather
  // than asserted here. "We started it" is a claim about us.
  // The display-name record, written only now that nothing can roll back
  // (see the naming docblock above for why this record exists at all).
  // ⚠️ And only when the shown name DIFFERS from the slug (round 33): for
  // an all-lowercase creation the record added nothing readIdentity's
  // file fallback would not answer identically, while costing the
  // record-wins hazards for every agent instead of only the capitalised
  // ones the record exists for.
  // ...and the chosen role label rides the same record: one merged write,
  // not two back-to-back read-merge-write cycles on the same JSON file
  // (which also carried a window where the first landed and the second did
  // not). Both fields follow the same rules: written only past the point
  // of no rollback, non-gating, validated long before any write.
  if (!DRY_RUN) {
    const profile = {};
    if (shown && shown !== name) profile.displayName = shown;
    if (wantLabel !== undefined) profile.role = wantLabel.trim();
    /* Who this agent reports to (#138). Rides the same merged write as the
       other two, for the reason stated above: one read-merge-write on this
       file rather than a second cycle with its own half-landed window.
       ⚠️ NEVER INFERRED, here least of all. The org view draws this, and a
       diagram does not look like a guess: an unanswered reporting line stays
       empty. Kosmos asks; it does not work it out from a role name. */
    if (wantReportsTo) profile.reportsTo = wantReportsTo;
    if (fromTeam) profile.fromTeam = fromTeam;
    /* The provider, recorded at birth beside the id (#245, per the OpenAI
       outline): never inferred from what happens to be running in a pane. */
    profile.provider = provider;
    /* #5977 review 5: which Qwen account, so Repair can rebuild the job on it (the job is the only other record, and
       Repair runs exactly when the job is gone). */
    if (provider === 'alibaba') profile.qwenAccount = configDir;
    if (compatVendor) profile.vendorAccount = configDir;   // #7206: Repair rebuilds a vendor agent on it
    /* kosmos#8478: on Windows, the account folder and model its task was written with, in this same write (the profile
       does not exist before it, and recordWin32Task never makes one). Exactly the values win32StartViaJob was given. */
    if (jobPlatform === 'win32' && win32Launched && win32Launched.ok === true) {
      profile.win32Task = win32TaskRecord({ runner, configDir, model: modelArg });
    }
    /* #3564: a swarm's kind and settings, from birth (engine/swarm.js). */
    if (kind === 'swarm') Object.assign(profile, require('./swarm').birthProfile({ maxHelpers: opts.maxHelpers, dailyTokenLimit: opts.dailyTokenLimit, dailyAllowancePct: opts.dailyAllowancePct }));
    /* Which revision of the working rules this agent was born with (#539),
       beside the id for the same reason the provider is: recorded at the
       moment it is true, never inferred later from file contents a person
       owns and may edit. "Was this agent born before the current ways of
       working" becomes a comparison of two numbers, which is what the
       consented refresh's banner and its per-agent Not-now memory key on. */
    profile.doctrineVersion = require('./defaults').DOCTRINE_VERSION;
    /* Written even when the patch is empty (#170): the write is what mints
       the agent's id, and an id at birth is the point. Before this, an
       all-defaults creation wrote no profile at all and the gate below
       skipped the mint with it. */
    try { store.writeProfile(name, profile); }
    catch { /* a card that reads `casey` with the role template's words is a working agent, not a failure */ }
  }
  return {
    outcome: OUTCOME.CREATED,
    /* ⚠️ THE SENTENCE NEVER PROMISES A DURABILITY WE DID NOT GET (#570). On win32
       the at-logon registration is a separate act that does not gate the
       creation, so it can fail behind a perfectly good agent. `SELF_STARTS` --
       "it starts itself when this computer is on" -- is exactly what would be
       false in that case, and a reboot is how somebody would find out. Every
       other path is unchanged. */
    because: (jobPlatform === 'win32' && started && !atLogin)
      ? `${shown} is set up and starting, but it will not come back by itself after a restart`
      : (jobPlatform === 'linux' && started && !keptRunning)
        ? `${shown} is set up and starting, but it stops when you log out: this computer does not let Kosmos keep it running (systemd linger is off)`
        : `${shown} is set up and starting`,
    atLogin: jobPlatform === 'win32' ? Boolean(atLogin) : undefined,
    steps,
    firstAction: role.firstAction,
    // Where it actually is, so no screen has to rebuild this path and be wrong
    // about it on a machine with the roots pointed elsewhere.
    folder: workerDir(name),
    /**
     * ⚠️ BOTH NAMES, PUBLISHED, and this is not decoration. The creation screen
     * then WATCHES the board for the agent it just made, by `sessionName` — and
     * the board files it under the slug. A screen watching for what the person
     * typed would look for `Casey`, never find it, and tell somebody their
     * successful creation could not be seen coming up. Same rule as everywhere
     * else here: act on the machine name, speak the display name, and never
     * make a caller derive either one for itself.
     */
    name,
    shownAs: shown,
  };
}

/* 🔑 THE SELF-STARTING FACT, SAID ONCE (#671). A Kosmos-made agent's job has
   RunAtLoad and KeepAlive, so "how do I start it?" has a real answer and it is
   "you do not". remove.js's restart refusal and the board's offline sentence
   both need the words; two spellings of one launch model drift the first time
   either is edited, which is this codebase's named worst habit. No trailing
   punctuation: each surface finishes its own sentence. */
const SELF_STARTS = 'it starts itself when this computer is on and it is not removed';
/* #5445: SELF_STARTS is false on Linux with linger off: the user manager, and the agent with it, runs only while the
   person is logged in. `lingering` is the caller's reading (linuxjob.lingerFileOn); the other platforms ignore it. */
function selfStarts(platform, lingering) {
  if ((platform || process.platform) === 'linux' && lingering === false) return 'it starts itself while you are logged in to this computer and it is not removed';
  return SELF_STARTS;
}
/* #5445: the board's offline-row sentence for an agent whose job is switched off, or null when it is not. `switchedOff`
   is disabledJobs()'s set, read for probePlatform(). On the Mac: launchd's override, switched off in System Settings.
   On Windows (#8417): the Scheduled Task's own switch, from win32job.switchedOffNames.
   On Linux: systemd; a masked unit (a link to /dev/null, read from the disk, so it is said even when systemctl could not
   be asked) gets the unmask sentence. Linux had no switched-off set before #5445 (launchctl failed there), so the
   Mac sentence, which points at System Settings, never reached it. */
function switchedOffSentence(name, switchedOff, platform) {
  const plat = probePlatform(platform);
  if (plat === 'linux') {
    let masked = false;
    try { masked = require('./linuxjob').masked(name); } catch { masked = false; }
    /* Ends with no full stop, as the Mac sentence does (the row adds its own; review 10), and without "so it does not
       start", which "not running" already says. */
    if (masked) return 'this agent is not running because its startup unit is masked in systemd. ' + require('./linuxjob').maskedRemedy(name).replace(/\.$/, '');
    if (!(switchedOff && switchedOff.has(name))) return null;
    /* The command, as the Mac sentence names a screen (review 7): Linux has no settings screen for a user unit. */
    let u = name;
    try { u = require('./linuxjob').unitName(name); } catch { /* the bare name still identifies it */ }
    /* Review 12: the set holds disabled AND masked units, and only the first is certainly undone by enable --now (enable
       alone starts nothing, review 8). For a mask the sentence names no command: how a mask over Kosmos's own file
       behaves was never measured on a real systemd (review 11); enable refuses a masked unit and says so. */
    return `this agent is not running because its background job was switched off (or masked) in systemd, this computer's service manager. If it was switched off, systemctl --user enable --now '${u}' switches it back on and starts it; if systemd says it is masked, it has to be unmasked first`;
  }
  if (!(switchedOff && switchedOff.has(name))) return null;
  /* kosmos#8417: on Windows the job is a Scheduled Task, so the sentence names Task Scheduler and the task, not the Mac's
     System Settings. No full stop, as the others (the row adds its own). */
  if (plat === 'win32') {
    let task = 'agent-' + name;
    let folder = 'Kosmos';
    try { const parts = require('./win32job').taskName(name).split('\\'); folder = parts[0]; task = parts.pop(); } catch { /* the default spelling still identifies it */ }
    return `this agent is not running because its background job was switched off in Task Scheduler. Open Task Scheduler, find ${task} in the ${folder} folder and choose Enable, and it can start again`;
  }
  return 'this agent is not running because its background job was switched off, probably in System Settings under Login Items. Switch it back on there and it can start again';
}
function selfStartsSentence(platform) {
  const plat = platform || process.platform;
  let lingering;
  if (plat === 'linux') { try { lingering = require('./linuxjob').lingerFileOn(); } catch { lingering = undefined; } }
  const t = selfStarts(plat, lingering);
  return t.charAt(0).toUpperCase() + t.slice(1) + '.';
}

/* #4557: what holds a machine name on this computer. One derivation: create refuses on it, and the team
   step's names pre-check (teamseed.js) asks the same thing before anything is made. */
function nameHeld(name, platform) {
  /* #4918 review 27: on Linux the job is the systemd unit, not a plist; an orphan unit holds its name as a plist does. */
  const plat = platform || process.platform;
  /* kosmos#8466: on Windows the job is a Scheduled Task, whose definition Task Scheduler keeps as a file
     (win32job.taskFilePath, kosmos#8454). A plist never exists there, so this read "no job" for every Windows name, and a
     leftover task with no folder did not hold its name: create and the team step went on and /Create /F overwrote it. */
  const job = plat === 'linux' ? require('./linuxjob').unitPath(name)
    : plat === 'win32' ? require('./win32job').taskFilePath(name)
      : plistPath(name);
  return { folder: fs.existsSync(workerDir(name)) || !!folderOtherCase(name), job: fs.existsSync(job) };
}

/* kosmos#10141 review 4: does the workers folder list this exact name (a disk that folds case answers existsSync for Leo
   when asked for leo, so only the listing can say whose folder it is)? A recorded folder elsewhere counts as listed. */
function folderListed(name) {
  try {
    if (path.dirname(workerDir(name)) !== workersDir()) return true;
    return fs.readdirSync(workersDir()).includes(String(name));
  } catch { return true; }
}

/* kosmos#10141: is there a worker folder whose name differs from this one only by capitals? A Mac's and Windows' disks
   answer existsSync without case already; Linux's does not, so there "leo" could be made beside an adopted "Leo" and
   every lookup by name would then be ambiguous. Read once from the workers folder; it answers the folder's own
   spelling, or null (also when the folder cannot be read, as existsSync's own failure is no answer). */
function folderOtherCase(name) {
  const want = String(name == null ? '' : name).toLowerCase();
  if (!want) return null;
  try {   // review 7: a folder (or a link to one), not a stray file
    const hit = fs.readdirSync(workersDir(), { withFileTypes: true })
      .find((d) => d.name !== name && d.name.toLowerCase() === want && (d.isDirectory() || d.isSymbolicLink()));
    return hit ? hit.name : null;
  } catch { return null; }
}

/* kosmos#8466: what create says on Windows for a name whose Scheduled Task is still registered with no folder found. The
   Mac's "open it under Agents" is not true there: no page lists such a task except the row kosmos#8475 added (the list of
   what is left of past agents, "Its startup job is still set up, but Kosmos cannot find its folder", whose button removes
   the task alone). So the sentence points at that row only when the row is there for this name (settingsLeftovers is
   the one derivation of it), and otherwise at the task itself in Task Scheduler, the way out delete-leftover.js gives
   where no screen route exists: no profile behind the task, the workers folder missing, a name waiting to start, or a
   look that failed. A link that leads nowhere at the agent's folder path is named first (see below). A RUNNING agent is
   told apart: deleting its task would not stop it, and a second agent of the same name would then be made beside it.
   Each sentence ends with its own full stop, as create's other refusals do: the caller adds none. The screen's words are
   quoted exactly as web/index.html draws them (the toggle at the bottom of the Agents tab and the row's button). */
function win32HeldTaskWords(name, shown, leftovers) {
  const lead = `something called ${shown} is still set to start on this computer, though Kosmos cannot find a folder for it.`;
  const fold = (n) => String(n).toLowerCase();   // Windows names are case-blind, as settingsLeftovers folds them
  let listed = null;
  try {
    /* `leftovers` (review 5): a caller asking for several names (the team step) passes one settingsLeftovers answer as
       a function, so the survey runs once for all of them. */
    const r = typeof leftovers === 'function' ? leftovers() : require('./delete-leftover').settingsLeftovers({ platform: 'win32' });
    listed = (r && r.ok && r.names.find((x) => x.startsAtLogin && fold(x.name) === fold(name))) || null;
  } catch { listed = null; }
  if (listed) {
    // The name the row itself draws (its profile's shownAs), not the spelling typed here, so the person finds the row.
    const rowName = listed.shownAs || listed.name;
    /* The toggle's label as web/index.html draws it: "Show what is left of past agents" with no removed agents, "Show
       removed agents and what is left of others" with some (both followed by a count). The removed agents are the list
       /api/removed sends (remove.removedAgents); when it cannot be read, both labels are named. */
    let toggle;
    try {
      toggle = require('./remove').removedAgents().length > 0
        ? '"Show removed agents and what is left of others"' : '"Show what is left of past agents"';
    } catch { toggle = '"Show what is left of past agents" (or "Show removed agents and what is left of others")'; }
    return `${lead} Pick another name, or free this one: at the bottom of the Agents tab, press ${toggle}, then press "Remove its startup job…" beside ${rowName}. Its settings stay on this computer.`;
  }
  let running = false;
  try { running = status.paneRoster().some((c) => fold(c.sessionName) === fold(name)); } catch { running = false; }
  if (running) {
    return `an agent called ${shown} is running on this computer, though Kosmos cannot find its folder. Pick another name, or stop ${shown} from its card under Agents and try this name again, and Kosmos will say how to free it.`;
  }
  let task = 'agent-' + name;
  let folder = 'Kosmos';
  try {
    const tn = require('./win32job').taskName(name).split('\\');
    task = tn.pop();
    folder = tn.pop() || folder;
  } catch { /* the default spelling still identifies it */ }
  const scheduler = `open Task Scheduler, delete ${task} in the ${folder} folder of the Task Scheduler Library, then try again here.`;
  /* Something at the agent's folder path that fs.existsSync does not see (a link that leads nowhere, often to a disk that
     is not connected): with only the task deleted, the next try would end in "we could not make a folder for it". So the
     link is named first; the agent may be whole on that disk, which is why connecting it comes before any delete. */
  let dir = null;
  try { dir = workerDir(name); fs.lstatSync(dir); } catch { dir = null; }
  if (dir) {
    return `something called ${shown} is still set to start on this computer, though its folder cannot be reached: ${dir} is a link that leads nowhere right now, perhaps to a disk or a shared folder that is not connected; if so, connecting it brings that agent back. Pick another name. If that agent is gone for good, you can free this name: delete the link at ${dir}, then ${scheduler}`;
  }
  return `${lead} Pick another name. If that agent is gone for good, you can free this one: ${scheduler}`;
}

module.exports = {
  codexRunnerForSwitch,   // kosmos#9421: exported for its tests; setModel is the caller
  setRunnerBin,
  boardPort,            // #4918 review 29: linuxjob's unit reads the port from here (one derivation, as plistFor does)
  DEFAULT_BOARD_PORT,
  linuxRun,   // #4918 review 10: worldstarts' Linux arm runs through create's seam too
  nameHeld,
  folderOtherCase /* kosmos#10141 */,
  win32HeldTaskWords,   // kosmos#8466: the team step says the same for a seat a leftover Windows task holds
  MODELS,
  /* #4479: the name the person sees, for machine.js's login-job row (one derivation with the board's). */
  spokenName,
  roleKeyOf,
  /* #4279: exported so the leftover-job rule is tested on its own. */
  leftoverJob,
  underRoot,
  isOurs,
  /* #3034: exported so engine/setup-assistant.js reads the CREATED sentinel from
     one source instead of re-declaring the literal 'created' (convention: a
     duplicated fact needs one source or a pin). */
  OUTCOME,
  /* #2039: exported so a test can pin that this DELEGATES to store.dataRootFor
     (the one win32-aware data-root formula) rather than re-growing a second,
     mac-only copy -- the defect it fixed, whose Windows output cannot be
     asserted at runtime from a Mac because it reads process.platform. */
  supportDir,
  geminiBridgePath,
  grokBridgePath,   // kosmos#8348: win32keyed.turnEnv puts the hook file back on Windows
  /* #1315: exported so the fix that unblocks a codex agent's first launch
     can be tested directly, rather than only through a full creation. */
  dismissCodexUpdateNotice,
  // ⚠️ Exported so the ROUTE serves a provider-scoped list rather than
  // filtering client-side. A screen that derives which models belong to which
  // provider is a second definition of that fact, and this file's own header
  // exists because two definitions of one fact is where its worst defects came
  // from. The menu, the create check and the change check now all read one.
  modelsFor,
  defaultModelKeyFor, policyAllows,
  modelFor,
  pickModelWords,
  SELF_STARTS,
  selfStarts,
  switchedOffSentence,
  setProbePlatformForTests,
  probePlatform,
  selfStartsSentence,
  createdLog, createdLogFile, createdCount, disabledJobs, disabledJobsResult, runningJobs,
  launchProbesForStatus /* kosmos#9486 slice 16 */,
  isAutoGuideBirth,   // kosmos#8484: setup-assistant adopts a guide whose marker was never written by its birth line

  /* ⚠️ Exported as the ONE machine-name rule. `slugFor` lower-cases, folds
     whitespace and periods to hyphens and drops apostrophes (kosmos#8784): it is a
     converter, not a gate, so
     anything asking "is this a name we can act on" has to reach this, or it
     grows a weaker second copy. */
  NAME_RE,
  /* The disk roots themselves, for #500's stray walk: the walk must read
     these directly, because workerDir() consults recorded folders and
     would resolve a recorded name right out of the root being walked. */
  /* lazy getters, so the exports cannot re-freeze what the functions
     unfroze (#1432) */
  get WORKERS_DIR() { return workersDir(); },
  get AGENTS_DIR() { return agentsDir(); },
  // kosmos#6906: the agent-spawn gate removes its own throwaway agents' launchd job file after removing them, by the
  // same rule the board writes it with (the world's label), never by a second copy of that rule.
  plistPath,
  setModel,
  modelChoices,
  REFUSE_NAME,   // kosmos#8666 review 6: the model route tells a name it could not resolve from a refused agent
  installJob,
  // kosmos#8478: register.repair and delete-leftover read the recorded Windows account and model through one reader.
  win32RecordedTask, recordWin32TaskFromTask, forgetWin32TaskAccount, afterAccountGone,
  nameUsable,
  hasJob, jobMissing,
  // #570: the one three-state answer the plist-stat readers now share.
  jobPresence,
  setAccount,
  restoreAccount,
  restoreAccountSteps,
  setProvider,
  switchCarryWords,   // #7410: the route's result sentence for a switch, family change or not
  switchCarryDetail,   // #7467: the same sentences without "<label> it is.", for the #5091 partial answer
  switchLaterWords,   // #7455: what a saved-but-not-restarted switch will lose when it starts
  crossesFamily,      // #7410
  switchLosesConversation,   // #7410 review 1
  carryClaudeNotes,   // #7410 review 1: exported for its own test (a blocked folder, a linked note)
  readJob,
  /* #4353: agyrefresh's production wiring calls this. While it was not exported, the board-start
     refresh threw on every start (caught, one stderr line) and healed nothing. */
  agyBridgePath,
  /* win32-agent-job-read: the job read with its reason, and the Trust & Restart
     trust step, which the route calls so its job read follows the platform. */
  readJobVerdict,
  declineAgentImports, importsBoardCanAnswer, importsFromHome, trustAgentFolder,
  /* Exported for the sandbox guards in the adopt tests: a test that writes
     a codex trust entry must be able to ASK where that write will land, rather
     than infer it from which env vars it happens to have set (#1359). */
  codexHomeDir,
  createAgent,
  accountConnectable,
  teamCanStart,   // kosmos#10588: the team step asks it before making the team's project
  claudeAccountLive,
  claudeAccountCheck,
  claudeProbeDir,   // kosmos#9082
  setProbeRealHomeForTests,   // kosmos#9082 review 3, tests only
  setClaudeProbe,
  binPaths,
  linuxTmuxBin,
  unusablePath,
  nameProblem,
  cleanName,
  slugFor,
  plistFor,
  supervisorPath,
  supervisorSource,
  installSupervisor,
  serviceLabel,
  SERVICE_LABEL_PREFIX,
  launchScope,
  launchScopeFor,
  // kosmos#9942: tools/print-roots.js decides a sandbox's labels with launchScopeFor's own live inputs.
  accountLaunchAgentsDir,
  folderHasBareJob,
  folderHasScopedJob,
  setLaunchScopeForTests,
  setLaunchLiveForTests,
  parseServiceLabel,
  workerDir,
  workersDir,   // #4896: discover's one-folder rule asks whether a folder is a created agent's default home
  usableRecordedDir,
  agentDirRecorded,   // kosmos#8112: remove.js asks whether a folder came from the profile (which carries no spelling)
  recordedDirSpelling,   // #7232: replyfile keptRoots, no lstat
  /* #923: the ONE home resolver (AGENT_WORKFORCE_HOME || os.homedir(), #1780),
     exported so server.js's startup chdir reuses it rather than deriving
     os.homedir() a second time (server.js:477-486 names that anti-pattern), and
     so a home-stubbed test can assert the board landed in the SAME sandbox the
     resolver returns rather than only against the real $HOME. */
  homeDir,
  instructionFile,
  briefFilename,
  providerRunner,
  runnerProvider,
  jobProvider,   // #5977
  agentProvider,   // #5977 review 2
  codexJobProvider,   // #5977 review 6
  claudeJobProvider,   // #7206
  providerLabel,
  isNonClaudeRunner,
  antigravityEnabled,
  museEnabled,
  recordedRunner,
  plistPath,
  // #4353: engine/agyrefresh.js reads a plist's own launch folder through this one reader.
  plistArgs,
  refuseRealLaunchWriteUnderTest,
  refuseRealLaunchReadUnderTest,
  isRealLaunchTargetUnderTest,
  removeJobFileForRollback,
  writePlistFile,
  realLaunchAgentsDir,
  plannedModelArg,
  setRunningModelReaderForTests,   // kosmos#9916
  plannedModelId, // #4416
  plannedModelOf, // #4416
  plannedModelOfJob, // #5811
  forgetCodexFolder,
  trustCodexFolder,
  /* #3439: exported so the escaping/rendering can be unit-tested deterministically
     on any OS, without going through canonicalOnDisk (which resolves against the
     real filesystem and would not preserve a hard-coded Windows path on POSIX CI). */
  tomlProjectKeyString,
  defaultAgentCodexHome,
  defaultAgentGeminiHome,
  geminiStorageHome,
  defaultAgentGrokHome,
  setRunner,
  setDryRun,
  rewriteAgentJob,
  OUTCOME,
  get DRY_RUN() { return DRY_RUN; },
};
