'use strict';

/**
 * Tests for the status engine.
 *
 * Every case here pins a bug that actually shipped. The engine produced three
 * confidently wrong answers on its first day, and each was wrong in the same
 * direction: it reported something plausible instead of admitting it did not
 * know. These tests exist to stop that specific failure returning.
 *
 * Node's built-in runner, no dependencies:  node --test engine/
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// kosmos#8378: the tests below that need something Windows does not have skip there, each saying what.
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const SKIP_TMUX_UID = skipOnWin32('it reads the tmux socket folder under process.getuid(), which Windows does not have');
const SKIP_TMUX_WALL = skipOnWin32('it fakes tmux with #!/bin/sh scripts run by their shebang line, and reads the tmux socket folder under process.getuid(), neither of which Windows has');

// ⚠️ SANDBOX BEFORE REQUIRING `./status`, because it reads these at module load.
//
// Without this, every `snapshot()`, `readIdentity()` and `readProfile()` in this
// file runs against the operator's live `~/work/workers` and the real profile
// store. It was read-only only because every fixture name happened to be
// invented — nothing enforced that, and the last fix for a machine-dependent
// test was to RENAME the fixture rather than to sandbox, which leaves the trap
// armed for the next author who reaches for a real name.
//
// It also makes the gate tests mean something: a fixture can now have real
// seeded data, so an untied pane returning `null` is evidence the gate fired
// rather than evidence the file was never there.
//
// ⚠️ `AGENT_WORKFORCE_DATA` was INERT when this comment first claimed it covered
// the profile and avatar store: `engine/store.js` hardcoded its root and read no
// environment at all, so `readProfile` and `avatarPath` went on reaching the
// operator's real store and three gates stayed unpinned behind assertions that
// looked like they covered them. `store.js` now honours the same variable
// `commitments.js` already did, which is what makes the claim above true.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'status-test-'));
// Remove it when the run ends, so repeated runs cannot pass off a previous
// run's leftovers as this run's fixture — which is how the anti-vacuity check
// below became self-defeating.
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
// ⚠️ And the CLAUDE CONFIG ROOT, which had no seam at all — so seeding a
// registry entry and a transcript meant writing into the operator's real
// `~/.claude`. The suite did exactly that and cleaned up nothing.
process.env.AGENT_WORKFORCE_CONFIG_ROOT = nodePath.join(SANDBOX, 'claude');
/**
 * 🛑 A ROOT THIS FILE DID NOT SANDBOX UNTIL STATUS REACHED IT. `create.js` reads
 * `AGENT_WORKFORCE_LAUNCH` for the LaunchAgents directory, defaulting to the
 * operator's real `~/Library/LaunchAgents`. Nothing in status.js touched it
 * before, so the gap was harmless and invisible — and then `notYetStarted`
 * started asking whether an agent's plist exists, and a fixture writing one
 * would have written it into the real fleet's launchd directory.
 *
 * ⚠️ THE SIBLING ROOTS ABOVE WERE SANDBOXED AFTER A TEST SUITE WROTE INTO A
 * REAL `~/.claude`. This is the same lesson arriving through a door nobody had
 * opened yet: sandbox every root the code CAN reach, not the ones it reaches
 * today.
 */
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launchagents');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });

/* 🛑 THE JOB GATE IS NOT A FILE ON WINDOWS (#570). `notYetStarted` and
   `neverRecorded` used to stat a `.plist`, which is why this suite's fixtures
   express "Kosmos launched this one" by writing one. They now ask
   `create.hasJob`, and on win32 that asks Task Scheduler -- so on a Windows box
   every fixture here would read as having no job, and the notYet / never-
   recorded discriminator these tests exist for could not go red for the right
   reason.

   🔑 MIRROR THE FIXTURE AT THE COMMAND SEAM rather than teach every test a
   second vocabulary: the stub answers "this task is registered" exactly when the
   fixture's plist is on disk, so ONE fixture drives both arms and every
   assertion below is unchanged. Nothing here ever shells `schtasks`. */
require('./win32job').setRunner((args) => {
  const tn = String(args[args.indexOf('/TN') + 1] || '');
  const name = tn.replace(/^Kosmos\\agent-/, '');
  const at = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, `com.kosmos.agent.${name}.plist`);
  return fs.existsSync(at)
    ? { ok: true, out: 'Scheduled Task State: Enabled\n' }
    // The sentence schtasks gives for a task that is not there, measured on
    // en-US -- `win32job.presence` reads it to tell absence from a failed look.
    : { ok: false, out: 'ERROR: The system cannot find the file specified.\n', code: 1 };
});

/** Give a name a worker file, so `readIdentity` has something real to find. */
function seedWorker(name, body) {
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), body, 'utf8');
}

/**
 * Give a name a registry entry and an avatar, so the `model`, `context` and
 * `hasAvatar` gates have something to be stopping.
 *
 * ⚠️ Without this, three of the six gates this branch adds could be DELETED with
 * the whole suite green — the fixture had no registry entry and no avatar
 * anywhere, so every `null` the untied card asserted was `null` with the gate
 * gone too. The test carried a comment saying it had been fixed for exactly
 * that reason, which made it worse than an obviously thin test.
 */
function seedRegistryAndAvatar(name) {
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const dir = nodePath.join(root, 'agent-registry');
  fs.mkdirSync(dir, { recursive: true });
  const file = nodePath.join(dir, `${name}-discord_0.0.json`);
  fs.writeFileSync(file, JSON.stringify({ session_id: `sess-${name}`, model: 'claude-opus-5' }), 'utf8');

  // ⚠️ The TRANSCRIPT too, because `readModel` and `readContext` read the
  // registry only to resolve a session id and then read the transcript that id
  // names. Seeding the registry alone left both returning null, so the gate
  // still had nothing to stop — the first attempt at fixing this test's vacuity
  // was itself vacuous, for one layer further down.
  const projects = nodePath.join(root, 'projects', 'seeded');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(
    nodePath.join(projects, `sess-${name}.jsonl`),
    JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 1000, output_tokens: 10 } } }) + '\n',
    'utf8',
  );

  const avatars = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'avatars');
  fs.mkdirSync(avatars, { recursive: true });
  fs.writeFileSync(nodePath.join(avatars, `${name}.png`), 'not-a-real-png', 'utf8');
  return file;
}
const {
  classify,
  modelDisplayName,
  readIdentity,
  isAgentPane,
  isAgentSession,
  isFleetSession,
  parsePanes,
  onePanePerSession,
  setPaneSource,
  setPaneCapture,
  snapshot,
  PANE_FORMAT,
  PANE_COLUMNS,
  STATE,
  CONFIDENCE,
  CONTEXT_LIMITS,
  isNamedOurs,
  rank,
  paneOrder,
} = require('./status');
const store = require('./store');

// A pane as the engine sees it. `command` is a version string when Claude Code
// is running and a shell name when it is not.
//
// ⚠️ `session` is REQUIRED and was missing. Every test using this helper means
// "a pane in an agent's own session", and the helper produced an object with no
// session at all — so when `classify` started refusing to scrape a pane it
// cannot tie to an agent, two tests about CRASHED agents began asserting
// `stopped` against a correct `unknown`. The bug was in the fixture's shape,
// not in either.
//
// This is the same failure as a hand-written roster drifting from the engine:
// a helper that omits a field the engine reads silently changes what every test
// built on it is actually testing.
const pane = (over = {}) => ({
  name: 'test',
  session: 'test-discord',
  target: 'test-discord:0.0',
  command: '2.1.222',
  title: '',
  ...over,
});

// ---------------------------------------------------------------------------
// The rule the whole engine exists to enforce
// ---------------------------------------------------------------------------

test('an unreadable pane is unknown, never something healthy', () => {
  const r = classify(pane(), null);
  assert.equal(r.state, STATE.UNKNOWN);
  assert.equal(r.confidence, CONFIDENCE.NONE);
});

test('a pane saying nothing recognisable is unknown, not idle', () => {
  // The dangerous default. "Nothing matched" must not fall through to a benign
  // state -- idle and unreadable look identical and mean opposite things.
  const r = classify(pane(), 'some output that matches no rule at all\n');
  assert.equal(r.state, STATE.UNKNOWN);
  assert.notEqual(r.state, STATE.IDLE);
});

test('every classification explains itself', () => {
  for (const text of [null, '', 'Worked for 1m 2s', 'Do you want to proceed?']) {
    const r = classify(pane(), text);
    assert.ok(r.because && r.because.length > 0, `no reason given for ${JSON.stringify(text)}`);
    assert.ok(Object.values(CONFIDENCE).includes(r.confidence));
  }
});

// ---------------------------------------------------------------------------
// State detection
// ---------------------------------------------------------------------------

test('a shell in the pane means stopped, and that is structurally known', () => {
  const r = classify(pane({ command: 'zsh' }), 'anything');
  assert.equal(r.state, STATE.STOPPED);
  assert.equal(r.confidence, CONFIDENCE.STRUCTURED);
});

test('a version string in the pane is not mistaken for a shell', () => {
  // pane_current_command reports "2.1.222" while Claude Code runs. Treating an
  // unrecognised command as "not running" would report the whole fleet stopped.
  const r = classify(pane({ command: '2.1.222' }), 'Worked for 1m 2s');
  assert.notEqual(r.state, STATE.STOPPED);
});

// ---------------------------------------------------------------------------
// A Codex pane (#249). FIXTURE-DISCIPLINE: every screen below is CAPTURED
// text from a real codex-cli 0.149.0 pane driven in tmux on this machine,
// 2026-08-23 -- not typed from memory. If Codex's wording changes,
// re-capture; do not hand-edit these into what the new version "probably"
// says.
// ---------------------------------------------------------------------------

const CODEX_TRUST_PROMPT = `  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt
  injection. Trusting the directory allows project-local config, hooks, and exec policies to load.
› 1. Yes, continue
  2. No, quit
  Press enter to continue`;

const CODEX_IDLE = `╭────────────────────────────────────────────────╮
│ >_ OpenAI Codex (v0.149.0)                     │
│                                                │
│ model:     gpt-5.6-sol   /model to change      │
│ directory: /private/tmp/…/scratchpad/codex-obs │
╰────────────────────────────────────────────────╯
› Ask Codex to do anything
  gpt-5.6-sol default · /private/tmp/somewhere`;

const CODEX_WORKING = `• Reconnecting... 4/5 (4s • esc to interrupt)
  └ Unexpected status 401 Unauthorized`;

/* #3723: Codex's out-of-usage / out-of-credits messages (read from Codex's own program text; see
   CODEX_LIMIT_MARKERS). Codex prints the message and then redraws its empty prompt under it, which
   on its own reads as idle. */
const CODEX_OUT_OF_CREDITS = `• You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits
  or try again at 4:10 PM.

› Ask Codex to do anything
  gpt-5.6-sol default · /private/tmp/somewhere`;

test('#3723: a Codex pane showing its usage-limit message is rate_limited, with the message as evidence, not idle', () => {
  const r = classify(pane({ command: 'node', runner: 'codex' }), CODEX_OUT_OF_CREDITS);
  assert.equal(r.state, 'rate_limited');
  assert.match(r.evidence, /You've hit your usage limit\. Visit https:\/\/chatgpt\.com\/codex\/settings\/usage/);
  assert.equal(r.limitFrom, 'codex');
  const ws = classify(pane({ command: 'node', runner: 'codex' }), "  Your workspace is out of credits. Ask your workspace owner to add more.\n› Ask Codex to do anything");
  assert.equal(ws.state, 'rate_limited');
  // CONTROL: the same prompt without the message is idle.
  assert.equal(classify(pane({ command: 'node', runner: 'codex' }), CODEX_IDLE).state, 'idle');
});

test('#3723: an old limit line further up the scrollback does not hold a recovered Codex agent', () => {
  const later = Array.from({ length: 14 }, (_, i) => `  line ${i} of the next answer`).join('\n');
  const r = classify(pane({ command: 'node', runner: 'codex' }), `• You've hit your usage limit. Upgrade to Plus to continue using Codex\n${later}\n› Ask Codex to do anything`);
  assert.equal(r.state, 'idle');
});

test('#3723: the quoted message is Codex\'s sentence alone, never its prompt or footer (real sentences end without a full stop)', () => {
  const screen = "■ You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits\n\n› Ask Codex to do anything\n  gpt-5-codex high · 62% context left · ~/secret-project";
  const r = classify(pane({ command: 'node', runner: 'codex' }), screen);
  assert.equal(r.state, 'rate_limited');
  assert.equal(r.evidence, "You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits");
  const noBlank = classify(pane({ command: 'node', runner: 'codex' }), "• You've hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus),\n› Ask Codex to do anything\n  gpt-5.6-sol default · /Users/josh/secret-project");
  assert.doesNotMatch(noBlank.evidence, /Ask Codex|secret-project/);
  // It still reaches the DM line and the manager (the footer's "context left" must not suppress it).
  const { accountProblemOf } = require('./accountproblem');
  const p = accountProblemOf({ state: r.state, runner: 'codex', name: 'Cx', stateEvidence: r.evidence });
  assert.ok(p, 'the headline case produced no account line');
  assert.doesNotMatch(p.text, /context left|secret-project/);
});

test('#3723: an answer or a tool line that merely mentions the phrase is not a limit', () => {
  const answer = classify(pane({ command: 'node', runner: 'codex' }), `• I added a marker for Codex's message "You've hit your usage limit" so the board shows it.\n› Ask Codex to do anything`);
  assert.equal(answer.state, 'idle', 'an agent talking about the feature read as out of credits');
  const midRow = classify(pane({ command: 'node', runner: 'codex' }), "• Done. The fix handles You've hit your usage limit screens.\n› Ask Codex to do anything");
  assert.equal(midRow.state, 'idle');
  const tool = classify(pane({ command: 'node', runner: 'codex' }), "  └ engine/status.js:1575: /You've hit your usage limit/i\n› Ask Codex to do anything");
  assert.equal(tool.state, 'idle', 'a search result read as out of credits');
});

test('#3723: a short reply after the limit ends it (the person fixed it and the agent carried on)', () => {
  const r = classify(pane({ command: 'node', runner: 'codex' }), `• You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits\n› continue\n• Done.\n› Ask Codex to do anything\n  gpt-5.6-sol default`);
  assert.equal(r.state, 'idle');
});

test('#3723: a live Codex turn beats a limit line (it is working, not stopped)', () => {
  const r = classify(pane({ command: 'node', runner: 'codex' }), `• You've hit your usage limit for GPT-5.\n${CODEX_WORKING}`);
  assert.equal(r.state, 'working');
});

test('#3723: Codex automatic end-of-turn idle does not hide a Codex limit, but an agent\'s own report still wins', () => {
  const now = T0 + 5000;
  const scraped = { state: 'rate_limited', confidence: 'scraped', because: 'x', evidence: 'You\'ve hit your usage limit.', limitFrom: 'codex' };
  const auto = reconcileReport(rep('idle', { by: 'auto' }), scraped, now);
  assert.equal(auto.state, 'rate_limited', 'Codex\'s own turn-ended idle hid the limit');
  const agent = reconcileReport(rep('idle', { by: 'agent' }), scraped, now);
  assert.equal(agent.state, 'idle', 'CONTROL: an agent\'s own fresh report still wins, as for Claude');
  const claude = reconcileReport(rep('idle', { by: 'auto' }), { ...scraped, limitFrom: undefined }, now);
  assert.equal(claude.state, 'idle', 'CONTROL: a Claude limit still gives way to a fresh report, unchanged');
});

test('#246: the recorded runner reaches the board row, and absent means claude', () => {
  const { setPaneSource, setPaneCapture, snapshot } = require('./status');
  try {
    // Column order per PANE_COLUMNS: session, pane, command, inMode, claim,
    // runner, title. One codex agent (node-fronted, runner recorded), one
    // pre-runner claude agent whose line simply has no runner field.
    setPaneSource(() => [
      'kid-discord\t0.0\tnode\t0\t\tcodex\t',
      'old-discord\t0.0\t2.1.212\t0\t\t\t',
    ].join('\n'));
    setPaneCapture(() => '› Ask Codex to do anything\n');
    const board = snapshot();
    const kid = board.agents.find((a) => a.sessionName === 'kid');
    const old = board.agents.find((a) => a.sessionName === 'old');
    assert.equal(kid && kid.runner, 'codex', 'the switch screen keys on this and it must travel');
    assert.equal(old && old.runner, 'claude', 'absent means claude, as everywhere the option is missing');
  } finally {
    require('./status').setPaneSource(null);
    require('./status').setPaneCapture(null);
  }
});

test('#245: the recorded runner routes a node-fronted codex pane to the codex classifier', () => {
  /**
   * MEASURED on the first live codex agent this machine ran: the homebrew
   * codex is an npm launcher, so pane_current_command says `node` -- which
   * is on Claude's own allowlist, so command-based dispatch routed a codex
   * pane through the CLAUDE classifier and its questions read unknown.
   * The supervisor records @kosmos_runner at launch; the pane carries it;
   * the dispatch believes the record over the command.
   */
  const r = classify(pane({ command: 'node', runner: 'codex' }), CODEX_TRUST_PROMPT);
  assert.equal(r.state, STATE.NEEDS_YOU);
  // And with no recorded runner, a node pane stays on the Claude path:
  // this fixture matches no Claude marker, and unknown is that path's
  // honest answer for it.
  const unrouted = classify(pane({ command: 'node' }), CODEX_TRUST_PROMPT);
  assert.equal(unrouted.state, STATE.UNKNOWN);
});

test('#249: a Codex agent asking a question is needs_you, the red that could never appear', () => {
  const r = classify(pane({ command: 'codex' }), CODEX_TRUST_PROMPT);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
});

test('#249: the defect itself, pinned: no Claude marker matches the Codex prompt', () => {
  // The selector glyph is › (U+203A), not Claude's ❯ (U+276F), and the words
  // differ. This is WHY the card exists; if a future edit widens the Claude
  // list until this matches, the union below stops being load-bearing and
  // someone should re-read #249 before simplifying it away.
  const status = require('./status');
  const lines = CODEX_TRUST_PROMPT.split('\n');
  assert.equal(
    lines.some((l) => status.NEEDS_YOU_MARKERS.some((re) => re.test(l))),
    false,
    'a Claude marker now matches the Codex prompt; re-read #249 before relying on that'
  );
  // And the union carries it, which is what chat.js's question finder reads.
  assert.equal(
    lines.some((l) => status.ALL_NEEDS_YOU_MARKERS.some((re) => re.test(l))),
    true
  );
});

test('#249: a Codex pane mid-task is working, and a live one is never "stopped"', () => {
  const r = classify(pane({ command: 'codex' }), CODEX_WORKING);
  assert.equal(r.state, STATE.WORKING);
  // The pre-fix behaviour: STOPPED with "Claude is not running for this one",
  // true words assembling a false sentence about a running agent.
  for (const text of [CODEX_TRUST_PROMPT, CODEX_IDLE, CODEX_WORKING, 'unrecognisable']) {
    assert.notEqual(classify(pane({ command: 'codex' }), text).state, STATE.STOPPED);
  }
});

test('#249: the command-approval dialog, observed with a live key, is needs_you', () => {
  /**
   * The one shape #249 shipped WITHOUT, refused rather than guessed while
   * the machine's key answered 401. CAPTURED 2026-08-24 from a live
   * codex-cli 0.149.1 pane the morning Josh's working key arrived: the
   * dialog's selected option is '› 1. Yes, proceed (y)', which the marker
   * shipped from the trust prompt already matches -- so this is EVIDENCE
   * joining the engine, not a marker extension, and the state-reading
   * architecture question stays unruled and untouched.
   */
  const CODEX_APPROVAL = `• Running touch /Users/agent1/codex-approval-probe.txt
  Would you like to run the following command?
  Environment: local
  Reason: Allow creating codex-approval-probe.txt in /Users/agent1, outside the workspace?
  $ touch /Users/agent1/codex-approval-probe.txt
› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with \`touch /Users/agent1/codex-approval-probe.txt\` (p)
  3. No, and tell Codex what to do differently (esc)
  Press enter to confirm or esc to cancel`;
  const r = classify(pane({ command: 'codex' }), CODEX_APPROVAL);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
});

test('#249: a Codex agent at its empty composer is idle, sitting at its prompt', () => {
  const r = classify(pane({ command: 'codex' }), CODEX_IDLE);
  assert.equal(r.state, STATE.IDLE);
});

test('#249: a Codex screen we have not observed is unknown, never something healthy', () => {
  // The card's own fallback: "we could not look" must never render as
  // "nothing is happening". Only observed shapes classify; the rest is honest.
  const r = classify(pane({ command: 'codex' }), 'some codex output nobody has captured yet\n');
  assert.equal(r.state, STATE.UNKNOWN);
  assert.equal(r.confidence, CONFIDENCE.NONE);
  const unread = classify(pane({ command: 'codex' }), null);
  assert.equal(unread.state, STATE.UNKNOWN);
});

test('#249: a Codex question is findable by the chat question finder', () => {
  const chat = require('./chat');
  const found = chat.questionIn(`some scrollback\n${CODEX_TRUST_PROMPT}\n`);
  assert.ok(found, 'the question finder could not find the Codex trust prompt');
  assert.match(found.text, /Do you trust the contents/);
});

test('a waiting question outranks a finished-work line', () => {
  // Panes often contain both. "Needs you" must win: a blocked agent shown as
  // idle is the single most expensive misread in the product.
  const text = 'Worked for 2m 10s\nDo you want to proceed?\n';
  assert.equal(classify(pane(), text).state, STATE.NEEDS_YOU);
});

test('a usage limit outranks everything else', () => {
  /**
   * 🔑 THE ORDERING IS KEPT AND ITS FIXTURE IS REPAIRED (#1180). This test used
   * `'Do you want to proceed?\nusage limit reached, try again later\n'`, which
   * matched ONLY `/try again (later|at)/i` -- a never-observed guess from the
   * 2026-08-06 scaffolding commit, removed by #1180. So the requirement it
   * states was resting entirely on a marker that fired on ordinary prose.
   *
   * The requirement is real and stays: an agent whose limit is genuinely spent
   * cannot act on your answer, so sending a person to answer its question is a
   * worse read than telling them it is blocked. It is now pinned with the
   * wording Claude Code ACTUALLY says, from Josh's 2026-08-21 screenshot, so
   * the test exercises the real precedence rather than a guess.
   */
  const text = 'Do you want to proceed?\n'
    + "You've reached your Fable 5 limit. Run /usage-credits to continue.\n";
  assert.equal(classify(pane(), text).state, STATE.RATE_LIMITED);
});

test('#1180: prose ABOUT a limit does not outrank a real question', () => {
  /**
   * 🛑 THE OTHER HALF OF THE ORDERING, AND THE DEFECT #1180 WAS FILED FOR.
   * The precedence above is correct for a REAL limit and catastrophic for an
   * imagined one: because this array is tested first, an agent that is actually
   * asking a question, with limit-ish prose in its tail, was reported
   * rate_limited and ITS QUESTION NEVER SURFACED.
   *
   * ⚠️ THIS IS THE ROW A FUTURE MARKER ADDITION WILL BREAK. Anyone re-adding a
   * conversational phrase to RATE_LIMIT_MARKERS turns this red, which is the
   * point: the guard is on the INPUT to the precedence, not on the precedence.
   */
  const text = 'I hit the rate limit earlier.\nDo you want to proceed?\n';
  assert.equal(classify(pane(), text).state, STATE.NEEDS_YOU,
    'an agent asking a question was silenced by prose mentioning a limit');
});

test('scraped states are labelled scraped, never structured', () => {
  // Terminal text can be stale, truncated or reformatted. Anything read off a
  // pane must carry the weaker confidence so the UI can decline to trust it.
  const r = classify(pane(), 'Worked for 1m 2s\n');
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
});

// ---------------------------------------------------------------------------
// Context limits -- the bug that shipped
// ---------------------------------------------------------------------------

test('no context limit is invented for a model we have not measured', () => {
  // The original code hardcoded 200,000, inferred from the largest number seen
  // at the time. The real window is 1,000,000, and a ring calibrated to the
  // wrong figure put a real agent at 406%.
  for (const model of Object.keys(CONTEXT_LIMITS)) {
    assert.equal(CONTEXT_LIMITS[model], 1000000,
      `${model} has a limit that is not the evidenced 1M figure`);
  }
});

test('limits are per-model, not a single global constant', () => {
  // A Haiku agent genuinely has a 200k window. One global number would be
  // wrong in the other direction.
  assert.equal(typeof CONTEXT_LIMITS, 'object');
  assert.ok(!Object.values(CONTEXT_LIMITS).includes(200000),
    '200000 is back as a hardcoded limit');
});

// ---------------------------------------------------------------------------
// Model names
// ---------------------------------------------------------------------------

test('version numbers are not split into words', () => {
  // A dash-to-space transform reads fine on claude-opus-5 and then ships
  // "Haiku 4 5" -- the last two segments are a decimal, not two words.
  assert.equal(modelDisplayName('claude-haiku-4-5'), 'Claude Haiku 4.5');
  assert.equal(modelDisplayName('claude-opus-4-8'), 'Claude Opus 4.8');
});

test('a dated model id resolves to the same display name', () => {
  assert.equal(modelDisplayName('claude-haiku-4-5-20251001'), 'Claude Haiku 4.5');
});

test('an unrecognised model renders raw rather than guessed', () => {
  // New models ship often. An unfamiliar accurate name beats a confident
  // wrong one -- the same rule the status board follows.
  // #4416 (Josh 2026-09-28: "instead of having it all lowercase ... a little more natural language"): an unknown id is
  // READ when reading it cannot mis-say the version, and still shown raw when it could. Reading is not guessing: every
  // word shown is in the id.
  assert.equal(modelDisplayName('claude-something-new-9'), 'Claude Something New 9');
  assert.equal(modelDisplayName('claude-something-new-9-1'), 'claude-something-new-9-1', 'a dashed version is still shown raw, never "9 1"');
  assert.equal(modelDisplayName(null), null);
});

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

test('an agent whose name cannot be derived is flagged, not invented', () => {
  const id = readIdentity('no-such-agent-anywhere');
  assert.equal(id.displayName, 'no-such-agent-anywhere');
  assert.equal(id.derived, false);
});

test('claudebot resolves to Splinter via explicit override', () => {
  // Five identifiers for one agent and none of them is "splinter". Deriving
  // from any single layer gives a confident wrong answer -- the config dir
  // alone would name it "discord".
  const id = readIdentity('claudebot');
  assert.equal(id.displayName, 'Splinter');
  assert.equal(id.derived, true);
});

test('#2250: readIdentity reads a NAME_RE-failing codex agent from AGENTS.md, not CLAUDE.md', () => {
  // A connected codex agent whose name fails NAME_RE (uppercase + dot): readJob
  // refuses it, so before #2250 readIdentity fell to CLAUDE.md -- the file a
  // codex agent never wrote. It must now read AGENTS.md via recordedRunner's
  // profile-provider fallback. A decoy in CLAUDE.md makes this discriminating:
  // the pre-fix code returns 'Wrongly', the fixed code 'Codey'.
  const store = require('./store');
  const name = 'Codex.Agent';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'AGENTS.md'), 'You are **Codey** (Codey Codex), the coding worker.\n', 'utf8');
  fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), 'You are **Wrongly** (Wrong Claude), the decoy worker.\n', 'utf8');
  store.writeProfile(name, { provider: 'openai' }); // no displayName: identity comes from the file
  const id = readIdentity(name);
  assert.equal(id.displayName, 'Codey', 'the codex agent identity is read from AGENTS.md');

  // CONTROL: no provider means claude, so the CLAUDE.md identity is read.
  const cname = 'Claude.Agent';
  const cdir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, cname);
  fs.mkdirSync(cdir, { recursive: true });
  fs.writeFileSync(nodePath.join(cdir, 'CLAUDE.md'), 'You are **Clyde** (Clyde Claude), the writing worker.\n', 'utf8');
  store.writeProfile(cname, {}); // no provider
  assert.equal(readIdentity(cname).displayName, 'Clyde', 'a non-codex agent still reads CLAUDE.md');
});

// ---------------------------------------------------------------------------
// The roster: what tmux told us, and what we decided it meant
// ---------------------------------------------------------------------------

test('the pane format and the pane parser cannot drift apart', () => {
  // ⚠️ These were two separate literals — a format string and a positional
  // destructure — with nothing tying them together. Deleting `#{pane_in_mode}`
  // from the format, or reordering any column, left the entire suite green
  // while `inMode` silently held the pane TITLE. `inMode !== '1'` is then true
  // for every pane, so every copy-mode pane classifies as typeable: the exact
  // case the clause exists to refuse, switched off by an edit nowhere near it.
  //
  // They are one list now. This asserts the property that makes that true.
  assert.equal(PANE_FORMAT, PANE_COLUMNS.map((c) => c.fmt).join('\t'));
  assert.ok(PANE_FORMAT.includes('#{pane_in_mode}'), 'copy-mode is no longer being asked for');

  // ⚠️ Built FROM the column list rather than hardcoded, so adding a column
  // cannot make this test wrong while the product is right. The hardcoded
  // version failed the moment the claim column landed — correctly, but for the
  // wrong reason: it was asserting the column COUNT, not the round-trip.
  const values = { session: 'zeta-discord', pane: '0.0', command: '2.1.212', inMode: '0', claim: '', title: 'Idle' };
  const line = PANE_COLUMNS.map((c) => values[c.key]).join('\t');
  const [got] = parsePanes(line);
  assert.equal(got.session, 'zeta-discord');
  assert.equal(got.name, 'zeta');
  assert.equal(got.target, 'zeta-discord:0.0');
  assert.equal(got.command, '2.1.212');
  assert.equal(got.inMode, '0');
  assert.equal(got.title, 'Idle');

  // ⚠️ And the claim column must come BEFORE the title, or `rest: true`
  // swallows it. Asserting the ORDER, because that is the property that breaks.
  const keys = PANE_COLUMNS.map((c) => c.key);
  assert.ok(keys.indexOf('claim') < keys.indexOf('title'),
    'the claim column sits after the title, which absorbs the remainder, so it '
    + 'will always parse empty and every agent will read as unclaimed');
  assert.equal(keys[keys.length - 1], 'title', 'the rest-column is no longer last');
});

test('a pane title containing a tab does not shift every other column', () => {
  // `pane_title` is the one field that can carry a tab, which is why it is last
  // and absorbs the remainder. If it were not, a title with a tab would push
  // real values into the wrong fields — and the field it would corrupt first is
  // whichever came after it.
  const vals = { session: 'yara-discord', pane: '1.2', command: 'node', inMode: '1', claim: '', title: 'Working\ton\tthe thing' };
  const line = PANE_COLUMNS.map((c) => vals[c.key]).join('\t');
  const [got] = parsePanes(line);
  assert.equal(got.command, 'node');
  assert.equal(got.inMode, '1');
  assert.equal(got.title, 'Working\ton\tthe thing');
});

test('a truncated pane line is treated as in copy-mode, not as safe to type into', () => {
  // ⚠️ The default for a missing `inMode` is '1' (in copy-mode), not '0'.
  // Defaulting to '0' reads as "not in copy mode, safe to type" — asserting the
  // SAFE answer from an absence of information, which is the one move this
  // engine exists to refuse. Flipping the default to '0' fails this test.
  const [got] = parsePanes('zeta-discord\t0.0\t2.1.212');
  assert.equal(got.inMode, '1');
  assert.equal(isAgentPane(got), false, 'a truncated line was ruled typeable');

  // It is still recognisably one of our agent sessions, so restart — which
  // sends no keystrokes — is not taken away by a short line.
  assert.equal(isAgentSession(got), true);
});

test('no output and empty output both yield an empty roster, not a crash', () => {
  // `sh` returns null when tmux is missing or times out. A roster that throws
  // here takes down every route, including the ones that only read.
  assert.deepEqual(parsePanes(null), []);
  assert.deepEqual(parsePanes(''), []);
  assert.deepEqual(parsePanes('\n\n'), []);
});

test('#3568: an agy pane in one of our sessions is an agent session; the same command in a stranger\'s session is not', () => {
  const [ours] = parsePanes('agyk-discord\t0.0\tagy\t0\t');
  assert.equal(isAgentSession(ours), true, 'a Kosmos Antigravity pane (command agy) was not recognised, so nothing could be typed into it');
  const [stranger] = parsePanes('agyk\t0.0\tagy\t0\t');
  assert.equal(isAgentSession(stranger), false, "a person's own agy session was claimed as ours");
  const [lookalike] = parsePanes('agyk-discord\t0.0\tagy2\t0\t');
  assert.equal(isAgentSession(lookalike), false, 'only the literal agy command counts');
});

test('#3568: classify reads a running agy pane as unknown (not stopped), and a shell in its place as stopped, naming Antigravity', () => {
  const up = classify(pane({ command: 'agy', runner: 'antigravity' }), 'anything on screen\n> ');
  assert.equal(up.state, 'unknown', 'a live Antigravity agent read as ' + up.state);
  assert.doesNotMatch(up.because, /Claude/);
  const down = classify(pane({ command: '-zsh', runner: 'antigravity' }), '$ ');
  assert.equal(down.state, 'stopped');
  assert.match(down.because, /Antigravity is not running/);
  // An agy pane read before its runner tag lands is still Antigravity, never "Claude is not running".
  const untagged = classify(pane({ command: 'agy' }), '> ');
  assert.equal(untagged.state, 'unknown');
  assert.match(untagged.because, /Antigravity/);
  // Control: a plain shell with no tag is still stopped, the Claude way.
  assert.equal(classify(pane({ command: 'zsh' }), '> ').state, 'stopped');
});

test('a session that merely shares an agent name is not one of our agents', () => {
  // ⚠️ The roster STRIPS the `-discord` suffix but never requires it, so a
  // person running `tmux new -s kappa` for unrelated work appears on the board
  // as an agent named `kappa`. Restart was exempt from every roster check, so
  // that card's Restart button would run `restart-bot.sh kappa` against the
  // real agent of that name. THIS is the accident the suffix test closes, and
  // it is the reason restart is gated on `isFleetSession` rather than nothing.
  const [impostor] = parsePanes('kappa\t0.0\tzsh\t0\t');
  assert.equal(impostor.name, 'kappa', 'the card really does claim to be kappa');
  assert.equal(isFleetSession(impostor), false, 'a session with no suffix passed the restart gate');
  assert.equal(isAgentSession(impostor), false, 'a shell was accepted as an agent session');
  assert.equal(isAgentPane(impostor), false);

  // ⚠️ A shell inside a REAL agent's session is a different case, and the three
  // tiers deliberately answer it differently. It is our session (restart may
  // act: this is what a crashed agent looks like), it is not a running agent,
  // and it must never be typed into.
  const [crashed] = parsePanes('kappa-discord\t0.0\tzsh\t0\t');
  assert.equal(isFleetSession(crashed), true, 'a crashed agent lost its Restart button');
  assert.equal(isAgentSession(crashed), false);
  assert.equal(isAgentPane(crashed), false, 'a shell would have been typed into');
});

test('two sessions that resolve to one agent name collapse to the real agent', () => {
  // ⚠️ The roster strips `-discord` but does not require it, so `kappa` and
  // `kappa-discord` are TWO sessions and ONE name. Deduping by session left
  // both on the board under the same name, and every consumer resolves an agent
  // by `.find()` on that name — so whichever tmux listed first won.
  //
  // The damaging order is the impostor first: the REAL agent's dialog then
  // renders all three options refused with "we are not confident that card is
  // one of your agents", which is both untrue and the exact refusal the
  // three-tier split was introduced to eliminate. The two cards also shared a
  // `data-fresh` value and an SVG element id.
  //
  // Keying the dedupe on `session` instead of `name` fails this.
  const roster = onePanePerSession(parsePanes([
    'kappa\t0.0\tzsh\t0\t',                        // the impostor, listed first
    'kappa-discord\t0.0\t2.1.212\t0\tIdle',        // the real agent
  ].join('\n')));

  assert.equal(roster.length, 1, 'one name produced two cards');
  assert.equal(roster[0].target, 'kappa-discord:0.0', 'the shell won the collision');
  assert.equal(isFleetSession(roster[0]), true,
    'the surviving card would refuse restart for the real agent');
});

test('a CRASHED agent still wins its name against an unrelated session', () => {
  // ⚠️ The regression the name-keyed dedupe introduced, and the case that
  // matters most.
  //
  // Keying on `name` is right (`kappa` and `kappa-discord` are one agent name),
  // but it lets two UNRELATED sessions compete. The ladder then ranked only
  // "is a running agent" — so when a crashed agent (`kappa-discord` fallen back
  // to a shell) met an unrelated `kappa`, neither was running and the winner
  // fell through to pane index, comparing indexes across two sessions that have
  // nothing to do with each other.
  //
  // Measured with the impostor first: the real agent vanished from the board
  // entirely, and the surviving card refused all three actions with "we are not
  // confident that card is one of your agents" — in the crashed-agent case the
  // module calls the single most valuable thing Restart can act on.
  //
  // Removing the `isFleetSession` tier from `rank` fails this.
  for (const order of [
    ['kappa\t0.0\tzsh\t0\t', 'kappa-discord\t0.0\tzsh\t0\t'],
    ['kappa-discord\t0.0\tzsh\t0\t', 'kappa\t0.0\tzsh\t0\t'],
  ]) {
    const roster = onePanePerSession(parsePanes(order.join('\n')));
    assert.equal(roster.length, 1);
    assert.equal(roster[0].target, 'kappa-discord:0.0',
      'an unrelated session took the real agent\'s card, so the agent vanished');
    assert.equal(isFleetSession(roster[0]), true,
      'the surviving card would refuse to restart a crashed agent');
    // It is still not typeable, which is the honest answer for a shell.
    assert.equal(isAgentPane(roster[0]), false);
  }
});

test('a split window does not put the same agent on the board twice', () => {
  // ⚠️ `list-panes -a` returns one line per PANE and the roster mapped straight
  // over it, so a `*-discord` session with a split window produced two cards
  // with the same name, the same commitment record and the same `data-fresh`
  // value. Both the card click and the action route resolve an agent with
  // `.find()`, which takes whichever sorted first — so the operator could click
  // the card for one pane and have the keystrokes go to the other.
  const panes = parsePanes([
    'zeta-discord\t0.0\t2.1.212\t0\tWorking',
    'zeta-discord\t0.1\tzsh\t0\t',            // the split, running a shell
    'yara-discord\t0.0\tnode\t0\tIdle',
  ].join('\n'));
  assert.equal(panes.length, 3, 'the parser should still report every pane');

  const roster = onePanePerSession(panes);
  assert.equal(roster.length, 2);
  const names = roster.map((p) => p.name).sort();
  assert.deepEqual(names, ['yara', 'zeta']);

  // ⚠️ And the survivor is the pane actually running Claude, not merely the
  // first one listed. Picking by order would hand the agent's card a shell's
  // target, which `isAgentPane` then refuses — taking the feature away from a
  // perfectly healthy agent because somebody split its window.
  const zeta = roster.find((p) => p.name === 'zeta');
  assert.equal(zeta.target, 'zeta-discord:0.0');
  assert.equal(isAgentPane(zeta), true);
});

test('the agent pane wins even when the shell is listed first', () => {
  // Order-independence, stated separately because the previous test would pass
  // for the wrong reason if the choice were "first wins" and the agent happened
  // to be first.
  const roster = onePanePerSession(parsePanes([
    'zeta-discord\t0.0\tzsh\t0\t',
    'zeta-discord\t0.1\t2.1.212\t0\tWorking',
  ].join('\n')));
  assert.equal(roster.length, 1);
  assert.equal(roster[0].target, 'zeta-discord:0.1', 'the shell was chosen over the agent');
});

test('a session with no agent pane still appears, refused rather than hidden', () => {
  // The board must show a session it cannot vouch for rather than dropping it:
  // an agent that has crashed to a shell is exactly what someone needs to see.
  const roster = onePanePerSession(parsePanes('ghost-discord\t0.0\tzsh\t0\t'));
  assert.equal(roster.length, 1);
  assert.equal(isAgentPane(roster[0]), false);
});

test('snapshot itself never returns the same agent twice', () => {
  // ⚠️ Pins the WIRING, not the helper. `onePanePerSession` had three passing
  // tests and deleting its call from `snapshot()` left every one of them green:
  // each pane on this machine is already its own session, so the duplicate case
  // cannot be arranged against the real board and a test reading it can never
  // fail. That is the defect this whole branch keeps re-finding — the guard
  // covered, its one call site not — so the pane source is injectable and this
  // drives the real `snapshot()`.
  try {
    // ⚠️ Invented names, and the pane capture stubbed too. Driving this against
    // `angel-discord` meant shelling `tmux capture-pane` at a LIVE agent and
    // reading its real instruction file and transcript, in a file that
    // sandboxes neither root. Read-only, so nothing broke; still the wrong
    // shape, and the same "we believed we were sandboxed" assumption this
    // codebase has already been caught by once.
    setPaneSource(() => [
      'zeta-discord\t0.0\t2.1.212\t0\tWorking on something',
      'zeta-discord\t0.1\tzsh\t0\t',
      'zeta-discord\t0.2\tzsh\t0\t',
      'yara-discord\t0.0\tnode\t0\tIdle',
    ].join('\n'));
    setPaneCapture(() => 'Worked for 1m 02s\n> \n');

    const board = snapshot();
    const names = board.agents.map((a) => a.sessionName);
    assert.deepEqual(names.slice().sort(), ['yara', 'zeta']);
    assert.equal(new Set(names).size, names.length, 'the same agent appeared on the board twice');

    // The surviving card points at the pane running Claude, so the action it
    // offers goes where the card says it does.
    const zeta = board.agents.find((a) => a.sessionName === 'zeta');
    assert.equal(zeta.target, 'zeta-discord:0.0');
    assert.equal(zeta.isAgentPane, true);
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('kosmos#11061: a card stopped on the external imports question carries reason external_imports', () => {
  // As the #9701 test below: invented names and a stubbed capture. The promote gate reads this field off the card.
  try {
    setPaneSource(() => [
      'yara-discord\t0.0\t2.1.212\t0\tWorking',
      'wren-discord\t0.0\t2.1.212\t0\tIdle',
    ].join('\n'));
    setPaneCapture((t) => (String(t || '').startsWith('yara')
      ? 'Worked for 2m 10s\n' + EXTERNAL_IMPORTS_LIVE : 'Worked for 1m 02s\n> \n'));
    const board = snapshot();
    const yara = board.agents.find((a) => a.sessionName === 'yara');
    const wren = board.agents.find((a) => a.sessionName === 'wren');
    assert.ok(yara && wren, 'both cards are on the board');
    assert.equal(yara.state, STATE.NEEDS_YOU, 'control: the imports question was read (else this test proves nothing)');
    assert.equal(yara.reason, 'external_imports');
    assert.equal(wren.reason, null, 'control: an idle card has no code');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('#9701: every card carries reason (the trust prompt\'s code, null otherwise), so a reader can route on it', () => {
  // Invented names and a stubbed capture, as the test above. The release gate (tools/staging-agent-online-check.sh)
  // reads `reason` off this card; its presence, even as null, is how the gate knows this board sends codes.
  try {
    setPaneSource(() => [
      'xena-discord\t0.0\t2.1.212\t0\tWorking',
      'wren-discord\t0.0\t2.1.212\t0\tIdle',
    ].join('\n'));
    setPaneCapture((t) => (String(t || '').startsWith('xena')
      ? 'Worked for 2m 10s\n' + TRUST_DIALOG_LIVE : 'Worked for 1m 02s\n> \n'));
    const board = snapshot();
    const xena = board.agents.find((a) => a.sessionName === 'xena');
    const wren = board.agents.find((a) => a.sessionName === 'wren');
    assert.ok(xena && wren, 'both cards are on the board');
    assert.equal(xena.state, STATE.NEEDS_YOU, 'control: the trust dialog was read (else this test proves nothing)');
    assert.equal(xena.reason, 'trust_prompt');
    assert.ok('reason' in wren, 'a card with no code still carries the key');
    assert.equal(wren.reason, null);
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('an empty roster is a board with no agents, not a crash', () => {
  try {
    setPaneSource(() => '');
    setPaneCapture(() => '');
    const board = snapshot();
    assert.deepEqual(board.agents, []);
    assert.equal(board.counts.total, 0);
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('an agent that is not a Discord bot is still an agent', () => {
  // ⚠️ The roster used to require `/-discord$/` and nothing else, so a Claude
  // agent in a session called anything else was invisible to every check here:
  // not restartable, not typeable, effectively unmanaged.
  //
  // That is not an inconvenience, it is a contradiction of the product's own
  // second paragraph ("Not Discord as the surface"), and it is why the install
  // instructions grew a Discord developer-portal step. Reinstating the suffix
  // requirement fails this test.
  const [plain] = parsePanes('research\t0.0\t2.1.212\t0\tSummarising');
  assert.equal(isFleetSession(plain), true, 'a Claude agent was rejected for its session name');
  assert.equal(isAgentSession(plain), true);
  assert.equal(isAgentPane(plain), true, 'a real agent could not be typed into');
});

test('a bare node pane is NOT claimed without the session convention', () => {
  // ⚠️ The one command that cannot be trusted on its own. An npm-global Claude
  // install fronts as `node`, and so does every dev server, REPL and build
  // watcher on the machine. Adding `node` to the process arm would make
  // `/clear` typeable into a webpack watcher — the exact hazard these checks
  // exist for — so it is claimed only via the session name.
  const [dev] = parsePanes('devserver\t0.0\tnode\t0\tvite');
  assert.equal(isFleetSession(dev), false, 'a dev server was claimed as an agent');
  assert.equal(isAgentPane(dev), false);

  // With the convention, it is ours: this is what an npm-global install looks
  // like on this fleet.
  const [npmAgent] = parsePanes('writer-discord\t0.0\tnode\t0\tWriting');
  assert.equal(isAgentSession(npmAgent), true);
  assert.equal(isAgentPane(npmAgent), true);
});

test('both arms are load-bearing: neither alone covers the cases', () => {
  // ⚠️ Pins WHY there are two arms rather than one, because each looks
  // redundant next to the other and deleting either passes a casual read.
  //
  // Drop the NAME arm and a crashed agent stops being ours — its pane is a
  // shell, there is no Claude process to see, and restart is the entire reason
  // to care about it.
  const [crashed] = parsePanes('kappa-discord\t0.0\tzsh\t0\t');
  assert.equal(isFleetSession(crashed), true, 'a crashed agent lost its Restart button');
  assert.equal(isAgentSession(crashed), false, 'a shell was reported as a running agent');

  // Drop the PROCESS arm and the Discord coupling comes straight back.
  const [native] = parsePanes('research\t0.0\t2.1.212\t0\tx');
  assert.equal(isFleetSession(native), true);

  // And neither arm claims something that is plainly not ours.
  const [stranger] = parsePanes('kappa\t0.0\tzsh\t0\t');
  assert.equal(isFleetSession(stranger), false);
});

test('#2192: a running native-codex agent is a live agent session and is typeable', () => {
  // A Kosmos-created OpenAI agent runs the managed NATIVE codex binary (a
  // Mach-O executable), so its pane fronts as `codex` (not `node`, which is
  // only what the homebrew npm launcher fronts as). The board's detection was
  // Claude-only, so this pane read as NOT a running agent: the creation watch
  // showed "nothing is running under that name yet" and the pane could render
  // but not be typed into. Fixture: the fresh-install claim shape (session ==
  // name, `@kosmos_agent` claim set, `@kosmos_runner` codex), pane running.
  const [codexAgent] = parsePanes('openaibot\t0.0\tcodex\t0\topenaibot\tcodex\t');
  assert.equal(isFleetSession(codexAgent), true);
  assert.equal(isAgentSession(codexAgent), true, 'a running native codex agent was invisible to the board');
  assert.equal(isAgentPane(codexAgent), true, 'a running codex agent could not be typed into');
});

test('#2192: a crashed codex agent stays restartable but is NOT a running session', () => {
  // THE DISCRIMINATOR. The fix keys on the COMMAND, not on `@kosmos_runner`.
  // `@kosmos_runner` is a session marker that SURVIVES a crash back to a shell,
  // so a crashed codex agent still carries `runner:'codex'` while its command
  // has fallen to a shell. It must classify exactly like a crashed Claude
  // agent: fleet (restartable) but not a running agent session. Had the fix
  // keyed on the runner marker, this control would go green and a dead agent
  // would read as running.
  const [crashed] = parsePanes('openaibot\t0.0\tzsh\t0\topenaibot\tcodex\t');
  assert.equal(crashed.runner, 'codex', 'the runner marker persists past the crash');
  assert.equal(isFleetSession(crashed), true, 'a crashed codex agent lost its Restart button');
  assert.equal(isAgentSession(crashed), false, 'a crashed shell was reported as a running codex agent');
  assert.equal(isAgentPane(crashed), false, 'a dead codex shell would have been typed into');
});

test('#2192: a running native-codex pane wins over a crashed shell sibling', () => {
  // The rank half. `codex`/`codex.exe` is unambiguous exactly like `claude`, so
  // a running native-codex pane must reach RANK_NAMED_RUNNING and outrank a
  // crashed shell in its own session, the codex parallel of "the agent pane
  // wins even when the shell is listed first". Left at RANK_NAMED_LEGACY the
  // codex pane (2) would LOSE the tie to the shell at RANK_NAMED_CRASHED (1).
  // The shell is listed first, the order in which a wrong tie picks it.
  const roster = onePanePerSession(parsePanes([
    'openaibot\t0.0\tzsh\t0\topenaibot\tcodex\t',   // crashed shell, listed first
    'openaibot\t0.1\tcodex\t0\topenaibot\tcodex\t', // the running codex agent
  ].join('\n')));
  assert.equal(roster.length, 1, 'the split panes collapse to one agent name');
  assert.equal(roster[0].target, 'openaibot:0.1', 'the crashed shell was chosen over the running codex agent');
  assert.equal(isAgentPane(roster[0]), true);
});

test('#3953: a running Grok agent on a Mac is a live agent session, so the board sees it come up', () => {
  // Josh's first Grok agent (0.6.96) ran and the create screen still said "has not come up": the managed
  // Mac install is a `grok` symlink to `pkg/bin/grok-native`, tmux names the pane after the target, and
  // isAgentSession had no Grok arm. Command measured with grok 1.0.41 in a real tmux pane: `grok-native`.
  for (const command of ['grok-native', 'grok']) {
    const [grokAgent] = parsePanes(`elon\t0.0\t${command}\t0\telon\tgrok\t`);
    assert.equal(isFleetSession(grokAgent), true);
    assert.equal(isAgentSession(grokAgent), true, `a running Grok agent (${command}) was invisible to the board`);
    assert.equal(isAgentPane(grokAgent), true, `a running Grok agent (${command}) could not be typed into`);
  }
});

test('#3939: a Meta Muse pane (Kosmos\'s front under node) keeps its runner, is typeable, and is never read as Claude', () => {
  const [up] = parsePanes('muse-kid\t0.0\tnode\t0\tmuse-kid\tmuse\t');
  assert.equal(up.runner, 'muse', 'the muse runner tag was dropped at the parse, so the pane read as Claude');
  assert.equal(isAgentSession(up), true);
  assert.equal(isAgentPane(up), true, 'a running Muse agent could not be typed into');
  const live = classify(up, 'Meta Muse, run by Kosmos.\n> ');
  assert.equal(live.state, 'unknown', 'a live Muse agent read as ' + live.state);
  assert.match(live.because, /Muse/);
  const [crashed] = parsePanes('muse-kid\t0.0\tzsh\t0\tmuse-kid\tmuse\t');
  assert.equal(crashed.runner, 'muse');
  const down = classify(crashed, '$ ');
  assert.equal(down.state, 'stopped');
  assert.match(down.because, /Muse is not running/);
  // CONTROL: the same node pane with no runner tag is still read the Claude way, not as Muse.
  const [plain] = parsePanes('muse-kid\t0.0\tnode\t0\tmuse-kid\t\t');
  assert.equal(plain.runner, '');
  assert.doesNotMatch(classify(plain, '> ').because || '', /Muse/);
});

test('#3939: the pane sweep never reads a Claude transcript for a Muse pane (SOURCE pin, as #4039 pins agy)', () => {
  /* The sweep needs a live pane to drive, which no fixture here provides, so the routing is pinned in source. */
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'status.js'), 'utf8');
  // #5959 slice 2: the predicate lives in paneObservedKinds, which the sweep reads as isMusePane.
  assert.match(src, /muse: pane\.runner === 'muse',/);
  assert.match(src, /const isMusePane = kinds\.muse;/);
  // #4416: the model is chosen per runner; a Muse pane has its own arm before the Claude reader, which only the last arm
  // reaches. #4603 N12: that arm reads the model the Muse front kept (museSess), still never the Claude transcript.
  assert.match(src, /: isMusePane \? \{ model: sessModel\(museSess\) \}/, 'a Muse pane reaches the Claude model reader');
  assert.match(src, /: isCodexPane \? \{ model: sessModel\(codexSess\) \}\n\s+: readModel\(pane\.name, pane\.session\);/, 'the Claude reader is no longer the last arm');
  assert.match(src, /: isMusePane \? \{ tokens: null, percent: null, confidence: CONFIDENCE\.NONE, notYet: false, because: 'Kosmos does not read how full Muse/,
    'a Muse pane reaches the Claude context reader');
  assert.match(src, /!isAgyPane && !isMusePane\) \{/, 'a Muse pane reaches the Claude account observation');
});

test('#3953: a crashed Grok agent stays restartable but is NOT a running session, and a stray grok is not ours', () => {
  const [crashed] = parsePanes('elon\t0.0\tzsh\t0\telon\tgrok\t');
  assert.equal(crashed.runner, 'grok');
  assert.equal(isFleetSession(crashed), true, 'a crashed Grok agent lost its Restart button');
  assert.equal(isAgentSession(crashed), false, 'a crashed shell was reported as a running Grok agent');
  // A person running grok by hand in their own session: not claimed, so never an agent session.
  const [stray] = parsePanes('scratch\t0.0\tgrok-native\t0\t\t\t');
  assert.equal(isAgentSession(stray), false, 'an unclaimed grok pane was claimed as a Kosmos agent');
});

test('#3953: a Grok-tagged pane not running grok is stopped in Grok words, and real Grok screens read honestly', () => {
  const st = require('./status');
  // Tagged grok, but the command is not grok: stopped, and the sentence names Grok, not Claude.
  for (const command of ['node', 'zsh', '2.1.283']) {
    const [p] = parsePanes(`elon\t0.0\t${command}\t0\telon\tgrok\t`);
    const c = st.classify(p, '');
    assert.equal(c.state, 'stopped', `a grok-tagged pane running ${command} did not read stopped`);
    assert.equal(c.because, 'Grok is not running for this one');
  }
  // Two screens captured from grok 1.0.41 in a real tmux pane (the idle prompt on a subscription sign-in, and
  // the device sign-in screen). Grok screens reach the Claude screen read now; neither may read as a sign-in
  // failure, a question for the person, or stopped.
  const idle = [
    '               New worktree                                 ctrl+w',
    '               Resume session                               ctrl+r',
    '  Help improve Grok                                         [Opt out] [Opt in]',
    '  Off by default. Opt-in to allow SpaceXAI to retain coding',
    '  ╭──────────╮',
    '  │ ❯                                                                        │',
    '  ╰───── Grok 4.7 (high) · always-approve ─╯',
    '                                                   Grok Build  1.0.41 [stable]',
  ].join('\n');
  const signin = [
    '                  Approve in your browser to finish signing in.',
    '                                    FCFR-36Y6',
    '                     Make sure your browser shows this code.',
    '                             Waiting for approval...',
    '                                  ctrl+q  quit',
  ].join('\n');
  const [running] = parsePanes('elon\t0.0\tgrok-native\t0\telon\tgrok\t');
  for (const [what, screen] of [['idle', idle], ['sign-in', signin]]) {
    const c = st.classify(running, screen);
    assert.ok(!['stopped', 'auth_failed', 'needs_you'].includes(c.state), `the ${what} Grok screen read ${c.state}: ${c.because}`);
  }
});

test('#3953: a running Grok pane wins over a crashed shell sibling', () => {
  const roster = onePanePerSession(parsePanes([
    'elon\t0.0\tzsh\t0\telon\tgrok\t',
    'elon\t0.1\tgrok-native\t0\telon\tgrok\t',
  ].join('\n')));
  assert.equal(roster.length, 1);
  assert.equal(roster[0].target, 'elon:0.1', 'the crashed shell was chosen over the running Grok agent');
});

/* ─────────────────────────────────────────────────────────────────────────────
 * Two wrong-agent ties introduced by removing the Discord coupling.
 *
 * ⚠️ Both are name collisions where BOTH panes reached the same rank, so the
 * winner fell through to pane index. Every pre-existing collision test used
 * `zsh` for the impostor, which never reaches the tiers that tied — so the
 * suite was green while the dangerous case was untested. The impostor is listed
 * FIRST in each, because that is the order tmux produces and the order in which
 * a tie picks the wrong pane.
 * ────────────────────────────────────────────────────────────────────────── */

test('a name-colliding session that is ITSELF running Claude does not take over the real agent', () => {
  // `tmux new -s mikey` + a Claude session in it. The process arm of
  // `isFleetSession` makes this pane look like an agent, and the real agent is
  // `mikey-discord`. Both strip to the name `mikey`.
  const panes = parsePanes([
    'mikey\t0.0\t2.1.212\t0\t',           // impostor, listed first
    'mikey-discord\t0.0\t2.1.212\t0\t',   // the real agent
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1, 'the two sessions collapse to one agent name');
  assert.equal(
    kept[0].target, 'mikey-discord:0.0',
    'the impostor won the tie, so keystrokes go to a stranger while the '
    + "commitments and the tombstone are the REAL agent's",
  );
});

test('a crashed agent still beats a stranger that is running Claude', () => {
  // The strongest form of the same rule, and the one that says WHY the name
  // outranks the process: `omega-discord` has fallen back to a shell, so there
  // is no Claude in it at all. It is still ours, and restart is the entire
  // reason to care about it. The stranger's Claude is somebody else's.
  const panes = parsePanes([
    'omega\t0.0\t2.1.212\t0\t',   // stranger running Claude, listed first
    'omega-discord\t0.0\t-zsh\t0\t', // ours, crashed
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(
    kept[0].target, 'omega-discord:0.0',
    'a stranger running Claude outranked our own crashed agent — restart would '
    + 'then act on the stranger, and the crashed agent is the case restart exists for',
  );
});

test('inside our own session, a bare `node` pane does not outrank the real Claude pane', () => {
  // `isAgentSession` accepts `node` because an npm-global Claude install fronts
  // as it — but so does a build watcher in a split. Ranking them equal let pane
  // 0.0 win, and `/clear` plus a bare Enter typed into `node` is EXECUTED
  // rather than read as a slash command.
  const panes = parsePanes([
    'zeta-discord\t0.0\tnode\t0\t',      // build watcher in a split, listed first
    'zeta-discord\t0.1\t2.1.212\t0\t',   // the actual agent
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(
    kept[0].target, 'zeta-discord:0.1',
    'a node process outranked the unambiguous Claude pane in the same session',
  );
});

test('an agent that is not a Discord bot is still ranked and still wins its own name', () => {
  // ⚠️ Guards the fix against over-correcting. The point of the process arm was
  // to stop requiring `-discord`; if the rank change quietly re-coupled to it,
  // this fails. A non-Discord agent alone under its name must still be the card.
  const panes = parsePanes('solo\t0.0\t2.1.212\t0\t');
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(kept[0].target, 'solo:0.0');
  assert.equal(isFleetSession(kept[0]), true, 'the Discord coupling came back');
  assert.equal(isAgentSession(kept[0]), true);
});

test('a crashed agent is not hidden by an unrelated node pane in its own session', () => {
  // ⚠️ The failure: an agent crashes back to a shell in a session that also
  // runs a build watcher. `node` used to outrank the crashed shell, so the
  // watcher became the card — the board reported "we cannot tell" instead of
  // "not running", hiding the crash on the one card whose Restart button exists
  // for it. And `classify` on a watcher can match an idle marker, at which
  // point `/clear` plus a bare Enter go into a `node` process, which EXECUTES
  // the text rather than reading it as a slash command.
  //
  // The watcher is listed FIRST because that is the order tmux produces and the
  // order in which the old ranking picked wrong.
  const panes = parsePanes([
    'zeta-discord\t0.0\tnode\t0\tbuild finished in 1.2s',
    'zeta-discord\t0.1\t-zsh\t0\t',
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(kept[0].target, 'zeta-discord:0.1',
    'a node pane won the name over the agent’s own crashed shell, so the board '
    + 'shows the watcher’s state instead of the crash');
  assert.equal(isAgentPane(kept[0]), false,
    'the crashed pane classified as typeable, so /clear could be sent into it');
});

test('a live Claude pane still beats both a shell and a node pane', () => {
  // ⚠️ Guards the swap against over-correcting. Reordering the two lower tiers
  // must not let a crashed shell outrank the agent that is actually running.
  const panes = parsePanes([
    'zeta-discord\t0.0\t-zsh\t0\t',
    'zeta-discord\t0.1\tnode\t0\t',
    'zeta-discord\t0.2\t2.1.212\t0\tSummarising',
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(kept[0].target, 'zeta-discord:0.2',
    'the real Claude pane lost to a shell or a watcher in its own session');
  assert.equal(isAgentPane(kept[0]), true);
});

test('a crashed agent is reported stopped, not scraped off whatever replaced it', () => {
  // ⚠️ TWO definitions of "a Claude process is running here" lived here, and the
  // looser one decided what the board asserted. `classify` asked a DENYLIST of
  // six shell names while `isAgentSession` asked an ALLOWLIST — so an editor, a
  // REPL, an ssh session, and `-zsh` (a LOGIN shell, absent from the denylist
  // despite this file using it as the crashed case two tests up) all counted as
  // Claude running.
  //
  // The consequence: a crashed agent whose remaining pane is `vim` won its name
  // in `rank`, and `classify` then read that editor's SCREEN. A buffer holding
  // the word "Worked for" made the card `idle`. "Do you want to proceed" made
  // it `needs_you`. The board reported a healthy state for a dead agent, on the
  // one card whose Restart button exists for that case.
  //
  // The text below is exactly what would have produced a false healthy reading.
  const healthyLooking = 'Worked for 2m 14s\n> \n';

  for (const command of ['vim', '-zsh', 'ssh', 'python3', 'less', 'man']) {
    const r = classify({ ...pane(), command }, healthyLooking);
    assert.equal(r.state, STATE.STOPPED,
      `a pane running ${command} was classified from its screen text instead of `
      + 'being reported as having no Claude in it');
    assert.equal(r.confidence, CONFIDENCE.STRUCTURED);
  }

  // ⚠️ And the npm-global case still reads as running, or this fix would take
  // the feature away from every agent on an npm install.
  for (const command of ['2.1.212', 'node', 'claude']) {
    const r = classify({ ...pane(), command }, healthyLooking);
    assert.notEqual(r.state, STATE.STOPPED,
      `a pane running ${command} was reported stopped, but that is Claude`);
  }
});

test('a pane running literally `claude` is not out-ranked by a shell', () => {
  // ⚠️ The over-correction. Demoting `node` below a crashed shell was right —
  // a build watcher must not hide a crash — but the first version demoted the
  // whole legacy set with it, and `claude` is not ambiguous the way `node` is.
  // Measured then: this exact pair picked the SHELL, so a healthy agent on a
  // legacy install was reported dead and Clear and Compact were refused for it,
  // while `classify` reported the same command as running. One fact, two
  // answers, in the two functions this file had just unified.
  for (const command of ['claude', 'claude.exe']) {
    const panes = parsePanes([
      `zeta-discord\t0.0\t-zsh\t0\t`,
      `zeta-discord\t0.1\t${command}\t0\tSummarising`,
    ].join('\n'));
    const kept = onePanePerSession(panes);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].target, 'zeta-discord:0.1',
      `a shell out-ranked a pane running ${command}, so a live agent reads as dead`);
    assert.equal(isAgentPane(kept[0]), true);
  }

  // ⚠️ And `node` stays demoted, or this fix undoes the one it is correcting.
  const withNode = parsePanes([
    'zeta-discord\t0.0\tnode\t0\tbuild finished',
    'zeta-discord\t0.1\t-zsh\t0\t',
  ].join('\n'));
  assert.equal(onePanePerSession(withNode)[0].target, 'zeta-discord:0.1',
    'node stopped being treated as ambiguous, so a watcher can hide a crash again');
});

// ─────────────────────────────────────────────────────────────────────────────
// The two failures found by splitting this branch out, and four guards that
// were shipping with no test behind them.
// ─────────────────────────────────────────────────────────────────────────────

test('a pane we cannot tie to a name does not borrow that agent’s identity', () => {
  // ⚠️ Measured with the real `claudebot-discord` absent and a stranger's
  // `tmux new -s claudebot` running Claude: the card came back named
  // "Splinter", role "Project Manager", with the REAL agent's model and a 24%
  // context ring at STRUCTURED confidence — all read out of that name's
  // registry file — while the state and target were the stranger's.
  //
  // Publishing `isNamedOurs` and leaving another branch to honour it is not
  // enough: this module is what asserts the identity, so this module has to
  // stop asserting it.
  // ⚠️ The first version of this test named a REAL agent on this machine
  // (`claudebot`), so it only failed where that agent's registry entry and
  // transcript happen to exist. On a clean checkout or in CI the assertions
  // were VACUOUSLY TRUE — the gate they exist to pin was unpinned everywhere it
  // mattered, and the mutation test passed only because this laptop is the
  // machine the fleet runs on. That is the same live-agent-read trap this file
  // condemns twice elsewhere.
  //
  // So: compare an UNTIED pane against a TIED one with the same name shape, in
  // one snapshot. The tied card is the control — if identity reads stop working
  // altogether the control fails, and if the gate is removed the untied card
  // starts matching it. Neither depends on which agents exist here.
  // ⚠️ SEEDED, and this is what makes the assertions below mean anything. The
  // previous version used a name with no worker file anywhere, so `role: null`
  // and `nameDerived: false` were what you got with the gate DELETED too —
  // seven of its eight assertions were vacuous, and it survived mutation only
  // because `readProfile` happens to return `{}` rather than `null`. A test for
  // a gate has to be run against data the gate is stopping it from reading.
  seedWorker('ghostly', 'You are **Ghostly** (Ghostly Bridge), the archive worker.\n');
  const registryFile = seedRegistryAndAvatar('ghostly');

  setPaneSource(() => [
    'ghostly-discord\t0.0\t2.1.212\t0\tthe real one',
    'ghostly\t0.0\t2.1.212\t0\tstranger doing something else',
  ].join('\n'));
  setPaneCapture(() => 'Worked for 2m 14s\n> \n');
  try {
    const agents = snapshot().agents;
    // Both strip to the same NAME, so the roster collapses them and the tied
    // pane must win — that is `rank`, and it is pinned separately.
    const [card] = agents;
    assert.equal(agents.length, 1, 'the two sessions did not collapse to one name');
    assert.equal(card.isNamedOurs, true, 'the tied pane lost its own name to the stranger');
    assert.equal(card.target, 'ghostly-discord:0.0');
    // ⚠️ The CONTROL, and the previous version described one without
    // implementing it. If identity reads stop working altogether, this fails
    // and the untied assertions below stop proving anything on their own.
    assert.equal(card.name, 'Ghostly', 'the tied pane did not read its own worker file');
    assert.equal(card.nameDerived, true);
    assert.equal(card.role, 'archive worker', 'the tied pane read no role');
    // ⚠️ The control has to prove the SEEDED data is reachable, or the untied
    // nulls below still mean nothing. Three gates were unpinned for exactly
    // this reason: their fixture had no registry entry and no avatar, so their
    // nulls were null either way.
    assert.equal(card.hasAvatar, true, 'the seeded avatar was not found, so the hasAvatar gate proves nothing');
    // #2698: the avatar version must travel with the RUNNING (pane) card, not
    // just hasAvatar -- the org chart keys its cache-busting URL on it, and a
    // missing/zero version there is exactly the running-agent staleness this fixes.
    assert.ok(card.avatarVer > 0, 'the tied pane card carried no avatar version, so the org avatar URL cannot bust its cache (#2698)');
    assert.ok(card.model, 'the seeded registry entry was not read, so the model gate proves nothing');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }

  // Now the stranger ALONE, which is the case the gate exists for: the real
  // agent is gone and only the impostor is left to win the name.
  setPaneSource(() => 'ghostly\t0.0\t2.1.212\t0\tstranger doing something else');
  setPaneCapture(() => 'Worked for 2m 14s\n> \n');
  try {
    const [card] = snapshot().agents;
    assert.ok(card, 'the stranger produced no card at all, which is a different bug');
    assert.equal(card.isNamedOurs, false, 'the fixture is not exercising the untied case');
    assert.equal(card.nameDerived, false,
      'an untied pane was given a display name derived from another agent’s files');
    assert.equal(card.role, null, 'an untied pane borrowed the real agent’s role');
    assert.equal(card.model, null, 'an untied pane borrowed the real agent’s model');
    assert.equal(card.modelName, null, 'an untied pane borrowed the real agent’s model name');
    assert.equal(card.context.percent, null,
      'an untied pane borrowed the real agent’s context ring');
    assert.equal(card.context.confidence, CONFIDENCE.NONE,
      'a borrowed context reading was published at real confidence');
    assert.equal(card.hasAvatar, false,
      'an untied pane rendered the real agent’s photograph');
    // #2698: gated exactly like hasAvatar -- an untied pane must not leak the
    // real agent's avatar version either (it would key a cache-buster on a
    // borrowed picture's mtime).
    assert.equal(card.avatarVer, 0,
      'an untied pane carried the real agent’s avatar version');
    // ⚠️ `registryFile` exists on disk for this name — that is the point. The
    // gate is what stops it being read, not its absence.
    assert.ok(fs.existsSync(registryFile), 'the fixture stopped seeding, so these nulls are vacuous again');
    assert.equal(card.profile, null,
      'an untied pane carried the real agent’s operator-set profile, which the '
      + 'detail panel prefers over the role field');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a session we know is not ours is never given a healthy state', () => {
  // ⚠️ `classify` consulted only `pane.command`, so a session this engine has
  // explicitly rejected still got a scraped state. Measured: a lone `devserver`
  // running `node` with a confirmation prompt on screen produced
  // `{state:'needs_you'}` and occupied the board's headline needs-you count — a
  // vite dev server rendered as an agent asking for help.
  //
  // This module's one rule, inverted: something we KNOW is not ours, reported
  // as something healthy.
  const notOurs = { name: 'devserver', session: 'devserver', target: 'devserver:0.0', command: 'node', title: 'vite' };

  /* 🔑 THE THIRD SCREEN IS A REAL LIMIT SENTENCE, NOT 'rate limit reached' (#1180).
     That string matched only `/rate limit/i`, a guess removed by #1180, so the row
     would still have PASSED while proving nothing: it could no longer produce the
     dangerous answer on ANY pane, recognised or not. A control that cannot fail is
     not a control. */
  for (const screen of ['Do you want to proceed? (y/N)\n', 'Worked for 3m 1s\n> \n',
                        "You've reached your Fable 5 limit. Run /usage-credits to continue.\n"]) {
    const r = classify(notOurs, screen);
    assert.equal(r.state, STATE.UNKNOWN,
      `a pane we do not recognise was classified as ${r.state} from its screen text`);
    assert.equal(r.confidence, CONFIDENCE.NONE);
  }

  // ⚠️ And a pane that IS ours still gets read, or this guard has eaten the
  // feature rather than fixed it.
  const ours = { ...notOurs, session: 'devserver-discord', command: '2.1.212' };
  assert.notEqual(classify(ours, 'Do you want to proceed? (y/N)\n').state, STATE.UNKNOWN);
});

test('an inferred agent with a split window still wins its own name', () => {
  // ⚠️ RANK_INFERRED had no test: replacing it with RANK_NONE left the suite
  // green, while a non-Discord agent with a second pane silently flipped to the
  // shell — reading as stopped and losing Clear and Compact. Every non-suffixed
  // fixture in this file was a single pane or paired against a `-discord`
  // session, so the tier the plan calls tier 3 was unpinned.
  const panes = parsePanes([
    'research\t0.0\t-zsh\t0\t',
    'research\t0.1\t2.1.212\t0\tSummarising',
  ].join('\n'));
  const kept = onePanePerSession(panes);

  assert.equal(kept.length, 1);
  assert.equal(kept[0].target, 'research:0.1',
    'a shell outranked the Claude pane in a non-Discord agent’s own session');
  assert.equal(isAgentPane(kept[0]), true);
});

test('a pane object that never went through the parser is not typeable', () => {
  // ⚠️ `isAgentPane` reads `inMode === '0'` as an ALLOWLIST precisely so a caller
  // holding a hand-built pane cannot get a permissive answer from a missing
  // field. The comment said so and nothing tested it: changing it to
  // `!== '1'` left the suite green.
  assert.equal(isAgentPane({ session: 'x-discord', command: '2.1.212' }), false,
    'a pane with no inMode was treated as safe to type into');
  assert.equal(isAgentPane({ session: 'x-discord', command: '2.1.212', inMode: '0' }), true);
});

test('a same-rank tie is broken by pane order, not by tmux’s listing order', () => {
  // ⚠️ `paneOrder` was entirely unpinned — replacing its body with `return 0`
  // left the suite green, because every collision fixture was decided by `rank`
  // before reaching the tie-break. A tie would then revert to "whatever tmux
  // listed first", which is the arbitrary pick the ladder exists to eliminate.
  assert.equal(paneOrder('0.1') > paneOrder('0.0'), true);
  assert.equal(paneOrder('1.0') > paneOrder('0.9'), true, 'window is not weighted above pane');
  assert.equal(paneOrder('10.0') > paneOrder('9.0'), true, 'window order is lexical, not numeric');

  // Two panes of the SAME rank in one session: both crashed shells.
  const panes = parsePanes([
    'zeta-discord\t0.2\t-zsh\t0\t',
    'zeta-discord\t0.1\t-zsh\t0\t',
  ].join('\n'));
  assert.equal(onePanePerSession(panes)[0].target, 'zeta-discord:0.1',
    'the later pane won a same-rank tie, so the winner depends on tmux’s order');
});

test('isNamedOurs is on the snapshot and means what the consumers think', () => {
  // ⚠️ Deleting the field from the snapshot left the suite green, and it is the
  // field a consumer written as `if (agent.isNamedOurs === false) refuse` reads
  // — so its absence would silently permit everything.
  setPaneSource(() => [
    'zeta-discord\t0.0\t2.1.212\t0\tworking',
    'solo\t0.0\t2.1.212\t0\tworking',
  ].join('\n'));
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const agents = snapshot().agents;
    const tied = agents.find((a) => a.sessionName === 'zeta');
    const inferred = agents.find((a) => a.sessionName === 'solo');
    assert.ok(tied && inferred, 'the fixture did not produce both shapes');
    assert.equal(tied.isNamedOurs, true);
    assert.equal(inferred.isNamedOurs, false);
    assert.equal(isNamedOurs({ session: 'x-discord' }), true, 'the function is not exported or not correct');
    assert.equal(isNamedOurs({ session: 'x' }), false);
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('an untied pane does not unlock the write routes for the name it borrowed', () => {
  // ⚠️ PRE-EXISTING and reachable on main today. `knownAgent` gates every write
  // route on `sessionName`, and the roster publishes an untied pane's raw
  // session name — so with the real `angel-discord` down, a stranger's
  // `tmux new -s angel` made `knownAgent('angel')` true and unlocked
  // `PUT /api/agent/angel/instructions`, which rewrites the CLAUDE.md the real
  // agent boots from. Also the avatar and profile routes, against the real
  // agent's stored data.
  //
  // Pinned here rather than in the server tests because the fact it depends on
  // is this module's: `isNamedOurs` must be on the snapshot and must be false
  // for a pane whose session name does not carry the suffix. Deleting the
  // `isNamedOurs === true` clause in `knownAgent` fails the server-side test;
  // deleting the field here fails this one.
  setPaneSource(() => 'angel\t0.0\t2.1.212\t0\tstranger');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const [card] = snapshot().agents;
    assert.equal(card.sessionName, 'angel',
      'the untied pane no longer publishes the borrowed name, which changes what '
      + 'knownAgent has to defend against');
    assert.equal(card.isNamedOurs, false,
      'the field knownAgent depends on is missing or wrong, so every write route '
      + 'is open to a session that merely shares an agent’s name');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a truncated tmux line is unknown, not a confident "stopped"', () => {
  // ⚠️ `command` defaulted to '', which reached `classify` as "not a Claude
  // command" and answered `stopped` at STRUCTURED confidence — a confident
  // structural claim about an agent, built from a field that was MISSING. The
  // `inMode` default three lines away explicitly refuses exactly this move, in
  // the same function, which is this codebase's most repeated defect: one fact
  // defended in one of the two places that decide it.
  const [truncated] = parsePanes('zeta-discord\t0.0');
  assert.equal(truncated.command, null, 'a missing command was given a value it did not have');

  const r = classify(truncated, 'Worked for 2m\n> \n');
  assert.equal(r.state, STATE.UNKNOWN,
    'a pane whose command tmux never reported was classified with confidence');
  assert.equal(r.confidence, CONFIDENCE.NONE);
});

test('a non-Discord agent still classifies to a real state', () => {
  // ⚠️ The `classify` gate is pinned in the loosening direction only: tightening
  // it from `isFleetSession` to `isNamedOurs` left every test green while making
  // every non-Discord agent report "this is not one of your agent sessions".
  // That is the coupling this branch exists to remove, reintroduced by a guard
  // added to fix a different problem.
  const research = { name: 'research', session: 'research', target: 'research:0.0', command: '2.1.212', inMode: '0', title: '' };
  const r = classify(research, 'Worked for 2m 14s\n> \n');
  assert.notEqual(r.state, STATE.UNKNOWN,
    'a non-Discord agent running Claude was refused a state, which re-couples '
    + 'the engine to the session-name convention this branch decoupled');
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
});

// ─────────────────────────────────────────────────────────────────────────────
// The claim: how Kosmos recognises an agent it created itself.
// ─────────────────────────────────────────────────────────────────────────────

test('a session Kosmos claimed is ours, without carrying a Discord name', () => {
  // ⚠️ The whole point. Before the claim, the ONLY evidence a pane belonged to
  // the name it is filed under was a `-discord` suffix — so an agent Kosmos
  // created came back anonymous and unwritable, because it has no reason to
  // carry a naming convention from our dev environment. The gate was right and
  // its only evidence was wrong.
  const claimed = { session: 'casey', name: 'casey', claim: 'casey' };
  assert.equal(isNamedOurs(claimed), true,
    'an agent Kosmos created is still not recognised as its own');

  // And it gets everything a suffixed agent gets.
  setPaneSource(() => 'casey\t0.0\t2.1.212\t0\tcasey\tworking');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const [card] = snapshot().agents;
    assert.equal(card.isNamedOurs, true, 'the claim did not survive into the snapshot');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a claim naming a DIFFERENT agent does not make a pane ours', () => {
  // ⚠️ Reading "has a claim" as "is ours" would rebuild the borrowed-name hole
  // out of new parts: a session carrying somebody else's claim would speak for
  // a name it has no relationship to. The claim must match the pane's own name.
  assert.equal(isNamedOurs({ session: 'casey', name: 'casey', claim: 'angel' }), false,
    'a pane claiming to be a different agent was treated as that agent');
  assert.equal(isNamedOurs({ session: 'casey', name: 'casey', claim: '' }), false);
  assert.equal(isNamedOurs({ session: 'casey', name: 'casey' }), false,
    'a pane with no claim at all was treated as claimed');
});

test('a stranger opening a session with the same name inherits no claim', () => {
  // ⚠️ The property that makes a tmux session option beat a file on disk: it
  // DIES WITH THE SESSION. Kosmos creates `casey` and claims it; that session
  // ends; someone else runs `tmux new -s casey`. A claims FILE would still be
  // sitting there naming `casey` as ours, and the stranger would inherit it.
  // The option does not survive, so the stranger's pane reports no claim.
  const kosmosMade = { session: 'casey', name: 'casey', claim: 'casey' };
  const strangerLater = { session: 'casey', name: 'casey', claim: '' };

  assert.equal(isNamedOurs(kosmosMade), true);
  assert.equal(isNamedOurs(strangerLater), false,
    'a session that merely reuses the name was treated as the agent Kosmos made');
});

test('the existing Discord fleet keeps working with no claim at all', () => {
  // ⚠️ The legacy arm is not decoration: thirteen agents on this machine carry
  // the suffix and no claim, and none of them may stop being recognised because
  // a new mechanism arrived.
  assert.equal(isNamedOurs({ session: 'angel-discord', name: 'angel', claim: '' }), true,
    'the existing fleet stopped being recognised');
  assert.equal(isNamedOurs({ session: 'angel-discord', name: 'angel' }), true);
});

test('every declared column reaches the parsed pane, not just the ones we remember', () => {
  // ⚠️ `PANE_COLUMNS` was introduced so the tmux format and the parser could not
  // drift apart. The drift moved one step downstream instead: the claim column
  // was declared, parsed into the intermediate object, and then **silently
  // dropped**, because the return statement builds its result by hand.
  //
  // The round-trip test did not catch it — it asserted the fields it already
  // knew about, which is precisely the shape of test that cannot notice a
  // missing one. This asserts the PROPERTY: whatever the column list says,
  // comes out.
  const values = {};
  PANE_COLUMNS.forEach(function (c, i) { values[c.key] = 'v' + i; });
  values.session = 'zeta-discord';
  values.pane = '0.0';
  /* #5333: a run's token instance is hex (as minted), and the parser keeps only hex, so it gets a hex value here
     and is still checked by VALUE below rather than excused as normalised. */
  values.tokenInstance = 'ab12cd34ef56';

  const line = PANE_COLUMNS.map((c) => values[c.key]).join('\t');
  const [got] = parsePanes(line);

  PANE_COLUMNS.forEach(function (c) {
    assert.ok(c.key in got,
      `the column '${c.key}' is declared in PANE_COLUMNS and never reaches the `
      + 'parsed pane, so everything downstream sees it as absent');
    // ⚠️ And the VALUE, not just the key. Asserting presence alone let a column
    // hardcoded to a constant (`claim: ''` rather than `raw.claim`) pass while
    // dropping what tmux actually said — a narrower version of the very defect
    // this test was written for. `session` and `pane` are excluded because the
    // parser deliberately transforms them (the suffix is stripped, the target
    // is composed), and `command`/`inMode` are normalised.
    /* `runner` joined the normalised set with #245: it is folded to the two
       words the classifier dispatches on ('codex' or empty-means-claude),
       so a truncated or hostile line cannot invent a runner. */
    if (['session', 'pane', 'command', 'inMode', 'runner'].includes(c.key)) return;
    assert.equal(got[c.key], values[c.key],
      `the column '${c.key}' reaches the parsed pane as a constant rather than `
      + 'as what tmux reported, so its value is silently dropped');
  });
});

test('an agent with no -discord session gets its model and its memory ring', () => {
  // ⚠️ THE LAST PIECE OF DISCORD COUPLING A USER COULD SEE. The registry entry
  // Claude writes is keyed on the SESSION name; this module reconstructed that
  // name by appending `-discord`, which is right for the existing fleet and
  // wrong for every agent Kosmos creates. Measured on a real agent created
  // through the product: name and role read correctly, then `model unknown` and
  // a dashed memory ring, permanently, with `kosmos-demo_0.0.json` sitting in
  // the registry directory being asked for under a name it does not have.
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const dir = nodePath.join(root, 'agent-registry');
  fs.mkdirSync(dir, { recursive: true });
  const entry = nodePath.join(dir, 'made-here_0.0.json');
  fs.writeFileSync(entry, JSON.stringify({
    session_name: 'made-here',
    session_id: 'sess-made-here',
    cwd: '/somewhere',
  }), 'utf8');

  const projects = nodePath.join(root, 'projects', 'made-here');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-made-here.jsonl'),
    JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } } }) + '\n', 'utf8');

  // A session with no suffix, carrying Kosmos's claim: exactly what the product
  // creates.
  setPaneSource(() => 'made-here\t0.0\t2.1.227\t0\tmade-here\t✳ Claude Code');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === 'made-here');
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.isNamedOurs, true, 'the claim is not being read, so this tests the wrong thing');
    assert.equal(card.model, 'claude-opus-5',
      'a created agent still shows no model, so its card reads "model unknown" forever');
    assert.ok(card.context.percent !== null,
      'a created agent still has an unknowable memory ring');

    // ⚠️ THE CONTROL. Without the entry those two must go back to null —
    // otherwise they are being satisfied by something other than the fix and
    // the assertions above prove nothing.
    fs.rmSync(entry);
    const blind = snapshot().agents.find((a) => a.sessionName === 'made-here');
    assert.equal(blind.model, null, 'a model appeared with no registry entry to read it from');
    assert.equal(blind.context.percent, null, 'a memory reading appeared from nowhere');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a registry entry naming a different agent is not read for this one', () => {
  // ⚠️ Trying a second filename widened what this resolver will open, so it now
  // checks the entry rather than trusting its name. A file called `borrowed`
  // holding somebody else's session id would otherwise produce confident
  // numbers about the wrong conversation — the precise failure the resolution
  // path was built to avoid, reintroduced by the fix for the previous one.
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const dir = nodePath.join(root, 'agent-registry');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'borrowed_0.0.json'), JSON.stringify({
    session_name: 'somebody-else',
    session_id: 'sess-made-here',
  }), 'utf8');

  const projects = nodePath.join(root, 'projects', 'made-here');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-made-here.jsonl'),
    JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } } }) + '\n', 'utf8');

  setPaneSource(() => 'borrowed\t0.0\t2.1.227\t0\tborrowed\t✳ Claude Code');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === 'borrowed');
    assert.equal(card.isNamedOurs, true, 'the fixture is not exercising a tied card');
    assert.equal(card.model, null,
      "another agent's transcript was read because the file was named for this one");
    assert.equal(card.context.percent, null, "another agent's memory was reported as this one's");
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('the bundled tmux\'s serverless voice reads as a clean machine, and ONLY with no socket on disk (#224 find)', { skip: SKIP_TMUX_UID }, () => {
  /* 🛑 EVERY FRESH INSTALL 500ED until this branch: the shipped 3.5a says
     "server exited unexpectedly" where the engine matched only 3.6\'s
     "no server running", so the first-run machine this product installs
     onto read as unreadable. The same words are ALSO the version wall (a
     live newer server our client cannot read), so the pin is the PAIR:
     the words with no socket are the empty machine, the words with a
     socket present stay the refusal, and only the socket separates them.
     Both wordings measured 2026-08-23 against the shipped bundle. */
  const status = require('./status');
  const sockDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'tsock-'));
  const prev = process.env.TMUX_TMPDIR;
  process.env.TMUX_TMPDIR = sockDir;
  try {
    const said = { ran: true, status: 1, err: 'server exited unexpectedly' };
    assert.equal(status.tmuxSaidNoServer(said), true,
      'the shipped tmux\'s serverless voice still reads as unreadable, so every fresh install shows a broken board');
    /* The other state behind the same words: a socket exists (somebody\'s
       live server), and claiming empty would hide their agents, the
       catastrophic conversion this module names. */
    fs.mkdirSync(nodePath.join(sockDir, 'tmux-' + process.getuid()), { recursive: true });
    fs.writeFileSync(nodePath.join(sockDir, 'tmux-' + process.getuid(), 'default'), '');
    assert.equal(status.tmuxSaidNoServer(said), false,
      'a live server our tmux cannot read was reported as an empty machine, which hides every agent on an adopt machine');
    /* And an UNREADABLE socket dir is could-not-check, never absence: the
       existsSync form returned false on EACCES and stamped clean-machine
       over a hidden live server. ENOENT-only, like jobMissing. */
    fs.chmodSync(nodePath.join(sockDir, 'tmux-' + process.getuid()), 0o000);
    try {
      assert.equal(status.tmuxSaidNoServer(said), false,
        'an unreadable socket directory was read as evidence of absence, the EACCES-stamps-history failure again');
    } finally {
      fs.chmodSync(nodePath.join(sockDir, 'tmux-' + process.getuid()), 0o700);
    }
  } finally {
    if (prev === undefined) delete process.env.TMUX_TMPDIR; else process.env.TMUX_TMPDIR = prev;
    // kosmos#5334: not tmpscope here (a longer temp path would push tmux's socket past the OS's length limit).
    fs.rmSync(sockDir, { recursive: true, force: true });
  }
});

test('a Fable session mid-turn is working, not idle: the spinner line is keyed on structure (#369)', () => {
  /* 🛑 MEASURED 2026-08-23 on the live fleet, which read "0 Working, 14
     Idle" while two agents were mid-turn. The current Claude Code spinner
     line carries no "esc to interrupt" (the old phrase the rule above this
     one keys on), and its gerund rotates through a large vocabulary, so the
     ⏵⏵ footer below it won the classification and busy agents read idle.
     The lines here are VERBATIM captures, not paraphrases. */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.227', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');

  for (const line of [
    '· Improvising… (35s · ↓ 1.5k tokens · thought for 8s)',
    '· Canoodling… (4h 39m 45s · ↓ 673.5k tokens)',
  ]) {
    const got = classify(pane, line + footer);
    assert.equal(got.state, 'working', 'a mid-turn spinner line was outranked by the footer: ' + line);
    assert.match(got.because, /mid-task/);
  }

  /* The finished line is PAST tense with no timer parens, and two of the
     verbs are absent from the enumerated finished-list above this rule,
     which is the vocabulary trap the structural key avoids: these must NOT
     read as working, and the footer then honestly says idle. */
  for (const line of ['✳ Cooked for 1m 33s', '✳ Crunched for 1m 4s']) {
    const got = classify(pane, line + footer);
    assert.notEqual(got.state, 'working', 'a finished line read as working: ' + line);
    assert.equal(got.state, 'idle');
  }

  /* CONTROL: the footer alone still reads idle, so the working assertions
     above are the spinner line being recognised, not the fixture leaking. */
  assert.equal(classify(pane, footer).state, 'idle');

  /* Blocked beats busy, pinned rather than left to source position: a pane
     mid-turn that draws a permission prompt (the spinner line still in the
     tail) is an agent that CANNOT proceed, and a reorder grouping the
     working rules above needs_you would pass everything else here. */
  const asking = classify(pane,
    '· Improvising… (35s · ↓ 1.5k tokens)\n\nDo you want to proceed?\n❯ 1. Yes\n  2. No' + footer);
  assert.equal(asking.state, 'needs_you',
    'a mid-turn permission prompt was outranked by the spinner line, so a blocked agent reads busy');

  /* An agent NARRATING progress in its own output must not read as the
     UI's spinner: word prefixes, numerals, markdown bullets and box-drawing
     wrap are all outside the enumerated frame class. */
  for (const echo of ['1. Deploying… (30s · staging)', 'npm Loading… (5s · warm)',
    '- Deploying… (30s · staging)', '> Fetching… (12s · retry)', '│ Improvising… (35s · x)']) {
    assert.equal(classify(pane, echo + footer).state, 'idle',
      'an agent narrating its own progress read as working: ' + echo);
  }

  /* The * frame is a REAL spinner frame as well as a markdown bullet, and
     it stays in the class: a poll sampling that frame must not read idle. */
  assert.equal(classify(pane, '* Baking… (3s · ↓ 0.2k tokens)' + footer).state, 'working');

  /* ⏺ is NOT a frame: it is the bullet on every line the agent itself
     writes, so an echoed progress line under it is narration, and a
     finished pane whose last reply carries the shape must stay idle. An
     earlier draft had ⏺ in the class and nothing caught it. */
  assert.equal(classify(pane, '⏺ Waiting… (10s · retry)' + footer).state, 'idle',
    'the agent-reply bullet read as the UI spinner, the narration hole reopened');

  /* A narrow pane can wrap the spinner line between gerund and timer. The
     state still reads working, and the evidence contract holds: something
     is shown, not null, exactly when panes are narrow. */
  for (const [label, text] of [
    ['gerund-to-paren', '· Improvising…\n(35s · ↓ 1.5k tokens)'],
    ['inside the timer', '· Canoodling… (4h\n39m 45s · ↓ 673.5k tokens)'],
    ['after the seconds', '· Improvising… (35s ·\n↓ 1.5k tokens)'],
  ]) {
    const w = classify(pane, text + footer);
    assert.equal(w.state, 'working', 'a spinner line wrapped ' + label + ' fell to the footer idle rule');
    assert.ok(w.evidence && !/[·(]\s*$/.test(w.evidence),
      'the ' + label + ' wrap produced evidence ending in a dangling cut: ' + w.evidence);
  }
  const wrapped = classify(pane, '· Improvising…\n(35s · ↓ 1.5k tokens)' + footer);
  assert.equal(wrapped.evidence, '· Improvising… (35s · ↓ 1.5k tokens)',
    'the wrapped-line evidence is not the whole joined region, so the card shows a dangling fragment');

  /* A capture clipped mid-redraw has NO close paren; the region must not
     scan onward until some unrelated line's paren (the footer carries one)
     is pasted into a product surface. The cut wears the truncation marker
     so it is visibly a cut. */
  const clipped = classify(pane, '· Improvising… (35s ·' + footer);
  assert.equal(clipped.state, 'working');
  assert.ok(/…$/.test(clipped.evidence), 'a clipped capture is not marked as cut: ' + clipped.evidence);
  assert.ok(!/bypass permissions/.test(clipped.evidence),
    'the footer leaked into evidence through an unbounded close-paren scan');

  /* A gerund may legally contain parens; the close is searched from the
     TIMER'S opening paren, so the evidence is the whole line, not a cut
     at the gerund's own close. */
  const parenGerund = classify(pane, '· (Re)connecting… (35s · x)' + footer);
  assert.equal(parenGerund.state, 'working');
  assert.equal(parenGerund.evidence, '· (Re)connecting… (35s · x)');

  /* The * frame keeps its glyph in evidence: the one frame whose rendering
     the single-path change altered is the one that gets pinned. */
  const starEv = classify(pane, '* Baking… (3s · ↓ 0.2k tokens)' + footer);
  assert.equal(starEv.evidence, '* Baking… (3s · ↓ 0.2k tokens)');

  /* The evidence is the WHOLE line, not the regex fragment: a fragment cut
     at the first separator drops the tail and dangles mid-parens. */
  const ev = classify(pane, '· Canoodling… (4h 39m 45s · ↓ 673.5k tokens)' + footer);
  assert.equal(ev.evidence, '· Canoodling… (4h 39m 45s · ↓ 673.5k tokens)');
});

test('an agent sitting at its prompt is idle, not unreadable', () => {
  // ⚠️ Every other idle marker is a TRACE of something the agent did, and traces
  // scroll away. An agent left at its prompt long enough fell through to
  // `unknown`, so the board said "we cannot see this one, so we are not telling
  // you it is fine" about an agent that was visibly waiting — and that is the
  // card a person lands on straight after creating their first agent.
  const at_prompt = ['', '────────────────', '❯ ', '────────────────', '  kosmos-demo',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.227', title: 'Acknowledge readiness' };

  const idle = classify(pane, at_prompt);
  assert.equal(idle.state, 'idle', 'an agent at its own prompt is reported as unreadable');
  assert.match(idle.because, /sitting at its prompt/);

  // ⚠️ AND IT MUST NOT OUTRANK THE WORKING CHECKS. The footer is on screen while
  // the agent is working too, so a marker placed above them would report every
  // busy agent as idle — a far worse error than the one it fixes, and the exact
  // shape of "the fix for a finding introduces a worse finding".
  // 📌 REPAIRED, NOT WEAKENED (#1243). This row used to append a BARE
  // `esc to interrupt`, a shape no runner has been observed drawing: the old
  // Claude UI drew `· Working (esc to interrupt)` and codex draws
  // `(4s • esc to interrupt)`, both parenthesised. Once the rule required the
  // parens the row went red, which is the test resting on a shape that does
  // not occur rather than on the thing it is pinning. It pins the ORDERING,
  // and it pins it just as well against the real line.
  const working = classify(pane, at_prompt + '\n· Working (esc to interrupt)');
  assert.equal(working.state, 'working', 'a working agent was reported as idle by its own footer');

  // ⚠️ This pins the ORDERING and nothing else, and saying so matters. It
  // passes because `NEEDS_YOU_MARKERS` is checked before the footer rule, and
  // it would pass identically whether or not a real blocking dialog keeps the
  // footer on screen. The premise the footer rule actually rests on -- that a
  // dialog REPLACES the input box -- is asserted in `classify`'s comment and is
  // not measured anywhere, because it is a claim about a UI this repo does not
  // control. A prompt worded outside those five patterns, with the footer still
  // drawn, would classify as idle. That is the known limit of this rule.
  const asking = classify(pane, at_prompt + '\n  Do you want to proceed? (y/N)');
  assert.equal(asking.state, 'needs_you',
    'a question is not caught before the footer rule, so any blocking prompt would read as idle');

  // And a pane with no footer at all is still honestly unknown.
  const silent = classify(pane, 'some unrelated output\n');
  assert.equal(silent.state, 'unknown', 'unknown stopped being reachable, so nothing is honest any more');
});

test('#1889: the background-agent wait line is a working shape with no timer', () => {
  /**
   * CAPTURED VERBATIM from a live pane, not composed here:
   * icecreamkitty-discord:0.0, Claude Code 2.1.258, 2026-09-02.
   *
   * 🔑 THE POINT OF THE ROW. This line carries a spinner glyph but NO gerund
   * ellipsis and NO parenthesised timer, so `WORKING_LINE` cannot match it.
   * Measured before the fix: `classify()` returned `idle`, "it is sitting at
   * its prompt", on a genuinely mid-turn agent. That is #1884's direction
   * exactly -- the false calm nobody investigates.
   *
   * ⚠️ AND IT WAS MASKED, WHICH IS WHY IT SURVIVED -- by the agent's OWN
   * SELF-REPORT, not by any independent read. `install/kosmos-report-hook.sh`
   * fires `report working --auto "running <tool>"` on PreToolUse, throttled to
   * one line per 60s. There is no process-classification arm in this module.
   * ⇒ The board was right only where the agent happened to be reporting. An
   * agent whose hook is absent, failing, or between heartbeats reads IDLE while
   * mid-turn.
   *
   * 📌 A STATIC GREP COULD NOT HAVE FOUND THIS. The count is interpolated, so
   * the literal string is nowhere in the 2.1.258 bundle.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');

  const live = '  Waiting for both.\n\n✻ Waiting for 1 background agent to finish';
  const manyAgents = (n) => ['✻ Waiting for ' + n + ' background agents to finish', '', '────', '❯ ', '────',
    '  agent · Opus 5 · ctx 50%', '  ⏵⏵ bypass permissions on · ← for agents', '', '  ⏺ main']
    .concat(new Array(n).fill('  ◯ general-purpose  doing a thing 43s · ↓ 1.0k tokens')).join('\n');
  const got = classify(pane, live + footer);
  assert.equal(got.state, 'working', 'a live background-agent wait read as idle');
  assert.match(got.because, /background agent/);
  assert.equal(got.evidence, '✻ Waiting for 1 background agent to finish',
    'the evidence must be the line as drawn, not a paraphrase');

  // The plural, since the count is interpolated and 1 is not special. Pins
  // `because` and `evidence` too: asserting only `.state` would let a
  // plural-only evidence regression through.
  const plural = classify(pane, '✻ Waiting for 3 background agents to finish' + footer);
  assert.equal(plural.state, 'working');
  assert.match(plural.because, /background agent/);
  assert.equal(plural.evidence, '✻ Waiting for 3 background agents to finish');

  /**
   * 🛑 WRAP SAFETY (#1234's class). `capturePane` passes `-J`, which joins a
   * wrapped row with NO separator, so a space on the wrap boundary vanishes from
   * the joined line. With literal spaces this row went red; the marker spells
   * its spaces `\s*` for exactly that reason.
   */
  assert.equal(classify(pane, '✻ Waiting for 1 backgroundagent to finish' + footer).state, 'working',
    'a wrap-eaten space silently stopped the reader matching');

  /**
   * 🛑 THE QUOTATION RESIDUAL, AND IT IS LIVE IN THIS REPO. This line is static
   * text, unlike WORKING_LINE which needs a changing timer, so an agent that
   * `cat`s a document containing it would classify `working` while idle at its
   * prompt -- a false CALM. `backgroundAgentWait` therefore requires the line to
   * sit within BACKGROUND_AGENT_WAIT_REACH rows of the COMPOSER ROW, because
   * Claude Code draws it immediately above the composer while everything variable
   * (subagent rows, status, hints) is drawn below. Measured live: 3 rows on the
   * instances observed, and the source comment records 3 to 5 once optional rows
   * (a notification, a tip block) are counted.
   */
  /* 🛑 THE FILLER COUNT IS LOAD-BEARING AND 40 MADE THIS ROW VACUOUS. `classify`
     only reads the last 25 rows, so a fixture that long pushed the line out of
     `tail` entirely and the row passed whether or not the reach guard existed.
     Verified by perturbation: at 40 fillers, deleting the guard still left this
     green. 17 keeps the line INSIDE `classify`'s 25-row tail while placing it far
     enough above the composer to exceed the reach, so the row fails when the
     guard is removed, which is the only thing that makes it worth having.
     ⚠️ Row counts are deliberately not quoted here: the earlier "22 rows / 21
     above" was measured against the last-non-empty-row design and both numbers
     were wrong for the composer anchor that replaced it. */
  const quoted = ['✻ Waiting for 1 background agent to finish']
    .concat(new Array(17).fill('  later output')).join('\n');
  assert.notEqual(classify(pane, quoted + footer).state, 'working',
    'a quoted copy high on the screen was read as a live status line');

  /**
   * 🛑 THE GUARD THAT MAKES THE RULE SAFE TO HAVE. The bundle carries many
   * distinct `Waiting for …` strings (counted once, with its command, where
   * `BACKGROUND_AGENT_WAIT` is defined) and they are NOT one state: several mean
   * BLOCKED ON A HUMAN. If this rule ever widens to a bare `Waiting for …`, every
   * one of these starts reporting as busy and hides an agent that needs you,
   * which is worse than the miss the rule was added to fix.
   */
  for (const human of [
    '✻ Waiting for permission',
    '✻ Waiting for authorization',
    '✻ Waiting for team lead approval',
    '✻ Waiting for sign-in to complete in your browser',
  ]) {
    assert.notEqual(classify(pane, human + footer).state, 'working',
      'a human-blocked wait reached WORKING through the background-agent rule: ' + human);
  }
  /* ⚠️ AND DO NOT READ THAT LOOP AS "these four are handled". They are NOT. All
     four currently classify `idle`, which is itself a false calm -- an agent
     blocked on a person, shown at rest. The row pins only that THIS rule does not
     make them worse.
     ⚠️ It does NOT stay green if someone routes them to `needs_you`: the row
     below locks `idle` explicitly, so that change reds exactly here. An earlier
     version of this comment said the opposite, sending the next person to look
     for a lock that is right here. */
  assert.equal(classify(pane, '✻ Waiting for permission' + footer).state, 'idle',
    'documenting the known gap: a human-blocked wait reads idle, it is not handled');




  /**
   * 🛑 THE `◯` LIVENESS GATE IS GONE, AND ITS ROWS WENT WITH IT. Three rounds of
   * assertions here pinned which `◯` rows proved an agent was running: the
   * collapsed idle summary, a selected `❯ ◯` row, a nested `└ ◯` row, a plugin
   * list, a composer with one typed in. All obsolete, because the premise was
   * wrong rather than incomplete: EVERY footer row draws that glyph and run state
   * lives in the row's COLOUR, which `capturePane` strips. No enumeration could
   * have finished.
   *
   * What replaces them survives colour-stripping: a wait row is live if it sits
   * within reach of the composer AND no completed-agent line stands between them.
   * The rows below pin that pair.
   */
  /* The anchor takes the LAST `❯` (the composer), not the first, and skips a
     selected `❯ ◯` footer row. Both were fixed in earlier rounds with comments
     claiming a test row existed; neither had one. */
  /* The completion line sits AFTER the quoted prompt, so the two anchor choices
     diverge: with the LAST ❯ (the composer) the line is inside the scanned span
     and resolves the wait; with the FIRST ❯ it falls outside and the wait reads
     live. An earlier fixture put the line above the quoted prompt, where both
     choices agreed, so it discriminated nothing. */
  assert.notEqual(
    classify(pane, '✻ Waiting for 1 background agent to finish'
      + '\n  ❯ quoted prompt\n  ⏺ Agent "x" finished · 5m' + footer).state,
    'working',
    'the first ❯ became the anchor, so the completion line fell outside the scan');
  /* A completion line sits BELOW the composer but ABOVE the selected footer row,
     so the two anchor choices diverge: anchoring on the real composer leaves it
     outside the scanned span (the wait is live), while anchoring on the `❯ ◯`
     footer row pulls it inside and wrongly resolves the wait. Without that
     divergence the row passed whether or not the exclusion existed. */
  /* Every focused footer row draws pointer + THAT ROW'S OWN icon, and the main
     icon is `⏺` (macOS) or `●`, and it marks the VIEWED row rather than the main
     one, so `❯ ⏺ main` is a real focused row. Both shapes are
     pinned; keying the exclusion on `◯` alone let the main row become the
     anchor. The completion line sits between the composer and the focused row so
     the two anchor choices diverge. */
  /* And the exclusion must be the FOOTER SHAPE, not "any row containing an
     icon": a genuine composer whose TYPED TEXT holds one must still anchor.
     Someone working on this reader is exactly who types a circle into a prompt. */
  assert.equal(
    classify(pane, '✻ Waiting for 1 background agent to finish'
      + '\n────\n❯ why is ◯ drawn on every footer row\n────'
      + '\n  ⏵⏵ bypass permissions on · ← for agents').state,
    'working',
    'a composer with an icon in its typed text was disqualified as a footer row');

  /* 🛑 INCLUDING THE NESTED SHAPES. A depth>0 task row carries a tree connector
     (`❯ └ ◯ …`, `❯ ├ ◯ …`), and keying the exclusion on pointer + icon alone let
     one become the anchor, pushing the wait row out of reach and turning the
     feature OFF on a live pane. The fixture below places the focused row far
     enough down that the wrong anchor exceeds the reach, which is what makes it
     discriminate.
     📌 THE LAST TWO ROWS ARE DELIBERATE OVER-COVERAGE AND ARE LABELLED AS SUCH.
     `└─` and `│  ` are connector spellings I have NOT confirmed 2.1.258 draws
     here; I could not resolve the connector's construction out of the binary in
     a bounded sweep, so I am not asserting either way. They are kept because the
     exclusion is deliberately keyed on the SHAPE CLASS (pointer, then any run of
     box-drawing/space, then a footer icon) rather than on an exact alphabet, and
     a fixture set that only holds the two spellings I could confirm would pass
     just as well against an exclusion narrowed to those two literals. Rows that
     cost nothing and would red a silent narrowing are worth keeping; the honest
     part is saying which ones are confirmed captures and which are not. */
  const withFocused = (f) => ['✻ Waiting for 3 background agents to finish', '', '────', '❯ ', '────',
    '  agent · Opus 5 · ctx 50%', '  ⏵⏵ bypass permissions on · ← for agents', '', '  ⏺ main',
    '  ◯ general-purpose  a  1m', '  ◯ general-purpose  b  2m', f].join('\n');
  for (const f of ['❯ └ ◯ general-purpose  c  3m', '❯ ├ ◯ general-purpose  c  3m',
    '❯ └─ ◯ general-purpose  c  3m', '❯ │  └ ◯ general-purpose  c  3m']) {
    assert.equal(classify(pane, withFocused(f)).state, 'working',
      'a focused NESTED footer row became the anchor and hid a live wait: ' + f);
  }

  for (const focused of ['❯ ◯ general-purpose  doing 43s', '❯ ⏺ main', '❯ ● main']) {
    assert.equal(
      classify(pane, '✻ Waiting for 1 background agent to finish' + footer
        + '\n  ⏺ Agent "x" finished · 5m\n' + focused).state,
      'working',
      'a focused footer row was mistaken for the composer: ' + focused);
  }

  /* The reach itself, both directions. Live status rows measured 3 to 5 rows
     above the composer on real panes, and the vendor can add a notification row,
     a two-row tip block and one row per queued message between them, so the
     realistic ceiling is around 7. Reach 8 carries one row of slack; 12 and 18
     were previously green in both directions and pinned nothing. */
  const atDistance = (n) => '✻ Waiting for 1 background agent to finish\n'
    + new Array(n - 1).fill('  filler').join('\n') + '\n────\n❯ \n────\n  ⏵⏵ bypass permissions on · ← for agents';
  assert.equal(classify(pane, atDistance(7)).state, 'working',
    'a live row at the top of the reach was read as idle');
  assert.notEqual(classify(pane, atDistance(14)).state, 'working',
    'a row well past the reach is scrolled-up transcript, not the live status row');

  /* 🛑 THE SCAN STARTS BELOW THE WAIT ROW, and that is load-bearing. A `❯` ABOVE
     the row (a quoted prompt in a pasted transcript) must NOT become the anchor:
     with `j = 0` it does, `anchor - i` goes negative so the reach check passes,
     and the slice `(i+1, anchor)` is empty so the resolution check cannot fire
     either. Measured: this screen reads `unknown` as shipped and `working`
     perturbed, which is the false calm the no-composer rule exists to close.
     The other no-composer fixture has no `❯` at all, so it cannot discriminate. */
  assert.notEqual(
    classify(pane, ['❯ quoted prompt in a pasted transcript', '  some text',
      '✻ Waiting for 1 background agent to finish',
      '  a dialog row that replaced the composer', '  another row'].join('\n')).state,
    'working',
    'a ❯ ABOVE the wait row became the anchor, so a pane with no composer read working');

  /* 🛑 NO COMPOSER ON SCREEN -> null. A dialog replaces the composer, and with no
     anchor there is nothing to measure the reach against, so any quotation with
     any completion state below it would be judged on distance from the last row.
     This was the only decision on the branch with no assertion: restoring the old
     `anchor = last` fallback left the suite green while reopening that path. */
  assert.notEqual(
    classify(pane, '✻ Waiting for 1 background agent to finish\n  some dialog row\n  another row').state,
    'working',
    'with no composer on screen the reader must decline, not fall back to the last row');

  /* 🛑 THE KILL CHORD IS A SECOND NOTIFICATION SITE with a different shape:
     `Background agent "x" was stopped by the user.` and, plural, `N background
     agents were stopped by the user: …`. Neither begins `Agent "`, so keying on
     the enqueueAgentNotification wordings alone left a KILLED agent reading
     `working` while its frozen wait row stayed in reach. */
  for (const killed of [
    '  ⏺ Background agent "r" was stopped by the user.',
    '  ⏺ 3 background agents were stopped by the user: a, b, c',
    /* The `agents_killed` banner: a THIRD site on the same kill path, produced by
       the zero-survivors arm of the same handler. `All …` cannot match a pattern
       expecting a count or `Background` after the bullet, so it was missed. It is
       the worst place to miss one: after an interrupt nothing further is drawn,
       so the frozen wait row never leaves reach and the pane reads working
       FOREVER on an agent free at its prompt. */
    '  ⏺ All background agents stopped',
    '  ● All background agents stopped',
    /* The vendor's own per-canceller wordings, which the bare `was stopped`
       alternative covers but no fixture pinned. */
    '  ⏺ Agent "r" was stopped by Claude',
    '  ⏺ Agent "r" was stopped by user',
  ]) {
    assert.notEqual(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + killed + footer).state,
      'working', 'a killed background agent did not resolve the wait: ' + killed.trim());
  }
  /* 🛑 PROSE MUST NOT RESOLVE IT, AND THE FIXTURE HAS TO BE ABLE TO SAY SO. The
     line-start `[⏺●]` prefix is the ONLY thing separating a vendor notification
     from narration, and an earlier fixture here ("I asked the agent about stopped
     builds") could not test it: `stopped` is followed by ` builds`, so no
     plausible widening reaches it and dropping the whole prefix left the suite
     green. This row uses a sentence that DOES end in a completion word, so
     removing the anchor flips it. Measured: shipped `working`, unanchored `idle`. */
  /* 🛑 THE FIRST TWO ROWS STOPPED ARMING THIS GUARD WHEN THE PATTERN WAS
     NARROWED AT ITERATION 19, AND THE SUITE SAID NOTHING. Requiring a quoted
     agent name or the literal `background` means neither of them can match with
     or WITHOUT the `[⏺●]` prefix, so deleting the prefix left all 175 green: a
     guard that had discriminated for fifteen rounds became decoration because
     the code it guarded moved underneath it. Measured by deleting
     `^\s*[⏺●]\s*` from `AGENT_FINISHED_LINE`.
     ⇒ The last two rows restore it. Each carries the narrowed pattern's OWN
     entry conditions (a quoted name; the `background` banner) somewhere other
     than line-start, so the anchor is now the only thing rejecting them:
     shipped=false, unanchored=TRUE for both, measured.
     ⭐ The general shape, which is worth more than the two strings: A GUARD IS
     ARMED ONLY RELATIVE TO THE CODE THAT EXISTED WHEN IT WAS WRITTEN. Narrowing
     a pattern silently disarms every fixture that was rejected by the part you
     removed. After any narrowing, re-perturb the guards AROUND it, not just the
     assertion you aimed at. */
  for (const prose of [
    '  the agent finished its review',
    '  I asked the agent about stopped builds',
    '  I told you Agent "x" finished an hour ago',
    '  see the log: All background agents stopped there',
  ]) {
    assert.equal(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + prose + footer).state,
      'working', 'ordinary prose resolved the wait: ' + prose.trim());
  }

  /* 🛑 NOR MAY THE COLLAPSED TASK-GROUP HEADER RESOLVE IT. The vendor draws a
     fully-resolved Task group as `${count} ${type ? type + " agents" : "agents"}
     finished`, so a group of SYNCHRONOUS subagents renders `⏺ 3 agents finished`
     -- a row about work that was never part of this wait. The pattern's old
     `\d+\s+` arm matched it and returned `idle` on a live background agent, which
     is the exact false calm this whole block exists to close.
     ⭐ The two spellings behaved OPPOSITELY, which is what made it invisible:
     `⏺ 2 general-purpose agents finished` never matched, because the type label
     sits between the count and `agents`. A fixture holding only the typed
     spelling would have passed throughout. Both are pinned below.
     📌 `launched` is the all-async group's wording and is not a completion at
     all; it is here so that widening the verb list reds a row. */
  for (const groupHeader of [
    '  ⏺ 3 agents finished',
    '  ⏺ 1 agent finished',
    '  ⏺ 2 general-purpose agents finished',
    '  ● 3 agents finished',
    '  ⏺ 3 background agents launched',
  ]) {
    assert.equal(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + groupHeader + footer).state,
      'working', 'a collapsed Task-group header resolved a live wait: ' + groupHeader.trim());
  }

  /* 🛑 THIS ARM MUST OUTRANK THE `Worked for` IDLE RULE. A previous turn's
     `✻ Worked for 3m 12s` sits in the same 25-row tail as this turn's live wait
     row, and that row is the module's canonical idle marker. Demoting this block
     below it left the suite green while flipping this screen to `idle`. */
  assert.equal(
    classify(pane, '✻ Worked for 3m 12s\n  earlier output\n✻ Waiting for 1 background agent to finish' + footer).state,
    'working',
    'a previous turn\'s "Worked for" row outranked this turn\'s live wait');

  /* 🛑 THE REACH CHECK MUST `continue`, NOT RETURN. An out-of-reach row above a
     live one must not end the scan. */
  assert.equal(
    classify(pane, '✻ Waiting for 9 background agents to finish\n'
      + new Array(12).fill('  transcript').join('\n')
      + '\n✻ Waiting for 1 background agent to finish' + footer).state,
    'working',
    'an out-of-reach wait row ended the scan and hid a live one below it');

  /**
   * 🛑 A STALE ROW MUST NOT HIDE A LIVE ONE. A pane waiting on several agents
   * draws a NEW wait row each time one finishes, so the screen holds a stale row,
   * its completion line, and a live row below. The resolution check used to
   * `return null` on the stale row, so the live one was never examined and a
   * running agent read `idle`.
   */
  /* ⚠️ THE STALE ROW MUST ACTUALLY RESOLVE, OR THIS ROW TESTS NOTHING. It waits
     on TWO, so it needs TWO completions since the resolution became count-aware.
     With only one it now declines at the FIRST row and returns `working` without
     ever looking at the second -- the right verdict reached without exercising
     the behaviour named in the assertion, which is the quietest way for a test
     to stop meaning anything. Verified to still discriminate: restoring
     `return null` in place of the resolution `continue` reds this row. */
  assert.equal(
    classify(pane, ['✻ Waiting for 2 background agents to finish',
      '  ⏺ Agent "a" finished · 2m 1s', '  ⏺ Agent "b" finished · 3m 4s',
      '  follow-up output',
      '✻ Waiting for 1 background agent to finish'].join('\n') + footer).state,
    'working',
    'a stale wait row short-circuited the scan and hid a live one below it');

  /**
   * 🛑 ONE COMPLETION DOES NOT END A WAIT ON N.
   *
   * The wait row's count is frozen at mount, so a pane waiting on two draws
   * `Waiting for 2 background agents to finish` and keeps drawing it. A single
   * `⏺ Agent "a" finished` beneath it used to resolve the whole row, and the
   * SECOND agent then read `idle` while it ran. The error grows with N: on a
   * wait for nine, one completion turned eight running agents into a calm card.
   */
  assert.equal(
    classify(pane, '✻ Waiting for 2 background agents to finish\n'
      + '  ⏺ Agent "a" finished · 2m 1s' + footer).state,
    'working',
    'one completion resolved a wait on two, so the second agent read idle while it ran');
  assert.notEqual(
    classify(pane, '✻ Waiting for 2 background agents to finish\n'
      + '  ⏺ Agent "a" finished · 2m 1s\n  ⏺ Agent "b" finished · 3m 4s' + footer).state,
    'working',
    'both agents finished and the wait still read live');

  /**
   * 🛑 A BANNER CLEARS ITS OWN ROW, IT DOES NOT END THE SCAN.
   *
   * The banner check and the count check sit one line apart and both `continue`.
   * The count one was pinned; this one was not, and perturbing it to
   * `return null` left the whole suite green. Splitting the two arms into
   * separate constants is what left this one unpinned while its sibling was
   * tested, so the split created the hole it was meant to make clearer.
   *
   * The screen below is real: a wait on two, cleared by an interrupt banner, with
   * a NEW wait drawn under it when the parent took another turn. Returning on the
   * banner reads `idle` on the agent that is still running.
   */
  assert.equal(
    classify(pane, ['✻ Waiting for 2 background agents to finish',
      '  ⏺ All background agents stopped', '  follow-up output',
      '✻ Waiting for 1 background agent to finish'].join('\n') + footer).state,
    'working',
    'a banner-cleared stale row ended the scan and hid a live one below it');

  /**
   * 🛑 A COMPOSED WAIT IS NOT RESOLVED BY ITS AGENT HALF.
   *
   * `✻ Waiting for 1 background agent and 3 dynamic workflows to finish` is
   * asserted as WORKING in the contract table, but the count reads only the AGENT
   * counter and the completions count only agent lines. So the one agent
   * finishing used to clear the whole row: measured `idle` with three workflows
   * still running. A false calm, not a miss, which is the direction this reader
   * is not allowed to fail in.
   *
   * The reader now DECLINES on a composed row rather than guessing. The bundle
   * does carry `Dynamic workflow "x" completed`, but this branch's rule is to
   * widen only on a live capture of the shape being widened to, and there is no
   * capture of a workflow completion. Resolving on an unseen marker would be the
   * same error facing the other way.
   */
  for (const composed of [
    '✻ Waiting for 1 background agent and 3 dynamic workflows to finish',
    '✻ Waiting for 2 background agents and 1 dynamic workflow to finish',
  ]) {
    assert.equal(
      classify(pane, composed + '\n  ⏺ Agent "a" finished · 2m' + footer).state,
      'working',
      'a composed wait was cleared by its agent half alone: ' + composed);
    /* CONTROL: the same row with enough agent completions to satisfy the AGENT
       counter must ALSO stay working, or this row is only re-testing the count. */
    assert.equal(
      classify(pane, composed + '\n  ⏺ Agent "a" finished · 2m'
        + '\n  ⏺ Agent "b" finished · 3m' + footer).state,
      'working',
      'a composed wait cleared once its agent counter was satisfied: ' + composed);
    /* And the evidence must survive the early return, which is a second code path
       to the same trimmed line. */
    assert.equal(classify(pane, composed + '\n  ⏺ Agent "a" finished · 2m' + footer).evidence,
      composed, 'the composed-wait return lost or altered its evidence line');
    /* 🛑 NOR BY THE AGENTS-STOPPED BANNER. `⏺ All background agents stopped`
       speaks to the AGENT half only; a composed row's workflows may still run.
       As shipped, the banner check ran BEFORE the composed decline, so this read
       idle with the workflows unaccounted - the same false calm one branch over
       (found by challenge-loop review). The decline now precedes the banner, so a
       composed wait stays working under it. Perturbed: swap the two back and this
       goes idle. */
    assert.equal(
      classify(pane, composed + '\n  ⏺ All background agents stopped' + footer).state,
      'working',
      'a composed wait was cleared to idle by the agents-stopped banner: ' + composed);
  }

  /**
   * 🛑 THE RESOLUTION ROWS WRAP TOO, AND FOR FOUR ROUNDS ONLY THE WAIT ROW DID.
   *
   * `BACKGROUND_AGENT_WAIT` and the count were widened to `\s*` on the
   * `capture-pane -J` premise. `AGENT_FINISHED_LINE` and
   * `AGENT_WAIT_CLEARED_BANNER` kept `\s+`, so THE SAME JOIN THE MATCHER WAS
   * WIDENED TO ACCEPT SILENTLY DISARMED RESOLUTION.
   *
   * ⚠️ REACHABILITY IS HIGHER HERE, NOT LOWER. These rows carry a MODEL-SUPPLIED
   * description and the plural banner interpolates every one of them, so they are
   * the widest rows on screen and the likeliest to wrap.
   *
   * Two harms, both already named elsewhere in this file as the ones not to be
   * wrong about: a FINISHED agent reading `working` (the iteration-3 false calm),
   * and the banner arm, where "after an interrupt nothing further is drawn, so
   * the frozen wait row never leaves reach and the pane reads `working` FOREVER".
   */
  for (const joined of [
    '  ⏺ Agent"a" finished · 5m',
    '  ⏺ Agent "a"finished · 5m',
    '  ⏺ Agent "a" wasstopped by Claude',
    '  ⏺ Agent "a" stoppedat its 5-turn limit',
    '  ⏺ Backgroundagent "a" was stopped by the user.',
    '  ⏺ Background agent "a" wasstopped by the user.',
    '  ⏺ Allbackground agents stopped',
    '  ⏺ All background agentsstopped',
    '  ⏺ 3 background agents werestopped by the user: a, b, c',
  ]) {
    assert.notEqual(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + joined + footer).state,
      'working',
      'a wrap-joined completion or banner failed to resolve the wait: ' + joined.trim());
  }

  /* 🛑 AND THE RELAXATION MUST NOT COST THE NARROWING. What excludes a tool
     header, a collapsed group header and prose is the REQUIRED QUOTED NAME and
     the literal `background`, never the space, so these three must still leave
     the wait live. Without this block, widening the verb list or dropping the
     quote requirement would look free. */
  for (const notACompletion of [
    '  ⏺ Agent(Investigate the failed CI run)',
    '  ⏺ Agent(Investigatethe failed CI run)',
    '  ⏺ 3 agents finished',
    '  ⏺ 3agents finished',
    '  the agent finished its review',
  ]) {
    assert.equal(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + notACompletion + footer).state,
      'working',
      'the wrap relaxation let a non-completion row resolve the wait: ' + notACompletion.trim());
  }

  /* 🛑 THE CROSSING ROW: A WRAP-JOINED WAIT **AND** A COUNT. Neither dimension was
     wrong alone and nothing tested them together, so a BLOCKER lived between two
     green fixtures. The wrap rows above assert only `.state` on a wait with NO
     completions; the count rows below use UNWRAPPED waits. `capture-pane -J`
     joins a wrapped row with no separator, so the wait matcher spells every space
     `\s*` -- and the count regex spelled them `\s+`, so on exactly the rows the
     matcher was widened to accept, N fell to the unreadable-row fallback of 1 and
     one completion resolved a wait on two.
     ⭐ TWO REGEXES READING ONE ROW MUST SHARE ITS WHITESPACE PREMISE, and the only
     fixture that can say so is one that varies BOTH at once. Measured before the
     fix: each of these read `working` alone and `idle` with one completion. */
  for (const wrapped of [
    '✻ Waiting for 2 backgroundagents to finish',
    '✻ Waiting for 2background agents to finish',
    '✻ Waiting for 2 background agentsto finish',
    '✻ Waiting for 2 backgroundagentsto finish',
  ]) {
    assert.equal(
      classify(pane, wrapped + '\n  ⏺ Agent "a" finished · 2m 1s' + footer).state,
      'working',
      'a wrap-joined wait lost its count, so one completion resolved a wait on two: ' + wrapped);
    /* CONTROL: the same wrapped row with BOTH completions must still resolve, so
       the row above is the count being READ rather than the reader simply having
       stopped matching wrapped waits altogether. */
    assert.notEqual(
      classify(pane, wrapped + '\n  ⏺ Agent "a" finished · 2m 1s'
        + '\n  ⏺ Agent "b" finished · 3m 4s' + footer).state,
      'working',
      'a wrap-joined wait ignored its completions entirely: ' + wrapped);
  }

  /* 🛑 THE GLOBAL BANNERS ARE EXEMPT FROM THE COUNT, AND MUST BE. One
     `All background agents stopped` ends ALL of them, so counting it as a single
     occurrence would leave a wait on nine needing eight more lines that will
     never be drawn -- and this is the INTERRUPT path, after which nothing further
     renders at all, so the frozen row never leaves reach and the pane reads
     `working` forever on an agent sitting at its prompt. */
  for (const banner of ['  ⏺ All background agents stopped',
    '  ⏺ 9 background agents were stopped by the user: a, b, c']) {
    assert.notEqual(
      classify(pane, '✻ Waiting for 9 background agents to finish\n' + banner + footer).state,
      'working',
      'a global stop banner did not clear a wait on nine: ' + banner.trim());
  }

  /**
   * 🛑 THE VENDOR WRITES FOUR OUTCOMES AND TWO BULLETS. The task-notification
   * spec renders `finished`, `failed: {error}`, `was stopped`, or `stopped at its
   * N-turn limit`, and the bullet is `⏺` on macOS and `●` everywhere else.
   * Keying on `finished` and `⏺` alone left three wordings and every non-macOS
   * host reading `working` on a dead agent -- worse than origin/main on exactly
   * the case a person most needs surfaced.
   */
  for (const done of [
    '  ⏺ Agent "r" finished · 5m 19s',
    '  ⏺ Agent "r" failed: build is broken · 5m 19s',
    '  ⏺ Agent "r" was stopped · 5m 19s',
    '  ⏺ Agent "r" stopped at its 5-turn limit',
    '  ● Agent "r" finished · 5m 19s',
    /* A QUOTE INSIDE THE NAME. Descriptions are model-supplied, so this is a real
       row, and a name class stopping at the first inner quote left the wait live
       on a finished agent. Miss direction, but it is now guarded rather than
       enumerated as a limit. */
    '  ⏺ Agent "fix the "foo" bug" finished · 1m',
  ]) {
    assert.notEqual(
      classify(pane, '✻ Waiting for 1 background agent to finish\n' + done + footer).state,
      'working',
      'a completed agent did not resolve the wait: ' + done.trim());
  }

  const resolvedWait = '✻ Waiting for 1 background agent to finish\n  ⏺ Agent "x" finished · 5m 19s';
  assert.notEqual(classify(pane, resolvedWait + footer).state, 'working',
    'a completed-agent line between the row and the composer did not resolve the wait');

  /**
   * 🛑 `to finish` MUST END THE LINE. Without the `$` anchor the pattern matched
   * any sentence CONTAINING the phrase, so prose about this very feature read as a
   * working agent. Both fixtures below matched before the anchor was added.
   */
  for (const prose of [
    '✻ Waiting for permission to run the background agents to finish the job',
    '· Waiting for N background agents to finish is the line #1889 handles',
    '· Waiting for 1 background agent to finish',   // wrong glyph: spinner frame
    '✳ Waiting for 1 background agent to finish',   // wrong glyph: spinner frame
  ]) {
    assert.notEqual(classify(pane, prose + footer).state, 'working',
      'prose containing the phrase was read as a live status line: ' + prose);
  }

  /**
   * 🛑 EVERY SPACE MUST SURVIVE A `-J` WRAP JOIN, and two of the seven did not.
   * `Waiting\s*for\s` and `.*\sto` each required a mandatory space, so a pane
   * wrapping at those two boundaries silently returned to `idle` -- the #1234
   * false-calm class the comment claimed was closed while covering 1 of 7 cases.
   * This loop drops each space in turn, which is what the join does.
   */
  /* Both arms, because the workflow alternative added later carried the same
     literal-space defect and the loop below only covered the agent arm. */
  for (const spaced of [
    '✻ Waiting for 1 background agent to finish',
    '✻ Waiting for 1 background agent and 2 dynamic workflows to finish',
  ]) {
  for (let i = 0; i < spaced.length; i += 1) {
    if (spaced[i] !== ' ') continue;
    const wrapped = spaced.slice(0, i) + spaced.slice(i + 1);
    assert.equal(classify(pane, wrapped + footer).state, 'working',
      'a wrap-eaten space at index ' + i + ' stopped the reader matching: ' + wrapped);
  }
  }

  /**
   * 🛑 THE VENDOR APPENDS ` · …` SUFFIXES TO THIS ROW, so a BARE `$` anchor
   * rejects real renders. The wait row is one Ink `<Text>` whose later children
   * are ungated: a budget readout, its nudges, and a hidden-message count all
   * follow `to finish` on the same line. All three returned `idle` under the bare
   * anchor -- the false calm reintroduced by the fix for a different false
   * positive. The tail is optional but must begin ` · `, which prose does not.
   */
  for (const suffixed of [
    '✻ Waiting for 1 background agent to finish · 3 messages hidden (/focus to show)',
    '✻ Waiting for 1 background agent to finish · 45.2k / 100k (45%)',
    '✻ Waiting for 1 background agent to finish · 45.2k / 100k (45%) · 2 nudges',
    '✻ Waiting for 1 background agent and 2 dynamic workflows to finish · 1 message hidden',
  ]) {
    assert.equal(classify(pane, suffixed + footer).state, 'working',
      'a real vendor suffix after "to finish" was rejected: ' + suffixed);
  }

  /**
   * 🛑 THE COMPOSED FORM. The vendor builds ONE line from two counters, so the
   * first version of this reader -- which required `background agents? to finish`
   * ADJACENTLY -- missed the combined render entirely. That was a false calm
   * inside the case the reader claims to handle, derived from the bundle rather
   * than found live.
   */
  for (const composed of [
    '✻ Waiting for 1 background agent and 2 dynamic workflows to finish',
    '✻ Waiting for 3 background agents and 1 dynamic workflow to finish',
  ]) {
    assert.equal(classify(pane, composed + footer).state, 'working',
      'a composed background-agent/workflow wait was read as idle: ' + composed);
  }


  /**
   * 🛑 THE GLYPH CLASS EXCLUDES `*`, UNLIKE `WORKING_LINE`'s. That sibling can
   * afford `*` because an echoed line would also need an ellipsis AND a live
   * timer; this line needs neither, so a plain markdown bullet would read as a
   * working agent on any pane showing markdown.
   */
  assert.notEqual(classify(pane, '* Waiting for 3 background agents to finish' + footer).state, 'working',
    'a markdown bullet was read as a live status line');

  /**
   * 🛑 THE REACH IS ANCHORED TO THE COMPOSER, AND THIS ROW PINS THE TIGHT
   * DIRECTION, WHICH THE FIRST VERSION LEFT OPEN. Shrinking the reach used to
   * leave every row green while silently regressing live panes to `idle` -- the
   * false-calm direction this card exists to close.
   *
   * The footer grows by one `◯ …` row per background agent, which is the very
   * quantity this line reports, so a last-row anchor runs out of budget at
   * exactly the busiest case. Measured before the fix: 9 agents returned `idle`.
   */
  /* 🛑 AND THE REAL CEILING IS `classify`'s 25-ROW TAIL, NOT THE REACH. Measured:
     working through n=16, `idle` at n=17, `unknown` from n=23, because the wait
     line falls out of the window entirely. The composer anchor RAISED that
     threshold, it did not remove it, and the composed form added this round counts
     workflows into the same footer. n=16 and n=17 are pinned so the boundary
     cannot move silently; the earlier [1,5,9,15] stopped one value short of it. */
  assert.equal(classify(pane, manyAgents(16)).state, 'working',
    'the last value inside the tail window stopped reading as working');
  assert.notEqual(classify(pane, manyAgents(17)).state, 'working',
    'n=17 should fall out of the 25-row tail; if this passes the window changed');

  for (const n of [1, 5, 9, 15]) {
    assert.equal(classify(pane, manyAgents(n)).state, 'working',
      'the reader went quiet at ' + n + ' background agents, which is the busiest case');
  }

  /**
   * 🛑 PRECEDENCE, AND NOTHING ELSE PINNED IT. The rule sits BELOW the
   * needs-you checks on purpose. Grouping the three working arms together is a
   * natural tidy-up for a future editor, and hoisting this block above
   * `asksSomething` goes GREEN on the rest of this file while flipping a real
   * blocking prompt to `working` -- an agent waiting on a person, reported busy.
   * That is the false calm this card exists to close, so it gets its own row.
   */
  const blocked = '✻ Waiting for 1 background agent to finish\n'
    + 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
  assert.equal(classify(pane, blocked + footer).state, 'needs_you',
    'the background-agent rule outranked a blocking prompt, hiding an agent that needs a person');
});

/**
 * The evidence contract for the wait line, in its OWN test block.
 *
 * 🛑 IT IS SEPARATE ON PURPOSE, AND THE REASON IS THE BRANCH'S OWN INSTRUMENT.
 * `node:test` aborts a block at its first failing assertion, so while these rows
 * sat inside the 400-line reader test, ANY perturbation that stopped the reader
 * matching killed the block here and silently skipped every row below it -- the
 * precedence, reach, anchor, resolution and kill-chord rows. Measured under three
 * separate perturbations: each reported only the assertions above this point. It
 * could never produce a false green, but it disarmed per-guard perturbation at
 * exactly the spot the plan warns about, which is worse than a weak assertion:
 * it made twenty good ones invisible.
 * ⇒ Splitting costs two duplicated fixture lines and buys a perturbation that
 * reds HERE and still reports what the other twenty rows think.
 */
test('#1889: the evidence contract for the background-agent wait line', () => {
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');

  /* Real captures carry trailing pad, and the 240-char cap is this module's
     convention for anything reaching a person's screen. */
  const padded = classify(pane, '✻ Waiting for 1 background agent to finish     ' + footer);
  assert.equal(padded.evidence, '✻ Waiting for 1 background agent to finish',
    'the evidence line kept its trailing pad, against the module convention');

  const longLine = '✻ Waiting for 1 background agent and ' + 'x'.repeat(400) + ' dynamic workflows to finish';
  const capped = classify(pane, longLine + footer);
  /* Read it as a string before measuring it. `capped.evidence.length` on a
     non-match throws a TypeError, which reports as an error in this file rather
     than as the assertion that actually failed. */
  assert.ok(typeof capped.evidence === 'string' && capped.evidence.length > 0,
    'the long wait line produced no evidence at all, so the cap rows below cannot mean anything');
  assert.ok(capped.evidence.length <= 241, 'the evidence cap did not apply: ' + capped.evidence.length);
  assert.ok(capped.evidence.endsWith('…'), 'a truncated evidence line must say so');
});

test('#2378: the CODEX call site is narrowed too, and a hard wrap still reads live', () => {
  /**
   * 🛑 THE CODEX SITE HAD ZERO COVERAGE ACROSS ALL 496 TEST FILES. Reverting only
   * `hasLiveInterruptLine(codexTail)` to the old unanchored test left the whole
   * suite byte-identical. The shared helper's comment claimed the two sites
   * "cannot drift apart"; sharing a function is not coverage, and that is exactly
   * what was unprotected. The nearest existing fixture uses a phrase with NO
   * parentheses, so it never matched the old constant either and could not see the
   * narrowing in any direction.
   *
   * 🛑 AND THE WRAP CASE IS A REGRESSION THIS PINS AGAINST. Ink hard-wraps the
   * progress row and `-J` does not rejoin what Ink split. Testing rows in isolation
   * missed it, so a wrapped live codex row read `working` on origin/main and
   * stopped doing so here. The codex arm has only three checks and NO
   * `WORKING_LINE` beneath it, so a miss falls straight through to the FALSE CALM.
   */
  const codex = { session: 'kid', name: 'kid', claim: 'kid', command: 'node', runner: 'codex', title: 't' };

  assert.equal(classify(codex, '• Reconnecting... 4/5 (4s • esc to interrupt)').state, 'working',
    'a live codex progress line stopped being read as working');
  assert.equal(classify(codex, '• Reconnecting... 4/5 (4s •\nesc to interrupt)').state, 'working',
    'a HARD-WRAPPED codex progress line fell through to the false calm, which is a regression against origin/main');
  /* And the wrap can fall INSIDE the phrase itself, not only before/after it. The
     no-separator join makes `esc\nto interrupt` -> `escto interrupt`, so the phrase
     matcher must be space-tolerant (`esc\s*to\s*interrupt`) or this misses = false
     calm on a narrow pane, the shape this reader exists for (found by review). */
  assert.equal(classify(codex, '• Reconnecting... 4/5 (4s • esc\nto interrupt)').state, 'working',
    'a hard wrap INSIDE the esc-to-interrupt phrase fell through to the false calm');
  assert.notEqual(classify(codex, '  he said (press esc to interrupt) earlier').state, 'working',
    'a parenthesised quotation was read as a live codex turn');
  assert.notEqual(classify(codex, 'I told him esc to interrupt is what the old UI said.').state, 'working',
    'prose without parentheses was read as a live codex turn');
});

test('#2378: the wrap join is gated on an UNCLOSED parenthesis, and that gate is load-bearing', () => {
  /**
   * Joining a glyph row to the next unconditionally reads a SETTLED spinner row
   * plus a following prose row as one live line. The gate is the structural trace
   * a hard wrap inside the parenthesised group leaves: the paren is still open.
   *
   * ⚠️ The last row here is an INHERENT AMBIGUITY rather than a defect. A glyph row
   * ending mid-parenthesis whose next row closes it and carries the phrase is
   * BYTE-IDENTICAL to a genuine wrapped live spinner. It resolves as live, which is
   * the direction that avoids the codex false calm, and it is asserted so nobody
   * re-derives it as a bug.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const W = '✻ Waiting for 1 background agent to finish';
  const flagOf = (body) => classify(pane, body + footer).backgroundWait === true;

  assert.equal(flagOf('· Improvising… (35s · ↓ 1.5k tokens ·\nesc to interrupt)\n' + W), false,
    'a WRAPPED live spinner was not recognised, so a queued message reads as read immediately');
  assert.equal(flagOf('· Working (12s)\nhe said (esc to interrupt) yesterday\n' + W), true,
    'a SETTLED spinner row joined to following prose was read as one live line; the unclosed-paren gate is gone');
  assert.equal(flagOf('· Working (12s)\n────\n' + W), true,
    'a settled spinner row joined to a rule was read as live');
  assert.equal(flagOf('· Working (12s\nhe said esc to interrupt) yesterday\n' + W), false,
    'the inherent-ambiguity row changed; it resolves as LIVE on purpose, see the comment above');
});

test('#2378: EVERY spinner frame is a live turn, and the anchor is behaviour', () => {
  /**
   * 🛑 THE FRAME THAT WAS MISSING WAS `*`, AND EXCLUDING IT INVERTED THE SENTENCE.
   *
   * `INTERRUPT_LINE_LIVE` shipped without `*` in its glyph class, on a comment that
   * claimed to be carrying `WORKING_LINE`'s recorded reason across. `WORKING_LINE`
   * KEEPS `*` and says why: it "IS a real frame", and "dropping it would misread
   * every poll that samples that frame". The citation was inverted.
   *
   * ⇒ Measured consequence: on a `*` frame a LIVE spinner stopped being recognised,
   * the flag survived, and a person was told "it can pick this up now" about a pane
   * whose turn is in flight and whose composer QUEUES. That is precisely the
   * inversion the five-row test below says must never happen. The spinner cycles,
   * so it was roughly one capture in seven of any pane both mid-turn and holding a
   * frozen wait row.
   *
   * ⭐ ONE FRAME WAS TESTED AND SEVEN WERE NOT, which is why a defect in the class
   * survived a round that perturbed the constant. Testing a class needs every
   * member, not a representative.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const W = '✻ Waiting for 1 background agent to finish';
  const flagOf = (body) => classify(pane, body + footer).backgroundWait === true;

  for (const frame of ['·', '•', '✢', '✳', '✶', '✻', '✽', '*']) {
    assert.equal(flagOf(frame + ' Improvising… (35s · ↓ 1.5k tokens · esc to interrupt)\n' + W), false,
      'a LIVE spinner on frame ' + JSON.stringify(frame) + ' was not recognised, so a queued message is described as read immediately');
  }

  /* 🛑 AND THE QUOTATIONS MUST STILL BE REJECTED, including the markdown bullet.
     A `*` bullet CAN carry the parenthesised phrase - the old comment claiming
     it could not was wrong, and these first fixtures pass only INCIDENTALLY (they
     put `(` right after `* `, eaten by `\S`). The realistic bullet at the end
     (a WORD before the paren, no `\d+s` timer inside it) is the case that
     regressed and is now rejected by the `*` arm's timer gate, not by the glyph. */
  for (const quoted of [
    '  * (esc to interrupt) in a markdown bullet',
    '  - note: (esc to interrupt) cancels',
    'the docs say (esc to interrupt) works',
    '  he said (press esc to interrupt) earlier',
    '* running the tool (esc to interrupt) to cancel',
    '* note (fixed in 5s, see esc to interrupt) ok',
  ]) {
    assert.equal(flagOf(quoted + '\n' + W), true,
      'a quotation was read as a live turn: ' + quoted.trim());
  }

  /* 🛑 THE `^` ANCHOR IS BEHAVIOUR AND NOTHING PINNED IT. Dropping it left the whole
     5030-test suite byte-identical, because every quotation fixture above happens to
     carry NO glyph from the class anywhere in the row, so all four are rejected by
     the glyph requirement alone and none can tell whether the anchor exists. This
     row carries a real frame MID-ROW, so only the anchor can reject it. */
  assert.equal(flagOf('he said · Working (esc to interrupt) yesterday\n' + W), true,
    'a glyph appearing mid-row was read as a live status row, so the ^ anchor is gone');
});

test('#1889: INTERRUPT_LINE outranks this reader, and the five rows say exactly how', () => {
  /**
   * 🛑 THE COMMENT ABOVE THIS BLOCK IN status.js USED TO CLAIM THE OPPOSITE.
   *
   * It said a pane carrying both the wait row and a live spinner shows "the wait
   * line rather than the spinner" as evidence, and called it a reporting nicety.
   * In fact `INTERRUPT_LINE` is tested two checks HIGHER, the live spinner row
   * carries `esc to interrupt`, and the card ends up with NO evidence and NO flag.
   * The flag drives `chat.waitingNote` and the #1966 badge gate, so it was never
   * cosmetic.
   *
   * ✅ ROWS 2 AND 4 ARE CORRECT AND THIS TEST EXISTS PARTLY TO STOP THEM BEING
   * "FIXED". `esc to interrupt` means a turn is genuinely in flight, so the
   * composer QUEUES rather than reads, and `it is mid-task` is the true sentence.
   *
   * ✅ ROW 5 IS NOW FIXED, AND THIS TEST IS HOW IT GOT FIXED. It was pinned as a
   * known defect with a note saying that anyone who narrowed `INTERRUPT_LINE`
   * deliberately should flip the expectation and delete the paragraph. When the
   * fix landed, this row went red and its own failure message said exactly that.
   * A guard that tells the next person what to do when it fires is worth more
   * than one that only says a number changed.
   * 📌 The fix (kosmos#2378) requires the phrase to sit on a row SHAPED like a
   * live status row rather than to appear anywhere in the 25-row tail. NOT
   * proximity to the composer, which the ruling proposed and which does not
   * discriminate: the quoted row below sits 3 rows above the composer, inside any
   * reach the wait reader uses, and two of the real fixtures that reach this code
   * have no composer row at all.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const W = '✻ Waiting for 1 background agent to finish';
  const SPIN = '· Improvising… (35s · ↓ 1.5k tokens · esc to interrupt)';
  const SPIN_NOESC = '· Improvising… (35s · ↓ 1.5k tokens)';

  const flagOf = (body) => classify(pane, body + footer).backgroundWait === true;

  assert.equal(flagOf(W), true, 'the wait row alone lost its flag');
  assert.equal(flagOf(SPIN + '\n' + W), false,
    'a LIVE spinner stopped outranking the wait row; a queued message would be described as read immediately');
  assert.equal(flagOf(SPIN_NOESC + '\n' + W), true,
    'a spinner WITHOUT esc-to-interrupt suppressed the flag, so the trade is wider than INTERRUPT_LINE');
  assert.equal(flagOf(W + '\n' + SPIN), false,
    'order changed the verdict, so the precedence is positional rather than by rule');
  assert.equal(flagOf('  he said (press esc to interrupt) earlier\n' + W), true,
    'a QUOTED esc-to-interrupt suppressed the flag again, so a person messaging a pane at its prompt is told it will go unread (#2378)');
  /* More quotation shapes, because one string is one string. Each carries the
     phrase in a position no live status row uses. */
  for (const quoted of [
    'the docs say (esc to interrupt) works',
    '  - note: (esc to interrupt) cancels',
    '  * (esc to interrupt) in a markdown bullet',
  ]) {
    assert.equal(flagOf(quoted + '\n' + W), true,
      'a quotation was read as a live turn: ' + quoted.trim());
  }
  /* 🛑 AND THE LIVE SHAPES MUST STILL FIRE, or the narrowing traded a false
     positive for a false negative. Both runners, both real fixture spellings. */
  for (const live of [
    '· Working (esc to interrupt)',
    '• Reconnecting... 4/5 (4s • esc to interrupt)',
  ]) {
    assert.equal(flagOf(live + '\n' + W), false,
      'a LIVE interrupt line stopped being recognised, so a queued message reads as read: ' + live);
  }

  /* CONTROL: every row above returns `working` regardless, so the assertions are
     about the FLAG and not about the state accidentally changing under them. */
  for (const body of [W, SPIN + '\n' + W, SPIN_NOESC + '\n' + W, W + '\n' + SPIN,
    '  he said (press esc to interrupt) earlier\n' + W]) {
    assert.equal(classify(pane, body + footer).state, 'working',
      'a row stopped being working, so the flag assertions above are measuring the wrong thing');
  }
});

test('#1889: a background wait and a reported idle are not in conflict, because both are true', () => {
  /**
   * 🛑 THE FALSE CONFLICT #1995 LEFT OPEN BY NAME.
   *
   * #1995 made a scraped WORKING outrank a reported idle and surfaces the report
   * as a conflict. Its own comment names the one honest weakness: "a spinner can
   * IN PRINCIPLE belong to a background subprocess while the agent's own turn has
   * ended", marked reversible if that reading ever matters more.
   *
   * `backgroundWait` makes it detectable rather than in-principle. On this screen
   * the report says THE TURN ENDED and the screen says A BACKGROUND AGENT IS
   * RUNNING, and both are true at once, so there is nothing to reconcile.
   * Surfacing it sends an operator to resolve a contradiction that does not exist.
   *
   * ⚠️ THE STATE IS DELIBERATELY UNCHANGED. #1995's call to lead with the screen
   * stands and this does not reopen #1965; only the false sentence goes. The row
   * below asserts BOTH halves so a future change that flips the state reds here.
   */
  const now = Date.now();
  const freshIdle = { found: true, state: STATE.IDLE, confidence: CONFIDENCE.REPORTED,
    because: 'it is at rest and nothing is needed', at: new Date(now - 30 * 1000).toISOString(), auto: true };
  const waitScrape = { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED,
    because: 'it is waiting on a background agent', backgroundWait: true };

  const got = reconcileReport(freshIdle, waitScrape, now);
  assert.equal(got.state, STATE.WORKING, 'the screen must still lead, per #1995');
  assert.equal(got.conflict, null,
    'a background wait and a reported idle were surfaced as a disagreement, and they are both true');

  /* 🛑 CONTROL: an ORDINARY working screen over the same reported idle must STILL
     raise the conflict. Without this the assertion above is satisfied by deleting
     #1995's arm entirely, which is a different and much worse change. */
  const ordinary = { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is mid-task' };
  const ctl = reconcileReport(freshIdle, ordinary, now);
  assert.equal(ctl.state, STATE.WORKING, '#1995 stopped leading with the screen');
  assert.match(String(ctl.conflict || ''), /last report said it was at rest/,
    '#1995 stopped surfacing the conflict for an ordinary working pane');
});

test('#2808 class 2: reconcileReport carries the self-report `by` so the card can tell a deliberate question from technical junk', () => {
  const now = Date.now();
  const idleScrape = { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is at its prompt' };
  const at = new Date(now).toISOString();

  // A DELIBERATE agent question (by:'agent', class 2): must carry by:'agent' to the card, or
  // the render can never calm it to "has a question".
  const agentQ = { found: true, state: STATE.NEEDS_YOU, because: 'Which venue?', at, by: 'agent' };
  const got = reconcileReport(agentQ, idleScrape, now);
  assert.equal(got.state, STATE.NEEDS_YOU, 'a self-reported question is still needs_you');
  assert.equal(got.reported, true);
  assert.equal(got.by, 'agent', 'by:agent must survive to the card, or the class-2 de-alarm is dead');

  // CONTROL: a class-1 technical prompt (by:'auto') must carry by:'auto', not be mislabelled
  // 'agent' -- else PigeonPete's invisible-handle target would render calm and lose its red fallback.
  const autoJunk = { found: true, state: STATE.NEEDS_YOU, because: 'asking permission to use Bash', at, by: 'auto' };
  assert.equal(reconcileReport(autoJunk, idleScrape, now).by, 'auto', 'class 1 must carry by:auto');

  // CONTROL: a legacy line with no `by` is null, NEVER defaulted to 'agent' (selfreport.js:389 --
  // treating absence as agent-typed would calm real alarms of unknown provenance).
  const legacy = { found: true, state: STATE.NEEDS_YOU, because: 'an older line', at };
  assert.equal(reconcileReport(legacy, idleScrape, now).by, null, 'absence must be null, never agent');
});

test('#1889: the no-count fallback is BEHAVIOUR, and one character of it turns the feature off', () => {
  /**
   * 🛑 THIS WAS DESCRIBED AS BEHAVIOUR AND PINNED BY NOTHING.
   *
   * `backgroundAgentWaitCount` returns 1 when no digit can be read. No fixture in
   * this file reached that branch: instrumented and measured, ZERO hits across the
   * whole file, with the logger proven live by the perturbation below so the zero
   * is a measurement rather than a silent instrument.
   *
   * ⚠️ AND THE PERTURBATION IS THE WHOLE ARGUMENT. Changing that `1` to a `0`
   * leaves the suite GREEN at 184/184 while switching the ENTIRE feature off:
   * `done >= 0` is always true, so every wait row takes the resolving `continue`
   * and nothing ever reads as a background wait again. One character, no signal,
   * in exactly the false-calm direction this card exists to close.
   *
   * The other direction is as bad and was equally unpinned: a large fallback makes
   * every unreadable row read `working` forever.
   *
   * 📌 The row is constructible, which is why this is pinned rather than labelled
   * unreachable like its sibling two lines below: `BACKGROUND_AGENT_WAIT` spells
   * the gap `.*`, so a wait line with a word where the count goes still matches.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const NODIGIT = '✻ Waiting for the background agents to finish';

  /* It really does reach the reader, or the rows below measure nothing. */
  assert.equal(classify(pane, NODIGIT + footer).state, 'working',
    'a digit-less wait row stopped being read at all, so the fallback is unreachable and this test is vacuous');
  assert.equal(classify(pane, NODIGIT + footer).backgroundWait, true,
    'a digit-less wait row lost its flag');

  /* THE FALLBACK'S ACTUAL VALUE, asserted through behaviour rather than by reading
     the constant: a fallback of 1 means ONE completion resolves it. A fallback of
     0 resolves it with none, which is the feature switched off. */
  assert.notEqual(
    classify(pane, NODIGIT + '\n  ⏺ Agent "a" finished · 2m' + footer).state,
    'working',
    'one completion did not resolve a no-count wait, so the fallback is not 1');
  assert.equal(
    classify(pane, NODIGIT + '\n  follow-up output that is not a completion' + footer).state,
    'working',
    'a no-count wait resolved with NO completion below it, which is the fallback being 0 and the whole feature off');
});

test('#1889: the background-wait flag survives EVERY report arm, including the steady-state one', () => {
  /**
   * 🛑 THE ARM THAT LOST IT WAS THE ONE THE FEATURE IS FOR.
   *
   * `reconcileReport`'s fresh-`working` branch builds a NEW object instead of
   * spreading `scraped`, so it dropped every scraped-only field. `backgroundWait`
   * is a fact about the SCREEN: a self-report saying "I am working" does not
   * contradict the screen saying "and the work is a background agent".
   *
   * ⚠️ AND IT IS THE STEADY STATE, NOT AN EDGE CASE. `kosmos-report-hook.sh` fires
   * `report working --auto` on PreToolUse throttled to one line per 60s, and the
   * background agent's own tool calls re-heartbeat the parent, so the report stays
   * FRESH for the whole wait against a 300s decay window. The flag was therefore
   * false exactly when the feature was supposed to fire, and the person got the
   * false sentence back.
   *
   * All five arms are pinned so a future refactor of any one of them reds here.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const now = Date.now();
  const scraped = classify(pane, '✻ Waiting for 1 background agent to finish' + footer);
  assert.equal(scraped.backgroundWait, true, 'the fixture stopped being a background wait');

  const rep = (state, ageMs) => ({ found: true, state, confidence: CONFIDENCE.REPORTED,
    because: 'r', at: new Date(now - ageMs).toISOString(), auto: true });

  for (const [label, reported] of [
    ['no report', null],
    ['a FRESH working report (the steady state of a live wait)', rep(STATE.WORKING, 30 * 1000)],
    ['a STALE working report', rep(STATE.WORKING, 10 * 60 * 1000)],
    ['a FRESH idle report', rep(STATE.IDLE, 30 * 1000)],
    ['a STALE idle report', rep(STATE.IDLE, 10 * 60 * 1000)],
  ]) {
    const got = reconcileReport(reported, scraped, now);
    assert.equal(got.state, STATE.WORKING, 'the verdict stopped being working with ' + label);
    assert.equal(got.backgroundWait, true,
      'the background-wait flag was lost with ' + label + ', so the board tells a person their message will go unread on a pane at its prompt');
  }

  /* 🛑 CONTROL, AND IT IS WHAT STOPS THE FIX BEING "SET IT TRUE EVERYWHERE". An
     ORDINARY mid-turn pane must come back false on the same arm, or the assertions
     above are satisfied by a constant rather than by the flag being carried. */
  const ordinary = classify(pane, '· Improvising… (35s · ↓ 1.5k tokens)' + footer);
  assert.equal(ordinary.state, STATE.WORKING, 'the control fixture is not a working pane');
  assert.notEqual(ordinary.backgroundWait, true, 'the control fixture is itself a background wait');
  assert.equal(reconcileReport(rep(STATE.WORKING, 30 * 1000), ordinary, now).backgroundWait, false,
    'an ordinary mid-turn pane claimed a background wait');
});

test('#1889: a decayed report on a background wait is not a broken reporter', () => {
  /**
   * ⚠️ THIS DOCSTRING DESCRIBES HISTORY. #3529 (Josh, 2026-09-23) removed the
   * "reporter may be broken" sentence from rule 5 ENTIRELY, so the accusation no
   * longer fires for ANY decayed working scrape, not just the background-wait
   * one. The test below now pins that removal (see the control block); the
   * framing here is kept because it records why the background-wait exemption
   * once existed and why dropping the accusation outright was safe.
   *
   * 🛑 THE ONE PLACE THIS DIFF COULD ONCE HAVE MADE THE BOARD LESS TRUTHFUL, and
   * it shipped with no coverage until this row existed.
   *
   * `reconcileReport` rule 5 USED TO say "its reports stopped arriving while its
   * screen still shows work, so the reporter may be broken" whenever a stale
   * report met a scraped WORKING. On a background wait that sentence was false BY
   * CONSTRUCTION: the report hook fires on PreToolUse, no tools fire while only a
   * background agent runs, so a healthy reporter cannot heartbeat and any wait
   * past REPORT_WORKING_DECAY_MS decays. Live example while writing this: a wait
   * held for 9m 48s.
   *
   * ⚠️ The gate was keyed on a STRUCTURAL flag, not on the `because` prose. Keyed
   * on the string, rewording either end left the suite green while the gate
   * stopped firing and the false sentence came back.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'x' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');
  const scraped = classify(pane, '✻ Waiting for 1 background agent to finish' + footer);
  assert.equal(scraped.state, 'working');
  assert.equal(scraped.backgroundWait, true, 'the scraped result must carry the structural flag');

  const now = Date.now();
  /* 🛑 `at` MUST BE AN ISO STRING, WHICH IS WHAT `selfreport.read` RETURNS. An
     earlier version passed a raw epoch NUMBER; `Date.parse(number)` is NaN, so
     the report went stale through the `!Number.isFinite` arm rather than through
     AGE, and this row would have passed identically if the decay window were a
     year. It exercised the gate while testing nothing about the window it names. */
  const stale = { found: true, state: 'working', because: 'running Bash',
    at: new Date(now - (REPORT_WORKING_DECAY_MS + 60000)).toISOString(), auto: true };
  const got = reconcileReport(stale, scraped, now);
  assert.equal(got.state, 'working', 'the state must stay working');
  assert.equal(got.conflict, null,
    'a healthy reporter was accused of being broken on a wait it cannot heartbeat through');

  /* #3529 (Josh, 2026-09-23): the reporter-broken accusation ("its reports
     stopped arriving... the reporter may be broken") is now removed for EVERY
     decayed working scrape, not just the background-wait one -- Josh asked for
     that message gone from the app. So the case this exemption used to single
     out and the "other" working case now agree: no conflict, state still
     working. This asserts that the accusation no longer fires anywhere (what was
     once the control now pins the removal), while the state precedence is
     unchanged. */
  const other = classify(pane, '· Improvising… (35s · ↓ 1.5k tokens)' + footer);
  assert.equal(other.state, 'working');
  assert.notEqual(other.backgroundWait, true);
  const accused = reconcileReport(stale, other, now);
  assert.equal(accused.state, 'working', 'the decayed working scrape must still read working');
  assert.equal(accused.conflict, null,
    'the removed reporter-broken accusation is firing again (#3529)');
});

test('#1889: the full shape contract for the background-agent wait reader', () => {
  /**
   * 🛑 ONE TABLE, ITS OWN `test()`, BECAUSE THIS READER OSCILLATED. Two
   * consecutive review rounds found a BLOCKER that was an over-correction of the
   * previous round's fix: adding a `$` anchor to reject prose rejected the
   * vendor's own ` · …` suffixes; widening to catch the composed form had earlier
   * let prose in. Each fix was pinned by an assertion aimed only at itself, so
   * nothing failed when the opposite side broke.
   *
   * This table states the WHOLE contract in one place, so a change that fixes one
   * column and breaks another cannot pass. It lives in its own `test()` rather
   * than appended to the big one because a single block stops at its first
   * failing assertion, which hides exactly this kind of trade.
   */
  const pane = { session: 'made-here', name: 'made-here', claim: 'made-here', command: '2.1.258', title: 'Acknowledge readiness' };
  const footer = ['', '────', '❯ ', '────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents'].join('\n');

  const WORKING = [
    // the observed line, and the counts the vendor interpolates
    '✻ Waiting for 1 background agent to finish',
    '✻ Waiting for 3 background agents to finish',
    // the composed form that joins both counters; it matches through the
    // `background agents?` phrase
    '✻ Waiting for 1 background agent and 2 dynamic workflows to finish',
    '✻ Waiting for 3 background agents and 1 dynamic workflow to finish',
    // NOTE: no other glyph is listed on purpose. This row's glyph is the fixed
    // constant `✻` in the bundle, not the rotating spinner, so `·`/`✳`/`✶` are
    // shapes the vendor cannot draw here and belong in NOT_WORKING below.
    // ungated siblings the vendor appends to the same Ink row
    '✻ Waiting for 1 background agent to finish · 3 messages hidden (/focus to show)',
    '✻ Waiting for 1 background agent to finish · 45.2k / 100k (45%)',
    '✻ Waiting for 1 background agent to finish · 45.2k / 100k (45%) · 2 nudges',
    '✻ Waiting for 1 background agent to finish   ',
    // spaces eaten by a `-J` wrap join, which is how #1234 failed
    '✻ Waiting for 1 backgroundagent to finish',
    '✻ Waiting for1 background agent to finish',
    '✻ Waiting for 1 background agentto finish',
  ];
  const NOT_WORKING = [
    '* Waiting for 3 background agents to finish',           // a markdown bullet
    '⏺ Waiting for 1 background agent to finish',            // the transcript glyph
    '  Waiting for 1 background agent to finish',            // no glyph at all
    '✻ Waiting for permission',                              // blocked on a human
    '✻ Waiting for authorization',
    '✻ Waiting for team lead approval',
    '✻ Waiting for permission to run the background agents to finish the job',
    '· Waiting for N background agents to finish is the line #1889 handles',
    '✻ Waiting for CI to finish',                            // a wait with no counter
    '✻ Waiting for the server to finish',
    /* The counter phrase is `background agents?`, not `agents?`: dropping the
       word left the suite green, so nothing pinned the branch's central claim. */
    '✻ Waiting for 2 agents to finish',
    '✻ Waiting for 3 review agents to finish',
    /* 🛑 WORKFLOW-ONLY IS DELIBERATELY NOT MATCHED. It once was, and it could
       never be RESOLVED BY THIS READER: the resolution check keys on the
       agent-completion notification, so such a pane read `working` forever --
       worse than origin/main.
       ⚠️ NOT because the vendor lacks one. `Dynamic workflow "x" completed` and
       `… failed:` are both in the bundle, so the arm IS buildable with its own
       marker. It was removed because it had been widened to from render JSX with
       no live capture. An earlier version of this comment said no equivalent
       exists, which would tell whoever re-adds it that the marker cannot be
       built.
       The composed form above still matches through its agent phrase. */
    '✻ Waiting for 2 dynamic workflows to finish',
    '✻ Waiting for 1 dynamic workflow to finish',
  ];

  for (const line of WORKING) {
    assert.equal(classify(pane, line + footer).state, 'working',
      'a real render was read as idle: ' + JSON.stringify(line));
  }
  for (const line of NOT_WORKING) {
    assert.notEqual(classify(pane, line + footer).state, 'working',
      'a non-status line was read as a working agent: ' + JSON.stringify(line));
  }
});

test('a card reads the transcript of ITS OWN session, not of the name it shares', () => {
  // ⚠️ The board's name is the session with `-discord` stripped, so `foo` and
  // `foo-discord` are one name and two sessions — the collision this module
  // already says it exists to survive. Trying both registry spellings for a
  // NAME reopened it one level down: the surviving card could show the other
  // agent's model and memory at structured confidence, which is the "confident
  // numbers about the wrong conversation" this whole resolution path was built
  // to prevent. The caller holds the pane, so it passes the real session.
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const dir = nodePath.join(root, 'agent-registry');
  fs.mkdirSync(dir, { recursive: true });
  // The DECOY: a registry entry for the un-suffixed session `twin`, which is a
  // different agent that happens to share the board name.
  fs.writeFileSync(nodePath.join(dir, 'twin_0.0.json'),
    JSON.stringify({ session_name: 'twin', session_id: 'sess-twin' }), 'utf8');
  const projects = nodePath.join(root, 'projects', 'twin');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-twin.jsonl'),
    JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 90000 } } }) + '\n', 'utf8');

  setPaneSource(() => 'twin-discord\t0.0\t2.1.227\t0\t\t✳ Claude Code');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === 'twin');
    assert.ok(card, 'the fixture did not produce a card');
    assert.equal(card.isNamedOurs, true, 'the fixture is not a tied card, so this tests the wrong thing');
    assert.equal(card.model, null,
      "the card read the OTHER twin's transcript because they share a board name");
    assert.equal(card.context.percent, null, "the card reported the other twin's memory as its own");

    // ⚠️ THE CONTROL. Rename the decoy to this session's own spelling and the
    // same numbers must appear — otherwise the nulls above are nulls for some
    // unrelated reason and this test would pass with the fix reverted.
    fs.writeFileSync(nodePath.join(dir, 'twin-discord_0.0.json'),
      JSON.stringify({ session_name: 'twin-discord', session_id: 'sess-twin' }), 'utf8');
    const own = snapshot().agents.find((a) => a.sessionName === 'twin');
    assert.equal(own.model, 'claude-opus-5',
      'the card cannot read its own session either, so the nulls above prove nothing');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a session name that could walk out of the registry directory reads nothing', () => {
  // ⚠️ tmux accepts a `/` in a session name -- measured: `tmux new -s 'a/b'`
  // succeeds. So a local session called `../../whatever-discord` is tied by the
  // legacy suffix arm, and both the board name and the real session are joined
  // into a registry FILENAME. `instructions.registryKey` exists to refuse
  // exactly this shape, and threading the real session through this resolver
  // routed around it.
  //
  // Planted where the traversal would land, so this fails loudly if the guard
  // goes rather than passing because the file happens not to exist.
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  // ⚠️ Planted at EXACTLY the path the traversal would resolve to:
  // join(root, 'agent-registry', '../outside-the-root-discord_0.0.json') lands
  // in the root itself. The first version of this fixture planted a differently
  // named file, so the nulls it asserted were nulls because nothing was there —
  // a vacuous gate test, which the mutation run caught by staying green with
  // the guard removed.
  const outside = nodePath.join(root, 'outside-the-root-discord_0.0.json');
  fs.writeFileSync(outside, JSON.stringify({ session_id: 'sess-outside' }), 'utf8');
  const projects = nodePath.join(root, 'projects', 'elsewhere');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-outside.jsonl'),
    JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 50000 } } }) + '\n', 'utf8');

  setPaneSource(() => '../outside-the-root-discord\t0.0\t2.1.227\t0\t\t✳ Claude Code');
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.session === '../outside-the-root-discord');
    assert.ok(card, 'the fixture did not produce a card');
    assert.equal(card.model, null,
      'a session name walked out of the registry directory and read a file outside it');
    assert.equal(card.context.percent, null, 'the same, for the memory ring');

    // ⚠️ THE CONTROL. The planted file IS readable and DOES produce numbers when
    // asked for under a name that cannot traverse -- otherwise the nulls above
    // are nulls because nothing was there, and this test proves nothing.
    const inside = nodePath.join(root, 'agent-registry', 'plain-name_0.0.json');
    fs.mkdirSync(nodePath.dirname(inside), { recursive: true });
    fs.writeFileSync(inside, JSON.stringify({ session_name: 'plain-name', session_id: 'sess-outside' }), 'utf8');
    setPaneSource(() => 'plain-name\t0.0\t2.1.227\t0\tplain-name\t✳ Claude Code');
    const ok = snapshot().agents.find((a) => a.sessionName === 'plain-name');
    assert.equal(ok.model, 'claude-opus-5',
      'the planted transcript is unreadable anyway, so the assertions above are vacuous');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a claimed session cannot displace the real agent that shares its name', () => {
  // ⚠️ THE COLLISION THE CLAIM ARM CREATED. `onePanePerSession` keys on the
  // board NAME, and `angel` and `angel-discord` are one name. Before the claim
  // existed only the suffixed session could be "ours", so this tie could not
  // arise. Now any local process can run
  //
  //     tmux new -s angel && tmux set-option -t angel @kosmos_agent angel
  //
  // and both panes rank identically -- so the winner was whichever tmux listed
  // first. Measured before the fix: the roster came back with ONE entry, the
  // impostor's, and the real agent was not on the board at all. Everything
  // keyed on the name followed it: instruction reads and writes, and the
  // name-keyed gates.
  setPaneSource(() => [
    'angel\t0.0\t2.1.212\t0\tangel\t✳ Claude Code',
    'angel-discord\t0.0\t2.1.212\t0\t\t✳ Claude Code',
  ].join('\n'));
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const roster = require('./status').paneRoster();
    const angels = roster.filter((a) => a.sessionName === 'angel');
    assert.equal(angels.length, 1, 'the collision produced two entries under one name');
    assert.equal(angels[0].session, 'angel-discord',
      'a session that merely claims the name displaced the real agent, and every '
      + 'name-keyed read and write follows it');

    // ⚠️ THE CONTROL. With no impostor, the same fixture must still resolve --
    // otherwise this passes because nothing resolves at all.
    setPaneSource(() => 'angel-discord\t0.0\t2.1.212\t0\t\t✳ Claude Code');
    assert.equal(require('./status').paneRoster().filter((a) => a.sessionName === 'angel').length, 1,
      'the real agent does not resolve on its own, so the assertion above is vacuous');

    // ⚠️ AND WHATEVER EACH IS RUNNING. The first version of this tie-break only
    // preferred a suffixed pane that was running unambiguous Claude, so a real
    // agent CRASHED to a shell still lost its name to a claimed impostor that
    // was running -- the worst available case, because the crash is then hidden
    // on the very card whose Restart button exists for it, while a write still
    // reaches the real agent's boot file.
    setPaneSource(() => [
      'angel\t0.0\t2.1.212\t0\tangel\t✳ Claude Code',
      'angel-discord\t0.0\t-zsh\t0\t\tzsh',
    ].join('\n'));
    const crashed = require('./status').paneRoster().filter((a) => a.sessionName === 'angel');
    assert.equal(crashed.length, 1);
    assert.equal(crashed[0].session, 'angel-discord',
      'a claimed impostor took the name of a real agent that had crashed to a shell');

    // ⚠️ AND THE OTHER CONTROL: a claimed session with NO suffixed twin is
    // still ours. That is the whole point of the claim, and a tie-break that
    // took it away would break every agent this product creates.
    setPaneSource(() => 'made-by-kosmos\t0.0\t2.1.212\t0\tmade-by-kosmos\t✳ Claude Code');
    const mine = require('./status').paneRoster().find((a) => a.sessionName === 'made-by-kosmos');
    assert.ok(mine && mine.isNamedOurs, 'a created agent stopped being recognised as ours');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a line with no separator is not an agent, and losing the whole answer is not an empty machine', () => {
  // ⚠️ BOTH HALVES, because the second one is what actually cost fourteen hours.
  //
  // Measured on this machine: without a UTF-8 locale, tmux SANITISES its own
  // format output and replaces the tab separators with underscores. The board
  // then showed thirteen agents named `angel-discord_0.0_2.1.223_0__ …` --
  // populated, confident, and wrong, with each garbage entry carrying a name, a
  // rank and a target into everything downstream.
  const mangled = 'angel-discord_0.0_2.1.223_0__ add-editable-agent-detail';
  assert.deepEqual(parsePanes(mangled), [],
    'a line with no separator became an agent whose name is the entire line');

  // ⚠️ And it must not become "no agents". Before the LANG fix the board served
  // 200 with an empty fleet for fourteen hours while thirteen agents ran,
  // because a mangled answer and no answer are indistinguishable once the bad
  // lines are dropped. Dropping them silently would rebuild that exact state.
  setPaneSource(() => mangled);
  setPaneCapture(() => '');
  try {
    // The GATE, which decides whether a write reaches an agent.
    assert.throws(() => require('./status').paneRoster(), /could not make sense of what came back/,
      'the gate read an unreadable answer as "nobody is claiming this name"');

    // ⚠️ AND THE BOARD. This one was missing, and a mutation run found it:
    // removing the refusal from `listPanes` left the whole suite green while
    // the board went back to showing an empty machine -- the exact fourteen-hour
    // state this test is named after. A guarantee claimed in a comment and
    // pinned nowhere is the shape this codebase keeps paying for.
    assert.throws(() => snapshot(), /could not make sense of what came back/,
      'the board was handed an empty fleet for an answer nothing in it could be read from');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }

  // ⚠️ THE CONTROL, in two parts. A TRUNCATED line is still an agent -- it
  // names a session we can identify, and its missing fields default to the
  // unsafe answer -- so this must not have become "drop anything imperfect",
  // which would hide a running agent instead of showing a garbage one.
  assert.equal(parsePanes('zeta-discord\t0.0\t2.1.212').length, 1,
    'a truncated line was dropped, which hides a real agent rather than showing it carefully');
  assert.equal(parsePanes('zeta-discord\t0.0\t2.1.212\t0\ttitle').length, 1,
    'a well-formed line was dropped, so the rule refuses everything');
});

test('a fleet that is partly unreadable is shown with the gap counted, not quietly trimmed', () => {
  // ⚠️ One readable line and one mangled one is the state where silence is most
  // tempting and most wrong: the board can show SOMETHING, so it does, and the
  // missing agent simply is not there. The count is what lets the screen say
  // that part of the fleet could not be read rather than presenting what is
  // left as all of it.
  setPaneSource(() => ['angel-discord\t0.0\t2.1.212\t0\t✳ Claude Code',
    'mikey-discord_0.0_2.1.223_0__ mangled'].join('\n'));
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const snap = snapshot();
    assert.equal(snap.agents.length, 1, 'the readable agent was lost along with the garbage one');
    assert.equal(snap.counts.unreadableLines, 1,
      'the board was handed a partial fleet with nothing saying part of it is missing');

    // THE CONTROL: a wholly readable answer reports no gap, so the count is not
    // just always one.
    setPaneSource(() => 'angel-discord\t0.0\t2.1.212\t0\t✳ Claude Code');
    assert.equal(snapshot().counts.unreadableLines, 0,
      'a clean answer still reports unreadable lines, so the count means nothing');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('one unreadable line does not take the gate away from the whole fleet', () => {
  // ⚠️ THE PARTIAL CASE, pinned as a DECISION. Refusing here on any unreadable
  // line would take every name-keyed read and write away from every agent on
  // the machine because one pane's line was mangled: a machine-wide outage from
  // a cosmetic fault. So the gate keeps working for the agents it could read,
  // and the agents it could not are simply absent -- which `knownAgent` answers
  // false for, failing closed.
  //
  // Unpinned, this was free to flip in either direction: a mutation making the
  // gate refuse on ANY rejected line left the whole suite green.
  setPaneSource(() => ['angel-discord\t0.0\t2.1.212\t0\t✳ Claude Code',
    'mikey-discord_0.0_2.1.223_0__ mangled'].join('\n'));
  try {
    const roster = require('./status').paneRoster();
    assert.equal(roster.length, 1, 'the readable agent was lost with the garbage one');
    assert.equal(roster[0].sessionName, 'angel',
      'the surviving entry is not the agent whose line was readable');

    // ⚠️ AND THE OTHER DIRECTION. An answer with NOTHING readable still refuses,
    // so this leniency is scoped to the partial case rather than having quietly
    // removed the refusal altogether.
    setPaneSource(() => 'mikey-discord_0.0_2.1.223_0__ mangled');
    assert.throws(() => require('./status').paneRoster(), /could not make sense of what came back/,
      'the gate now accepts an answer it could read nothing from');
  } finally {
    setPaneSource(null);
  }
});

// ---------------------------------------------------------------------------
// "there are no sessions" is not "we could not ask"
// ---------------------------------------------------------------------------

test('tmux answering that no server is running is an EMPTY fleet, not a blind one', () => {
  // ⚠️ AGAINST A REAL FAILING TMUX, not an invented error object. The whole
  // defect being closed here is a shape mismatch between what a producer really
  // returns and what a test believed it returns, so the input is produced by
  // running the real program against a socket that does not exist.
  const socket = `kosmos-no-server-probe-${process.pid}`;
  const got = require('./status').shDetail('tmux', ['-L', socket, 'list-panes', '-a']);

  if (!got.ran) {
    // tmux is not installed on this machine. Say so rather than passing: a
    // silent skip here would be a test that reports success for never running.
    assert.equal(require('./status').tmuxSaidNoServer(got), false,
      'a program that never started must never read as "there are no sessions"');
    return;
  }

  assert.notEqual(got.status, 0, 'the control: this call really did fail');
  assert.ok(got.err, 'the control: tmux really did say something on stderr');
  assert.equal(require('./status').tmuxSaidNoServer(got), true,
    'a machine with tmux installed and nothing running reads as unreachable, so '
    + 'a first-run board says "we cannot read the agents" about a machine it just looked at');
});

test('a program that cannot be run at all is still "we could not ask"', () => {
  // The other half, and the one that must NOT be softened into an empty fleet:
  // tmux missing entirely is exactly the case the refusal exists for.
  const got = require('./status').shDetail('kosmos-no-such-program-anywhere', ['--version']);
  assert.equal(got.ran, false, 'the control: this program really is absent');
  assert.equal(require('./status').tmuxSaidNoServer(got), false);
});

test('a tmux failure we do not recognise still refuses, rather than reading as empty', { skip: process.platform === 'linux' && 'measured on ubuntu-latest (#4919): Linux tmux answers a plain file at the socket path with "no server running", so this probe cannot produce the connect error it needs' }, () => {
  // ⚠️ FAILS CLOSED, against a REAL tmux error that is not "no server".
  //
  // MEASURED on this machine: a plain file sitting where the socket should be
  // answers `error connecting to <path> (Socket operation on non-socket)`. That
  // matches "error connecting to" and NOT "no such file or directory" — so it
  // is exactly the input that separates the tight rule from the loose one. The
  // first version of the rule accepted any "error connecting to" and would have
  // reported this machine as having no agents; a socket we lack permission to
  // reach reads the same way.
  const os = require('node:os');
  const fsx = require('node:fs');
  const nodePathx = require('node:path');
  const dir = fsx.mkdtempSync(nodePathx.join(os.tmpdir(), 'kosmos-tmux-'));
  const sockDir = nodePathx.join(dir, `tmux-${process.getuid ? process.getuid() : 0}`);
  fsx.mkdirSync(sockDir, { recursive: true });
  fsx.chmodSync(sockDir, 0o700);
  fsx.writeFileSync(nodePathx.join(sockDir, 'notasocket'), '');
  const had = process.env.TMUX_TMPDIR;
  try {
    process.env.TMUX_TMPDIR = dir;
    const got = require('./status').shDetail('tmux', ['-L', 'notasocket', 'list-panes', '-a']);
    // ⚠️ NOT a silent return. A skip that asserts nothing reports green for
    // never having run, which the first test in this block refuses by name —
    // and then two of its siblings did exactly that. On a machine without tmux
    // the fact still worth pinning is that a program which never started can
    // never read as "there are no sessions".
    if (!got.ran) {
      assert.equal(require('./status').tmuxSaidNoServer(got), false,
        'tmux is absent here, and a program that never started read as an empty fleet');
      return;
    }
    // The control: this really is a connect error, so a rule keyed on that
    // phrase would fire — which is what makes the `false` below meaningful.
    assert.match(got.err, /error connecting to/,
      `the probe did not reproduce a connect error (tmux said: ${got.err.trim()})`);
    assert.doesNotMatch(got.err, /no such file or directory/i,
      'the probe produced the ordinary missing-socket error, so it is not exercising '
      + 'the case that separates the tight rule from the loose one');
    assert.equal(require('./status').tmuxSaidNoServer(got), false,
      'a tmux error that is not "no server" was read as a machine with no agents');
  } finally {
    if (had === undefined) delete process.env.TMUX_TMPDIR; else process.env.TMUX_TMPDIR = had;
    fsx.rmSync(dir, { recursive: true, force: true });
  }
});

test('a machine with tmux and no sessions shows an EMPTY board, not an unreadable one', () => {
  // ⚠️ THE WIRING, not the predicate. `tmuxSaidNoServer` had three tests and
  // deleting its call from `tmuxPanes` left every one of them green — the same
  // unpinnable-wiring shape that `setPaneSource` was introduced for. This one
  // goes through the real `tmux` binary with `TMUX_TMPDIR` pointed at an empty
  // directory, so the default socket genuinely does not exist: the state of
  // every machine that has tmux installed and has not started an agent yet,
  // which is the first-run machine this product is for.
  const os = require('node:os');
  const fsx = require('node:fs');
  const nodePathx = require('node:path');
  const status = require('./status');
  const dir = fsx.mkdtempSync(nodePathx.join(os.tmpdir(), 'kosmos-empty-'));
  const had = process.env.TMUX_TMPDIR;
  // ⚠️ `TMUX` TOO. This suite runs INSIDE a tmux pane, and tmux prefers the
  // socket named by `$TMUX` over `TMUX_TMPDIR` — so without this the probe
  // reached the operator's REAL server and the test measured the live fleet
  // while claiming to measure an empty machine. Exactly the wrong-world
  // failure this branch keeps finding, in the test written to prevent it.
  const hadTmux = process.env.TMUX;
  status.setPaneSource(null);   // the REAL tmux path, not the seam
  try {
    process.env.TMUX_TMPDIR = dir;
    delete process.env.TMUX;
    if (!status.shDetail('tmux', ['-V']).ran) {
      // Same rule as above: say what is still true rather than passing silently.
      /* ⚠️ THE COPY SWEEP MOVED THIS SENTENCE AND THIS PIN WAS MISSED, because
         the arm only runs where tmux is NOT installed. On a machine with tmux
         it never executes, so the suite stayed green here while the assertion
         was dead -- and it would have failed on a runner without tmux, which is
         the machine the test is named for. A pin inside a
         host-capability branch is invisible to every run on the wrong host. */
      assert.throws(() => status.snapshot(), /could not see what is running on this computer/,
        'tmux is absent here, and the board did not refuse to speak about a machine it cannot see');
      return;
    }
    // The control: this really is the no-server state, and not a live server we
    // happened to reach.
    const probe = status.shDetail('tmux', ['list-panes', '-a']);
    assert.equal(probe.ran, true);
    assert.notEqual(probe.status, 0,
      'the probe reached a RUNNING tmux server, so this test is measuring the '
      + 'real fleet rather than an empty machine');

    const board = status.snapshot();
    assert.deepEqual(board.agents, [], 'a machine with no sessions is an empty board');
    assert.equal(board.counts.total, 0);
    assert.equal(board.counts.unreadableLines, 0, 'nothing was unreadable -- there was nothing');
    assert.deepEqual(status.paneRoster(), [],
      'the gate refused a machine it had successfully looked at, so every '
      + 'name-keyed route 404s on a first-run computer');
  } finally {
    if (had === undefined) delete process.env.TMUX_TMPDIR; else process.env.TMUX_TMPDIR = had;
    if (hadTmux === undefined) delete process.env.TMUX; else process.env.TMUX = hadTmux;
    fsx.rmSync(dir, { recursive: true, force: true });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// "Nothing yet" is not "we could not look"
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Drive one agent through `snapshot()` and hand back its context reading.
 * The pane fixture is the same shape the created-agent test above uses.
 */
function contextFor(name, seed, running = true) {
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const regDir = nodePath.join(root, 'agent-registry');
  fs.mkdirSync(regDir, { recursive: true });
  const entry = nodePath.join(regDir, `${name}_0.0.json`);
  const projects = nodePath.join(root, 'projects', name);
  fs.mkdirSync(projects, { recursive: true });
  const transcript = nodePath.join(projects, `sess-${name}.jsonl`);

  seed({ entry, transcript, write: () => fs.writeFileSync(entry, JSON.stringify({
    session_name: name, session_id: `sess-${name}`, cwd: '/somewhere',
  }), 'utf8') });

  /* ⚠️ THE COMMAND STILL VARIES, but nothing in `readContext` reads it any
     more. It is here so these fixtures cover both a live Claude pane and a
     crashed agent's shell — and so that a future version which starts keying on
     the command again has both cases in front of it. PANE_COLUMNS in order:
     session, pane, command, inMode, claim, title. */
  setPaneSource(() => `${name}\t0.0\t${running ? '2.1.227' : 'zsh'}\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, `the fixture for ${name} produced no card at all`);
    return card.context;
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
}

test('a RUNNING agent with no registry entry is not told it has never started', () => {
  /**
   * ⚠️ THE STATE JOSH SCREENSHOTTED. He made an agent, and its card said
   * "Unknown" with a ring whose label read "Memory could not be read" — a
   * CLAIM that something exists and we failed at it, made about an agent
   * thirty seconds old with nothing to read.
   *
   * 🔑 The rule this pins (Mona Lisa, 2026-08-21): "not yet" is a claim about
   * where an agent is in its life and "unknown" is an admission about what we
   * can see. A wrong claim is worse than a vague admission, so every case that
   * cannot be told apart WITHOUT A THRESHOLD goes to the admission — and the
   * threshold we specifically refused is the agent's age.
   */
  /**
   * 🛑 THE BLOCKER THIS REPLACES WAS A FALSE CLAIM ON A WORKING AGENT. "No
   * registry entry" reads like a clean absence and is not one: the key is
   * `<session>_<window>.<pane>` and we only ever build `_0.0`, so an agent in
   * pane 0.1 has an entry we never look for; a config root with no
   * `agent-registry` directory has none to find; entries get rotated away.
   * In every one of those the agent is UP and may be at 95%, and the card said
   * "nothing has been recorded, that is normal for a new agent".
   *
   * ⚠️ THE MOTIVATING CASE IS NOT THIS BRANCH. A genuinely new agent has a
   * registry entry and a transcript within moments; what it does not have yet
   * is a usage row, which is the branch below. So sending this one to the
   * admission costs the feature nothing.
   */
  const ctx = contextFor('brandnew', () => { /* no registry entry at all */ });
  assert.equal(ctx.percent, null, 'the fixture produced a reading, so this tests nothing');
  assert.equal(ctx.notYet, false, 'a running agent was reported as one that has never started');
});

test('a registry entry whose transcript is GONE is unknown, not "not yet"', () => {
  /**
   * ⚠️ THE SECOND HALF OF THE SAME COLLAPSE, and it resolves the other way.
   * Both states returned a bare `null` from `transcriptFor`. Something existed
   * here and is not there now, so "not yet" would be false in a SPECIFIC way
   * rather than merely vague — it was read, once.
   */
  const ctx = contextFor('vanished', ({ write }) => { write(); /* and no transcript file */ });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false, 'a transcript that disappeared was reported as one never written');
});

test('an EMPTY transcript is UNKNOWN, because an empty file says nothing about the agent', () => {
  /**
   * ⚠️ THE WORSE OF THE TWO COLLAPSES. `tailBytes` returns '' for a file that
   * is there and empty, and null when the read threw; the caller tested
   * `if (!text)` and put both in the same arm. An empty transcript is exactly
   * the state Claude Code leaves one in the instant it opens the file — so the
   * NEWEST agent on the machine was the one reported as unreadable.
   */
  /**
   * ⚠️ THE COLLAPSE IS STILL THE FINDING: `tailBytes` returns '' for an empty
   * file and null for a failed read, and `if (!text)` put both in one arm.
   * But the arm it belongs in depends on whether the agent is RUNNING —
   * Claude Code opens a FRESH transcript when it compacts, so an agent that
   * just filled its context is indistinguishable from one that never ran.
   * Separating those needs the agent's age, which is the threshold this change
   * refused, so a running one goes to the admission.
   */
  const ctx = contextFor('justopened', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript, '', 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false, 'an empty file was read as evidence the agent is new');
  /* ⚠️ THE ASSERTION USED TO PIN A FALSE EXPLANATION — /compacts/ — which made
     a wrong premise a suite invariant: correcting the sentence would have
     broken a green test. It pins the SHAPE of the answer instead. */
  assert.match(ctx.because, /empty/);

  // ⚠️ AND WITH THE PANE AT A SHELL TOO. An earlier version made this arm
  // depend on whether the pane looked like Claude, which only moved the guess
  // somewhere harder to see.
  const idle = contextFor('justopened-idle', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript, '', 'utf8');
  }, false);
  assert.equal(idle.notYet, false, 'a crashed agent that had compacted was told it had never run');
});

test('usage that is present but sums to zero is UNKNOWN, because telling those apart needs an age', () => {
  /**
   * 🛑 THE TIE-BREAKER DOING ITS WORK, and the case that shows it is a rule
   * rather than a preference. A usage record summing to zero could be a
   * session that has genuinely done nothing, or data that is wrong. The only
   * separator available is how old the agent is, and a threshold is the thing
   * this whole split refused — so it resolves to the admission.
   */
  const ctx = contextFor('zerousage', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript,
      JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 0 } } }) + '\n', 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false, 'we claimed an agent was new when we only could not tell');
});

test('a real reading is neither, and the control proves the fixtures above are not all just null', () => {
  /**
   * ⚠️ THE POSITIVE CONTROL. Every assertion above is about a `null` percent,
   * and a harness that silently produced no reading for ANY fixture would pass
   * all five. This one has to come back measured.
   */
  const ctx = contextFor('measured', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript,
      JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } } }) + '\n', 'utf8');
  });
  assert.ok(ctx.percent !== null, 'the harness cannot produce a reading at all, so the nulls above prove nothing');
  assert.equal(ctx.notYet, false);
});

test('a huge transcript whose tail holds no usage row is UNKNOWN, never "not yet"', () => {
  /**
   * 🛑 THE SAME BUG WITH THE SIGN FLIPPED, and it was in the fix. The reading
   * comes from the LAST 256KB of a transcript that can reach 8MB, so "no usage
   * rows here" is a statement about a window, not a file. One oversized tool
   * result at the end pushes every usage row out of view — and the card would
   * then say "Not yet read" with the note "that is normal for an agent this
   * new. There is nothing wrong with it" for an agent that may be at 95%.
   *
   * ⚠️ Separable WITHOUT A THRESHOLD, which is the only reason it is separated:
   * whether the read covered the whole file is a fact the read already has.
   */
  const ctx = contextFor('bigtail', ({ transcript, write }) => {
    write();
    // A real usage row, then far more than the window of padding after it.
    const usage = JSON.stringify({ message: { model: 'claude-opus-5', usage: { input_tokens: 90000 } } }) + '\n';
    const pad = JSON.stringify({ type: 'tool_result', content: 'x'.repeat(400000) }) + '\n';
    fs.writeFileSync(transcript, usage + pad, 'utf8');
  });
  assert.equal(ctx.percent, null, 'the usage row was inside the window, so this tests nothing');
  assert.equal(ctx.notYet, false, 'an agent with a huge transcript was reported as one that has never run');
});

test('a SMALL transcript with no usage row really is "not yet"', () => {
  /**
   * ⚠️ THE CONTROL ON THE FIX ABOVE. Without it, answering `notYet: false` for
   * every missing-usage case would pass the truncation test and quietly undo
   * the thing this whole change is for.
   */
  const ctx = contextFor('smalltail', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript, JSON.stringify({ type: 'summary', message: {} }) + '\n', 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, true, 'a genuinely new agent lost its honest wording');
});

test('a registry entry we cannot READ is not reported as an agent that never started', () => {
  /**
   * ⚠️ AN EMPTY LIST HAS FIVE CAUSES. Only one of them — no entry anywhere — is
   * a genuine absence. A corrupt entry is a failure of ours, and turning it into
   * "it has not started a session yet" makes a claim about the agent's life out
   * of our own unreadable file. That is the exact direction this whole change
   * was written to stop.
   */
  const ctx = contextFor('corrupt-entry', ({ entry }) => {
    fs.writeFileSync(entry, '{ this is not json', 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false, 'our unreadable file was reported as the agent never having run');
});

test('a registry entry belonging to ANOTHER agent is a refusal, not an absence', () => {
  /**
   * ⚠️ We can see the entry and are declining to read across a name collision —
   * the same shape as the identity refusal elsewhere in this file, and the
   * opposite of "nothing has ever been registered here".
   */
  const ctx = contextFor('collided', ({ entry }) => {
    fs.writeFileSync(entry, JSON.stringify({ session_name: 'somebody-else', session_id: 'sess-somebody-else' }), 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false, 'a collision we refused to read was reported as a new agent');
});

test('an entry with no session id in it is a look we could not finish', () => {
  const ctx = contextFor('no-id', ({ entry }) => {
    fs.writeFileSync(entry, JSON.stringify({ session_name: 'no-id' }), 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, false);
});

test('no transcript is the admission whether the agent is up or not', () => {
  /**
   * 🛑 THREE ATTEMPTS AT BEING CLEVERER THAN THIS WERE ALL WRONG THE SAME WAY.
   * The causes of "no transcript" cannot be separated here: some mean the agent
   * never started, some mean it has been running for hours under a registry key
   * we do not look for. I tried to separate them with "is the pane running
   * Claude" and it was wrong three ways — `node` is a real Claude install, a
   * truncated tmux line has no command at all, and a crashed agent's pane is a
   * shell.
   *
   * ⚠️ SO BOTH FIXTURES ANSWER THE SAME, and the value of this test is that it
   * asserts the SAMENESS. A version that resolves one of them to "not yet" is
   * the version that put "nothing has been recorded, that is normal for a new
   * agent" on an agent at 95%.
   */
  for (const running of [true, false]) {
    const ctx = contextFor(`absent-${running}`, () => { /* nothing anywhere */ }, running);
    assert.equal(ctx.percent, null);
    assert.equal(ctx.notYet, false, `no transcript with running=${running} produced a claim about the agent's life`);
  }
});

test('THE CONTROL: a transcript that IS there, fully read, with no usage rows, is "not yet"', () => {
  /**
   * ⚠️ WITHOUT THIS, ANSWERING `notYet: false` EVERYWHERE PASSES EVERY TEST
   * ABOVE and silently deletes the feature. This is the branch the whole change
   * exists for and the only one that reaches it: the file is there, we read all
   * of it, and nothing has been recorded. That is Josh's brand-new agent.
   */
  const ctx = contextFor('really-new', ({ transcript, write }) => {
    write();
    fs.writeFileSync(transcript, JSON.stringify({ type: 'summary', message: {} }) + '\n', 'utf8');
  });
  assert.equal(ctx.percent, null);
  assert.equal(ctx.notYet, true, 'the one honest "not yet" case lost its wording');
});

test('a measured agent whose model size we do not know says so, and carries the flag that says it', () => {
  /**
   * 🛑 THE LINK NOTHING TESTED. The engine takes a real reading and cannot turn
   * it into a percentage, and every surface then said "memory could not be
   * read" about a reading it had. Removing the engine's own flag broke nothing
   * in the suite, which is how the wrong sentence stayed live.
   *
   * ⚠️ `noCeiling` is a FLAG rather than "tokens present and no percent",
   * because that shape is also produced by a percent we could not read, and
   * those are two different things to tell somebody.
   */
  const ctx = contextFor('nolimit', ({ transcript, entry }) => {
    fs.writeFileSync(entry, JSON.stringify({
      session_name: 'nolimit', session_id: 'sess-nolimit', cwd: '/somewhere',
    }), 'utf8');
    fs.writeFileSync(transcript, JSON.stringify({
      message: { model: 'some-model-nobody-has-measured', usage: { input_tokens: 42000 } },
    }) + '\n', 'utf8');
  });

  assert.ok(ctx.tokens > 0, 'no reading was taken, so this tests the wrong branch');
  assert.equal(ctx.percent, null, 'a percentage appeared for a model with no known size');
  assert.equal(ctx.noCeiling, true, 'the flag the surfaces read is not set, so they say we failed to read it');
  assert.equal(ctx.notYet, false);

  // ⚠️ THE CONTROL: a model we HAVE measured must not carry the flag, or it is
  // set unconditionally and says nothing.
  const known = contextFor('haslimit', ({ transcript, entry }) => {
    fs.writeFileSync(entry, JSON.stringify({
      session_name: 'haslimit', session_id: 'sess-haslimit', cwd: '/somewhere',
    }), 'utf8');
    fs.writeFileSync(transcript, JSON.stringify({
      message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } },
    }) + '\n', 'utf8');
  });
  assert.ok(known.percent !== null, 'the control produced no percentage either');
  assert.equal(known.noCeiling, undefined);
});

test('an agent with no registry entry is read from the folder it was launched in', () => {
  /**
   * 🛑 THE REGISTRY THIS FILE READS IS NOT WRITTEN BY CLAUDE CODE OR BY KOSMOS.
   * On the machine where all of this was built it is written by
   * `~/.claude/scripts/lib/session-recovery.sh`, local fleet tooling; nothing in
   * this repo creates it. So on a clean install the folder does not exist and
   * EVERY agent reads "memory could not be read", permanently.
   *
   * Josh, 2026-08-21, on a fresh mini:
   *   ls: /Users/cabal/.claude/agent-registry/: No such file or directory
   *
   * ⚠️ EVERY EXISTING TEST HERE SEEDS THE REGISTRY, which is why a product-wide
   * gap survived all of them: the fixture supplied the very file the product
   * was wrong to depend on. This one deliberately seeds NO registry entry.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'foldersonly';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });

  // Claude Code flattens the launch directory: every character that is not a
  // letter or a digit becomes a dash. Measured against a real transcript tree.
  const flat = dir.replace(/[^A-Za-z0-9]/g, '-');
  const projects = nodePath.join(root, 'projects', flat);
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-folders.jsonl'),
    JSON.stringify({ type: 'summary', sessionId: 'sess-folders' }) + '\n'
    + JSON.stringify({ cwd: dir, message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } } }) + '\n',
    'utf8');

  setPaneSource(() => `${name}\t0.0\t2.1.227\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.ok(card.context.percent !== null,
      'an agent with no registry entry still has an unknowable memory ring, which is every agent on a clean install');
    assert.equal(card.model, 'claude-opus-5');

    /**
     * 🛑 THE CONTROL, AND IT IS THE WHOLE POINT OF THE DESIGN. The folder is a
     * GUESS — two paths can flatten to one directory — so the transcript is
     * opened and its own `cwd` checked against the folder we meant. Point it
     * somewhere else and the reading must go back to nothing rather than
     * reporting confident numbers about another conversation.
     */
    fs.writeFileSync(nodePath.join(projects, 'sess-folders.jsonl'),
      JSON.stringify({ type: 'summary', sessionId: 'sess-folders' }) + '\n'
      + JSON.stringify({ cwd: '/somewhere/else', message: { model: 'claude-opus-5', usage: { input_tokens: 42000 } } }) + '\n',
      'utf8');
    const wrong = snapshot().agents.find((a) => a.sessionName === name);
    assert.equal(wrong.context.percent, null,
      'a transcript belonging to another directory was used, which is the one outcome worse than no reading');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('#4439: a Sonnet 5.5 agent is measured against 1M, the window Claude Code\'s catalog gives it', () => {
  /* claude-sonnet-5-5's catalog entry (Claude Code 2.1.284) is context.window 1e6, native_1m.
     ASSUMED_LIMIT_MODELS already covers claude-sonnet-*, so nothing had to change; this pins
     the SIZE (not merely that a number appears) and that it is still shown as assumed, since a
     published figure is not a watched one. 100,000 tokens: 10% of 1M, 50% of Haiku's 200K. */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'sonnetfivefive';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-sonnet55.jsonl'),
    JSON.stringify({ type: 'summary', sessionId: 'sess-sonnet55' }) + '\n'
    + JSON.stringify({ cwd: dir,
        message: { model: 'claude-sonnet-5-5', usage: { input_tokens: 100000 } } }) + '\n',
    'utf8');
  setPaneSource(() => `${name}\t0.0\t2.1.284\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.context.ceiling, 1000000, 'a Sonnet 5.5 agent is being measured against the wrong ceiling');
    assert.equal(card.context.percent, 10, 'the percentage does not match a 1M window');
    assert.equal(card.context.ceilingAssumed, true, 'the 1M is a published figure, not a watched one');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('#5626: a Haiku 5.5 agent is measured against 1M, its published window, not the 200K assumed for other Haiku', () => {
  /* Anthropic's models page (2026-10-08) lists Haiku 5.5's context window as 1M. Still shown as assumed: a published figure
     is not a watched one. 100,000 tokens: 10% of 1M (50% would mean it fell into the 200K Haiku rule). */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'haikufivefive';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-haiku55.jsonl'),
    JSON.stringify({ type: 'summary', sessionId: 'sess-haiku55' }) + '\n'
    + JSON.stringify({ cwd: dir,
        message: { model: 'claude-haiku-5-5', usage: { input_tokens: 100000 } } }) + '\n',
    'utf8');
  setPaneSource(() => `${name}\t0.0\t2.1.295\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.context.ceiling, 1000000, 'a Haiku 5.5 agent is measured against the 200K Haiku ceiling');
    assert.equal(card.context.percent, 10);
    assert.equal(card.context.ceilingAssumed, true, 'the 1M is a published figure, not a watched one');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a Haiku agent gets a ceiling of its own, and it is not the 1M the others assume', () => {
  /**
   * 🛑 JOSH, 2026-08-21: two of eight agents read "Unknown" after the memory fix
   * landed, and they were the only two Haiku agents on his board.
   * `ASSUMED_LIMIT_MODELS` is `/^claude-(opus|sonnet|fable)-/` — no haiku — so
   * `limitFor` returned null, `noCeiling` was set, and the badge fell back to
   * Unknown while their memory was being read perfectly well.
   *
   * ⚠️ AND THE OBVIOUS FIX WAS THE DANGEROUS ONE. Adding haiku to that regex
   * gives it 1M. Haiku 4.5 holds 200K (Anthropic's published figure), so an
   * agent at 80% would have drawn at 16% and nobody would have known it was
   * nearly full. This asserts the SIZE, not merely that a number appeared,
   * because "a percentage renders" is exactly what a 5x-wrong denominator does.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'haikuagent';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projects, { recursive: true });
  // 20,000 tokens: 10% of 200K, and 2% of the 1M the other models assume.
  fs.writeFileSync(nodePath.join(projects, 'sess-haiku.jsonl'),
    JSON.stringify({ type: 'summary', sessionId: 'sess-haiku' }) + '\n'
    + JSON.stringify({ cwd: dir,
        message: { model: 'claude-haiku-4-5-20251001', usage: { input_tokens: 20000 } } }) + '\n',
    'utf8');

  setPaneSource(() => `${name}\t0.0\t2.1.227\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.context.ceiling, 200000,
      'a Haiku agent is being measured against the wrong ceiling');
    assert.equal(card.context.percent, 10,
      'the percentage does not match Haiku’s own limit; at 1M this would read 2');
    assert.equal(card.context.ceilingAssumed, true,
      'a published figure is still not a watched one, and the screen has to be able to say so');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('an agent Kosmos launched but that has never spoken says so, and one we did not launch does not', () => {
  /**
   * 🛑 JOSH'S AVA, 2026-08-21: created minutes earlier, sitting at her prompt,
   * never spoken to — and the panel read *"Ava's memory could not be read. We
   * cannot find a transcript for it."* The second clause was true; the first was
   * a claim about a failure that had not happened. A brand-new agent is the most
   * common thing a new user sees and it greeted them with a fault.
   *
   * ⚠️ THE PLIST GATE IS WHAT THIS TEST IS REALLY FOR. Rick ran for hours,
   * launched outside our supervisor, so his expected folder is empty too. The
   * folder check ALONE would tell a working agent it had never started.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const agentsDir = process.env.AGENT_WORKFORCE_LAUNCH;
  const mk = (name) => {
    const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
    fs.mkdirSync(dir, { recursive: true });   // create.js makes this AT CREATION
    return dir;
  };
  const show = (name) => {
    setPaneSource(() => `${name}\t0.0\t2.1.227\t0\t${name}\t✳ Claude Code`);
    setPaneCapture(() => 'Worked for 1m\n> \n');
    return snapshot().agents.find((a) => a.sessionName === name);
  };

  try {
    // --- ours, launched, nothing written yet: Ava ---------------------------
    mk('avafresh');
    fs.mkdirSync(agentsDir, { recursive: true });
    /* kosmos#8378: on Windows jobPath installs the fixture's stand-in Task Scheduler, which from here on replaces the
       win32job runner this file installed near its top (before the fixture was required, so the fixture cannot see it
       to refuse); the stand-in answers "registered" for the task file this writes, as that runner did for the plist. */
    fs.writeFileSync(require('../test-support/jobfixture').jobPath('avafresh'), '<plist/>', 'utf8');   // #5432: the job file where this platform keeps it
    const ava = show('avafresh');
    assert.ok(ava, 'the fixture did not produce a card at all');
    assert.equal(ava.context.notYet, true,
      'an agent that has never spoken is still being told its memory could not be read');

    /**
     * 🛑 THE CONTROL, AND IT IS THE HALF THAT KEEPS THIS HONEST. Same empty
     * folder, no plist: an agent we did not launch could have run anywhere, so
     * we must NOT claim it has not started. Delete the plist check and this is
     * the assertion that goes red.
     */
    mk('rickish');
    const rick = show('rickish');
    assert.equal(rick.context.notYet, false,
      'an agent we never launched was told it had not started, which we cannot know');
    /* #149/#150: the no-plist case now says HISTORY rather than fault. Rick
       ran for hours with no launch file; "cannot find a transcript" read as
       something to fix, and nothing anywhere said the state was permanent.
       The row-level flag is what every screen branches on, and it must be
       true here and absent-or-false everywhere else in this test. */
    assert.match(rick.context.because, /made before Kosmos recorded this/,
      'the no-plist case still reads as a lookup fault instead of history');
    assert.equal(rick.context.neverRecorded, true);
    assert.equal(rick.neverRecorded, true,
      'the roster row does not carry the flag the screens branch on');
    assert.ok(!ava.neverRecorded,
      'an agent WITH a launch file is wearing the never-recorded flag');

    /* And ours WITH transcripts that do not match is a fault, not a fresh
       agent: something was written and we cannot use it. */
    const dir = mk('brokenish');
    fs.writeFileSync(require('../test-support/jobfixture').jobPath('brokenish'), '<plist/>', 'utf8');   // #5432: where this platform keeps it
    const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(projects, { recursive: true });
    fs.writeFileSync(nodePath.join(projects, 'sess-broken.jsonl'),
      JSON.stringify({ cwd: '/somewhere/else', message: { usage: { input_tokens: 10 } } }) + '\n', 'utf8');
    const broken = show('brokenish');
    assert.equal(broken.context.notYet, false,
      'a transcript exists and cannot be used, which is a fault rather than a new agent');
    /* The other half of the #149/#150 discriminator: WITH a plist, a missing
       transcript keeps the fault sentence. Delete the plist gate in
       readContext and this assertion goes red while rickish's goes green. */
    assert.match(broken.context.because, /cannot find a transcript/,
      'a real lookup fault was relabelled as history, which hides a breakage');
    assert.ok(!broken.neverRecorded);
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('the wording Claude Code actually uses for a spent limit reads as paused, not idle', () => {
  /**
   * 🛑 VERBATIM FROM JOSH'S SCREENSHOT, 2026-08-21, of an agent that could not
   * answer him. This exact text was on screen while her card said **Idle**:
   *
   *   You've reached your Fable 5 limit. Run /usage-credits to continue or
   *   switch models with /model.
   *
   * The four patterns in place were `rate limit`, `usage limit`, `429` and
   * `try again later`. None of them appears in that sentence — it says
   * usage-CREDITS — so the agent classified as idle while it was blocked.
   *
   * 🔑 AND THE COST WAS NOT THE WRONG WORD ON A BADGE. Blocked meant she never
   * completed a turn, so no transcript was ever written, so her memory read as
   * unreadable, so a memory fix that worked looked broken for Fable. One
   * unmatched string, four symptoms.
   *
   * ⚠️ PINNED AS THE WHOLE SENTENCE rather than as a pattern. A test that
   * asserted the regex would be a copy of the thing under test; what has to hold
   * is that THIS text, which a person really saw, is classified correctly.
   */
  const REAL = '> [message from your operator · to answer, run: kosmos reply] hello\n'
    + "  └ You've reached your Fable 5 limit. Run /usage-credits to continue or\n"
    + '    switch models with /model.\n\n* Churned for 0s\n';

  setPaneSource(() => 'spent\t0.0\t2.1.239\t0\tspent\t✳ Claude Code');
  setPaneCapture(() => REAL);
  try {
    const card = snapshot().agents.find((a) => a.sessionName === 'spent');
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.state, 'rate_limited',
      'an agent that cannot work because its limit is spent still reads as idle');
    assert.equal(card.stateConfidence, 'scraped',
      'the state is read off a screen and must keep saying so');

    /**
     * 🔑 AND THE LINE ITSELF COMES BACK, which is what lets a screen show
     * evidence instead of asserting a conclusion. Josh asked to be told his
     * usage was full; Kosmos cannot know that, and can show him the sentence
     * that made it say "paused". It names the model and carries the vendor's
     * own two remedies.
     *
     * ⚠️ ADDED BECAUSE THE MUTATION HARNESS CAUGHT IT UNCOVERED: deleting
     * `evidence` from the classifier changed the product and no test noticed.
     */
    /**
     * 🛑 THE COMMENT ABOVE AND THIS ASSERTION DISAGREED, AND THE ASSERTION WAS
     * THE ONE THAT SHIPPED (#1248). It said "carries the vendor's own two
     * remedies" and then pinned a string containing ONE of them, ending on the
     * word "or". The vendor wrote a message and the field was reading a line.
     * Measured at every pane width from 40 to 200: the second remedy was absent
     * at all 41, so this is not a wrapping problem and #1234's `-J` does not
     * touch it.
     *
     * Now pinned as the whole message, which is what the comment always said it
     * was for.
     */
    assert.equal(card.stateEvidence,
      "You've reached your Fable 5 limit. Run /usage-credits to continue or switch models with /model.",
      'the vendor message is not coming back whole, so the screen shows half a remedy');

    /* Trimmed of the tree glyph Claude Code prefixes its notices with, and
       nothing from the healthy pane. */
    assert.doesNotMatch(card.stateEvidence, /^[\s>│├└─*❯›]/,
      'the terminal drawing characters reached a product surface');

    /* 🔑 THE CONTROL: an ordinary working pane must not trip it, or the fix is
       just a board that calls everything paused. */
    setPaneCapture(() => 'Worked for 1m\n> ready\n');
    const fine = snapshot().agents.find((a) => a.sessionName === 'spent');
    assert.notEqual(fine.state, 'rate_limited',
      'a healthy pane is being reported as blocked');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('#966: the Fable 5 promo banner does not read as a spent limit', () => {
  /**
   * 🛑 VERBATIM FROM JOSH'S SCREENSHOT, 2026-08-26, of Casey: a fresh Mac
   * Mini's very first agent, healthy account, zero real usage, showing
   * Claude Code's own benign startup promo:
   *
   *   Fable 5 is now a standard part of your Max plan
   *   You can use up to 50% of your weekly usage limit on Fable 5. If you
   *   hit your limit, you can continue on Fable 5 with usage credits...
   *
   * The bare `/usage limit/i` marker matched "your weekly usage limit"
   * describing a FEATURE, not a block, and her card read Paused while she
   * was idle and fine. Same array, same file, the mirror image of the
   * 2026-08-21 miss two tests above: that one was too NARROW to see a real
   * block, this one was too BROAD to rule out a non-block. See kosmos#966.
   */
  const PROMO = 'Fable 5 is now a standard part of your Max plan\n'
    + 'You can use up to 50% of your weekly usage limit on Fable 5. If you hit\n'
    + 'your limit, you can continue on Fable 5 with usage credits...\n'
    + '\n> ready\n';
  const pane = { session: 'casey', name: 'casey', claim: 'casey', command: '2.1.239', title: 'Fable 5 is now a standard part of your Max plan' };

  const card = classify(pane, PROMO);
  assert.notEqual(card.state, 'rate_limited',
    'a benign promo banner mentioning "usage limit" is pausing a healthy agent');

  /* 🔑 THE CONTROL: the real block two tests above must still read as
     rate_limited. Removing the broad marker must not have also blinded the
     narrower ones it shares an array with. */
  const REAL_BLOCK = "You've reached your Fable 5 limit. Run /usage-credits to continue or\n"
    + '    switch models with /model.\n';
  const blocked = classify(pane, REAL_BLOCK);
  assert.equal(blocked.state, 'rate_limited',
    'the real 2026-08-21 block regression stopped matching');
});

test('#5039: the safeguards model-switch menu says what it is asking, not only that it is asking', () => {
  /* VERBATIM FROM ANGEL'S PANE, 2026-10-02 ~11:07 CDT (Splinter's capture, Claude Code 2.1.287, Opus 5.5). That capture
     dropped blank lines and the menu's border rule; both are put back here where Claude Code draws them (a blank row
     after the frame, the rule above the menu). Every text row is as captured. The board ALREADY read this as needs_you
     (measured on main b56e37c30, generic option-menu detection); what was missing is WHAT it asks. */
  const { ASKING_GENERIC } = require('./status');
  const pane = { session: 'angel', name: 'angel', claim: 'angel', command: '2.1.287', title: '✳ Claude Code' };
  const MODAL = [
    '⏺ Opus 5.5\'s safeguards stopped the response above · continuing once',
    '  with that noted',
    '',
    ' ☐ Model switch',
    '',
    '│ Opus 5.5\'s safeguards flagged this session. You may be seeing this for the',
    '│ first time: Opus 5.5 is more capable and has stronger safeguards as a result,',
    '│ which can sometimes flag non-cybersecurity work. We\'re improving these',
    '│ safeguards to reduce the amount of incorrectly flagged messages. Switch to',
    '│ Opus 4.8 and keep going whenever this happens? You can change this later in',
    '│ /config.',
    '',
    '─'.repeat(80),
    '❯ 1. Switch automatically',
    '     Continue on Opus 4.8 now, and switch without asking from now on',
    '  2. Stay on Opus 5.5',
    '     Stop here without switching, and ask me each time a message is flagged',
    '  3. Type something.',
    '  4. Chat about this',
    'Enter to select · ↑/↓ to navigate · Esc to cancel',
    '✻ Waiting for API response · will retry in 2m 40s · check your network',
  ].join('\n') + '\n';
  const r = classify(pane, MODAL);
  assert.equal(r.state, STATE.NEEDS_YOU, 'the safeguards menu reads ' + r.state + ' (the retry row under it must not win)');
  assert.notEqual(r.because, ASKING_GENERIC, 'the board still says only that it is asking, not what');
  assert.match(r.because, /safeguards/, 'the reason does not say the safeguards flagged it: ' + r.because);
  assert.match(r.because, /Opus 5\.5/, 'the reason does not name the model it would leave: ' + r.because);
  assert.match(r.evidence || '', /Switch automatically.*Stay on Opus 5\.5/, 'the evidence does not name the choice and the model: ' + r.evidence);
  assert.doesNotMatch(r.because + ' ' + (r.evidence || ''), /—/, 'an em dash reached a person-facing string');

  /* Controls. Another drawn menu keeps the generic reason; the modal's words in an agent's PROSE, with no menu drawn,
     are not this modal. */
  const OTHER = ' Do you want to proceed?\n ❯ 1. Yes\n   2. No\n';
  assert.equal(classify(pane, OTHER).because, ASKING_GENERIC, 'an ordinary menu lost its generic reason');
  /* Claude Code 2.1.287 also draws "Switch automatically" then "Ask each time" (a settings choice, vendor strings, not a
     capture). Same first option, not a safeguards stop: it keeps the generic reason. */
  const SETTING = ' How should model switches work?\n ❯ 1. Switch automatically\n   2. Ask each time\n';
  assert.equal(classify(pane, SETTING).because, ASKING_GENERIC, 'a menu whose second option is not "Stay on" was named a safeguards stop');
  /* Review round 1: the modal's rows ABOVE a live, different menu (an agent writing about it, or an old answered one)
     are not the live menu, so the live permission prompt keeps the generic reason. */
  const ABOVE = '⏺ The choices are:\n  1. Switch automatically\n  2. Stay on Opus 5.5\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n';
  const above = classify(pane, ABOVE);
  assert.equal(above.state, STATE.NEEDS_YOU);
  assert.equal(above.because, ASKING_GENERIC, 'a live permission prompt was named the safeguards menu: ' + above.because);
  /* Review round 1, decided: a live safeguards menu leads over the agent's own standing question, because the agent
     is stopped on the menu, not on its question. */
  const { reconcileReport: reconcile } = require('./status');
  const now = Date.now();
  const asked = reconcile({ found: true, state: 'needs_you', because: 'should I squash these commits?', by: 'agent', at: now - 60000, reportedAt: now - 60000, ts: now - 60000 }, r, now);
  assert.equal(asked.state, STATE.NEEDS_YOU);
  assert.match(asked.evidence || '', /Switch automatically/, 'the live safeguards menu did not lead over the agent\'s standing question');
  const PROSE = '● The modal offers "1. Switch automatically" and "2. Stay on Opus 5.5"; I picked neither.\n\n> ready\n';
  assert.notEqual(classify(pane, PROSE).state, STATE.NEEDS_YOU, 'the modal\'s words in prose read as the modal');
});

test('#5029: the weekly-limit screen of a capped Claude Code reads as rate_limited, not idle', () => {
  /**
   * 🛑 VERBATIM FROM THREE CAPPED PANES, 2026-10-02 09:55 CDT (donnie, irma,
   * jennika, all on one spent account), and the modal menu the same sessions
   * showed at 2026-10-01 22:41. Josh's Guide hit this and went silent (#5029).
   *
   *   You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)
   *
   * Two of the three panes had a second line, "/usage-credits to finish what
   * you're working on.", which the 2026-08-21 marker catches. JENNIKA'S DID
   * NOT, and neither does the modal: "hit your" is not "reached your", so the
   * card read idle, guideFailure saw nothing, and the hosted fallback (#3660)
   * never switched on. Both shapes are pinned whole, as observed.
   */
  const pane = { session: 'guide', name: 'guide', claim: 'guide', command: '2.1.239', title: '✳ Claude Code' };
  const RULE = '────────────────────────────────────────────────────────────────────────────────\n';
  const STATUS = RULE + '❯ \n' + RULE + '  guide · Opus 4.8 · 7d 100%\n'
    + '  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents\n';
  const NO_CREDITS_LINE = '> hello\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '✻ Sautéed for 0s · done 10:35 PM\n' + STATUS;
  const MODAL = '> hello\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '✻ Cooked for 0s · done 10:35 PM\n'
    + '   What do you want to do?\n'
    + '   ❯ 1. Stop and wait for limit to reset\n'
    + '     2. Wait here, then continue automatically at Oct 5 at 12am\n'
    + '     3. Switch to usage credits\n'
    + '   Enter to confirm · Esc to cancel\n';
  const WITH_CREDITS_LINE = '> hello\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     /usage-credits to finish what you’re working on.\n'
    + '✻ Cogitated for 0s · done 8:20 AM\n' + STATUS;

  for (const [label, text] of [['no /usage-credits line', NO_CREDITS_LINE], ['the modal menu', MODAL], ['with the /usage-credits line', WITH_CREDITS_LINE]]) {
    const r = classify(pane, text);
    assert.equal(r.state, STATE.RATE_LIMITED, label + ': a capped Claude Code still reads as ' + r.state);
    assert.match(r.evidence, /^You've hit your weekly limit · resets Oct 5 at 12am/,
      label + ': the vendor line (and its reset time) is not the evidence: ' + JSON.stringify(r.evidence));
    /* 🔑 THE LINK THAT WAS BROKEN, end to end in the engine: the Guide's card as the board builds it is what
       #3660's guideFailure reads to switch the bubble to the hosted backup. A browser check would stub this
       state and pass on main too; this is the arm that reds there. */
    const failing = require('./setup-assistant').guideFailure({ ...r, runner: 'claude' });
    assert.deepEqual(failing, { problem: STATE.RATE_LIMITED, runner: 'claude', providerName: 'Claude' },
      label + ': the Guide would stay silent: guideFailure gave ' + JSON.stringify(failing));
  }

  /* 🔑 THE CONTROLS. The 2026-08-26 promo says "If you hit your limit" about a
     FEATURE on a healthy agent and must stay calm (#966), and an agent merely
     talking about limits in prose must not pause.
     Review round 3: since round 2 the marker counts only with a column-0 turn footer within two rows, so a
     control WITHOUT one stays calm whatever the regex says and cannot fail. Each control below carries a real
     footer right after its limit row, so the anchoring alone is what keeps it calm: the mutant
     /hit your .{0,40}limit/i reds the one-line promo, ASKING and EXPLAINING (recorded in the plan). The anchor itself is pinned by
     CAPITAL_PROSE below: these lowercase controls are kept calm by case as well. */
  const DONE = '✻ Worked for 4s · done 9:01 AM\n';
  const PROMO = 'Fable 5 is now a standard part of your Max plan\n'
    + 'You can use up to 50% of your weekly usage limit on Fable 5. If you hit\n'
    + 'your limit, you can continue on Fable 5 with usage credits...\n' + DONE + '\n> ready\n';
  assert.notEqual(classify(pane, PROMO).state, STATE.RATE_LIMITED, 'the promo banner is pausing a healthy agent');
  /* The wrapped PROMO above cannot fail against a marker that drops the
     "you've": no single row holds "hit your ... limit". capture-pane -J
     (#1234) delivers the banner as ONE logical line, so pin that shape too. */
  const PROMO_ONE_LINE = 'You can use up to 50% of your weekly usage limit on Fable 5. If you hit your limit, you can continue on Fable 5 with usage credits.\n' + DONE + '\n> ready\n';
  assert.notEqual(classify(pane, PROMO_ONE_LINE).state, STATE.RATE_LIMITED, 'the one-line promo banner is pausing a healthy agent');
  /* Review round 1: an agent ASKING about some other limit, and a healthy Guide EXPLAINING the Claude one, both in
     its own prose (●). Unanchored, the marker read both as capped: the question was hidden behind Paused, and the
     Guide switched itself to the backup. The question must still surface as needs_you. */
  const ASKING = '● Looks like you\'ve hit your GitHub API rate limit. Want me to wait for it to reset?\n' + DONE + '\n'
    + ' Do you want to proceed?\n ❯ 1. Yes\n   2. No\n';
  assert.equal(classify(pane, ASKING).state, STATE.NEEDS_YOU, 'an agent asking about a limit had its question hidden');
  const EXPLAINING = '● If you\'ve hit your weekly limit, Kosmos switches the Guide to its hosted backup until it resets.\n' + DONE + '\n> ready\n';
  assert.notEqual(classify(pane, EXPLAINING).state, STATE.RATE_LIMITED, 'a healthy Guide explaining limits reads as capped');
  /* Review round 2: a healthy agent that CATS a capture of a capped pane prints the vendor's row under ⎿, the same
     shape as the real one. Its copied footer is indented inside the tool result; the real footer is at column 0. */
  const CATTED = '● Bash(cat ~/.cache/claude-handoffs/capped-claude-pane-captures-20261002.txt)\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     ✻ Sautéed for 0s · done 10:35 PM\n'
    + '● That is the capped screen; the marker is the fix.\n' + STATUS;
  assert.notEqual(classify(pane, CATTED).state, STATE.RATE_LIMITED, 'a healthy agent that read a capture reads as capped');
  /* Review round 4: the footer must come AFTER the vendor row and within two rows. Each arm is a healthy agent that
     catted a capture with a column-0 ✻ footer nearby; a gate that accepts a footer anywhere, or a wider window, reads
     it as capped. */
  const EARLIER_FOOTER = '✻ Worked for 4s · done 9:01 AM\n● Bash(cat x)\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     more\n● done\n' + STATUS;
  assert.notEqual(classify(pane, EARLIER_FOOTER).state, STATE.RATE_LIMITED, 'a footer BEFORE the vendor row counted');
  const LATER_FOOTER = '● Bash(cat x)\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     more\n     more\n● done\n✻ Worked for 4s · done 9:01 AM\n' + STATUS;
  assert.notEqual(classify(pane, LATER_FOOTER).state, STATE.RATE_LIMITED, 'a footer four rows later counted');
  /* Review round 5: the mid-turn spinner uses the ✻ frame too, and sits right under a tool result while the turn runs.
     Spinner text as observed in this repo's fixtures ("Improvising… (35s · ↓ 1.5k tokens · thought for 8s)"). A gate
     that takes any ✻ row reads a healthy agent mid-turn as capped. */
  const SPINNER = '● Bash(cat x)\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '✻ Improvising… (35s · ↓ 1.5k tokens · thought for 8s)\n' + STATUS;
  assert.notEqual(classify(pane, SPINNER).state, STATE.RATE_LIMITED, 'the mid-turn spinner counted as a turn footer');
  /* Review round 5: Claude Code's own footer slot. The clock is optional ("✻ Cooked for 12s", the shape in
     status.pane-states-1889's binary-derived screen), and with a background agent pending the slot holds the waiting
     row instead. All are a capped pane, and must not read idle. Every shape here is vendor render code (2.1.287),
     not a capture: its duration formatter prints "0.0s" under a millisecond and "1d 2h 3m" past a day. */
  for (const [label, footer] of [['a footer with no clock', '✻ Cooked for 12s'], ['a sub-second footer', '✻ Cooked for 0.0s'],
    ['a footer past a day', '✻ Cooked for 1d 2h 3m · done 1:00 PM'],
    ['the background-agent waiting row', '✻ Waiting for 1 background agent to finish']]) {
    const capped = '> hello\n'
      + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n" + footer + '\n' + STATUS;
    assert.equal(classify(pane, capped).state, STATE.RATE_LIMITED, label + ': a capped Claude Code reads ' + classify(pane, capped).state);
  }
  /* Review round 7: Claude Code draws up to five rows of its own between the limit line and the footer, all in the
     indented ⎿ column (vendor render code, 2.1.287; not yet captured live). A two-row window left these idle: the
     #5029 silence again. And the bound: a seventh row is past anything the vendor draws, so it does not count. */
  for (const [label, between] of [
    ['the press-to-continue and upgrade rows', ['     Press ⏎ to continue after reset', '     /upgrade to increase your usage limit.']],
    ['the login upsell', ['     Press ⏎ to continue after reset', '     /login to switch to an API usage-billed account.']],
    ['the checkpoint rows', ['     Press ⏎ to continue after reset', '     ✓ checkpointed — see ~/.claude/x.jsonl', "       or /rewind to undo this turn's file edits"]],
    ['all five rows', ['     A note from your admin', '     Press ⏎ to continue after reset', '     ✓ checkpointed — see ~/.claude/x.jsonl', "       or /rewind to undo this turn's file edits", '     /upgrade to increase your usage limit.']],
  ]) {
    const capped = '> hello\n' + "  ⎿  You've hit your session limit · resets 4pm (America/Chicago)\n"
      + between.join('\n') + '\n✻ Cooked for 0s · done 10:35 PM\n' + STATUS;
    assert.equal(classify(pane, capped).state, STATE.RATE_LIMITED, label + ': a capped Claude Code reads ' + classify(pane, capped).state);
  }
  const SIX_BETWEEN = '● Bash(cat x)\n' + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     row\n'.repeat(6) + DONE + STATUS;
  assert.notEqual(classify(pane, SIX_BETWEEN).state, STATE.RATE_LIMITED, 'a footer seven rows down, past what the vendor draws, counted');
  /* Review round 6: the waiting alternative needs a COUNT. "✻ Waiting for permission" is a live row on a healthy agent
     (observed, see the #-wait tests above); a bare /Waiting for/ would read this catted capture as capped. */
  const PERMISSION_WAIT = '● Bash(cat x)\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '✻ Waiting for permission\n' + STATUS;
  assert.notEqual(classify(pane, PERMISSION_WAIT).state, STATE.RATE_LIMITED, 'a permission wait counted as a turn footer');
  /* Review round 6: "You've hit your fast limit" is in Claude Code's binary; Fast mode falls back to normal speed, so
     that agent is healthy. The shape under ⎿ is ASSUMED (vendor string, not a capture). */
  const FAST = '> hello\n'
    + "  ⎿  You've hit your fast limit · resets in 4m\n"
    + DONE + STATUS;
  assert.notEqual(classify(pane, FAST).state, STATE.RATE_LIMITED, 'a fast-mode limit (which falls back, healthy) read as capped');
  /* Review round 5: the ANCHOR, pinned. ASKING and EXPLAINING say "you've" in lowercase, so case-sensitivity alone kept
     them calm and an unanchored marker passed every test. An agent's own capitalised sentence, with a real footer: */
  const CAPITAL_PROSE = '● You\'ve hit your GitHub API rate limit. Want me to wait for it to reset?\n' + DONE + '\n'
    + ' Do you want to proceed?\n ❯ 1. Yes\n   2. No\n';
  assert.equal(classify(pane, CAPITAL_PROSE).state, STATE.NEEDS_YOU, 'an agent asking about a limit, capitalised, had its question hidden');
  /* Case-sensitive, as the doc says: the vendor capitalises it; an agent's lowercase line under a real footer must not count. */
  const LOWERCASE = "  ⎿  you've hit your weekly limit, so I'll pause here\n✻ Worked for 4s · done 9:01 AM\n" + STATUS;
  assert.notEqual(classify(pane, LOWERCASE).state, STATE.RATE_LIMITED, 'the marker is not case-sensitive');
  /* And the reason the rule is the footer and not "no ● row after it": on Irma's real capped pane Claude Code's own
     survey followed the limit as a ● row. Built from two observed pieces (Jennika's no-credits limit, Irma's survey). */
  const WITH_SURVEY = '> hello\n'
    + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '✻ Cooked for 0s · done 10:35 PM\n'
    + '● How is Claude doing this session? (optional)\n'
    + '  1: Bad    2: Fine   3: Good   0: Dismiss\n' + STATUS;
  assert.equal(classify(pane, WITH_SURVEY).state, STATE.RATE_LIMITED, 'Claude Code\'s own survey after the limit hid a capped pane');
});

test('#5031: a Claude limit whose own line says it has reset stops reading capped, so the Guide hands back', () => {
  /* The 2026-10-02 capped screen (#5029), read before and after the reset it names. Nothing else clears it: the line
     stays on screen until the agent gets a new turn, and the Guide's bubble on the backup never gives it one. The
     screen is read through retireResetLimits, as snapshot() reads it. */
  const { reconcileReport: reconcile, retireResetLimits: retire } = require('./status');
  const { guideFailure } = require('./setup-assistant');
  const pane = { session: 'guide', name: 'guide', claim: 'guide', command: '2.1.239', title: '✳ Claude Code' };
  const RULE = '─'.repeat(80) + '\n';
  const STATUS = RULE + '❯ \n' + RULE + '  guide · Opus 4.8 · 7d 100%\n';
  /* As captured on two of the three panes (donnie, irma): the vendor row, its /usage-credits upsell row, the footer.
     The upsell row is itself a rate-limit marker, so the whole block must go, not only the limit row. */
  const OLD = "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '     /usage-credits to finish what you’re working on.\n' + '✻ Sautéed for 0s · done 10:35 PM\n';
  const SCREEN = '> hello\n' + OLD + STATUS;
  const RESET = Date.UTC(2026, 9, 5, 5, 0);   // Oct 5, 12am in Chicago (CDT, UTC-5)
  const read = (text, at) => reconcile({ found: false }, classify(pane, retire(text, at)), at);

  const before = read(SCREEN, RESET - 60 * 1000);
  assert.equal(before.state, STATE.RATE_LIMITED, 'a minute BEFORE the reset the card must still read capped');
  assert.deepEqual(guideFailure({ ...before, runner: 'claude' }), { problem: STATE.RATE_LIMITED, runner: 'claude', providerName: 'Claude' });
  /* After the reset the pane reads exactly as the same screen with no limit line on it ever did (here unknown: an
     at-rest Claude Code with nothing reported), not some relabel of the capped reading. */
  const after = read(SCREEN, RESET + 2 * 60 * 1000);
  const clean = reconcile({ found: false }, classify(pane, '> hello\n✻ Sautéed for 0s · done 10:35 PM\n' + STATUS), RESET + 2 * 60 * 1000);
  assert.equal(after.state, clean.state, 'two minutes AFTER the reset the card reads ' + after.state + ', not as the clean screen (' + clean.state + ')');
  assert.notEqual(after.state, STATE.RATE_LIMITED);
  assert.equal(guideFailure({ ...after, runner: 'claude' }), null, 'past the reset the bubble stays on the backup');
  assert.doesNotMatch(String(after.evidence || ''), /hit your/, 'an idle card still quotes the old limit line');

  /* Review round 1, BLOCKER 1: capped AGAIN after the reset. The old line must not decide: the new one does, whether
     it has a reset (later), none at all, or is the 2026-08-21 wording. */
  for (const line of ["You've hit your monthly spend limit.", "You've hit your session limit · resets 5am (America/Chicago)",
    "You've hit your weekly limit · resets Oct 12 at 12am (America/Chicago)"]) {
    const again = read('> hello\n' + OLD + '> hi again\n  ⎿  ' + line + '\n✻ Cooked for 0s · done 9:01 AM\n' + STATUS, RESET + 3600000);
    assert.equal(again.state, STATE.RATE_LIMITED, 'capped again after the reset reads ' + again.state + ': ' + line);
    assert.match(again.evidence, new RegExp('^' + line.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'the OLD line is the evidence');
  }
  const reached = read('> hello\n' + OLD + '> hi again\n'
    + "  ⎿  You've reached your Opus limit.\n     Run /usage-credits to continue or switch models with /model.\n" + STATUS, RESET + 3600000);
  assert.equal(reached.state, STATE.RATE_LIMITED, 'capped again (2026-08-21 wording) after the reset reads ' + reached.state);

  /* BLOCKER 2: the limit MENU holds the session until a key is pressed; past the reset it must stay capped, so the
     bubble stays on the backup rather than sending into a held session. The menu as observed 2026-10-01. */
  const MENU = '> hello\n' + OLD + '   What do you want to do?\n'
    + '   ❯ 1. Stop and wait for limit to reset\n     2. Wait here, then continue automatically at Oct 5 at 12am\n'
    + '     3. Switch to usage credits\n   Enter to confirm · Esc to cancel\n';
  assert.equal(read(MENU, RESET + 3600000).state, STATE.RATE_LIMITED, 'the limit menu past the reset handed the bubble back');
  /* Review round 3: the same menu with the two other option-1 labels Claude Code 2.1.287 draws under that title
     (vendor strings, not captures): "Stop" (usage-based billing) and the spend-limit menu's "Wait for limit to reset". */
  /* Review round 4: only a menu AFTER the limit row holds the session over it; one above it (from an earlier turn)
     does not, and an agent's own sentence containing the title is no menu at all. */
  const MENU_ABOVE = '> hello\n   What do you want to do?\n   ❯ 1. Stop and wait for limit to reset\n' + '> later\n' + OLD + STATUS;
  assert.notEqual(read(MENU_ABOVE, RESET + 3600000).state, STATE.RATE_LIMITED, 'a menu ABOVE the expired row kept it capped');
  const PROSE = '> hello\n' + OLD + '● I will ask: What do you want to do? next\n' + STATUS;
  assert.notEqual(read(PROSE, RESET + 3600000).state, STATE.RATE_LIMITED, 'an agent sentence containing the menu title kept it capped');
  for (const first of ['Stop', 'Wait for limit to reset']) {
    const other = MENU.replace('Stop and wait for limit to reset', first);
    assert.equal(read(other, RESET + 3600000).state, STATE.RATE_LIMITED, 'the menu with "' + first + '" handed the bubble back');
  }

  /* SHOULD-FIX 1 (#5029 round 6's recovered pane): reset passed, the person typed on, the agent asks a question. The
     question must surface; before #5031 the old line hid it as capped, and round 1's relabel hid it as idle. */
  const ASKS = '> hello\n' + OLD + '> go on\n● Bash(rm -rf build)\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n';
  assert.equal(read(ASKS, RESET + 3600000).state, STATE.NEEDS_YOU, 'a recovered pane hid its question');

  /* Review round 2: two limit rows under ONE footer, the expired one first. Its removal must stop at the live row. */
  const TWO = '> hi\n' + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + "  ⎿  You've hit your session limit · resets Oct 12 at 12am (America/Chicago)\n" + '✻ Cooked for 0s · done 10:35 PM\n' + STATUS;
  assert.equal(read(TWO, RESET + 3600000).state, STATE.RATE_LIMITED, 'an expired limit row took a live one under the same footer');
  /* Review rounds 3 and 5: the same, with the live row in the 2026-08-21 wording AS CAPTURED, which names
     /usage-credits on the limit row itself (so it must not be mistaken for the upsell row). */
  const TWO_REACHED = '> hi\n' + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + "     You've reached your Fable 5 limit. Run /usage-credits to continue or\n     switch models with /model.\n"
    + '✻ Cooked for 0s · done 10:35 PM\n' + STATUS;
  assert.equal(read(TWO_REACHED, RESET + 3600000).state, STATE.RATE_LIMITED, 'an expired limit row took a live "reached your" row');
  /* Review round 3: the printed reset drops seconds; within a minute of it the pane stays capped. */
  assert.equal(read(SCREEN, RESET + 30 * 1000).state, STATE.RATE_LIMITED, 'retired before the minute of grace');
  assert.notEqual(read(SCREEN, RESET + 90 * 1000).state, STATE.RATE_LIMITED, 'still capped a minute and a half past the reset');

  /* Controls: limit lines with no reset this can place stay capped however late it is (the old behaviour). */
  for (const line of ["You've hit your weekly limit · resets 3pm (America/Chicago)",
    "You've hit your weekly limit · resets Oct 5 at 12am (Mars/Olympus_Mons)", "You've hit your monthly spend limit."]) {
    const late = read('> hello\n  ⎿  ' + line + '\n✻ Cooked for 0s · done 9:01 AM\n' + STATUS, Date.UTC(2030, 0, 1));
    assert.equal(late.state, STATE.RATE_LIMITED, 'unreadable reset un-capped: ' + line);
  }
  /* And only Claude Code's own block is removed: a catted capture's indented rows (no column-0 footer) are untouched. */
  const CATTED = '● Bash(cat x)\n' + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '      Do you want to proceed?\n● done\n' + STATUS;
  assert.equal(retire(CATTED, RESET + 3600000), CATTED, 'rows outside a vendor limit block were removed');
  /* Review round 3: the gate is the FIRST column-0 row, not any footer within six rows. Here the agent's own question
     (column 0) comes before a footer; nothing may be removed, least of all the question. */
  const ASKED_FIRST = '● Bash(cat x)\n' + "  ⎿  You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)\n"
    + '● Should I delete build?\n✻ Cooked for 3s · done 9:01 AM\n' + STATUS;
  assert.equal(retire(ASKED_FIRST, RESET + 3600000), ASKED_FIRST, 'a looser gate removed the agent\'s own question');
});

test('#5031: snapshot() reads the screen with an expired limit block taken out (the wiring, end to end)', () => {
  /* Review round 2: every other #5031 arm calls retireResetLimits directly, so snapshot() could stop calling it and
     stay green. This goes through the real snapshot() with the pane seams, on the real clock: an explicit-year reset
     long past is retired, the same screen with a reset far ahead is not. */
  const fleet = require('../test-support/fleet');
  const status = require('./status');
  const RULE = '─'.repeat(80) + '\n';
  const screen = (year) => '> hello\n'
    + `  ⎿  You've hit your weekly limit · resets Oct 5, ${year} at 12am (America/Chicago)\n`
    + '     /usage-credits to finish what you’re working on.\n✻ Sautéed for 0s · done 10:35 PM\n'
    + RULE + '❯ \n' + RULE + '  guide · Opus 4.8 · 7d 100%\n';
  const cardFor = (year) => {
    status.setPaneSource(() => fleet.line({ session: 'capped5031', command: fleet.CLAUDE_COMMAND }));
    status.setPaneCapture(() => screen(year));
    try {
      const card = status.snapshot().agents.find((a) => a.sessionName === 'capped5031');
      assert.ok(card, 'the pane drew no card');
      return card;
    } finally { status.setPaneSource(null); status.setPaneCapture(null); }
  };
  assert.equal(cardFor(2099).state, STATE.RATE_LIMITED, 'a reset far ahead must still read capped (the control)');
  assert.notEqual(cardFor(2020).state, STATE.RATE_LIMITED, 'snapshot() did not retire a limit whose reset passed long ago');
});

test('#5031: limitResetAt places the reset Claude Code writes, and nothing it cannot', () => {
  const { limitResetAt: at } = require('./status');
  const NOW = Date.UTC(2026, 9, 2, 15);
  const Z = '(America/Chicago)';
  const cases = [
    ['Oct 5 at 12am', Date.UTC(2026, 9, 5, 5, 0), '12am is midnight'],
    ['Oct 5 at 12pm', Date.UTC(2026, 9, 5, 17, 0), '12pm is noon'],
    ['Oct 5 at 4pm', Date.UTC(2026, 9, 5, 21, 0), 'pm read as am: un-caps 12 hours early'],
    ['Oct 5 at 4:30pm', Date.UTC(2026, 9, 5, 21, 30), 'minutes dropped'],
    ['Nov 1 at 3am', Date.UTC(2026, 10, 1, 9, 0), 'after the fall-back the offset is CST (-6)'],
    ['Nov 1 at 1:30am', Date.UTC(2026, 10, 1, 7, 30), 'the repeated hour must resolve LATER (stay capped)'],
    ['Jan 2, 2027 at 12am', Date.UTC(2027, 0, 2, 6, 0), "Claude Code's explicit-year form"],
    ['Mar 14, 2027 at 4am', Date.UTC(2027, 2, 14, 9, 0), 'after the spring-forward the offset is CDT (-5): one offset pass reads it an hour late'],
    ['Oct 5, 12am', Date.UTC(2026, 9, 5, 5, 0), 'the comma form a newer ICU writes'],
  ];
  for (const [when, want, why] of cases) assert.equal(at('resets ' + when + ' ' + Z, NOW), want, when + ': ' + why);
  assert.equal(at('resets Oct 5 at 12am (UTC)', NOW), Date.UTC(2026, 9, 5, 0, 0), 'a one-part zone');
  /* The year: the latest candidate at most 35 days ahead. */
  assert.equal(at('resets Jan 2 at 12am ' + Z, Date.UTC(2026, 11, 30)), Date.UTC(2027, 0, 2, 6, 0), 'January read in December is next year');
  assert.equal(at('resets Dec 31 at 11pm ' + Z, Date.UTC(2027, 0, 1, 12)), Date.UTC(2027, 0, 1, 5, 0), 'December read in January is last year');
  assert.equal(at('resets Oct 5 at 12am ' + Z, Date.UTC(2027, 4, 1)), Date.UTC(2026, 9, 5, 5, 0), 'a line left on screen for months reads as passed');
  for (const bad of ['resets Feb 30 at 12am ' + Z, 'resets Oct 5 at 13pm ' + Z, 'resets 4pm ' + Z, 'resets Oct 5 at 12am (Mars/Olympus_Mons)', 'resets soon'])
    assert.equal(at(bad, NOW), null, 'placed an unplaceable reset: ' + bad);
});

test('#887: the prompt glyph ❯ (and Codex\'s ›) is stripped from the evidence line', () => {
  /* Observed live on 0.5.31's #880 walk: the API's stateEvidence read
     "❯ 401 {...}" because the strip class covered ASCII > and the box glyphs
     but not Claude Code's own prompt marker U+276F, nor Codex's U+203A. */
  for (const glyph of ['❯', '›']) {
    const text = glyph + ' 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth access token is invalid."},"request_id":null}\n'
      + '  └ Retrying in 30 seconds… (attempt 7/10)\n';
    const r = classify(pane(), text);
    assert.equal(r.state, STATE.AUTH_FAILED);
    assert.match(r.evidence, /^401 /, 'the prompt glyph ' + glyph + ' reached a product surface: ' + JSON.stringify(r.evidence));
  }
});

test('#874: a rejected OAuth token reads as auth_failed, not working forever', () => {
  /**
   * 🛑 VERBATIM FROM THE LIVE PANE, kosmos#874, 2026-08-25. Josh's new agent
   * "Roger" sent "hello" and the chat showed "Roger is working…" indefinitely;
   * the real terminal told a different story:
   *
   *   401 {"type":"error","error":{"type":"authentication_error","message":
   *   "OAuth access token is invalid."},"request_id":null}
   *   Retrying in 30 seconds… (attempt 7/10)
   *
   * Confirmed persisting across two screenshots 17 seconds apart, same
   * attempt count, countdown ticking. Before this change nothing matched
   * this text: it still carries "esc to interrupt"-shaped retry chrome, so
   * classify() called it WORKING, forever, exactly like the rate-limit gap
   * before it (#582-era) that this file's own header calls the whole
   * reason the module exists.
   */
  const REAL = '> [message from your operator · to answer, run: kosmos reply] hello\n'
    + '  └ 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth access token is invalid."},"request_id":null}\n'
    + '  └ Retrying in 30 seconds… (attempt 7/10)\n';
  const r = classify(pane(), REAL);
  assert.equal(r.state, STATE.AUTH_FAILED,
    'an agent whose token Anthropic has rejected still reads as working forever');
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
  assert.match(r.evidence, /OAuth access token is invalid/,
    'the matched line is not coming back, so the screen can only assert rather than show');
  assert.doesNotMatch(r.evidence, /^[\s>│├└─*❯›]/,
    'the terminal drawing characters reached a product surface');

  /* 🔑 THE CONTROL: an ordinary working pane must not trip it, or the fix is
     just a board that calls everything auth-failed. */
  const fine = classify(pane(), 'Worked for 1m\n> ready\n');
  assert.notEqual(fine.state, STATE.AUTH_FAILED);

  /* 🔑 AND CODEX'S OWN 401 (#249, CODEX_WORKING above, captured from a live
     codex-cli pane on a completely different failure shape) MUST STAY
     WORKING. It is on the Codex branch of classify(), which returns before
     AUTH_FAILED_MARKERS is ever reached -- pinned here explicitly rather
     than trusted to the branch split holding by construction. */
  const codex401 = classify(pane({ command: 'codex' }), CODEX_WORKING);
  assert.equal(codex401.state, STATE.WORKING,
    '#249s pinned Codex 401 reconnect loop was reclassified by the new Claude-only marker');
});

test('#1884: Claude Code\'s friendly (non-JSON) auth line reads as auth_failed, not Idle', () => {
  /**
   * 🛑 A REAL EXTERNAL TESTER was blocked here, 2026-09-02, and the board
   * said "Idle · it is at rest and nothing is needed" over it -- the worst
   * possible label, in words that stop anyone looking. Their pane, verbatim, and
   * current Claude Code (2.1.258) prints a human-readable line, not the raw JSON
   * envelope #874 was captured from:
   *
   *   ● Please run /login · API Error: 401 OAuth access token has expired.
   *     Re-authenticate to continue.
   *
   * The JSON markers keyed on `"type":"error"`, which this line has nowhere, so
   * classify() fell through to idle. Detection is the message + Claude Code's own
   * remedy on one row.
   */
  const EXPIRED_PANE = '● Please run /login · API Error: 401 OAuth access token has expired.\n'
    + '  Re-authenticate to continue.\n';
  const r = classify(pane(), EXPIRED_PANE);
  assert.equal(r.state, STATE.AUTH_FAILED,
    'a real blocked tester read as Idle · nothing is needed');
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
  assert.match(r.evidence, /OAuth access token has expired/,
    'the evidence must show what the screen said');
  assert.match(r.evidence, /Please run \/login/,
    'the evidence must name the remedy the person has to run');
  assert.doesNotMatch(r.evidence, /^[\s>│├└─*❯›●]/,
    'a bullet or drawing glyph reached a product surface: ' + JSON.stringify(r.evidence));

  /* The sibling friendly forms, byte-exact from Claude Code 2.1.258's own
     strings. Each is one row carrying a message and the remedy. */
  for (const line of [
    'API Error: 401 Invalid API key · Please run /login',
    'OAuth token revoked · Please run /login',
    'Login expired · Please run /login',
    '● Please run /login · OAuth access token has been revoked.',
    // Byte-exact WHOLE line from Claude Code 2.1.258's own strings (both halves,
    // "Please run /login" satisfies the remedy). This is the session-expired form.
    'Your session has expired. Please run /login to sign in again.',
    // The invalid-token wording in the friendly form. The message string is
    // byte-exact from the bundle; the one-line "· Please run /login" pairing
    // follows Claude Code's own confirmed template (as in the accepted forms
    // above). The JSON envelope form of this is separately covered by #874.
    '● Please run /login · API Error: 401 OAuth access token is invalid.',
  ]) {
    assert.equal(classify(pane(), line + '\n').state, STATE.AUTH_FAILED,
      'a real friendly auth line was missed: ' + JSON.stringify(line));
  }

  /* 🔑 CONTROLS. Prose that mentions the message but NOT the remedy stays out --
     the co-occurrence is the discriminator, the same property that keeps the
     #1233 prose rows from tripping. */
  assert.notEqual(
    classify(pane(), 'The pane said OAuth access token has expired, which is #1884.\n').state,
    STATE.AUTH_FAILED,
    'prose mentioning the message (no remedy on the row) tripped auth_failed');
  assert.notEqual(
    classify(pane(), 'Remember to Please run /login after you rotate the key.\n').state,
    STATE.AUTH_FAILED,
    'prose mentioning the remedy (no auth message on the row) tripped auth_failed');
  assert.notEqual(classify(pane(), 'Running the suite. 2600 pass, 0 fail.\n> ready\n').state,
    STATE.AUTH_FAILED, 'ordinary working output tripped auth_failed');

  /* 🔑 CODEX'S OWN 401 STAYS WORKING (#249), same guard as #874: the friendly
     markers are on the Claude branch of classify(), which the Codex branch
     returns before. */
  assert.equal(classify(pane({ command: 'codex' }), CODEX_WORKING).state, STATE.WORKING,
    'the friendly auth markers reclassified the pinned Codex 401 reconnect loop');
});

test('#1884: KNOWN GAP -- a message quoting the whole friendly line still reads auth_failed', () => {
  /* The friendly-form analog of #1233's whole-payload gap: a card or chat that
     quotes the entire line -- message AND remedy on one row -- trips it. This
     card and its discussion do exactly that, so an agent working #1884 can see
     its own pane flip. Accepted, not traded: it is rare and temporary, and when
     the agent is also self-reporting it surfaces as a CONFLICT (see the reconcile
     test below), not the silent false calm that stopped the tester. If a discriminator
     is ever found that keeps every real screen, flip this to notEqual. */
  const quoting = 'The stuck pane read: Please run /login · API Error: 401 OAuth access token has expired.\n';
  assert.equal(classify(pane(), quoting).state, STATE.AUTH_FAILED,
    'this is now fixed -- flip this row to notEqual and drop the comment');
});

test('a synthetic placeholder is not reported as the model an agent runs on', () => {
  /**
   * 🛑 JOSH, 2026-08-21, SECONDS AFTER SWITCHING AN AGENT FROM FABLE TO OPUS:
   * **"Right now: Claude <synthetic>"**. The switch had worked — her window read
   * `Opus 5 · Claude Max` — and the panel named a model that does not exist, at
   * the one moment a person is checking whether the change took.
   *
   * Claude Code stamps `"model":"<synthetic>"` on rows it generates itself, and
   * a usage-limit notice is exactly such a row. `readModel` takes the LAST match
   * in the tail, so the placeholder won.
   *
   * ⚠️ THE ORDER IS THE TEST. A fixture with the placeholder anywhere but LAST
   * would pass against the old code too, which is the whole defect.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'synth';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(nodePath.join(projects, 'sess-synth.jsonl'),
    JSON.stringify({ cwd: dir, message: { model: 'claude-opus-5', usage: { input_tokens: 1000 } } }) + '\n'
    // The system-generated row lands AFTER the real one, which is what made the
    // placeholder the last match.
    + JSON.stringify({ cwd: dir, message: { model: '<synthetic>' } }) + '\n',
    'utf8');

  setPaneSource(() => `${name}\t0.0\t2.1.239\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.model, 'claude-opus-5',
      'a placeholder Claude Code writes on its own rows is being shown as the agent’s model');
    assert.doesNotMatch(String(card.modelName || ''), /synthetic/,
      'the placeholder reached the name a person reads');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a restarted agent that has taken no turns says so, because a synthetic row is not its usage', () => {
  /**
   * 🛑 JOSH, 2026-08-21, ON AVA SECONDS AFTER SWITCHING HER MODEL: *"Ava's
   * memory could not be read. Usage data was empty."* Nothing had failed. She
   * had restarted and taken no turns — and Claude Code had written one row of
   * its own, carrying a `usage` object, which the flat scan counted as hers.
   *
   * 🔑 HIS POINT IS WHY THIS IS NOT COSMETIC: *"for whitecollar people they
   * will do just like me and think, this didnt work."* He read a working
   * feature as broken twice in ten minutes, and he built it.
   *
   * ⚠️ AND A JUST-RESTARTED AGENT IS A COMMON STATE NOW, not an edge one:
   * restart shipped today and every use of it passes through here.
   *
   * 📌 THE FIX IS AN EXCLUSION, NOT A NEW MEANING. An earlier attempt made a
   * zero-sum usage mean "nothing yet"; that was wrong and its own test says so
   * by name — a zero sum is either a fresh agent or bad data, and the only
   * separator is age. This changes what COUNTS as a reading.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const name = 'freshrestart';
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projects, { recursive: true });
  // Exactly her shape: a transcript whose ONLY usage belongs to a row Claude
  // Code wrote itself.
  fs.writeFileSync(nodePath.join(projects, 'sess-fresh.jsonl'),
    JSON.stringify({ cwd: dir, type: 'summary' }) + '\n'
    + JSON.stringify({ cwd: dir, message: { model: '<synthetic>', usage: { input_tokens: 12 } } }) + '\n',
    'utf8');

  setPaneSource(() => `${name}\t0.0\t2.1.239\t0\t${name}\t✳ Claude Code`);
  setPaneCapture(() => 'Worked for 1m\n> \n');
  try {
    const card = snapshot().agents.find((a) => a.sessionName === name);
    assert.ok(card, 'the fixture did not produce a card at all');
    assert.equal(card.context.notYet, true,
      'a restarted agent that has taken no turns is still being told its memory could not be read');
    assert.match(card.context.because, /has not used any memory yet/);

    /* 🛑 THE CONTROL. A REAL row's usage must still be read, or this "fix" is
       just a board that reports every agent as fresh. */
    fs.appendFileSync(nodePath.join(projects, 'sess-fresh.jsonl'),
      JSON.stringify({ cwd: dir, message: { model: 'claude-opus-5', usage: { input_tokens: 40000 } } }) + '\n',
      'utf8');
    const spoken = snapshot().agents.find((a) => a.sessionName === name);
    assert.equal(spoken.context.notYet, false, 'a real reading was thrown away with the synthetic one');
    assert.ok(spoken.context.tokens >= 40000,
      'the agent has used memory and we are not reporting it');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('a full model id beats a bare short form that happens to be later', () => {
  /**
   * 🔑 LAST-MATCH IS THE FRAGILE PART, not the regex. Alongside 19500
   * `claude-opus-5` this machine's transcripts carry 45 of a bare `"opus"` —
   * a short form somebody passed to `--model`. Taken verbatim the panel reads
   * "Claude opus": true, ugly, and avoidable when the full id for the same
   * session is a few lines up.
   *
   * ⚠️ ADDED BECAUSE THE MUTATION HARNESS CAUGHT IT UNCOVERED. Dropping the
   * preference changed the product and nothing went red.
   *
   * 📌 AND THE UNRECOGNISED CASE MUST STILL SHOW. The fallback is deliberately
   * not "refuse anything the table does not know": that would report "we could
   * not tell" the day a genuinely new model ships, which is what
   * `modelDisplayName`'s `return id` exists to avoid.
   */
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const mk = (name, rows) => {
    const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
    fs.mkdirSync(dir, { recursive: true });
    const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(projects, { recursive: true });
    fs.writeFileSync(nodePath.join(projects, 'sess-' + name + '.jsonl'),
      rows.map((r) => JSON.stringify({ cwd: dir, message: r })).join('\n') + '\n', 'utf8');
    setPaneSource(() => `${name}\t0.0\t2.1.239\t0\t${name}\t✳ Claude Code`);
    setPaneCapture(() => 'Worked for 1m\n> \n');
    return snapshot().agents.find((a) => a.sessionName === name);
  };

  try {
    const short = mk('shortform', [
      { model: 'claude-opus-5', usage: { input_tokens: 1000 } },
      { model: 'opus', usage: { input_tokens: 1000 } },
    ]);
    assert.equal(short.model, 'claude-opus-5',
      'a bare short form is being shown because it happened to come last');
    assert.match(String(short.modelName), /Opus 5/);

    /* 🛑 THE CONTROL: an id nobody recognises is still shown, because a new
       model looks exactly like this and refusing it would be worse. */
    const future = mk('futuremodel', [
      { model: 'claude-opus-9', usage: { input_tokens: 1000 } },
    ]);
    assert.equal(future.model, 'claude-opus-9',
      'a model we do not have a nice name for is being dropped entirely');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

/* ------------------------------------------------------------------------- *
 * #188's third verb: one state from two witnesses (reconcileReport).
 *
 * Pure-function tests, one per precedence rule, because each rule is a
 * decision this fleet has already paid for once: a stale `working` decaying
 * to idle is the calm-fleet false negative, a report outranking a dead
 * process is a crash rendered alive, and a report suppressing a scraped
 * needs_you is the one red state going structurally unreachable (#249's
 * shape, from the other side).
 * ------------------------------------------------------------------------- */

const { reconcileReport, REPORT_WORKING_DECAY_MS, liveAuthForAuthFailed } = require('./status');

const T0 = Date.parse('2026-08-24T16:00:00Z');
const rep = (state, extra) => ({ found: true, state, because: null, on: null, owner: null, until: null, at: new Date(T0).toISOString(), ...extra });
const scr = (state, confidence, because) => ({ state, confidence, because: because || 'x' });

test('reconcile: no report means the scraped verdict untouched, so a non-adopting agent renders exactly as today', () => {
  const scraped = scr(STATE.IDLE, CONFIDENCE.SCRAPED, 'it is sitting at its prompt');
  const got = reconcileReport({ found: false }, scraped, T0);
  assert.equal(got.state, STATE.IDLE);
  assert.equal(got.because, 'it is sitting at its prompt');
  assert.equal(got.reported, false);
  assert.equal(got.conflict, null);
});

test('reconcile: a fresh reported working is authoritative, in the agent\'s own words', () => {
  const got = reconcileReport(rep('working', { because: 'wiring the report route' }),
    scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0 + 60_000);
  assert.equal(got.state, STATE.WORKING);
  assert.equal(got.confidence, CONFIDENCE.STRUCTURED);
  assert.equal(got.because, 'wiring the report route');
  assert.equal(got.reported, true);
});

test('reconcile: a stale working decays to UNKNOWN, never to idle -- nobody investigates calm', () => {
  const got = reconcileReport(rep('working'), scr(STATE.IDLE, CONFIDENCE.SCRAPED),
    T0 + REPORT_WORKING_DECAY_MS + 60_000);
  assert.equal(got.state, STATE.UNKNOWN);
  assert.equal(got.confidence, CONFIDENCE.NONE);
  assert.match(got.because, /could not check/);
});

test('reconcile: a stale working reaches the comparison first -- the live screen wins, and #3529 drops the reporter-broken note', () => {
  /* The comparison still happens before the decay, so a stale working report
     meeting a scraped WORKING keeps the WORKING state (the live screen is
     authoritative). #3529 (Josh, 2026-09-23) removed the "its reports stopped
     arriving... the reporter may be broken" note this branch used to attach:
     it read as broken/uncertain to a user. State unchanged; only the display
     sentence is gone. */
  const got = reconcileReport(rep('working'), scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is mid-task'),
    T0 + REPORT_WORKING_DECAY_MS + 60_000);
  assert.equal(got.state, STATE.WORKING, 'the live screen was thrown away before the comparison');
  assert.equal(got.conflict, null, 'the removed reporter-broken accusation is firing again (#3529)');
});

test('reconcile: a dead process outranks any report -- a crash\'s last word is working forever and must not win', () => {
  const got = reconcileReport(rep('working'),
    scr(STATE.STOPPED, CONFIDENCE.STRUCTURED, 'Claude is not running for this one'), T0 + 1000);
  assert.equal(got.state, STATE.STOPPED);
  assert.equal(got.reported, false);
});

test('reconcile: a clean goodbye agrees with the dead process and is believed in the report\'s words', () => {
  const got = reconcileReport(rep('stopped'),
    scr(STATE.STOPPED, CONFIDENCE.STRUCTURED), T0 + 1000);
  assert.equal(got.state, STATE.STOPPED);
  assert.equal(got.because, 'it said it was stopping');
  assert.equal(got.reported, true);
});

test('reconcile: a live process that reported stopping renders as what the pane sees, contradiction surfaced', () => {
  const got = reconcileReport(rep('stopped'), scr(STATE.WORKING, CONFIDENCE.SCRAPED), T0 + 1000);
  assert.equal(got.state, STATE.WORKING);
  assert.match(got.conflict, /reported stopping/);
});

test('#886: a scraped auth_failed stands over a reported idle, conflict surfaced (a dead token is the thing the reporter cannot know)', () => {
  /**
   * Observed live on 0.5.31's #880 walk: an instrumented agent reported idle,
   * its token was then revoked, the operator messaged it and the pane showed
   * the #874 401 retry loop. Rule 6 says idle never decays, so before this
   * the board rendered "it is at rest and nothing is needed" at STRUCTURED
   * confidence, indefinitely. The false calm rule 3 exists for, one state
   * over.
   */
  const got = reconcileReport(rep('idle'),
    scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid.'), T0 + 60_000);
  assert.equal(got.state, STATE.AUTH_FAILED, 'a dead token is rendered as at rest because the last report said idle');
  assert.equal(got.confidence, CONFIDENCE.SCRAPED);
  assert.equal(got.because, 'OAuth access token is invalid.');
  assert.equal(got.reported, false);
  assert.match(got.conflict, /sign-in is being rejected/, 'the contradiction must be surfaced, never silently resolved');

  /* A FRESH working report loses too: the reporter's last word predates the
     refusal by definition, since no hook fires once requests are refused. */
  const fresh = reconcileReport(rep('working'),
    scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid.'), T0 + 1000);
  assert.equal(fresh.state, STATE.AUTH_FAILED);

  /* And `started`, the supervisor's restart, which reconciles to the same
     at-rest verdict idle does. */
  const started = reconcileReport(rep('started'),
    scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid.'), T0 + 1000);
  assert.equal(started.state, STATE.AUTH_FAILED);
});

test('#1884: the tester\'s friendly auth line, scraped THEN reconciled over an idle report, is auth_failed not Idle', () => {
  /* The whole path for the real incident, scrape through reconcile. The tester's header
     read "Idle · nothing is needed"; the fix must survive BOTH the scrape (the
     #1884 classify test above) and the reconcile against whatever the agent last
     reported. An agent that reported idle and then hit an expired token is the
     exact #886 shape, one message format over -- so #886's rule 3b must carry
     the friendly form too, not only the JSON one it was written against. */
  const EXPIRED_PANE = '● Please run /login · API Error: 401 OAuth access token has expired.\n'
    + '  Re-authenticate to continue.\n';
  const scraped = classify(pane(), EXPIRED_PANE);
  assert.equal(scraped.state, STATE.AUTH_FAILED, 'the scrape must read the friendly line as a dead token');
  const got = reconcileReport(rep('idle'), scraped, T0 + 60_000);
  assert.equal(got.state, STATE.AUTH_FAILED, 'the idle report re-buried the tester\'s blocked agent as at-rest');
  assert.equal(got.reported, false);
  assert.match(got.conflict, /sign-in is being rejected/, 'the contradiction with the idle report must be surfaced');
});

test('#886: a scraped rate_limited stands over a stale working report rather than decaying to unknown', () => {
  /* Before: rule 5 decayed the stale working to UNKNOWN, discarding the one
     certain thing on the screen. The screen's sentence is the answer. */
  const got = reconcileReport(rep('working'),
    scr(STATE.RATE_LIMITED, CONFIDENCE.SCRAPED, "You've reached your Fable 5 limit."),
    T0 + REPORT_WORKING_DECAY_MS + 60_000);
  assert.equal(got.state, STATE.RATE_LIMITED);
  assert.match(got.conflict, /usage limit/);
  /* Control: a calm scrape beside a reported idle still reads idle, so the
     rule is about these two states and not "the scrape always wins". */
  const calm = reconcileReport(rep('idle'), scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0);
  assert.equal(calm.state, STATE.IDLE);
  assert.equal(calm.reported, true);
});

test('#1995: a scraped WORKING stands over a reported idle/started, conflict surfaced (a live spinner is not "at rest")', () => {
  /* The one scraped non-idle state that had no guard: reported idle fell through to the
     fallback and read "at rest and nothing is needed" even while the screen showed a
     live working spinner. classify only returns WORKING on a live spinner, so the screen
     is active work now; symmetric to #886's rule 3b for auth_failed one state over. */
  const got = reconcileReport(rep('idle'),
    scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is mid-task'), T0 + 60_000);
  assert.equal(got.state, STATE.WORKING, 'a working screen was rendered as at rest because the last report said idle');
  assert.equal(got.confidence, CONFIDENCE.SCRAPED);
  assert.equal(got.because, 'it is mid-task');
  assert.equal(got.reported, false);
  assert.match(got.conflict, /working while its last report said it was at rest/, 'the contradiction must be surfaced, never silently resolved');

  /* `started` reconciles to the same at-rest fallback idle does, so it needs the guard too. */
  const started = reconcileReport(rep('started'),
    scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is mid-task'), T0 + 1000);
  assert.equal(started.state, STATE.WORKING);
  assert.equal(started.reported, false);

  /* CONTROL that returns the dangerous answer: a calm (IDLE) scrape beside a reported
     idle still reads idle, so the rule is scoped to a scraped WORKING and does NOT turn
     every idle report into working. */
  const calm = reconcileReport(rep('idle'), scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0);
  assert.equal(calm.state, STATE.IDLE);
  assert.equal(calm.reported, true);

  /* And a reported needs_you / blocked must still outrank a working screen: the guard
     sits below those branches and must not capture them. */
  const asking = reconcileReport(rep('needs_you'), scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is mid-task'), T0 + 1000);
  assert.equal(asking.state, STATE.NEEDS_YOU);
  const blocked = reconcileReport(rep('blocked'), scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is mid-task'), T0 + 1000);
  assert.equal(blocked.state, STATE.BLOCKED);
});

test('#966: a FRESH report beats a scraped rate limit, because a usage limit does not stop the hook', () => {
  /* Josh's case, twice: a promotional banner matched RATE_LIMIT_MARKERS and the
     card read "Paused" while the agent answered two messages and reported
     `done`. Rule 3b's justification is "no hook fires once the request itself
     is refused" -- true of a dead token, false of a usage limit, which refuses
     the MODEL and not the CREDENTIAL. So the report is the better witness and
     the screen becomes the warning. */
  const got = reconcileReport(rep('working', { because: 'answering Joshua' }),
    scr(STATE.RATE_LIMITED, CONFIDENCE.SCRAPED, "You've reached your Fable 5 limit."),
    T0 + 60_000);
  assert.equal(got.state, STATE.WORKING, 'a scraped rate limit still overrode an agent that was demonstrably reporting');
  assert.equal(got.reported, true);
  assert.equal(got.because, 'answering Joshua');
  assert.match(got.conflict, /still reporting/, 'the screen must be surfaced as a warning, not silently dropped');

  /* CONTROL, and the whole point of the change: with the report STALE the
     screen is the only witness left, so the pause still stands. A fix that
     stopped false pauses by never pausing anyone would pass the assertion
     above and fail this one. */
  const stale = reconcileReport(rep('working'),
    scr(STATE.RATE_LIMITED, CONFIDENCE.SCRAPED, "You've reached your Fable 5 limit."),
    T0 + REPORT_WORKING_DECAY_MS + 60_000);
  assert.equal(stale.state, STATE.RATE_LIMITED);
  assert.match(stale.conflict, /cannot know about/);
});

test('#966: a fresh report does NOT beat a scraped auth_failed -- 3b keeps the half its reasoning covers', () => {
  /* The split is the point. A rejected token really does stop the hook, so the
     reporter's last word is exactly the thing it cannot know is stale. If this
     ever flips, an agent in a 401 retry loop renders as calm again (#880). */
  const got = reconcileReport(rep('working', { because: 'answering Joshua' }),
    scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid'),
    T0 + 60_000);
  assert.equal(got.state, STATE.AUTH_FAILED, 'a fresh report suppressed a dead token');
  assert.equal(got.reported, false);
  assert.match(got.conflict, /sign-in is being rejected/);
});

// #1930: a scraped auth_failed can be STALE (the sign-in was repaired off-pane and the old
// 401 still sits in scrollback). The ONLY signal that distinguishes it is the live auth
// CONDITION, passed in as the 4th arg by snapshot (engine/authprobe). Report freshness cannot
// (that is #966 above). These pin the two directions.
const authprobe = require('./authprobe');

test('#1930 CONTROL: a scraped auth_failed + a LIVE-HEALTHY account no longer reads auth_failed', () => {
  // This arm doubles as the drift guard: it passes the real authprobe.HEALTHY string and asserts
  // suppression, so it reds if authprobe.HEALTHY or status.js's LIVE_AUTH_HEALTHY drift apart.
  const got = reconcileReport(rep('working', { because: 'answering Joshua' }),
    scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid'),
    T0 + 60_000, authprobe.HEALTHY);
  assert.equal(got.state, STATE.WORKING, 'a stale 401 over a live-valid sign-in must stop reading auth_failed');
  assert.match(got.conflict, /stale/, 'and the staleness is surfaced, not silently dropped');
});

test('#1930 GUARD: no false calm -- expired / unknown / unchecked / absent all keep auth_failed', () => {
  const scraped = scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid');
  for (const verdict of [authprobe.EXPIRED, authprobe.UNKNOWN, authprobe.UNCHECKED, undefined]) {
    const got = reconcileReport(rep('working'), scraped, T0 + 60_000, verdict);
    assert.equal(got.state, STATE.AUTH_FAILED, `a genuinely-unconfirmed sign-in (${verdict}) must still read auth_failed`);
    assert.match(got.conflict, /sign-in is being rejected/);
  }
});

// #1930: liveAuthForAuthFailed must probe ONLY a positively-resolved job. Collapsing an
// UNRESOLVABLE job into the default account would judge a named non-default agent by the
// default account's health -> false calm.
test('#1930 GUARD: an UNRESOLVABLE job does NOT probe (never falls back to the default account)', () => {
  let probed = false;
  const verdictFn = (d) => { probed = true; return authprobe.HEALTHY; };
  // readJob returns null (missing/unreadable plist):
  assert.equal(liveAuthForAuthFailed('who', () => null, verdictFn), undefined, 'null job -> no verdict');
  // readJob throws:
  assert.equal(liveAuthForAuthFailed('who', () => { throw new Error('bad plist'); }, verdictFn), undefined, 'throwing job -> no verdict');
  assert.equal(probed, false, 'an unresolvable job must not probe any account (so nothing is suppressed)');
});

test('#1930: a resolved job probes its own account; a resolved default job probes with null configDir', () => {
  const seen = [];
  const verdictFn = (d) => { seen.push(d); return authprobe.HEALTHY; };
  assert.equal(liveAuthForAuthFailed('named', () => ({ configDir: '/acct/x' }), verdictFn), authprobe.HEALTHY);
  assert.equal(liveAuthForAuthFailed('deflt', () => ({ configDir: null }), verdictFn), authprobe.HEALTHY);
  assert.deepEqual(seen, ['/acct/x', null], 'a resolved job probes its configDir; a default job probes with null');
});

test('#1930: a throwing verdictFn leaves auth_failed standing (undefined), never crashes the tick', () => {
  assert.equal(liveAuthForAuthFailed('who', () => ({ configDir: '/x' }), () => { throw new Error('boom'); }), undefined);
});

test('#1930: a malformed (empty-string) configDir does NOT probe the default account', () => {
  let probed = false;
  const r = liveAuthForAuthFailed('who', () => ({ configDir: '' }), () => { probed = true; return authprobe.HEALTHY; });
  assert.equal(r, undefined, 'a present-but-empty configDir is unresolvable -> auth_failed stands');
  assert.equal(probed, false, 'and it must not probe the default account');
});

// #1930: the suppression must reach a NEVER-REPORTED agent too -- a dead/idle agent that hit a
// 401 and never self-reported is the card's actual subject; it would otherwise keep reading
// auth_failed forever despite an off-pane repair. This pins the fix above the no-report return.
test('#1930: a NEVER-REPORTED agent with a stale 401 + a LIVE-HEALTHY account stops reading auth_failed', () => {
  const scraped = scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'OAuth access token is invalid');
  const suppressed = reconcileReport({ found: false }, scraped, T0 + 60_000, authprobe.HEALTHY);
  assert.notEqual(suppressed.state, STATE.AUTH_FAILED, 'a repaired-but-silent agent must not stay haunted');
  assert.match(suppressed.conflict, /stale/, 'the staleness is surfaced');
  // GUARD: with no live-HEALTHY confirmation, a never-reported 401 still stands (safe direction).
  const stands = reconcileReport({ found: false }, scraped, T0 + 60_000, authprobe.EXPIRED);
  assert.equal(stands.state, STATE.AUTH_FAILED);
});

/**
 * #1259. The precedence is right and is not what this pins. What it pins is
 * that winning it must not DELETE the losing witness's evidence.
 *
 * Measured before the fix: a reported `needs_you` carrying "May I merge the
 * PR?" under a scraped `auth_failed` produced a verdict in which that string
 * appeared NOWHERE. The person fixes the sign-in and is never told a question
 * was asked, and the record no longer holds it to tell them later.
 *
 * 🔑 It is the one case where the LOSING witness knew something the winner
 * cannot: a screen cannot show what an agent is waiting to be told.
 */
test('#1259: a scraped auth_failed keeps what the agent said, it does not delete it', () => {
  const now = T0 + 1000;
  const auth = scr(STATE.AUTH_FAILED, CONFIDENCE.SCRAPED, 'its Claude sign-in is not working');

  const asked = reconcileReport(rep('needs_you', { because: 'May I merge the PR?' }), auth, now);
  assert.equal(asked.state, STATE.AUTH_FAILED, 'the precedence changed, which this must not do');
  assert.match(asked.conflict, /sign-in is being rejected/, 'the original sentence was replaced');
  assert.match(asked.conflict, /it had asked: May I merge the PR\?/,
    'the question was deleted by the state that outranked it');

  const blocked = reconcileReport(rep('blocked', { on: 'PR review', owner: 'the kosmos team' }), auth, now);
  assert.match(blocked.conflict, /blocked on PR review, owned by the kosmos team/,
    'what it was blocked on and who owns it were deleted');

  /* 🔑 CONTROL, and it is the arm that keeps this from becoming noise: a report
     with nothing a person must act on adds nothing. */
  const working = reconcileReport(rep('working'), auth, now);
  assert.equal(working.conflict,
    'its screen shows its Claude sign-in is being rejected, which its reports cannot know about',
    'a working report is padding the conflict sentence with nothing');

  /* 🔑 AND THE SECOND CONTROL: only from a FRESH report. A question from an
     hour ago carried onto today's screen is a different lie, and the decay is
     the same one rules 3 and 5 already use. */
  const old = rep('needs_you', {
    because: 'May I merge the PR?',
    at: new Date(T0 - 60 * 60 * 1000).toISOString(),
  });
  assert.doesNotMatch(reconcileReport(old, auth, now).conflict, /had asked/,
    'a stale question was presented as a standing one');
});

/**
 * #1259, the other site. The stale half of rule 3b is stale BY CONSTRUCTION, so
 * the freshness gate makes this a no-op there; pinned so that stays true if the
 * gate ever moves.
 */
test('#1259: the stale rate-limit branch carries nothing, because a stale report has nothing current to carry', () => {
  const old = rep('needs_you', {
    because: 'May I merge the PR?',
    at: new Date(T0 - 60 * 60 * 1000).toISOString(),
  });
  const got = reconcileReport(old, scr(STATE.RATE_LIMITED, CONFIDENCE.SCRAPED, 'x'), T0 + 1000);
  assert.equal(got.conflict,
    'its screen shows it has hit a usage limit, which its reports cannot know about');
});

test('#966: a rate-limited agent reporting idle reads idle, and still carries the warning', () => {
  /* The re-entry must reach the ordinary report rules rather than a copy of
     them: this is the non-working shape, and it should get idle's own sentence. */
  const got = reconcileReport(rep('idle'),
    scr(STATE.RATE_LIMITED, CONFIDENCE.SCRAPED, "You've reached your Fable 5 limit."), T0);
  assert.equal(got.state, STATE.IDLE);
  assert.equal(got.reported, true);
  assert.match(got.conflict, /still reporting/);
});

test('reconcile: the red is never suppressed -- a scraped needs_you beside a calm report stands, conflict surfaced', () => {
  const got = reconcileReport(rep('working'),
    scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'it is asking you something'), T0 + 1000);
  assert.equal(got.state, STATE.NEEDS_YOU, 'a report suppressed the board\'s one red state');
  assert.match(got.conflict, /question its reports do not mention/);
});

test('reconcile: a reported needs_you carries the question itself', () => {
  const got = reconcileReport(rep('needs_you', { because: 'Which domain should the relay use?' }),
    scr(STATE.WORKING, CONFIDENCE.SCRAPED), T0 + 1000);
  assert.equal(got.state, STATE.NEEDS_YOU);
  assert.equal(got.because, 'Which domain should the relay use?');
});

test('reconcile: needs_you and idle do NOT decay -- an idle agent has nothing to heartbeat with', () => {
  const hoursLater = T0 + 6 * 60 * 60_000;
  const asked = reconcileReport(rep('needs_you', { because: 'may I merge?' }),
    scr(STATE.IDLE, CONFIDENCE.SCRAPED), hoursLater);
  assert.equal(asked.state, STATE.NEEDS_YOU, 'a standing question decayed');
  const rest = reconcileReport(rep('idle'), scr(STATE.IDLE, CONFIDENCE.SCRAPED), hoursLater);
  assert.equal(rest.state, STATE.IDLE);
});

test('reconcile: blocked becomes its own state and the sentence says what and who', () => {
  const got = reconcileReport(rep('blocked', { on: 'PR review', owner: 'the kosmos team' }),
    scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0 + 1000);
  assert.equal(got.state, STATE.BLOCKED);
  assert.equal(got.because, 'it is waiting on PR review, which the kosmos team owns');
});

test('reconcile: started with nothing after it renders idle -- alive and at rest', () => {
  const got = reconcileReport(rep('started'), scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0 + 1000);
  assert.equal(got.state, STATE.IDLE);
  assert.equal(got.reported, true);
});

/* ------------------------------------------------------------------------- *
 * #603: the sign-in flow's own session is not an agent. Josh met the card
 * live ("This weird Kosmos Connect thing popped up in my agents"): the
 * connect flow's disposable tmux session, drawn with avatar K, Unknown
 * Model, Can't tell. Creation has refused the name since the flow shipped;
 * these pin the roster's half of the pair, on the same exported constant,
 * exact match -- so a leftover session from a mid-sign-in death never
 * renders as a mystery agent, and an agent really named kosmos-connect2
 * stays on the board.
 * ------------------------------------------------------------------------- */

test('#603: the sign-in session never reaches the roster, and its near-namesake still does', () => {
  const connectSession = require('./connect').SESSION;
  try {
    setPaneSource(() => [
      `${connectSession}\t0.0\t2.1.212\t0\t\t\t`,
      'kosmos-connect2-discord\t0.0\t2.1.212\t0\t\t\t',
      'leo-discord\t0.0\t2.1.212\t0\t\t\t',
    ].join('\n'));
    setPaneCapture(() => '> \n');
    /* Both halves pinned separately, because the first was measured
       necessary-but-not-sufficient: the fleet guard kills the ACTION gates
       (restart, typing) even for a pane-shaped object that skipped the
       parse, and the parse filter is what keeps the ROW off the board. */
    assert.equal(isFleetSession({ session: connectSession, command: '2.1.212' }), false,
      'a live sign-in session RUNNING claude still classifies as fleet: the process arm won');
    assert.equal(isFleetSession({ session: 'kosmos-connect2-discord', command: '2.1.212' }), true,
      'the guard is not exact: the near-namesake lost its fleet membership');
    const board = snapshot();
    assert.equal(board.agents.some((a) => a.session === connectSession), false,
      'the board drew a card for the sign-in window');
    assert.equal(board.agents.some((a) => a.sessionName === 'kosmos-connect2'), true,
      'the near-namesake agent lost its card to the exclusion');
    assert.equal(board.agents.some((a) => a.sessionName === 'leo'), true, 'control: an ordinary agent is on the board');
  } finally {
    setPaneSource(null);
    setPaneCapture(null);
  }
});

test('#603: creation and the roster refuse the SAME name, from the one exported constant', () => {
  /* The pair drifted once: create.js refused the literal while the roster
     enumerated the session, and the fifth half-pair of 2026-08-24 was born.
     Pinning both ends to connect.SESSION makes the next drift a red test
     rather than a mystery card. */
  const src = require('node:fs').readFileSync(require.resolve('./create'), 'utf8');
  assert.ok(src.includes("require('./connect').SESSION"),
    'create.js stopped reading the constant and will drift from the roster again');
  const statusSrc = require('node:fs').readFileSync(require.resolve('./status'), 'utf8');
  assert.ok(statusSrc.includes('connect.SESSION'),
    'status.js stopped reading the constant and will drift from creation again');
});


test('#734: readPanes hands back the lines it could not read, bounded, so a screen can show which pane', () => {
  const { readPanes, countAgents } = require('./status');
  const good = 'anna-discord\t0.0\t2.1.212\t0\tanna\t\t✳ Claude Code';
  const bad = 'this is not a pane line at all';
  const r = readPanes(good + '\n' + bad + '\n');
  assert.equal(r.panes.length, 1);
  assert.equal(r.rejected, 1);
  assert.deepEqual(r.rejectedLines, [bad]);
  const many = readPanes([good, 'x1', 'x2', 'x3', 'x4', 'y'.repeat(500)].join('\n'));
  assert.equal(many.rejected, 5);
  assert.equal(many.rejectedLines.length, 3, 'bounded to three');
  assert.ok(many.rejectedLines.every((l) => l.length <= 160), 'each one line, bounded');
  assert.deepEqual(readPanes('').rejectedLines, []);
  assert.deepEqual(countAgents([], 2, ['a', 'b']).unreadableSamples, ['a', 'b']);
  assert.deepEqual(countAgents([], 0).unreadableSamples, [], 'absent samples are an empty list, never undefined');
});

/* #6180 (Josh, 10-14: "people dont have to assign an agent to a project"): the fleet tally of needs_you agents
   that named no project is gone with the Agents board's No project chip, its only reader. Every needs_you agent
   still counts as needing the person, whether or not it named a project. */
test('#6180: countAgents counts every needs_you agent, and keeps no tally of the ones that named no project', () => {
  const { countAgents } = require('./status');
  const A = (state, stateProject) => ({ state, stateProject, paneless: false, context: { tokens: 100, percent: 50 } });
  const c = countAgents([A(STATE.NEEDS_YOU, null), A(STATE.NEEDS_YOU, 'p-christmas'), A(STATE.WORKING, null)], 0);
  assert.equal(c.needsYou, 2, 'both needs_you agents count, with or without a project');
  assert.equal(Object.prototype.hasOwnProperty.call(c, 'needsYouUnattributed'), false, 'a no-project tally is back');
});

/* #3410/#3718 (Mona Lisa, 2026-09-25): the Issue tile counts every card that needs the person:
   needs_you, needs_trust, and a connection Kosmos gave up reconnecting. A connection Kosmos is
   still reconnecting is not counted (nothing for the person to do yet). */
test('#3410/#3718: countAgents.needsYou counts needs_trust and a given-up connection, not one still reconnecting', () => {
  const { countAgents } = require('./status');
  const A = (state, extra) => Object.assign({ state, stateProject: null, paneless: false, context: { tokens: 100, percent: 50 } }, extra || {});
  const c = countAgents([
    A(STATE.NEEDS_YOU),
    A('needs_trust'),
    A('connection_lost', { reconnect: { phase: 'gave_up', tries: 3 } }),
    A('connection_lost', { reconnect: { phase: 'waiting', tries: 0 } }),
    A('connection_lost', { reconnect: { phase: 'retried', tries: 1 } }),
    A('connection_lost', { reconnect: null }),
    A(STATE.WORKING),
  ], 0);
  assert.equal(c.needsYou, 3, 'needs_you + needs_trust + given up');
});

/* #3718: needs_trust rows are built by the /api/status route AFTER countAgents runs (they are the
   offline rows), so the route must add them with the same rule. A behavioural route test cannot
   make one on a Mac (the trust probe is win32-gated, see server.trust-wait-offline-3013.test.js),
   so this pins the route's source: the offline rows are counted into needsYou with needsPerson. */
test('#3718: the /api/status route adds offline needs_trust rows to the Issue count with needsPerson', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('const counts = countAgents(agents');
  assert.ok(at > -1, 'the route no longer counts with countAgents');
  const region = src.slice(at, at + 6000); // the route's count block; the assertion names the exact statement
  assert.match(region, /counts\.needsYou \+= offline\.filter\(\(a\) => !a\.isGuide\)\.filter\(needsPerson\)\.length;/,
    'the route does not count offline needs_trust rows into the Issue tile, so the filter would show more than the tile says');
  const { needsPerson } = require('./status');
  assert.equal(needsPerson({ state: 'needs_trust' }), true);
  assert.equal(needsPerson({ state: 'stopped' }), false, 'CONTROL: an ordinary offline row is not counted');
  assert.equal(needsPerson({ state: 'connection_lost', reconnect: { phase: 'waiting' } }), false);
  assert.equal(needsPerson(null), false);
  // #5154 slice C: an agent stuck past the threshold on a terminal error counts; a brief one does not.
  // Kept aligned with web/index.html agentNeedsAttention.
  assert.equal(needsPerson({ state: 'auth_failed', stuckError: { stuck: true, state: 'auth_failed' } }), true, 'a STUCK terminal error is an Issue');
  assert.equal(needsPerson({ state: 'rate_limited', stuckError: { stuck: true, state: 'rate_limited' } }), true);
  assert.equal(needsPerson({ state: 'auth_failed', stuckError: { stuck: false } }), false, 'CONTROL: a brief terminal error is not counted until it is stuck');
  assert.equal(needsPerson({ state: 'auth_failed', stuckError: null }), false, 'CONTROL: no stuck escalation yet');
  // #5154 slice B: a raised Kosmos give-up (ownBound) counts; a not-raised one does not; the read is presence-guarded.
  // Kept aligned with web/index.html agentNeedsAttention.
  assert.equal(needsPerson({ state: 'idle', ownBound: { raised: true } }), true, 'a raised Kosmos give-up is an Issue');
  assert.equal(needsPerson({ state: 'idle', ownBound: { raised: false } }), false, 'CONTROL: a not-raised give-up is not counted');
  assert.equal(needsPerson({ state: 'idle', ownBound: null }), false, 'CONTROL: no give-up');
  assert.equal(needsPerson({ state: 'idle' }), false, 'CONTROL: a bare row with no ownBound key is not counted (hasOwnProperty guard, no undefined read)');
});

/* #763: a reported needs_you carries the question's project onto the state,
   so a project tile can light for its own question only. */
test('#763: reconcile carries the reported project on a needs_you, and null when none was named or the question was scraped', () => {
  const scraped = scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'it is typing');
  const named = reconcileReport(rep('needs_you', { project: 'p-christmas' }), scraped, T0);
  assert.equal(named.state, STATE.NEEDS_YOU);
  assert.equal(named.project, 'p-christmas');
  assert.equal(named.projectInferred, false);
  const inherited = reconcileReport(rep('needs_you', { project: 'p-christmas', projectInferred: true }), scraped, T0);
  assert.equal(inherited.project, 'p-christmas');
  assert.equal(inherited.projectInferred, true, 'the inference is carried, so a lit tile can say it rests on one');
  const screenQ = reconcileReport(rep('working', { project: 'p-christmas' }), scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'Do you want to proceed?'), T0);
  assert.equal(screenQ.state, STATE.NEEDS_YOU);
  assert.equal(screenQ.project, 'p-christmas', 'a question read off the screen beside a report that named a project is about it, as far as anyone can tell');
  assert.equal(screenQ.projectInferred, true, 'and it says so');
  const screenQ0 = reconcileReport(rep('working'), scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'Do you want to proceed?'), T0);
  assert.equal(screenQ0.project, null);
  assert.equal(screenQ0.projectInferred, false);
  const stale = reconcileReport(rep('working', { project: 'p-christmas', at: new Date(T0 - 2 * 24 * 3600 * 1000).toISOString() }), scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'Do you want to proceed?'), T0);
  assert.equal(stale.state, STATE.NEEDS_YOU);
  assert.equal(stale.project, null, 'a two-day-old naming must not attribute today\'s screen question (fewer false lights)');
  const afterStart = reconcileReport(rep('started', { project: 'p-christmas' }), scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'Do you want to proceed?'), T0);
  assert.equal(afterStart.project, 'p-christmas', 'a fresh started that names its project attributes a screen question to it');
  assert.equal(afterStart.projectInferred, true);
  const unnamed = reconcileReport(rep('needs_you'), scraped, T0);
  assert.equal(unnamed.state, STATE.NEEDS_YOU);
  assert.equal(unnamed.project, null);
  const scrapedQ = reconcileReport({ found: false }, scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED, 'Do you want to proceed?'), T0);
  assert.equal(scrapedQ.state, STATE.NEEDS_YOU);
  assert.equal(scrapedQ.project, undefined, 'a scraped question has no project field at all: the screen cannot say');
  /* #2837: a working state now carries the project its report names too, the
     working analog of the needs_you attribution above, so the project overview
     lights only the project a working agent is working in rather than every
     project it belongs to. (This used to assert `working.project === undefined`;
     that exclusion was #763's scope, not a hazard -- every stateProject reader
     gates on needs_you, so nothing else is affected.) */
  const working = reconcileReport(rep('working', { project: 'p-christmas' }), scraped, T0);
  assert.equal(working.state, STATE.WORKING);
  assert.equal(working.project, 'p-christmas', '#2837: a working report that names its project carries it onto the state');
  assert.equal(working.projectInferred, false, 'stated by the report itself');
  const workingInherited = reconcileReport(rep('working', { project: 'p-christmas', projectInferred: true }), scraped, T0);
  assert.equal(workingInherited.project, 'p-christmas');
  assert.equal(workingInherited.projectInferred, true, 'a carried-forward project is marked an inference, so a lit tile can say it rests on one');
  const workingUnnamed = reconcileReport(rep('working'), scraped, T0);
  assert.equal(workingUnnamed.project, null, '#2837: a working report that named none carries no project; the overview falls back to sole-membership');
  const workingStale = reconcileReport(rep('working', { project: 'p-christmas', at: new Date(T0 - 2 * 24 * 3600 * 1000).toISOString() }), scraped, T0);
  assert.equal(workingStale.project, null, '#2837: a two-day-old working naming must not attribute today\'s work, matching #763 freshness');
});

/**
 * 🛑 #1155: FOUR PIECES OF ORDINARY AGENT PROSE CLASSIFIED AS `needs_you`.
 *
 * `NEEDS_YOU_MARKERS` are phrases, and phrases occur in prose. Measured on the
 * shipped classifier, these four sentences all produced a false RED, and a fifth
 * case (an agent QUOTING a prompt, glyph included) produced one too.
 *
 * ⚠️ WHY A FALSE RED IS NOT COSMETIC: `reconcileReport` rule 3 makes a scraped
 * `needs_you` stand OVER a fresh self-report, deliberately, so a real red is never
 * suppressed. A scraped false positive therefore silently overrides an agent's own
 * accurate account of itself. The board's most trusted signal loses to its least.
 *
 * 🔑 THE FIRST TWO ROWS ARE WHAT STOP SOMEBODY "FIXING" THIS BY MAKING THE
 * CLASSIFIER QUIETER. They are real observed prompts from both runners and they
 * must stay red. A narrowing that drops them trades false RED for false CALM,
 * which is the regression this board keeps paying for.
 *
 * Measured 2026-08-27: 2 of 7 before, 7 of 7 after.
 */
test('#1155: real prompts stay needs_you and ordinary prose does not become it', () => {
  const cases = [
    ['claude, a real prompt', 'Worked for 2m 10s\nDo you want to proceed?\n', STATE.NEEDS_YOU, {}],
    ['codex, a real prompt', CODEX_TRUST_PROMPT, STATE.NEEDS_YOU, { command: 'codex', runner: 'codex' }],
    ['prose asking a colleague',
      'I asked Splinter for permission to merge the PR, and he said go ahead.\n', STATE.UNKNOWN, {}],
    ['an agent OFFERING something',
      'Would you like to see the diff before I push it? I can paste it here.\n', STATE.UNKNOWN, {}],
    ['prose with a question inside it',
      'The card says: Allow this to run in the installed layout? That was the old copy.\n', STATE.UNKNOWN, {}],
    ['prose about file permissions',
      'The directory is mode 700 so only the owner has permission to read it.\n', STATE.UNKNOWN, {}],
    ['an agent QUOTING a prompt, glyph and all',
      'The real shape is: Do you want to proceed? and then ❯ 1. Yes underneath it.\n', STATE.UNKNOWN, {}],
    /* 🔑 NOT FROM THE CARD'S BAR. Added because perturbing the fix showed the bar
       could not see this guard: all five of its prose rows ALSO fail the
       ends-at-the-question test, so dropping "the marker must START the line"
       left the suite green. This row is prose that DOES end at the question,
       which is the only shape that guard alone catches. Measured 2026-08-27:
       without `hit.index === 0` this row classifies needs_you. */
    ['prose that ends at a quoted question',
      'The card says: Allow this to run in the installed layout?\n', STATE.UNKNOWN, {}],
  ];
  for (const [what, text, want, over] of cases) {
    const r = classify(pane(over), text);
    assert.equal(r.state, want, `${what}: expected ${want}, got ${r.state} (${r.because})`);
  }
});

/**
 * 🛑 #1180: FIVE PIECES OF ORDINARY PROSE CLASSIFIED AS `rate_limited`, AND THE
 * FIFTH SILENCED A REAL QUESTION.
 *
 * #1155 is the same class pointing the other way -- there, prose produced a
 * false RED. Here it produces a false CALM, which is the failure this board
 * keeps paying for, because `RATE_LIMIT_MARKERS` is tested BEFORE the needs-you
 * branch and a rate-limited card looks like a plausible reason for silence.
 *
 * ⚠️ ROWS 6 AND 7 ARE WHAT STOP SOMEBODY "FIXING" THIS BY DELETING THE ARRAY.
 * Row 6 is the real 2026-08-21 screen and must stay `rate_limited`; row 7 is
 * ordinary work and must stay `unknown`. Row 7 is also what makes this a
 * measurement rather than a stuck classifier: the same function CAN return
 * not-`rate_limited`, and does.
 *
 * 📌 ROW 5 IS NOT REDUNDANT WITH THE ORDERING TESTS ABOVE. Those two pin the
 * precedence from both sides with the marker list as it stands; this row pins
 * the specific sentence pair from the card, so the card's own evidence has a
 * home in the suite.
 *
 * Measured 2026-08-27: 2 of 7 before, 7 of 7 after.
 */
test('#1180: prose about limits is not a limit, and a real limit screen still is', () => {
  const REAL_LIMIT = "You've reached your Fable 5 limit. Run /usage-credits to continue or\n"
    + 'switch models with /model.\n';
  const cases = [
    ['prose, a limit that cleared',
      'I hit the rate limit earlier but it cleared. Continuing with the sweep.\n', STATE.UNKNOWN],
    ['prose, a flaky endpoint',
      'That endpoint was flaky, so I will try again later in the run.\n', STATE.UNKNOWN],
    ['prose, 429 quoted from a log',
      'The log shows 429 responses from the API during the burst.\n', STATE.UNKNOWN],
    ['prose, an agent discussing this very card',
      'RATE_LIMIT_MARKERS matched 429 and try again later, which is the defect.\n', STATE.UNKNOWN],
    ['🛑 prose about a limit PLUS a real question',
      'I hit the rate limit earlier.\nDo you want to proceed?\n', STATE.NEEDS_YOU],
    ['CONTROL: the real 2026-08-21 limit screen', REAL_LIMIT, STATE.RATE_LIMITED],
    ['CONTROL: ordinary working output',
      'Running the test suite now. 2532 pass, 0 fail. Committing.\n', STATE.UNKNOWN],
  ];
  for (const [what, text, want] of cases) {
    const r = classify(pane(), text);
    assert.equal(r.state, want, `${what}: expected ${want}, got ${r.state} (${r.because})`);
  }
});

/**
 * 🔑 THE REMAINING FALSE POSITIVE, PINNED AS KNOWN RATHER THAN LEFT TO BE
 * REDISCOVERED (#1180).
 *
 * `/reached your .{0,40}limit/i` is one of the two OBSERVED markers and it still
 * matches this sentence. It is deliberately NOT narrowed: every narrowing tested
 * against the real screen and plausible unobserved phrasings ("...limit and
 * cannot continue", "...limit for Opus 5") dropped a real limit as well, and a
 * missed limit is #880's regression, which is worse than a rare false pause.
 *
 * ⚠️ THIS TEST ASSERTS THE BUG. If someone lands a second observed limit screen
 * and narrows the marker safely, this test SHOULD go red -- flip it to UNKNOWN
 * and delete this comment. It exists so the gap is visible in the suite instead
 * of living only in a card nobody reopens.
 */
/**
 * #1233. The third marker set in the same family as #1155 and #1180, and the
 * worst of the three to be wrong in: `auth_failed` is tested BEFORE the
 * needs-you branch AND #966's rule 3b makes it stand over a fresh self-report,
 * so a false one silently swallows the agent's own question.
 *
 * Every prose row below returned `auth_failed` through the shipped classifier
 * before the fix.
 */
test('#1233: prose about a dead token is not a dead token, and a real 401 screen still is', () => {
  const REAL = '> [message from your operator · to answer, run: kosmos reply] hello\n'
    + '  └ 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth access token is invalid."},"request_id":null}\n'
    + '  └ Retrying in 30 seconds… (attempt 7/10)\n';
  const cases = [
    ['prose, an agent narrating this very fix',
      'I narrowed AUTH_FAILED_MARKERS so that "type":"authentication_error" no longer\nmatches an agent quoting it. Running the suite now.\n', STATE.UNKNOWN],
    ['prose, one sentence mentioning the message',
      'The pane said OAuth access token is invalid, which is how #874 was found.\n', STATE.UNKNOWN],
    ['🛑 prose about a dead token PLUS a real question',
      'The marker is "type":"authentication_error" in engine/status.js.\n\nDo you want to proceed?\n', STATE.NEEDS_YOU],
    ['CONTROL: the real #874 screen, captured 2026-08-25', REAL, STATE.AUTH_FAILED],
    ['CONTROL: ordinary working output',
      'Running the test suite now. 2555 pass, 0 fail. Committing.\n', STATE.UNKNOWN],
    ['CONTROL: a real question with no auth text at all',
      'Do you want to proceed?\n', STATE.NEEDS_YOU],
  ];
  for (const [what, text, want] of cases) {
    const r = classify(pane(), text);
    assert.equal(r.state, want, `${what}: expected ${want}, got ${r.state} (${r.because})`);
  }

  /* The envelope is what the prose lacks, so pin that it is doing the work:
     the same sentence WITH the envelope around it is still a dead token. */
  const quoted = classify(pane(),
    'the line was 401 {"type":"error","error":{"type":"authentication_error"}}\n');
  assert.equal(quoted.state, STATE.AUTH_FAILED,
    'the envelope stopped being the discriminator');
});

/**
 * 🛑 THE SAME RULE FAILED IN THE OTHER DIRECTION, AND THAT HALF WAS FOUND BY
 * MEASURING RATHER THAN BY READING (#1233).
 *
 * `capturePane` does not pass `-J`, so the tail is SCREEN ROWS and the real
 * ~120-character 401 line wraps. Both fixtures below are VERBATIM `capture-pane`
 * output from real tmux panes driven at those widths, 2026-08-27, not typed
 * from memory. Driven through the real `classify()` one width at a time, the
 * shipped code answered:
 *
 *   width 40..51  ->  unknown        <- a REAL dead token, missed
 *   width 52..200 ->  auth_failed
 *
 * Same screen, same code, and the only variable was how wide the window was.
 * (`-J` everywhere is #1234 and is deliberately not the fix here: it changes
 * the input to every rule in classify() at once.)
 */
test('#1233: a real 401 is still a dead token on a pane too narrow to hold it in one row', () => {
  const WRAPPED_44 = '  └ 401 {"type":"error","error":{"type":"aut\n'
    + 'hentication_error","message":"OAuth access t\n'
    + 'oken is invalid."},"request_id":null}\n'
    + '  └ Retrying in 30 seconds… (attempt 7/10)\n';
  const WRAPPED_52 = '  └ 401 {"type":"error","error":{"type":"authenticat\n'
    + 'ion_error","message":"OAuth access token is invalid.\n'
    + '"},"request_id":null}\n'
    + '  └ Retrying in 30 seconds… (attempt 7/10)\n';
  for (const [width, text] of [[44, WRAPPED_44], [52, WRAPPED_52]]) {
    const r = classify(pane(), text);
    assert.equal(r.state, STATE.AUTH_FAILED, `a real dead token was missed at ${width} columns`);
    /* Evidence is the payload read WHOLE. At 52 columns a screen row DOES hold
       a whole marker, and returning that row put `ion_error","message":"OAuth
       access token is invalid.` -- a sentence starting mid-token -- on a
       person's screen. */
    assert.match(r.evidence, /^401 \{"type":"error"/,
      `evidence at ${width} columns is a wrap fragment: ${JSON.stringify(r.evidence)}`);
    assert.match(r.evidence, /\}$/,
      `evidence at ${width} columns does not close: ${JSON.stringify(r.evidence)}`);
    assert.doesNotMatch(r.evidence, /Retrying/,
      `the join welded the retry line onto the payload at ${width} columns`);
  }

  /* 🔑 THE CONTROL, and it is the arm that matters: joining rows must not turn
     ordinary narrow-pane prose into a dead token. Same width, same wrapping,
     no envelope. */
  const proseWrapped = '  └ The marker is "type":"authenticat\n'
    + 'ion_error" and it matched prose, which\n'
    + 'is the whole defect in #1233.\n';
  assert.notEqual(classify(pane(), proseWrapped).state, STATE.AUTH_FAILED,
    'joining the rows turned wrapped prose into a dead token');
});

/**
 * 🔑 THE REMAINING FALSE POSITIVE, PINNED AS KNOWN RATHER THAN LEFT TO BE
 * REDISCOVERED (#1233), the same way #1180's is above.
 *
 * An agent that pastes the WHOLE payload verbatim still reads `auth_failed`.
 * It is a far rarer sentence than the ones the fix drops, and every narrowing
 * that would kill it also risks a real screen whose envelope is worded
 * differently. A missed dead token is #880's regression and is worse.
 *
 * ⚠️ THIS TEST ASSERTS THE BUG. If someone finds a discriminator that keeps
 * every real screen, flip this row to UNKNOWN and delete this comment.
 */
test('#1233: KNOWN GAP -- an agent pasting the whole payload still reads auth_failed', () => {
  const quoting = 'The card should carry the captured line verbatim:\n'
    + '  401 {"type":"error","error":{"type":"authentication_error","message":"OAuth access token is invalid."},"request_id":null}\n'
    + 'That is the shape we key on.\n';
  assert.equal(classify(pane(), quoting).state, STATE.AUTH_FAILED,
    'this is now fixed -- flip this row to UNKNOWN and drop the comment');
});

/**
 * 🛑 WHY THE FALSE RED COST MORE HERE THAN IN #1155 (#1233).
 *
 * `auth_failed` is tested before the needs-you branch AND rule 3b keeps a
 * scraped `auth_failed` over a fresh report. Both are correct for a real dead
 * token. Composed on a FALSE one they measured:
 *
 *   agent reports  {state: needs_you, because: 'May I merge the PR?'}
 *   board shows    {state: auth_failed, reported: false, conflict: null}
 *
 * The question is gone, the agent's own account of itself is discarded, and no
 * conflict is raised, so nothing on screen says the two witnesses disagreed.
 * This pins the whole path, scrape through reconcile, not just the classifier.
 */
test('#1233: an agent asking to merge is not silenced by the words on its screen', () => {
  const prose = 'I am narrowing the marker "type":"authentication_error" in engine/status.js.\n'
    + '\nMay I merge the PR?\n';
  const scraped = classify(pane(), prose);
  assert.notEqual(scraped.state, STATE.AUTH_FAILED, 'the scrape still reads a dead token');
  const got = reconcileReport(rep('needs_you', { because: 'May I merge the PR?' }),
    scraped, T0 + 1000);
  assert.equal(got.state, STATE.NEEDS_YOU, 'the question is still being swallowed');
  assert.equal(got.because, 'May I merge the PR?',
    'the question reached the board without its words');

  /* 🔑 THE CONTROL: a REAL dead token must still outrank the same report, or
     this fix has traded #966's rule away. */
  const real = classify(pane(),
    '  └ 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth access token is invalid."},"request_id":null}\n');
  assert.equal(real.state, STATE.AUTH_FAILED);
  const dead = reconcileReport(rep('needs_you', { because: 'May I merge the PR?' }),
    real, T0 + 1000);
  assert.equal(dead.state, STATE.AUTH_FAILED,
    '#966 rule 3b was traded away: a dead token no longer outranks a fresh report');
});

/**
 * #1243. #1155 fixed the needs-you markers, #1180 the rate-limit ones, #1233
 * the auth ones. This is the same question asked of the REST of classify(),
 * and the answer was that two more rules took prose as evidence -- one of them
 * on the branch #1178 never touched.
 *
 * 🛑 AND THIS ONE FAILS TOWARD CALM, which is the direction that costs.
 */
test('#1243: a sentence about interrupting is not a running turn, on either runner', () => {
  const FOOTER = '⏵⏵ accept edits on (shift+tab to cycle)\n? for shortcuts\n';
  /* The realistic screen: an agent sitting at its prompt with the footer drawn
     and its last message still above it. The two rows differ in ONE clause. */
  const said = classify(pane(), '⏺ I will hit esc to interrupt if it hangs.\n\n' + FOOTER);
  const quiet = classify(pane(), '⏺ I will stop it if it hangs.\n\n' + FOOTER);
  assert.equal(said.state, STATE.IDLE,
    'an agent WAITING FOR THE PERSON reads as mid-task, and nobody goes to look at those');
  assert.equal(said.state, quiet.state,
    'one clause of prose changed the verdict, which is the whole defect');
  assert.match(said.because, /sitting at its prompt/);

  const codexProse = classify(pane({ command: 'codex' }),
    'I told him esc to interrupt is what the old UI said.\n');
  assert.notEqual(codexProse.state, STATE.WORKING, 'the codex branch has the same gap');

  /* 🔑 BOTH RUNNERS' CAPTURED WORKING LINES MUST SURVIVE, or this traded a false
     calm for a false calm. Both are parenthesised, which is the discriminator. */
  const oldClaude = classify(pane(), 'Reading the lease\n· Working (esc to interrupt)\n');
  assert.equal(oldClaude.state, STATE.WORKING, 'the old Claude UI progress line stopped counting');
  const codexLive = classify(pane({ command: 'codex' }), CODEX_WORKING);
  assert.equal(codexLive.state, STATE.WORKING, 'the captured codex progress line stopped counting');
});

/**
 * #1243. `OPTION_LINE` (Claude) is anchored and #1178's note beside it says why:
 * "structural options only when the glyph OPENS the line". `CODEX_NEEDS_YOU_MARKERS`
 * was tested anywhere in the tail, so #1178 fixed one branch and left the other.
 */
test('#1243: prose ABOUT a codex option line is not a codex option line', () => {
  const prose = classify(pane({ command: 'codex' }),
    'The codex marker is the line drawn as › 1. Yes.\n');
  assert.notEqual(prose.state, STATE.NEEDS_YOU,
    'a sentence quoting the selector still reads as a question');

  /* 🔑 THE CONTROL, and it is the captured screen rather than a typed one: the
     real codex trust prompt draws the glyph at the start of the line. */
  const real = classify(pane({ command: 'codex' }), CODEX_TRUST_PROMPT);
  assert.equal(real.state, STATE.NEEDS_YOU, 'the real codex prompt stopped being a question');

  /* And the union chat.js reads must keep finding the real line, since its two
     consumers test one line at a time. */
  const line = CODEX_TRUST_PROMPT.split('\n').find((l) => l.includes('1. Yes'));
  assert.ok(require('./status').ALL_NEEDS_YOU_MARKERS.some((re) => re.test(line)),
    'the anchored marker no longer finds the question chat.js has to slice');
});

/**
 * 🔑 THE ROWS DELIBERATELY LEFT ALONE (#1243), pinned so the next person knows
 * they were measured and kept rather than missed.
 *
 * `/✱|Worked for|Brewed for|Baked for|to save .* tokens/i` matches ordinary
 * English. Its cost is low in a way that is only visible from the ordering: it
 * sits directly above the footer rule, which returns `idle` too, so on a live
 * Claude pane the false positive agrees with what the next rule would have said.
 * Narrowing it risks the older UI's real finished line for a different sentence
 * about the same state.
 *
 * ⚠️ THIS TEST ASSERTS THE BUG. If someone narrows it safely, flip these rows.
 */
test('#1243: KNOWN GAP -- ordinary English "worked for" still reads idle', () => {
  const prose = 'I worked for two hours on the relay before I found it.\n';
  assert.equal(classify(pane(), prose).state, STATE.IDLE,
    'this is now fixed -- flip the row and drop the comment');
  /* 📌 And the glyph in that same list is dead: the captured finished line is
     `✳ Cooked for 1m 33s` (U+2733), not the `✱` (U+2731) the list carries, so
     only the WORDS in it do any work. Measured, not read off the comment. */
  assert.equal(classify(pane(), '✳ Cooked for 1m 33s\n').state, STATE.UNKNOWN,
    'the finished line now reaches idle directly, so the glyph may have been fixed');
});

/**
 * #1248. The `evidence` field exists to carry the vendor's own words to the
 * screen rather than our paraphrase of them, and it was carrying the first LINE
 * of a message the vendor wrote in two.
 */
test('#1248: the limit evidence carries the whole message, and stops where the message does', () => {
  const REAL = "You've reached your Fable 5 limit. Run /usage-credits to continue or\n"
    + 'switch models with /model.\n';
  assert.equal(classify(pane(), REAL).evidence,
    "You've reached your Fable 5 limit. Run /usage-credits to continue or switch models with /model.",
    'the second remedy never reaches the person the field exists for');

  /* 🛑 CHROME MUST NEVER BE PASTED IN. A limit line that does NOT end in a
     terminator, with the prompt footer directly under it, is the shape that
     would put "⏵⏵ accept edits on…" on a person's screen. A continuation has to
     open with a letter, digit or slash; every runner's chrome opens with a
     glyph. */
  const withFooter = "You've reached your Fable 5 limit and cannot continue\n"
    + '⏵⏵ accept edits on (shift+tab to cycle)\n? for shortcuts\n';
  assert.equal(classify(pane(), withFooter).evidence,
    "You've reached your Fable 5 limit and cannot continue",
    'the prompt footer was pasted into the evidence');
  const withRule = "You've reached your Fable 5 limit and cannot continue\n────────────────\n";
  assert.equal(classify(pane(), withRule).evidence,
    "You've reached your Fable 5 limit and cannot continue",
    'a box-drawing rule was pasted into the evidence');

  /* A sentence that ends is not extended, so a one-line message is unchanged. */
  assert.equal(classify(pane(), "You've reached your Fable 5 limit.\nUnrelated next line.\n").evidence,
    "You've reached your Fable 5 limit.",
    'a finished sentence swallowed the line after it');

  /* Bounded at two extra lines, the same window the working-line builder uses,
     so an unterminated line cannot run away down the pane. */
  const runaway = "You've reached your Fable 5 limit and\ncannot continue with this model\n"
    + 'until the window resets tomorrow\nand this fourth line must not arrive\n';
  assert.doesNotMatch(classify(pane(), runaway).evidence, /fourth line/,
    'the message reader ran past its two-line window');

  /* And the 240-character cap this module applies everywhere still applies. */
  const long = "You've reached your Fable 5 limit " + 'x'.repeat(300) + '\n';
  const capped = classify(pane(), long).evidence;
  assert.ok(capped.length <= 241, 'an uncapped paste of pane text reached a product surface');
  assert.match(capped, /…$/, 'a cut is not visibly a cut');
});

test('#1180: KNOWN GAP -- "reached your ... limit" still matches one piece of prose', () => {
  const prose = 'We reached your context limit discussion on the card yesterday.\n';
  assert.equal(classify(pane(), prose).state, STATE.RATE_LIMITED,
    'this is now fixed -- narrow the marker, flip this row to UNKNOWN, drop the comment');
});

/**
 * 🛑 #1234/#1241: THE CLASSIFIER READ SCREEN ROWS WHILE THE PANEL READ LOGICAL
 * LINES, SO PANE WIDTH WAS A HIDDEN INPUT TO EVERY RULE.
 *
 * `capturePane` now passes `-J`, which `engine/chat.js` and `engine/connect.js`
 * already asked for. Two measured consequences, in opposite directions:
 *
 * 1. **A regression #1155 introduced and nobody tested for.** An option-less
 *    prompt classified `idle` on any pane narrower than the question, because
 *    that rule needs the marker to OPEN the line and the line to CLOSE at the
 *    question. `idle` is BENIGN: the agent waits and the board says it is fine.
 *    Before #1155 the same screen read `needs_you`.
 * 2. **Prose split across two rows joined into a false dead token** (#1241),
 *    because `authFailed` glued every row unconditionally. Its own comment said
 *    gluing "cannot manufacture an envelope out of prose that does not already
 *    contain one" -- true of one line and false of two.
 *
 * ⚠️ THE `-J` HALF IS THE REAL FIX AND THE ROW HEURISTIC IS THE WEAKER HALF. It
 * exists because `classify()` is also called directly and a capture clipped
 * mid-redraw can still split a payload. The verbatim-capture fixtures above still
 * pass, which is what stops this trading #880's regression back in.
 */
test('#1234: the capture asks for logical lines, not screen rows', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'status.js'), 'utf8');
  const call = src.match(/\[\s*'capture-pane'[^\]]*\]/);
  assert.ok(call, 'could not find the capture-pane call to check it');
  assert.match(call[0], /'-J'/,
    'capturePane dropped -J, so pane width is a hidden input to every rule again');
});

test('#1234: an option-less prompt is seen on a pane narrower than the question', () => {
  const q = 'Do you want to proceed?';
  const wrapped = 'Worked for 2m 10s\n' + q.slice(0, 20) + '\n' + q.slice(20) + '\n';
  const joined = 'Worked for 2m 10s\n' + q + '\n';
  /* What a 20-column pane produces WITH -J is the joined form, and that is what
     the board must act on. The wrapped form is what it produced without it. */
  assert.equal(classify(pane(), joined).state, STATE.NEEDS_YOU,
    'the question a narrow pane wrapped is not seen even once rejoined');
  assert.notEqual(classify(pane(), wrapped).state, STATE.NEEDS_YOU,
    'this arm exists to pin WHY -J is needed: unjoined, the same screen is missed');
});

test('#1241: prose split across two rows is not a dead token', () => {
  const cases = [
    ['a card comment documenting the fix',
      'The marker is "type":"authentication_error" in engine/status.js.\n'
      + 'The envelope we now require is {"type":"error"} on the same line.\n'],
    ['two quoted fragments',
      'AUTH_FAILED_MARKERS holds "type":"authentication_error".\n'
      + 'AUTH_ENVELOPE holds "type": "error" and nothing else.\n'],
    ['prose above a REAL but unrelated error payload',
      'The pane said OAuth access token is invalid, which is how #874 was found.\n'
      + '500 {"type":"error","error":{"type":"overloaded_error"}}\n'],
  ];
  for (const [what, text] of cases) {
    assert.notEqual(classify(pane(), text).state, STATE.AUTH_FAILED,
      `${what} classified as a broken sign-in`);
  }
  // CONTROL: the real screen is still a dead token, or this traded #880 back in.
  assert.equal(classify(pane(),
    '⏺ 401 {"type":"error","error":{"type":"authentication_error",'
    + '"message":"OAuth access token is invalid."},"request_id":null}\n').state,
  STATE.AUTH_FAILED, 'the real #874 screen stopped classifying as a dead token');
});

/**
 * #1315: "it has never said anything" is a different fact from "we could not
 * tell", and only one of them is actionable.
 *
 * 🛑 THE CASE IT WAS WRITTEN FOR, measured 2026-08-28: a codex agent stops at a
 * first-run prompt before it can do anything. `classify` reads that pane as
 * `unknown` - the same word it uses for an agent that is merely quiet - because
 * the codex markers are question-shaped and the prompt is not a question. The
 * board said the same thing about a blocked agent and a busy one.
 *
 * ⭐ An agent that has never reported has an EMPTY REPORT HISTORY, which is
 * machine-checkable without reading its screen. `selfreport.read` has separated
 * NEVER_REPORTED from UNREADABLE all along and nothing consumed the distinction.
 */
const selfreportMod = require('./selfreport');

test('#1315: a running agent that has never reported says so, instead of a bare unknown', () => {
  const got = reconcileReport(
    { found: false, because: selfreportMod.NO_READING.NEVER_REPORTED },
    scr(STATE.UNKNOWN, CONFIDENCE.NONE, 'we could not tell what it is doing'), T0,
  );
  assert.equal(got.state, STATE.UNKNOWN, 'the state moved: this may only change the sentence');
  assert.equal(got.confidence, CONFIDENCE.NONE, 'the confidence moved');
  assert.match(got.because, /never reported anything/,
    'a never-reported agent is still indistinguishable from a quiet one');
  assert.equal(got.reported, false);
  assert.equal(got.conflict, null);
});

test('#1315 CONTROL: a scrape that SAYS something is left alone', () => {
  /* 🛑 A never-reported agent whose pane clearly shows it working IS working.
     Overriding that would trade a true reading for a bookkeeping fact. */
  const got = reconcileReport(
    { found: false, because: selfreportMod.NO_READING.NEVER_REPORTED },
    scr(STATE.WORKING, CONFIDENCE.SCRAPED, 'its screen says it is working'), T0,
  );
  assert.equal(got.state, STATE.WORKING);
  assert.equal(got.because, 'its screen says it is working', 'it overwrote a real reading');
});

test('#1315 CONTROL: UNREADABLE is not NEVER_REPORTED', () => {
  /* The two are different facts and only one is actionable. An unreadable file
     means we could not look; never-reported means we looked and it was empty. */
  const got = reconcileReport(
    { found: false, because: selfreportMod.NO_READING.UNREADABLE },
    scr(STATE.UNKNOWN, CONFIDENCE.NONE, 'we could not tell what it is doing'), T0,
  );
  assert.equal(got.because, 'we could not tell what it is doing',
    'an unreadable report was described as never having existed');
});

test('#1315 CONTROL: the constant comes from selfreport, not this module', () => {
  /* 🛑 status.js has its own NO_READING with DIFFERENT keys (NO_TRANSCRIPT,
     UNREADABLE). Written against the local one this compared `because` to
     `undefined` and would have fired on every report whose `because` was absent.
     Caught before it ran. */
  const localish = require('./status');
  assert.equal(localish.NO_READING && localish.NO_READING.NEVER_REPORTED, undefined,
    'status.js now has its own NEVER_REPORTED: the two constants have converged and this guard is stale');
  assert.equal(typeof selfreportMod.NO_READING.NEVER_REPORTED, 'string');
  const got = reconcileReport({ found: false, because: undefined },
    scr(STATE.UNKNOWN, CONFIDENCE.NONE, 'we could not tell what it is doing'), T0);
  assert.equal(got.because, 'we could not tell what it is doing',
    'an absent `because` was treated as never-reported: the comparison is against undefined again');
});

// ---------------------------------------------------------------------------
// #1629 point 3: Claude Code's trust dialog is a question, not silence
// ---------------------------------------------------------------------------

/* OBSERVED 2026-09-01 on this machine (a fresh folder, `claude` started in it),
   path shortened. The question row runs past its `?`, which is why the
   prose-prompt rule (`blockingProseAtBottom`) cannot see it -- see TRUST_PROMPT_QUESTION in status.js. */
const TRUST_DIALOG_LIVE = [
  ' Accessing workspace:',
  ' /Users/somebody/work/workers/rosie',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source',
  ' project, or work from your team). If not, take a moment to review what\'s in this folder first.',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  ' Security guide',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  ' Enter to confirm · Esc to cancel',
  '',
].join('\n');

/* The card's own capture, 2026-08-30 17:19 (Splinter's pane): the same dialog
   with the question abbreviated to its first sentence. */
const TRUST_DIALOG_CARD = [
  ' Quick safety check: Is this a project you created or one you trust?',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  ' Enter to confirm · Esc to cancel',
  '',
].join('\n');

test('#1629: the trust dialog reads needs_you, with the question as evidence, on both observed shapes', () => {
  for (const [label, text] of [['live 2026-09-01', TRUST_DIALOG_LIVE], ['card 2026-08-30', TRUST_DIALOG_CARD]]) {
    const r = classify(pane(), 'Worked for 2m 10s\n' + text);
    assert.equal(r.state, STATE.NEEDS_YOU, label);
    assert.equal(r.confidence, CONFIDENCE.SCRAPED, label);
    assert.match(r.because, /trust its folder/, `${label}: the reason names WHICH question`);
    assert.match(r.evidence, /^Quick safety check: Is this a project you created or one you trust\?/, label);
    assert.equal(r.reason, 'trust_prompt', `${label}: #9701 the stable code a reader routes on, not the sentence`);
  }
  // Positive control on the unchanged rule: an ordinary prompt is still a prompt.
  const plainPrompt = classify(pane(), 'Do you want to proceed?\n');
  assert.equal(plainPrompt.state, STATE.NEEDS_YOU);
  assert.notEqual(plainPrompt.reason, 'trust_prompt', '#9701: another question is never coded as the trust prompt');
});

test('#1629: the trust dialog is the same needs_you an ordinary prompt is, so the highlighted answer is chosen by nobody but the person', () => {
  // `Yes, I trust this folder` highlighted instead: still the dialog, still needs you.
  const flipped = TRUST_DIALOG_LIVE.replace(' ❯ No, exit', '   No, exit').replace('   Yes, I trust this folder', ' ❯ Yes, I trust this folder');
  assert.notEqual(flipped, TRUST_DIALOG_LIVE, 'the fixture edit took');
  const r = classify(pane(), flipped);
  assert.equal(r.state, STATE.NEEDS_YOU);
  // The reason names the DEFAULT, which is a fact about the dialog; it must not
  // claim to know the highlight, which the detector does not read.
  assert.match(r.because, /default answer exits/);
  assert.doesNotMatch(r.because, /highlighted/);
});

test('#1629: prose about the trust dialog is not the dialog', () => {
  const cases = [
    ['an agent quoting the sentence',
      'The pane said "Quick safety check: Is this a project you created or one you trust?" and I pressed Down.\n'],
    ['the question row with a non-dialog row beneath it and no option row',
      ' Quick safety check: Is this a project you created or one you trust?\nWorked for 2m\n'],
    ['the question row alone at the bottom of the screen, no option row',
      ' Quick safety check: Is this a project you created or one you trust?\n'],
    ['a label inside a sentence',
      'I chose Yes, I trust this folder and it started.\n'],
    ['a label on its own row with no question above it',
      'Options I saw:\n  Yes, I trust this folder\n'],
    ['the option row too far below to be this dialog',
      ' Quick safety check: Is this a project you created or one you trust?\n'
      + 'line\n'.repeat(12) + ' ❯ No, exit\n'],
  ];
  for (const [label, text] of cases) {
    const r = classify(pane(), text);
    assert.notEqual(r.state, STATE.NEEDS_YOU, label);
  }
});

test('#1629: trustPrompt returns the question row alone, capped, and nothing for a non-dialog', () => {
  const { trustPrompt } = require('./status');
  assert.equal(trustPrompt(TRUST_DIALOG_LIVE),
    'Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source');
  assert.equal(trustPrompt(null), null);
  assert.equal(trustPrompt('Worked for 2m\n'), null);
  const long = ' Quick safety check: ' + 'x'.repeat(300) + '\n ❯ No, exit\n';
  assert.equal(trustPrompt(long).length, 241, 'one line, capped at 240 plus the ellipsis');
});

// ---------------------------------------------------------------------------
// #1919: a fresh agent parked on the Bypass-Permissions consent must read
// needs_you, not UNKNOWN. Its options are UN-numbered and it sits at the TOP of
// a fresh pane under tmux blank padding, so the prose-prompt rule on the untrimmed
// tail (OPTION_LINE = numbered `❯ <digit>.`, in `drawsOptionMenu`) cannot see it -- exactly like the trust
// dialog, one function over. The general consent detector reads the trimmed tail.
// ---------------------------------------------------------------------------

/* The card's capture (an external tester via Josh, 2026-09-02), reconstructed from the issue body:
   the warning + un-numbered options + confirm footer, with the fresh-pane tmux blank
   padding BENEATH it (43 blank rows on the real 60-row pane) that makes the untrimmed
   tail read blank. The leading space per row mirrors how the pane draws them. */
const BYPASS_CONSENT_LIVE = [
  ' WARNING: Claude Code running in Bypass Permissions mode',
  '',
  ' In Bypass Permissions mode, Claude Code will not ask for your approval',
  ' before running potentially dangerous commands.',
  ' This mode should only be used in a sandboxed container/VM that has restricted',
  ' internet access and can easily be restored if damaged.',
  ' By proceeding, you accept all responsibility for actions taken while running',
  ' in Bypass Permissions mode.',
  '',
  ' ❯ No, exit',
  '   Yes, I accept',
  '',
  ' Enter to confirm · Esc to cancel',
  ...Array(30).fill(''),   // fresh-pane tmux padding: the untrimmed tail is all blank
].join('\n');

test('#1919: the bypass-permissions consent reads needs_you, with the warning as evidence', () => {
  const r = classify(pane(), BYPASS_CONSENT_LIVE);
  assert.equal(r.state, STATE.NEEDS_YOU, 'a parked-on-consent agent is waiting on the person, not unknown');
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
  assert.match(r.because, /Bypass Permissions/, 'the reason names WHICH consent');
  assert.match(r.because, /default answer exits/, 'and that the default answer is destructive');
  assert.match(r.evidence, /Bypass Permissions mode/, 'the evidence shows the dialog, not "can\'t tell"');
});

test('#1919: the consent is the same needs_you an ordinary prompt is -- the highlight is chosen by nobody but the person', () => {
  // `Yes, I accept` highlighted instead of `No, exit`: still the dialog, still needs you.
  const flipped = BYPASS_CONSENT_LIVE.replace(' ❯ No, exit', '   No, exit').replace('   Yes, I accept', ' ❯ Yes, I accept');
  assert.notEqual(flipped, BYPASS_CONSENT_LIVE, 'the fixture edit took');
  const r = classify(pane(), flipped);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.match(r.because, /default answer exits/);
  assert.doesNotMatch(r.because, /highlighted/, 'the detector does not read the highlight, so it must not claim to');
});

test('#1919 NEGATIVE CONTROL: an ordinary IDLE composer (bare ❯) does NOT read needs_you', () => {
  // The load-bearing negative (Splinter): the composer is also `❯`. A general scan that
  // flipped this would flip the whole idle fleet -- worse than the bug. Includes the
  // `⏵⏵ bypass permissions on` MODE FOOTER, which is normal chrome, NOT the consent dialog.
  const idle = [
    ' Worked for 2m 14s',
    '',
    ' ╭──────────────────────────────────────────────╮',
    ' │ >                                              │',
    ' ╰──────────────────────────────────────────────╯',
    '   ⏵⏵ bypass permissions on (shift+tab to cycle)',
    '',
  ].join('\n');
  const r = classify(pane(), idle);
  assert.notEqual(r.state, STATE.NEEDS_YOU, 'an idle agent in bypass mode stays idle -- the mode footer is not a dialog');
});

test('#1919 NEGATIVE CONTROL: a pane MID-WORK (spinner / tool output) does NOT read needs_you', () => {
  for (const [label, text] of [
    ['a live working line', ' · Improvising… (35s · ↓ 1.5k tokens · thought for 8s)\n> \n'],
    ['tool output at the bottom', ' Running tests…\n ✓ 42 passed\n> \n'],
    ['a finished-work line over a composer', 'Worked for 1m 02s\n> \n'],
  ]) {
    const r = classify(pane(), text);
    assert.notEqual(r.state, STATE.NEEDS_YOU, `${label}: mid-work is not a consent prompt`);
  }
});

test('#1919: prose or a paste of the consent is not the live dialog', () => {
  const cases = [
    ['an agent quoting the warning',
      'The pane said "WARNING: Claude Code running in Bypass Permissions mode" and I pressed Down.\n> \n'],
    ['the warning with a non-dialog row beneath it',
      ' WARNING: Claude Code running in Bypass Permissions mode\nWorked for 2m\n> \n'],
    ['a lone "Yes, I accept" label with no No-exit and no confirm footer',
      'Options I saw:\n  Yes, I accept\n'],
    ['the warning alone at the bottom, no options and no confirm footer',
      ' WARNING: Claude Code running in Bypass Permissions mode\n'],
  ];
  for (const [label, text] of cases) {
    const r = classify(pane(), text);
    assert.notEqual(r.state, STATE.NEEDS_YOU, label);
  }
});

/* #6063: the "allow external imports?" question. Captured from a real pane on 2026-10-13 (Claude Code 2.1.296,
   110 columns, 40 rows) in a scratch folder whose CLAUDE.md imports one file outside it. One row is changed: the
   imported file's path, which named a temporary folder. The blank rows beneath are the fresh pane's own. */
const EXTERNAL_IMPORTS_LIVE = [
  '─'.repeat(110),
  '  Allow external CLAUDE.md file imports?',
  '',
  "  This project's CLAUDE.md or .claude/rules imports files outside the current working directory. Never allow",
  '  this for third-party repositories.',
  '',
  '  External imports:',
  '    /Users/someone/notes/outside/note.md',
  '',
  '  Important: Only use Claude Code with files you trust. Accessing untrusted files may pose security risks',
  '  https://code.claude.com/docs/en/security',
  '',
  '  ❯ No, disable external imports',
  '    Yes, allow external imports',
  '',
  '  Enter to confirm · Esc to cancel',
  ...Array(24).fill(''),
].join('\n');

test('#6063: an agent stopped on the external imports question reads needs_you and says what is asked', () => {
  const r = classify(pane(), EXTERNAL_IMPORTS_LIVE);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.equal(r.confidence, CONFIDENCE.SCRAPED);
  assert.match(r.because, /import files from outside its folder/, 'the reason is still the generic one');
  assert.equal(r.evidence, 'Allow external CLAUDE.md file imports?', 'the evidence is the question, not the footer');
  assert.doesNotMatch(r.because, /default|highlight/, 'the detector does not read which answer is highlighted');
});

test('kosmos#11061: the external imports question carries its own code, external_imports, beside the sentence', () => {
  const { consentPrompt } = require('./status');
  const r = classify(pane(), EXTERNAL_IMPORTS_LIVE);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.equal(r.reason, 'external_imports', 'a reader routes on this code, not on the words');
  assert.match(r.because, /import files from outside its folder/, 'the sentence for a person is unchanged');
  assert.equal(consentPrompt(EXTERNAL_IMPORTS_LIVE).reason, 'external_imports', 'the consent reader returns it too');
  /* Review 2: the highlight moved to the other answer is still this question (the `selected` rule's second branch). */
  const onYes = EXTERNAL_IMPORTS_LIVE.replace('  ❯ No, disable external imports\n    Yes, allow external imports', '    No, disable external imports\n  ❯ Yes, allow external imports');
  assert.notEqual(onYes, EXTERNAL_IMPORTS_LIVE, 'the fixture edit took');
  assert.equal(consentPrompt(onYes).reason, 'external_imports', 'the highlight on Yes keeps the code');

  /* CONTROLS: a code only where this entry labels the live dialog. Each of these is a needs_you with no imports code. */
  const unlabelled = EXTERNAL_IMPORTS_LIVE.replace('  Allow external CLAUDE.md file imports?', '  Allow something nobody has seen yet?');
  assert.notEqual(unlabelled, EXTERNAL_IMPORTS_LIVE, 'the fixture edit took');
  const g = classify(pane(), unlabelled);
  assert.equal(g.state, STATE.NEEDS_YOU, 'control: the unlabelled dialog is still read');
  assert.equal(g.reason, undefined, 'a dialog nobody labelled has no code');
  const quoted = consentPrompt(' Earlier it asked "Allow external CLAUDE.md file imports?" and I said No.\n' + unlabelled);
  assert.ok(quoted, 'control: the dialog beneath is still a dialog');
  assert.equal(quoted.reason, undefined, 'prose quoting the heading gives the dialog beneath no code');
  const other = ['  Something nobody has seen yet?', '', '  ❯ No, exit', '    Yes, go', '', '  Enter to confirm · Esc to cancel'].join('\n');
  const stacked = consentPrompt(EXTERNAL_IMPORTS_LIVE.replace(/\n+$/, '') + '\n\n' + other);
  assert.ok(stacked, 'control: the live dialog beneath is still a dialog');
  assert.equal(stacked.reason, undefined, 'an answered copy above another live dialog gives it no code');
  /* Review 1: an answered copy above a live dialog with NO "Yes" row of its own (so the imports question's accept row
     is still the last "Yes" row on screen). The live highlight is the other dialog's, so neither the label nor the
     code is the imports question's. */
  const noYes = ['  Pick one', '', '  ❯ Keep going', '    Stop', '', '  Enter to confirm · Esc to cancel'].join('\n');
  const above = consentPrompt(EXTERNAL_IMPORTS_LIVE.replace(/\n+$/, '') + '\n\n' + noYes);
  assert.ok(above, 'control: the live dialog beneath is still a dialog');
  assert.equal(above.reason, undefined, 'an answered imports question above a dialog with no Yes row gives it no code');
  assert.equal(above.because, 'it is waiting for you to answer a prompt', 'nor the imports label');
  /* The other way up, the imports question is the live one, and keeps its code. */
  assert.equal(consentPrompt(other + '\n\n' + EXTERNAL_IMPORTS_LIVE.replace(/\n+$/, '')).reason, 'external_imports');
  /* The trust prompt keeps its own code (#9701), so the two are never confused. */
  assert.equal(classify(pane(), TRUST_DIALOG_LIVE).reason, 'trust_prompt');
  /* Review 3: the startup-dialog reader (a raw capture, no card) gives the same codes as classify. */
  const { startupDialogIn } = require('./status');
  assert.equal(startupDialogIn(TRUST_DIALOG_LIVE).reason, 'trust_prompt');
  assert.equal(startupDialogIn(EXTERNAL_IMPORTS_LIVE).reason, 'external_imports');
  /* The other LABELLED dialogs (bypass, the auto-compact notice) have their own sentence and no code: the code is this
     entry's, not every label's. Each control first proves its dialog was labelled. */
  const bypass = classify(pane(), BYPASS_CONSENT_LIVE);
  assert.match(bypass.because, /Bypass Permissions/, 'control: the bypass dialog was labelled');
  assert.equal(bypass.reason, undefined, 'the bypass label has no code');
  const autocompact = consentPrompt([
    '  Autocompact now defaults to 400K tokens', '', '  ❯ Use 400K', '    Keep 1M', '', '  Enter to confirm · Esc to cancel',
  ].join('\n'));
  assert.match(autocompact.because, /compacted/, 'control: the auto-compact notice was labelled');
  assert.equal(autocompact.reason, undefined, 'the auto-compact label has no code');
});

test('#6063 CONTROL: a confirm dialog nobody labelled keeps the generic reason, and prose about imports labels nothing', () => {
  const { consentPrompt } = require('./status');
  const unlabelled = EXTERNAL_IMPORTS_LIVE.replace('  Allow external CLAUDE.md file imports?', '  Allow something nobody has seen yet?');
  assert.notEqual(unlabelled, EXTERNAL_IMPORTS_LIVE, 'the fixture edit took');
  const g = classify(pane(), unlabelled);
  assert.equal(g.state, STATE.NEEDS_YOU);
  assert.equal(g.because, 'it is waiting for you to answer a prompt');

  /* The heading inside a sentence, above a different live dialog that nobody labelled: that dialog is not this
     question. (Above the bypass dialog this would prove nothing: its last "Yes" row is "Yes, I accept", so the
     imports entry never applies there, anchored or not.) */
  const quoted = ' Earlier it asked "Allow external CLAUDE.md file imports?" and I said No.\n' + unlabelled;
  const q = consentPrompt(quoted);
  assert.ok(q, 'the dialog beneath is still a dialog');
  assert.equal(q.because, 'it is waiting for you to answer a prompt', 'prose that quotes the heading labelled another dialog');

  /* And the words alone, with no dialog under them, are not a question at all. */
  const idle = ' It asked "Allow external CLAUDE.md file imports?" and I answered.\n\n > \n   ⏵⏵ bypass permissions on (shift+tab to cycle)\n';
  assert.equal(classify(pane(), idle).state, STATE.IDLE);
});

test('#6063 CONTROL: an answered copy of the question still on screen does not label the dialog beneath it', () => {
  const { consentPrompt } = require('./status');
  const GENERIC = 'it is waiting for you to answer a prompt';
  const answered = EXTERNAL_IMPORTS_LIVE.replace(/\n+$/, '');
  const other = [
    '  Something nobody has seen yet?',
    '',
    '  ❯ No, exit',
    '    Yes, go',
    '',
    '  Enter to confirm · Esc to cancel',
  ].join('\n');

  /* The whole earlier dialog, heading row and answer row both, above a different live one. */
  const stacked = consentPrompt(answered + '\n\n' + other);
  assert.ok(stacked, 'the dialog beneath is still a dialog');
  assert.equal(stacked.because, GENERIC, 'the answered question above labelled the live dialog');

  /* The heading alone on a row (a log line, a printed fixture) above a different live one. */
  const printed = consentPrompt('Allow external CLAUDE.md file imports?\n...\n' + other);
  assert.ok(printed, 'the dialog beneath is still a dialog');
  assert.equal(printed.because, GENERIC, 'a printed heading row labelled the live dialog');

  /* The other way up, the question IS the live one and keeps its label. */
  const live = consentPrompt(other + '\n\n' + answered);
  assert.match(live.because, /import files from outside its folder/);
  assert.equal(live.evidence, 'Allow external CLAUDE.md file imports?');

  /* The heading only BELOW the answer row is not this dialog's heading. */
  const below = consentPrompt(answered.replace('  Allow external CLAUDE.md file imports?', '  Something nobody has seen yet?')
    + '\nAllow external CLAUDE.md file imports?\n  Enter to confirm · Esc to cancel');
  assert.ok(below, 'still a dialog');
  assert.equal(below.because, GENERIC, 'a heading row under the answer row labelled the dialog');
});

test('#6063: words about bypass permissions elsewhere on the screen do not relabel the imports question', () => {
  const IMPORTS = /import files from outside its folder/;
  /* A mode footer left from the session before, above the live question. */
  const footer = '$ claude\n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n' + EXTERNAL_IMPORTS_LIVE;
  const a = classify(pane(), footer);
  assert.equal(a.state, STATE.NEEDS_YOU);
  assert.match(a.because, IMPORTS, 'an old mode footer made this the bypass question');
  assert.doesNotMatch(a.because, /default answer exits/, 'a default was claimed for a dialog where it is not verified');
  /* An imported file whose path holds the words. */
  const path = EXTERNAL_IMPORTS_LIVE.replace('/Users/someone/notes/outside/note.md', '/Users/someone/notes/bypass permissions/note.md');
  assert.notEqual(path, EXTERNAL_IMPORTS_LIVE, 'the fixture edit took');
  assert.match(classify(pane(), path).because, IMPORTS, 'a file path made this the bypass question');
  /* And the bypass dialog itself is still the bypass dialog, with an answered imports copy above it. */
  const b = classify(pane(), EXTERNAL_IMPORTS_LIVE.replace(/\n+$/, '') + '\n\n' + BYPASS_CONSENT_LIVE);
  assert.match(b.because, /Bypass Permissions/);
});

test('#6063: a list of imports too long for the tail falls back to the generic reason, still needs_you', () => {
  const many = EXTERNAL_IMPORTS_LIVE.replace('    /Users/someone/notes/outside/note.md',
    Array.from({ length: 30 }, (_, i) => `    /Users/someone/notes/outside/note-${i}.md`).join('\n'));
  assert.notEqual(many, EXTERNAL_IMPORTS_LIVE, 'the fixture edit took');
  const r = classify(pane(), many);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.equal(r.because, 'it is waiting for you to answer a prompt');
});

test('#1919: consentPrompt returns {because, evidence} for a live dialog and null for a non-dialog', () => {
  const { consentPrompt } = require('./status');
  const hit = consentPrompt(BYPASS_CONSENT_LIVE);
  assert.ok(hit && typeof hit === 'object', 'a live consent dialog matches');
  assert.match(hit.because, /Bypass Permissions/);
  assert.match(hit.evidence, /Bypass Permissions mode/);
  assert.equal(consentPrompt(null), null);
  assert.equal(consentPrompt('Worked for 2m\n> \n'), null);
  // An unlabelled confirm dialog with a confirm footer + an option still matches (the
  // family, not one banner). This one has NO `No, exit`, so its generic reason must NOT
  // claim the default is destructive -- that is verified only for the labelled dialogs.
  const generic = ' Save your changes?\n   Yes, save\n Enter to confirm · Esc to cancel\n' + Array(20).fill('').join('\n');
  const g = consentPrompt(generic);
  assert.ok(g, 'an unlabelled confirm dialog with a footer + an option is caught');
  assert.match(g.because, /waiting for you to answer a prompt/, 'labelled generically when the heading is unknown');
  assert.doesNotMatch(g.because, /default answer exits/, 'no destructive-default claim for an unverified generic dialog');
  // A LONE confirm footer with no option row is not enough (corroboration requires an option).
  assert.equal(consentPrompt(' Enter to confirm · Esc to cancel\n' + Array(20).fill('').join('\n')), null,
    'a bare confirm footer with no option row is not a dialog');
});

test('#1629: a scraped trust dialog stands over a FRESH self-report of working, because the agent cannot know it is stuck', () => {
  /* Built with the suite's own `rep()` and `T0`, not a hand-rolled object: a
     fixture of the wrong shape routes into the no-report branch and answers a
     different question accurately (the fleet bulletin of 2026-08-27). */
  const scraped = classify(pane(), TRUST_DIALOG_LIVE);
  const got = reconcileReport(rep('working', { because: 'rebasing' }), scraped, T0 + 60_000);
  assert.equal(got.state, STATE.NEEDS_YOU, 'rule 3: a scraped needs_you is never suppressed by a fresh report');
  assert.ok(got.conflict, 'and the disagreement is surfaced, not silently resolved');
  assert.match(got.evidence, /^Quick safety check/, 'the question row survives reconciliation');
  // The arm can fail: the same fresh report DOES win over a scraped idle.
  const idle = reconcileReport(rep('working', { because: 'rebasing' }), scr(STATE.IDLE, CONFIDENCE.SCRAPED), T0 + 60_000);
  assert.equal(idle.state, STATE.WORKING, 'control: rule 3 is specific to needs_you');
});

test('#1629: a verbatim PASTE of the dialog is not the dialog, because a paste is never the bottom of the screen', () => {
  const { trustPrompt } = require('./status');
  const dialogRows = TRUST_DIALOG_LIVE.split('\n').filter((l) => l.trim());
  // The card that motivates this detector quotes the dialog, so `gh issue view
  // 1629` prints it into a tool result. Measured before the fix: needs_you, and
  // rule 3 then stood it over the agent's own fresh `working` report.
  const paste = [
    '⏺ Bash(gh issue view 1629 --repo joshualeestone/kosmos)',
    '  ⎿  He was not unresponsive, he was stopped here:',
    ...dialogRows.map((l) => '     ' + l),
    '     The default answer kills the agent.',
    '',
    '⏺ Reading the rest of the card now.',
    '',
  ];
  const cases = [
    ['paste with the composer footer beneath it', [...paste, '⏵⏵ accept edits on (shift+tab to cycle)'].join('\n')],
    ['paste with a working line beneath it', [...paste, '· Reading… (12s · esc to interrupt)'].join('\n')],
    ['paste with prose beneath it', [...paste, 'That capture is from 08-30.'].join('\n')],
  ];
  for (const [label, text] of cases) {
    assert.equal(trustPrompt(text), null, label);
    assert.notEqual(classify(pane(), text).state, STATE.NEEDS_YOU, label);
  }
  // Control: the same rows with nothing beneath them ARE the dialog.
  assert.ok(trustPrompt(['Worked for 2m', ...dialogRows, ''].join('\n')), 'the real dialog still reads');
  // And a capture clipped before the confirm row drew still reads: an option
  // row is a dialog row too.
  assert.ok(trustPrompt(['Worked for 2m', ...dialogRows.slice(0, -1)].join('\n')), 'clipped before the confirm row');
});

test('#1629: a bare composer beneath a pasted dialog is not the dialog, though its chrome strips to nothing', () => {
  const { trustPrompt } = require('./status');
  const dialogRows = TRUST_DIALOG_LIVE.split('\n').filter((l) => l.trim());
  // Iteration 6. The last row was found on the STRIPPED rows, and an idle
  // composer strips to nothing, so the walk-back stepped past it and landed on
  // the pasted confirm row above. Each composer below is the screen's real
  // last row and each strips to empty; the paste ends on its confirm row, so
  // the pre-fix walk-back matched it. Reverting the raw-row fix reds every arm.
  const pastedDialog = [
    '⏺ Bash(gh issue view 1629 --repo joshualeestone/kosmos)',
    '  ⎿  He was not unresponsive, he was stopped here:',
    ...dialogRows.map((l) => '     ' + l),
  ];
  const composers = [
    ['a bare pointer composer', ' ❯ '],
    ['a rule composer', ' ──────────────────────────────'],
    ['an old-style prompt composer', ' > '],
  ];
  for (const [label, composer] of composers) {
    const text = [...pastedDialog, composer, ''].join('\n');
    assert.equal(trustPrompt(text), null, label);
    assert.notEqual(classify(pane(), text).state, STATE.NEEDS_YOU, label);
  }
  // Control: the same rows with the real dialog genuinely at the bottom still
  // read, so the arms above fail on the composer, not on the paste itself.
  assert.ok(trustPrompt(['Worked for 2m', ...dialogRows, ''].join('\n')), 'the real dialog still reads');
});

test('#1629: the reach boundary goes red in both directions', () => {
  const { trustPrompt } = require('./status');
  const q = ' Quick safety check: Is this a project you created or one you trust?';
  const at = (n) => [q, ...Array(n - 1).fill('line'), ' ❯ No, exit', ''].join('\n');
  // rows.slice(i + 1, i + 1 + REACH): the option row at exactly row +12 is inside.
  assert.ok(trustPrompt(at(12)), 'option at row +12 is within reach');
  assert.equal(trustPrompt(at(13)), null, 'option at row +13 is out of reach');
});

test('#1629: a box-framed dialog reads the same on both halves of the feature', () => {
  const { trustPrompt, ALL_NEEDS_YOU_MARKERS } = require('./status');
  // ⚠️ A GUESSED SHAPE, said so: no box-drawn instance of THIS dialog has been
  // observed. The frame comes from engine/chat.js's record that some Claude
  // Code versions draw prompts inside a box, with BOTH edges, the way optionsIn
  // strips them. What this arm pins is that the detector and the marker
  // questionIn uses apply the same strip, or the card says needs_you while the
  // page cannot find the question. If a framed dialog is ever observed, replace
  // this fixture with the capture.
  const framed = [
    '│ Quick safety check: Is this a project you created or one you trust?   │',
    '│ ❯ No, exit                                                             │',
    '│   Yes, I trust this folder                                             │',
    '│ Enter to confirm · Esc to cancel                                       │',
    '',
  ].join('\n');
  assert.ok(trustPrompt(framed), 'the detector sees through a frame on both edges');
  assert.ok(ALL_NEEDS_YOU_MARKERS.some((re) => re.test('│ Quick safety check: Is this a project')), 'so does the marker questionIn uses');
  assert.ok(ALL_NEEDS_YOU_MARKERS.some((re) => re.test(' Quick safety check: Is this a project')), 'and the plain row');
  assert.ok(!ALL_NEEDS_YOU_MARKERS.some((re) => re.test('The pane said Quick safety check: and I moved on')), 'but not the sentence');
});

test('#1629: a REPORTED needs_you carries the screen\'s question row when the screen has one', () => {
  // Rule 6: a reported needs_you never decays, so an agent whose last report
  // was an earlier question and then met the dialog rendered the old question
  // with no evidence. The report keeps its words; the row rides along.
  const scraped = classify(pane(), TRUST_DIALOG_LIVE);
  const got = reconcileReport(rep('needs_you', { because: 'may I merge?' }), scraped, T0 + 60_000);
  assert.equal(got.state, STATE.NEEDS_YOU);
  // Rule 3 shape, not the report's: the screen leads, so `reported` is false
  // and the report's words are the conflict (see the arm below this one).
  assert.equal(got.reported, false);
  assert.match(got.evidence, /^Quick safety check/);
  // Control: a scraped needs_you WITHOUT evidence adds no evidence key.
  const plain = reconcileReport(rep('needs_you', { because: 'may I merge?' }), scr(STATE.NEEDS_YOU, CONFIDENCE.SCRAPED), T0 + 60_000);
  assert.equal('evidence' in plain, false);
});

test('#1629: when the report asked one thing and the screen asks the trust question, the screen leads and the report is the conflict', () => {
  const scraped = classify(pane(), TRUST_DIALOG_LIVE);
  const got = reconcileReport(rep('needs_you', { because: 'may I merge?' }), scraped, T0 + 60_000);
  assert.equal(got.state, STATE.NEEDS_YOU);
  assert.match(got.because, /trust its folder/, 'the question in front of the person leads');
  assert.equal(got.reason, 'trust_prompt', '#9701: the screen\'s code survives the report, as its sentence does');
  assert.match(got.evidence, /^Quick safety check/);
  assert.match(got.conflict, /may I merge\?/, 'the report is surfaced, not dropped');
  // Rule 3 shape: the page renders a reported sentence in quotes as the
  // agent's own words, and this sentence is the screen's, not the agent's.
  assert.equal(got.reported, false);
  assert.equal(got.confidence, CONFIDENCE.SCRAPED);
  // The project the report named still rides on the state (#763).
  const withProject = reconcileReport(rep('needs_you', { because: 'may I merge?', project: 'p1' }), scraped, T0 + 60_000);
  assert.equal(withProject.project, 'p1');
});

test('#1629: isTrustDialogEvidence answers only for the detector\'s own question row', () => {
  const { isTrustDialogEvidence } = require('./status');
  assert.equal(isTrustDialogEvidence(classify(pane(), TRUST_DIALOG_LIVE).evidence), true);
  assert.equal(isTrustDialogEvidence('You’ve reached your usage limit'), false, 'a rate-limit row is not it');
  assert.equal(isTrustDialogEvidence(null), false);
  assert.equal(isTrustDialogEvidence(undefined), false);
  assert.equal(isTrustDialogEvidence('The pane said Quick safety check: and moved on'), false, 'not anchored, not it');
});

test('#1629: a RAW capture of a tall pane, padding and all, still reads needs_you', () => {
  // MEASURED 2026-09-01 on a real 60-row pane (Claude Code 2.1.258): the dialog
  // sat in rows 8 to 17 and `capture-pane` returned 43 blank rows under it,
  // because tmux pads a capture to the pane height. The shared 25-row tail was
  // entirely blank and the shipped classifier read `unknown`. This fixture is
  // that shape, rebuilt from the observed dialog rows plus the padding; the
  // detector trims its own tail, so the bottom-of-screen rule holds against
  // the last REAL row.
  const padded = TRUST_DIALOG_LIVE + '\n'.repeat(43);
  assert.ok(padded.split('\n').length > 25, 'fixture: more padding than the tail is wide');
  assert.equal(padded.split('\n').slice(-25).join('').trim(), '', 'fixture: the shared tail is all blank');
  const r = classify(pane(), padded);
  assert.equal(r.state, STATE.NEEDS_YOU);
  assert.match(r.evidence, /^Quick safety check/);
  // Control: the other rules keep their untrimmed tail. An answered question
  // high in scrollback with padding under it must NOT become live.
  const answered = 'Do you want to proceed?\n❯ 1. Yes\nYes\nWorked for 3m\n' + '\n'.repeat(43);
  assert.notEqual(classify(pane(), answered).state, STATE.NEEDS_YOU, 'only the trust detector trims');
});

test('#1629: where detection stops for the FULL dialog shape, pinned by the bottom rule and the reach together', () => {
  const { trustPrompt } = require('./status');
  const q = ' Quick safety check: Is this a project you created or one you trust?';
  // The whole dialog under the question: first option at row +n, second at
  // +n+1, confirm at +n+2. Reach allows the first option at +12; the bottom
  // rule allows the screen's last row at +13. So the full shape is seen with
  // the first option at +11 and lost at +12.
  const full = (n) => [q, ...Array(n - 1).fill('line'), ' ❯ No, exit', '   Yes, I trust this folder', ' Enter to confirm · Esc to cancel', ''].join('\n');
  assert.ok(trustPrompt(full(5)), 'the observed layout');
  assert.ok(trustPrompt(full(11)), 'first option at +11, confirm at +13: seen');
  assert.equal(trustPrompt(full(12)), null, 'first option at +12, confirm at +14: lost, as the docblock says');
});

// #1704: a named-world Mac agent's tmux claim is its launch KEY (the supervisor
// stamps @kosmos_agent with $SESSION), while parsePanes now reports the bare
// in-world name. isNamedOurs must still recognise it, or the agent comes back
// anonymous and unwritable and removal leaves a zombie. This crosses the
// parse -> isNamedOurs boundary the string-generation tests do not reach.
test('#1704 a NAMED-world agent whose claim is its launch key is recognised as ours', () => {
  const saved = process.env.KOSMOS_WORLD;
  process.env.KOSMOS_WORLD = 'qa';   // this board serves the qa Kosmos
  try {
    const named = { session: 'ava+qa', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'ava+qa', title: 'Working' };
    const [got] = parsePanes(PANE_COLUMNS.map((c) => named[c.key]).join('\t'));
    assert.ok(got, 'a named-world session on its own board must not be dropped from the roster');
    assert.equal(got.name, 'ava', 'the roster shows the bare in-world name');
    assert.equal(got.session, 'ava+qa');
    assert.equal(isNamedOurs(got), true, 'the claim ties it to its session (the launch key), so it is ours');
    // The borrowed-name defence: a claim naming a different session is not ours.
    const stranger = { session: 'ava+qa', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'bob+qa', title: 'x' };
    const [s] = parsePanes(PANE_COLUMNS.map((c) => stranger[c.key]).join('\t'));
    assert.equal(isNamedOurs(s), false, 'a claim naming a different session is somebody else\'s');
  } finally {
    if (saved === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = saved;
  }
});

test('#1704 a DEFAULT-world claimed agent stays recognised (claim === session === bare name)', () => {
  const saved = process.env.KOSMOS_WORLD;
  delete process.env.KOSMOS_WORLD;
  try {
    const dflt = { session: 'ava', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'ava', title: 'Working' };
    const [got] = parsePanes(PANE_COLUMNS.map((c) => dflt[c.key]).join('\t'));
    assert.equal(got.name, 'ava');
    assert.equal(got.session, 'ava');
    assert.equal(isNamedOurs(got), true, 'the default world is unchanged: claim, session and name all agree');
  } finally {
    if (saved === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = saved;
  }
});

// #1704: two Kosmos worlds run on one shared tmux server, so `list-panes -a`
// returns both. A board world-filters the OTHER world's panes out of its roster,
// but they are perfectly READABLE and must NOT inflate `rejected` -- otherwise
// the board raises a false "N lines of the window list could not be read" alarm
// the moment a second world is running (readPanes derives `rejected` from
// isParseable, not lines-minus-panes, exactly to avoid this).
test('#1704 readPanes does not count another Kosmos\'s panes as unreadable', () => {
  const { readPanes } = require('./status');
  const saved = process.env.KOSMOS_WORLD;
  delete process.env.KOSMOS_WORLD;   // the default board
  try {
    const mine = { session: 'ava', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'ava', title: 'Working' };
    const other = { session: 'bob+qa', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'bob+qa', title: 'Working' };
    const out = [mine, other].map((v) => PANE_COLUMNS.map((c) => v[c.key]).join('\t')).join('\n');
    const r = readPanes(out);
    assert.equal(r.panes.length, 1, 'the default board rosters only its own agent');
    assert.equal(r.panes[0].name, 'ava');
    assert.equal(r.rejected, 0, 'the other Kosmos\'s readable pane is not an unreadable line');
    assert.deepEqual(r.rejectedLines, [], 'and the count and its sample agree (both from isParseable)');
    // Control: a genuinely mangled line IS still rejected.
    const bad = readPanes(out + '\nthis\tis\tnot\ta\tvalid\tpane\tline\ttoo\tmany');
    assert.equal(bad.rejected, 1, 'a truly unparseable line is still counted');
  } finally {
    if (saved === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = saved;
  }
});

test('#1704 a world id ending in -discord does not mangle the roster name', () => {
  const saved = process.env.KOSMOS_WORLD;
  process.env.KOSMOS_WORLD = 'qa-discord';   // a world id CLEAN_ID permits, ending in -discord
  try {
    const v = { session: 'ava+qa-discord', pane: '0.0', command: '2.1.212', inMode: '0', claim: 'ava+qa-discord', title: 'x' };
    const [got] = parsePanes(PANE_COLUMNS.map((c) => v[c.key]).join('\t'));
    assert.ok(got, 'the agent is not dropped');
    assert.equal(got.name, 'ava', 'the +world is parsed before -discord is stripped, so ava is not mangled to ava+qa');
  } finally {
    if (saved === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = saved;
  }
});

test('#2955: the version wall says its likely cause; other failures keep their own words', () => {
  /* Agent1s, 2026-10-01: the board's detail was the bare "server exited unexpectedly" while a newer tmux owned the
     socket. Reached only after tmuxRepick found nothing, so it promises no remedy. */
  const status = require('./status');
  const wall = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, '/k/tmux/bin/tmux', 'found-nothing');
  assert.match(wall, /different version of tmux may be running/);
  assert.match(wall, /\/k\/tmux\/bin\/tmux/, 'the detail no longer names which tmux could not read it');
  assert.match(wall, /found no other tmux here that can/);
  assert.ok(!/Restarting Kosmos/.test(wall), 'the detail promises a remedy it cannot keep');
  assert.match(status.lookProblemFor({ ran: true, status: 1, err: 'protocol version mismatch (client 8, server 7)' }, 'x'), /different version of tmux/);
  const perm = status.lookProblemFor({ ran: true, status: 1, err: 'error connecting to /tmp/tmux-501/default (Permission denied)' }, 'x');
  assert.ok(!/different version/.test(perm) && /Permission denied/.test(perm), perm);
  assert.equal(status.lookProblemFor({ ran: true, status: 3, err: '' }, 'x'), 'tmux exited 3 without saying why');
  assert.equal(status.lookProblemFor({ ran: false }, 'x'), 'we could not run tmux at all on this computer');
});

/* #2955: the board meets the version wall and reads through the tmux that can, without a restart. Fake tmux binaries:
   the launcher's pick answers like 3.5a against a 3.6a server; a candidate lists. A socket file is on disk, as on
   Agent1s, so the words are the wall and not the serverless voice. The launcher's pick is read once at module load, so
   the tests set it through its seam. */
function wallMachine() {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'wall-2955-'));
  const fake = (name, body) => { const f = nodePath.join(sb, name); fs.writeFileSync(f, '#!/bin/sh\n' + body + '\n'); fs.chmodSync(f, 0o755); return f; };
  const old = fake('old-tmux', 'echo "server exited unexpectedly" >&2; exit 1');
  const reader = fake('reader-tmux', 'case "$1" in list-panes) printf "%s\\n" "";; esac; exit 0');
  const refuser = fake('refuser-tmux', 'echo "server exited unexpectedly" >&2; exit 1');
  const sock = nodePath.join(sb, 'sock');
  fs.mkdirSync(nodePath.join(sock, 'tmux-' + process.getuid()), { recursive: true });
  fs.writeFileSync(nodePath.join(sock, 'tmux-' + process.getuid(), 'default'), '');
  return { sb, old, reader, refuser, sock };
}
function withEnv(vars, fn) {
  const keys = ['AGENT_WORKFORCE_TMUX_BIN', 'KOSMOS_HOME', 'TMUX_TMPDIR', 'PATH'];
  const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try { for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } return fn(); }
  finally { for (const k of keys) { if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; } }
}
// Kosmos's own tmux is pinned to a missing path unless a test sets it: the real one (two up from this engine) must never
// be asked by a test.
function seams(status, launcher, cands) { status.setLauncherTmux(launcher); status.setTmuxCandidates(cands); status.setOwnTmux('/nonexistent/own/tmux'); }
function unseam(status) { status.setLauncherTmux(undefined); status.setTmuxCandidates(null); status.setOwnTmux(null); }

test('#2955: at the version wall the board switches to a tmux that can list the server, PATH included', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.refuser, m.reader]);
      assert.equal(status.tmuxRepick(), true, 'a tmux that can read the server was on the list and not taken');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.reader);
      assert.ok(process.env.PATH.startsWith(m.sb + nodePath.delimiter), 'a bare tmux would still find the old one first');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: an explicit tmux choice is never replaced (no launcher pick, or a value that is not it), and nothing that cannot list is taken', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, null, [m.reader]);
      assert.equal(status.tmuxRepick(), false, 'an explicit choice (a harness stub, a person) was replaced');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.old);
      seams(status, m.refuser, [m.refuser, nodePath.join(m.sb, 'missing-tmux')]);
      assert.equal(status.tmuxRepick(), false, 'a tmux that cannot list the server was taken');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.old);
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: the launcher pick is read from the marker AND the value it marked (an inherited marker over a new value is a choice)', () => {
  /* The module reads it once at load; this runs that read in a fresh process with each environment. */
  const { execFileSync } = require('node:child_process');
  const real = process.execPath;   // a file that exists: launcherTmux also asks that the pick still be there
  const read = (env) => execFileSync(process.execPath, ['-e', "process.stdout.write(String(require('./engine/status').launcherTmux()))"],
    { cwd: nodePath.join(__dirname, '..'), encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
  assert.equal(read({ AGENT_WORKFORCE_TMUX_BIN: real, KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: real }), real);
  assert.equal(read({ AGENT_WORKFORCE_TMUX_BIN: '/stub/tmux', KOSMOS_TMUX_BIN_PICKED: '1', KOSMOS_TMUX_BIN_PICKED_AS: real }), 'null',
    'a harness value over an inherited marker was taken as the launcher\'s pick');
  assert.equal(read({ AGENT_WORKFORCE_TMUX_BIN: real, KOSMOS_TMUX_BIN_PICKED: '1' }), 'null');
  assert.equal(read({ AGENT_WORKFORCE_TMUX_BIN: real }), 'null');
});
test('#2955: the board\'s look reads through the switch in the same call (no restart)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.reader]);
      status.setPaneSource(null);
      const out = status.tmuxPanes();
      assert.notEqual(out, null, 'the look still failed at the wall although a reader was there');
      assert.equal(status.lastLookProblem(), null);
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: with no socket on disk the serverless words never start a search (a clean Mac spawns nothing)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: nodePath.join(m.sb, 'empty-sock') }, () => {
      seams(status, m.old, [m.reader]);
      status.setPaneSource(null);
      assert.equal(status.tmuxPanes(), '', 'a clean machine read as anything but empty');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.old, 'the serverless voice of a clean Mac started a search and switched');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: Kosmos\'s own tmux is always a candidate, so the board follows a server back to it; PATH does not grow', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const home = nodePath.join(m.sb, 'kh');
    fs.mkdirSync(nodePath.join(home, 'tmux', 'bin'), { recursive: true });
    const own = nodePath.join(home, 'tmux', 'bin', 'tmux');
    fs.writeFileSync(own, '#!/bin/sh\nexit 0\n'); fs.chmodSync(own, 0o755);
    // A board whose launcher picked Homebrew's (here m.reader, which now meets the wall): only Kosmos's own can list.
    fs.writeFileSync(m.reader, '#!/bin/sh\necho "server exited unexpectedly" >&2; exit 1\n');
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.reader, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.reader, []);
      status.setOwnTmux(own);   // the installed derivation is pinned on its own below; here it is where the fake lives
      assert.equal(status.tmuxRepick(), true, 'the board could not follow the server to Kosmos\'s own tmux');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, own);
      fs.writeFileSync(own, '#!/bin/sh\necho "server exited unexpectedly" >&2; exit 1\n');
      fs.writeFileSync(m.reader, '#!/bin/sh\nexit 0\n');
      status.setTmuxCandidates([m.reader]);
      assert.equal(status.tmuxRepick(), true);
      status.setTmuxCandidates([]);
      fs.writeFileSync(own, '#!/bin/sh\nexit 0\n');
      fs.writeFileSync(m.reader, '#!/bin/sh\necho "server exited unexpectedly" >&2; exit 1\n');
      assert.equal(status.tmuxRepick(), true);
      const seen = process.env.PATH.split(nodePath.delimiter).filter((d) => d === nodePath.dirname(own)).length;
      assert.equal(seen, 1, 'PATH grew with each switch: ' + seen);
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: a search that found nothing waits before it runs again, and the detail line says what the search did', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.refuser]);
      status.setPaneSource(null);
      assert.equal(status.tmuxPanes(), null);
      assert.match(status.lastLookProblem(), /found no other tmux here that can/);
      fs.writeFileSync(m.refuser, '#!/bin/sh\nexit 0\n');   // it could list now, but the wait has not passed
      assert.equal(status.tmuxRepick(), false, 'a failed search ran again at once');
      assert.equal(status.tmuxPanes(), null);
      assert.match(status.lastLookProblem(), /looks again within a minute/);
      seams(status, null, [m.refuser]);
      assert.equal(status.tmuxPanes(), null);
      assert.match(status.lastLookProblem(), /not picked by the Kosmos launcher/, 'an explicit tmux was said to have been searched past');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: a new agent bakes the launcher\'s pick, not a tmux the board switched to; a later explicit value wins', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const create = require('./create');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.reader]);
      assert.equal(create.binPaths().tmuxBin, m.old, 'control: on the launcher\'s pick, it is baked');
      assert.equal(status.tmuxRepick(), true);
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.reader);
      assert.equal(create.binPaths().tmuxBin, m.old, 'the switched tmux would be baked into a new agent\'s job');
      assert.equal(create.binPaths({ tmuxBin: '/somewhere/tmux' }).tmuxBin, '/somewhere/tmux');
      // A harness that loaded this module first and then set its own stub: a choice, whatever was read at load.
      process.env.AGENT_WORKFORCE_TMUX_BIN = '/stub/tmux';
      assert.equal(status.launcherTmux(), null, 'a value set after load was taken as the launcher\'s pick');
      assert.equal(create.binPaths().tmuxBin, '/stub/tmux');
      assert.equal(status.tmuxRepick(), false, 'a later explicit value was searched past');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, '/stub/tmux');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: with no seam, the board finds Kosmos\'s own tmux two directories above this engine (the installed layout)', () => {
  /* status.js is <KOSMOS_HOME>/app/engine/status.js in an install; the bundle is <KOSMOS_HOME>/tmux/bin/tmux. The
     launcher does not export KOSMOS_HOME, so nothing else could name it. */
  const status = require('./status');
  assert.equal(status.ownTmux(), nodePath.join(__dirname, '..', '..', 'tmux', 'bin', 'tmux'));
  /* The lines that lay the files down, not any mention of the paths: the bundle builder puts the engine in app/engine,
     install_kosmos moves app/ into <home>, and fetch_tmux lays the tmux bundle at <home>/tmux (bin/tmux inside). */
  const setup = fs.readFileSync(nodePath.join(__dirname, '..', 'install', 'setup.sh'), 'utf8');
  const build = fs.readFileSync(nodePath.join(__dirname, '..', 'tools', 'build-kosmos-bundle.sh'), 'utf8');
  assert.match(build, /cp "\$f" "\$STAGE\/app\/engine\/"/, 'the bundle no longer puts the engine at app/engine');
  assert.match(setup, /^install_kosmos "\$KOSMOS_HOME" \|\|/m, 'the app is no longer installed into <home>');
  assert.match(setup, /for part in bin app runtime; do\s+rm -rf "\$dest\/\$part"[^\n]*\n\s+mv "\$stage\/\$part" "\$dest\/\$part"/, 'app/ is no longer moved to <home>/app');
  assert.match(setup, /^fetch_tmux "\$KOSMOS_HOME\/tmux" \|\|/m, 'the tmux bundle is no longer laid at <home>/tmux');
});
test('#2955: one probe per real tmux, however many paths name it (the bundle is a symlink to Homebrew\'s on Agent1s)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const probes = nodePath.join(m.sb, 'probes');
    const counted = nodePath.join(m.sb, 'counted-tmux');
    fs.writeFileSync(counted, `#!/bin/sh\necho x >> ${JSON.stringify(probes)}\necho "server exited unexpectedly" >&2; exit 1\n`); fs.chmodSync(counted, 0o755);
    const link = nodePath.join(m.sb, 'link-tmux');
    fs.symlinkSync(counted, link);
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [counted, link, counted]);
      status.setOwnTmux(link);
      assert.equal(status.tmuxRepick(), false);
      const n = fs.readFileSync(probes, 'utf8').trim().split('\n').length;
      assert.equal(n, 1, 'one tmux was probed ' + n + ' times');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: a candidate that hangs is given up after 2 s (a probe runs on a board request path)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const slow = nodePath.join(m.sb, 'slow-tmux');
    fs.writeFileSync(slow, '#!/bin/sh\nsleep 4\nexit 0\n'); fs.chmodSync(slow, 0o755);
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [slow]);
      status.setOwnTmux(nodePath.join(m.sb, 'no-own'));
      const t0 = Date.now();
      assert.equal(status.tmuxRepick(), false, 'a tmux that took 4 s was waited for and taken');
      const took = Date.now() - t0;
      assert.ok(took < 3900, 'the search waited for the 4 s tmux (' + took + ' ms)');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: a launcher pick that is gone is not vouched for, and the board looks for another (a brew uninstall after launch)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const create = require('./create');
  const m = wallMachine();
  try {
    const gone = nodePath.join(m.sb, 'gone-tmux');
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: gone, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, gone, [m.reader]);
      assert.equal(status.launcherTmux(), null, 'a pick that is gone was vouched for (new agents would bake it)');
      status.setPaneSource(null);
      assert.notEqual(status.tmuxPanes(), null, 'the board stayed blind with its tmux gone and a reader there');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, m.reader);
      assert.equal(status.readerTmux(), m.reader, 'the board reads through the switch and says so (Open in Terminal uses it)');
      assert.equal(create.binPaths().tmuxBin, m.reader, 'a new agent would bake the tmux that is gone');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: the wall\'s detail line shows the home folder as ~ (no user name on screen)', () => {
  const status = require('./status');
  // kosmos#9343: the home folder as the product reads it (os.homedir: Windows has no HOME), in this platform's own spelling.
  const home = require('node:os').homedir();
  const said = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, require('node:path').join(home, '.local', 'share', 'kosmos', 'tmux', 'bin', 'tmux'), 'found-nothing');
  assert.match(said, /\(~[\\/]\.local[\\/]share[\\/]kosmos[\\/]tmux[\\/]bin[\\/]tmux\)/);
  assert.ok(!said.includes(home), 'the home folder (and the user name in it) reached the detail line');
});
test('kosmos#9343: homeAsTilde, from any host: letter case on win32 and darwin, / for \\ on win32, a sibling never', () => {
  const { homeAsTilde } = require('./status');
  const home = 'C:\\Users\\Runner';
  assert.equal(homeAsTilde(home + '\\tmux', home, 'win32'), '~\\tmux');
  assert.equal(homeAsTilde('c:\\users\\runner\\tmux', home, 'win32'), '~\\tmux', 'another letter case kept the user name');
  assert.equal(homeAsTilde('C:/Users/Runner/tmux', home, 'win32'), '~/tmux', 'a home spelled with / kept the user name');
  assert.equal(homeAsTilde('C:\\Users\\Runner2\\tmux', home, 'win32'), 'C:\\Users\\Runner2\\tmux', 'a sibling of the home was shortened');
  assert.equal(homeAsTilde('/users/runner/tmux', '/Users/Runner', 'darwin'), '~/tmux', 'a Mac home in another letter case kept the user name');
  assert.equal(homeAsTilde('/home/Runner/tmux', '/home/runner', 'linux'), '/home/Runner/tmux', 'a Linux folder in another letter case is another folder');
  assert.equal(homeAsTilde('', home, 'win32'), 'tmux');
});
test('kosmos#9343: a home folder spelled with either separator becomes ~, so a Windows path loses its user name too', () => {
  const status = require('./status');
  const home = require('node:os').homedir();
  for (const sep of ['/', '\\']) {
    const said = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, home + sep + 'tmux', 'found-nothing');
    assert.ok(said.includes('(~' + sep + 'tmux)'), 'separator ' + sep + ': ' + said);
    assert.ok(!said.includes(home), 'separator ' + sep + ': the home folder reached the detail line');
    // A folder whose name only starts with the home's (/Users/x2 beside /Users/x) is not the home folder.
    const sib = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, home + '2' + sep + 'tmux', 'found-nothing');
    assert.ok(sib.includes('(' + home + '2' + sep + 'tmux)'), 'separator ' + sep + ': a sibling of the home folder was shortened: ' + sib);
  }
  // Windows folder names are case-insensitive and take / for \\, so a home spelled either way is still the home (Windows only).
  if (process.platform === 'win32') {
    const said = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, home.toUpperCase() + '\\tmux', 'found-nothing');
    assert.ok(said.includes('(~\\tmux)'), 'a home in another letter case kept the user name: ' + said);
    const slashed = status.lookProblemFor({ ran: true, status: 1, err: 'server exited unexpectedly' }, home.replace(/\\/g, '/') + '/tmux', 'found-nothing');
    assert.ok(slashed.includes('(~/tmux)'), 'a home spelled with / kept the user name: ' + slashed);
  }
});
test('#2955: readerTmux vouches only for a launcher pick whose last look worked (never an explicit stub, never after a failed look)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.reader, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.reader, []);
      assert.equal(status.readerTmux(), null, 'the board vouched for its tmux before any look had listed the server');
      status.setPaneSource(null);
      assert.notEqual(status.tmuxPanes(), null);
      assert.equal(status.readerTmux(), m.reader, 'a launcher pick that reads the server was not vouched for');
      seams(status, null, []);
      assert.equal(status.readerTmux(), null, 'an explicit choice was vouched for over the agent\'s baked tmux');
      process.env.AGENT_WORKFORCE_TMUX_BIN = m.refuser;
      seams(status, m.refuser, []);
      assert.equal(status.tmuxPanes(), null);
      assert.equal(status.readerTmux(), null, 'a tmux whose look failed was vouched for');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: the board\'s tmux gone and no server running: Kosmos\'s own takes over (the supervisor\'s fallback too)', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const own = nodePath.join(m.sb, 'own-tmux');
    fs.writeFileSync(own, '#!/bin/sh\necho "error connecting to /x (No such file or directory)" >&2; exit 1\n'); fs.chmodSync(own, 0o755);
    const gone = nodePath.join(m.sb, 'gone-tmux');
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: gone, KOSMOS_HOME: undefined, TMUX_TMPDIR: nodePath.join(m.sb, 'empty-sock') }, () => {
      seams(status, gone, [m.refuser]);
      status.setOwnTmux(own);
      assert.equal(status.tmuxRepick(), true, 'a gone tmux with nothing to list left the board on the gone path');
      assert.equal(process.env.AGENT_WORKFORCE_TMUX_BIN, own);
    });
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: gone, KOSMOS_HOME: undefined, TMUX_TMPDIR: nodePath.join(m.sb, 'empty-sock') }, () => {
      seams(status, gone, []);
      status.setPaneSource(null);
      assert.equal(status.tmuxPanes(), null);
      assert.match(status.lastLookProblem(), /found no other tmux here that it could use/, 'a gone tmux\'s detail dropped what the search found');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: each look\'s detail says only what that look\'s search did, and a server gone takes the reader with it', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.refuser]);
      status.setPaneSource(null);
      assert.equal(status.tmuxPanes(), null);
      assert.match(status.lastLookProblem(), /found no other tmux here that can/);
      // The next look fails without a search (tmux killed by its timeout: ran false, the file there).
      fs.writeFileSync(m.old, '#!/bin/sh\nkill -9 $$\n');
      assert.equal(status.tmuxPanes(), null);
      assert.ok(!/found no other tmux|looks again within a minute/.test(status.lastLookProblem()),
        'a look that searched nothing reported an earlier search: ' + status.lastLookProblem());
    });
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.reader, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.reader, []);
      status.setPaneSource(null);
      assert.notEqual(status.tmuxPanes(), null);
      assert.equal(status.readerTmux(), m.reader);
      fs.writeFileSync(m.reader, '#!/bin/sh\necho "no server running on /x" >&2; exit 1\n');
      assert.equal(status.tmuxPanes(), '');
      assert.equal(status.readerTmux(), null, 'with the server gone, the last reader was still vouched for');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: attachTmux picks a tmux whose version matches the server (attach needs the same version), the baked one first', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const fake = (name, version, extra) => { const f = nodePath.join(m.sb, name); fs.writeFileSync(f, `#!/bin/sh\ncase "$1" in -V) echo "tmux ${version}";; list-sessions) echo "${extra || ''}";; esac\nexit 0\n`); fs.chmodSync(f, 0o755); return f; };
    const reader36 = fake('reader36', '3.6a', '3.5a');      // the board's reader: 3.6a, and the server says 3.5a
    const baked36 = fake('baked36', '3.6a', '3.5a');
    const own35 = fake('own35', '3.5a', '3.5a');
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: reader36, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, reader36, []);
      status.setOwnTmux(own35);
      status.setPaneSource(null);
      assert.notEqual(status.tmuxPanes(), null);
      assert.equal(status.attachTmux(baked36), own35, 'a 3.6a tmux was handed to attach to a 3.5a server');
      assert.equal(status.attachTmux(own35), own35, 'a baked tmux that matches was not kept');
      status.setOwnTmux('/nonexistent/own/tmux');
      assert.equal(status.attachTmux(baked36), baked36, 'with nothing matching, the baked path is not kept as before');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});
test('#2955: Open in Terminal asks each tmux its version once (cached by path and mtime), not on every attach', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    const log = nodePath.join(m.sb, 'asked');
    const fake = (name, version) => { const f = nodePath.join(m.sb, name); fs.writeFileSync(f, `#!/bin/sh\ncase "$1" in -V) echo x >> ${JSON.stringify(log)}; echo "tmux ${version}";; list-sessions) echo "3.5a";; esac\nexit 0\n`); fs.chmodSync(f, 0o755); return f; };
    const reader = fake('reader-v', '3.6a');
    const own = fake('own-v', '3.5a');
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: reader, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, reader, []);
      status.setOwnTmux(own);
      status.setPaneSource(null);
      assert.notEqual(status.tmuxPanes(), null);
      assert.equal(status.attachTmux(reader), own);
      const first = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
      assert.equal(status.attachTmux(reader), own);
      const second = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
      assert.equal(second, first, 'a second attach asked the binaries their versions again');
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});


test('#6190: a look worded after an await uses ITS OWN search, not one the board\'s poll ran in between', { skip: SKIP_TMUX_WALL }, () => {
  const status = require('./status');
  const m = wallMachine();
  try {
    withEnv({ AGENT_WORKFORCE_TMUX_BIN: m.old, KOSMOS_HOME: undefined, TMUX_TMPDIR: m.sock }, () => {
      seams(status, m.old, [m.reader]);
      const wall = { ran: true, status: 1, out: '', err: 'server exited unexpectedly' };
      const gen = status._tmuxPanesStepsForTests();
      let r = gen.next();                       // the first list-panes, through the old tmux
      r = gen.next(wall);                       // the wall: this look re-picks (search 'none': it switched) and asks again
      assert.equal(r.done, false, 'the look did not ask the tmux it switched to');
      /* Meanwhile the board's own poll runs a search that is NOT allowed to swap (an explicit pick). */
      status.setLauncherTmux(null);
      status.tmuxRepick();
      r = gen.next(wall);                       // the switched-to tmux fails too
      assert.equal(r.done, true);
      assert.equal(status.lastLookProblem(), status.lookProblemFor(wall, process.env.AGENT_WORKFORCE_TMUX_BIN, 'none'),
        'the detail line was worded from the poll\'s search, not this look\'s');
      assert.doesNotMatch(status.lastLookProblem(), /not picked by the Kosmos launcher/);
    });
  } finally { unseam(status); fs.rmSync(m.sb, { recursive: true, force: true }); }
});

test('kosmos#8321: two sessions running one agent are named on its row; a shell or one session is not', () => {
  const status = require('./status');
  const pane = (session, command) => ({ name: 'kappa', session, command });
  const shown = [pane('kappa-discord', 'claude')];
  assert.equal(status.twinSessions([shown[0], pane('kappa', 'claude')], shown).get('kappa'), 'kappa');
  assert.equal(status.twinSessions([shown[0], pane('kappa', '2.1.212')], shown).get('kappa'), 'kappa', 'the native Claude command is a version number');
  assert.equal(status.twinSessions([shown[0], pane('kappa', 'zsh')], shown).has('kappa'), false, 'CONTROL: a shell beside it is not a second agent');
  assert.equal(status.twinSessions([shown[0], pane('kappa-discord', 'claude')], shown).has('kappa'), false, 'CONTROL: a split window in one session is one agent');
  assert.equal(status.twinSessions([pane('kappa-discord', 'zsh'), pane('kappa', 'claude')], [pane('kappa-discord', 'zsh')]).has('kappa'), false, 'CONTROL: the row itself is not running');
});

test('kosmos#8321: snapshot puts the second session on the agent card; one session adds nothing', () => {
  const status = require('./status');
  const fleet = require('../test-support/fleet');
  const run = (lines) => {
    status.setPaneSource(() => lines.join('\n'));
    status.setPaneCapture(() => '');
    try { return status.snapshot().agents.find((a) => a.sessionName === 'twin8321'); } finally { status.setPaneSource(null); status.setPaneCapture(null); }
  };
  const named = fleet.line({ session: 'twin8321-discord', command: fleet.CLAUDE_COMMAND });
  const second = fleet.line({ session: 'twin8321', command: fleet.CLAUDE_COMMAND });
  assert.equal(run([named, second]).twinSession, 'twin8321');
  assert.equal(run([named]).twinSession, null, 'CONTROL: one session');
});

test('kosmos#11873: the fill is measured against where Claude Code compacts by itself, once a transcript shows it', () => {
  /* Each case asserts the ceiling and the percent: "a percentage renders" is what a wrong denominator also does. Every
     boundary is followed by more than the 256 KB tail readContext reads, as in real transcripts (about 1.6 MB, 12-26),
     and a transcript that grows is appended to, as Claude Code does. */
  const status = require('./status');
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const boundary = (trigger, pre) => JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-26T11:00:00.000Z', compactMetadata: { trigger, preTokens: pre, postTokens: 70000 } });
  const turn = (tokens, model = 'claude-opus-5-5') => JSON.stringify({ type: 'assistant', message: { model, usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10 } } });
  const filler = () => JSON.stringify({ type: 'attachment', attachment: { content: 'x'.repeat(300 * 1024) } });
  const fileOf = (name) => {
    const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
    fs.mkdirSync(dir, { recursive: true });
    const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(projects, { recursive: true });
    return { dir, file: nodePath.join(projects, `sess-${name}.jsonl`) };
  };
  const agentWith = (name, lines) => {
    const { dir, file } = fileOf(name);
    fs.writeFileSync(file, [JSON.stringify({ type: 'summary', sessionId: `sess-${name}` }), JSON.stringify({ cwd: dir }), ...lines].join('\n') + '\n', 'utf8');
  };
  const appendTo = (name, lines) => fs.appendFileSync(fileOf(name).file, lines.join('\n') + '\n', 'utf8');
  const ctx = (name) => {
    setPaneSource(() => `${name}\t0.0\t2.1.227\t0\t${name}\t✳ Claude Code`);
    setPaneCapture(() => 'Worked for 1m\n> \n');
    try {
      const card = snapshot().agents.find((a) => a.sessionName === name);
      assert.ok(card, `the fixture did not produce a card for ${name}`);
      return card.context;
    } finally { setPaneSource(null); setPaneCapture(null); }
  };
  const scanOf = (name) => seen.scans.get(fileOf(name).file) || {};
  const seen = status.autoCompactSeenForTests();
  const scanBytes = seen.scanBytes;
  const sonnet = 'claude-sonnet-5-5';
  seen.scans.clear();
  try {
    // A manual /compact says nothing about where Claude would have compacted: the 1M assumption stands.
    agentWith('compactmanual', [turn(500000), boundary('manual', 400000), filler(), turn(340000)]);
    let c = ctx('compactmanual');
    assert.equal(c.ceiling, 1000000, 'a manual compaction moved the ceiling');
    assert.equal(c.percent, 34);

    // Its own automatic compaction at 400K, outside the tail: 340K is 85%, auto-save's default.
    agentWith('compactauto', [turn(399000), boundary('auto', 400000), filler(), turn(340000)]);
    c = ctx('compactauto');
    assert.equal(c.ceiling, 400000, 'the automatic compaction point is not the ceiling');
    assert.equal(c.percent, 85);
    assert.equal(c.ceilingAssumed, false, 'a ceiling watched in the agent\u2019s own compaction was called assumed');
    assert.equal(c.because, 'measured, against a limit we have watched it hit');

    // Another agent on the same model, with no compaction of its own, is not lent that point.
    agentWith('compactnone', [turn(200000)]);
    c = ctx('compactnone');
    assert.equal(c.ceiling, 1000000, 'another transcript\u2019s point was lent');
    assert.equal(c.percent, 20);

    // Kept while the transcript grows with no new compaction, and the scan reaches the end of the file.
    agentWith('compactown', [turn(299000), boundary('auto', 300000), filler(), turn(150000)]);
    assert.equal(ctx('compactown').ceiling, 300000);
    appendTo('compactown', [filler(), turn(150000)]);
    c = ctx('compactown');
    assert.equal(c.ceiling, 300000, 'the agent\u2019s own point was lost as its transcript grew');
    assert.equal(c.percent, 50);
    assert.equal(scanOf('compactown').scannedTo, fs.statSync(fileOf('compactown').file).size, 'the scan did not reach the end of the file');

    // A compaction appended after the first read is found, and replaces the older one.
    appendTo('compactown', [turn(349000), boundary('auto', 350000), filler(), turn(175000)]);
    c = ctx('compactown');
    assert.equal(c.ceiling, 350000, 'a compaction appended after the first read was not found');
    assert.equal(c.percent, 50);

    // A reading at the point is full, and still measured against it (the CONTROL for the case below).
    appendTo('compactown', [turn(350000)]);
    c = ctx('compactown');
    assert.equal(c.ceiling, 350000, 'a reading at the point dropped it');
    assert.equal(c.percent, 100);
    assert.equal(c.ceilingAssumed, false);

    // kosmos#12051: a reading past the point, inside the old 1.25 band, drops it at once and is not Full.
    appendTo('compactown', [turn(380000)]);
    c = ctx('compactown');
    assert.equal(c.ceiling, 1000000, 'a reading past the point was measured against it');
    assert.equal(c.percent, 38);
    assert.equal(c.ceilingAssumed, true, 'the fallback figure was not called assumed');
    assert.equal(scanOf('compactown').point, null, 'the passed point was kept for the next reading');

    // The card's own numbers: a point at 201,491 and a reading of 216,339 is 22% of 1M, not 107%.
    agentWith('compact12051', [turn(201000), boundary('auto', 201491), filler(), turn(150000)]);
    assert.equal(ctx('compact12051').ceiling, 201491);
    appendTo('compact12051', [turn(216339)]);
    c = ctx('compact12051');
    assert.equal(c.ceiling, 1000000, 'the 12-31 reading was measured against the passed point');
    assert.equal(c.percent, 22);

    // A dropped point stays dropped when the reading falls back under it, until a new compaction sets one.
    appendTo('compact12051', [turn(190000)]);
    assert.equal(ctx('compact12051').ceiling, 1000000, 'a passed point came back');
    appendTo('compact12051', [turn(229000), boundary('auto', 230000), filler(), turn(115000)]);
    c = ctx('compact12051');
    assert.equal(c.ceiling, 230000, 'a new compaction after a dropped point was not used');
    assert.equal(c.percent, 50);

    // A compaction under another model is not used for the model the agent switched to.
    agentWith('compactswitch', [turn(169000, 'claude-haiku-4-5-20251001'), boundary('auto', 170000), filler(), turn(100000, sonnet)]);
    c = ctx('compactswitch');
    assert.equal(c.ceiling, 1000000, 'a compaction under Haiku moved the Sonnet ceiling');
    assert.equal(c.percent, 10);

    // Nor is an agent's own Opus point once it runs Sonnet.
    appendTo('compactauto', [turn(100000, sonnet)]);
    c = ctx('compactauto');
    assert.equal(c.ceiling, 1000000, 'an Opus point was used for the Sonnet model the agent switched to');
    assert.equal(c.percent, 10);

    // A subagent's row does not decide the model of the turn before a compaction.
    agentWith('compactside', [turn(299000), JSON.stringify({ type: 'assistant', isSidechain: true, message: { model: 'claude-haiku-5-5', usage: { input_tokens: 5000 } } }), boundary('auto', 300000), filler(), turn(150000)]);
    c = ctx('compactside');
    assert.equal(c.ceiling, 300000, 'a subagent row took the compaction\u2019s model');
    assert.equal(c.percent, 50);

    // A row that only mentions compact_boundary (a tool call's input) still gives the model of its turn.
    agentWith('compactmention', [turn(100000, sonnet), JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', input: { pattern: 'compact_boundary' } }], usage: { input_tokens: 289000 } } }), boundary('auto', 290000), filler(), turn(145000)]);
    c = ctx('compactmention');
    assert.equal(c.ceiling, 290000, 'the turn that mentioned compact_boundary was not counted as the turn before it');
    assert.equal(c.percent, 50);

    // A boundary row still being written (no newline yet) is read once it is whole, not before.
    agentWith('compacthalf', [turn(299000)]);
    ctx('compacthalf');
    fs.appendFileSync(fileOf('compacthalf').file, turn(299500) + '\n' + boundary('auto', 300000), 'utf8');
    assert.equal(ctx('compacthalf').ceiling, 1000000);
    assert.ok(scanOf('compacthalf').scannedTo < fs.statSync(fileOf('compacthalf').file).size, 'a half-written line was consumed');
    fs.appendFileSync(fileOf('compacthalf').file, '\n' + filler() + '\n' + turn(150000) + '\n', 'utf8');
    c = ctx('compacthalf');
    assert.equal(c.ceiling, 300000, 'a boundary row finished after a read was lost');
    assert.equal(c.percent, 50);

    // A transcript that got shorter is scanned again.
    agentWith('compacthalf', [turn(100000)]);
    c = ctx('compacthalf');
    assert.equal(c.ceiling, 1000000, 'a point from before the file got shorter was kept');
    assert.equal(c.percent, 10);

    // A transcript longer than the first scan's window: its first line there is partial, and the rest is read.
    seen.scanBytes = 400 * 1024;
    agentWith('compactcut', [filler(), turn(329000, sonnet), boundary('auto', 330000), filler(), turn(165000, sonnet)]);
    c = ctx('compactcut');
    assert.equal(c.ceiling, 330000, 'a compaction inside the first scan window of a long transcript was not found');
    assert.equal(c.percent, 50);

    // A compaction with no turn before it inside that window has no known model, and is not used.
    agentWith('compactnomodel', [turn(100000, 'claude-haiku-5-5'), filler(), boundary('auto', 300000), filler(), turn(150000, 'claude-haiku-5-5')]);
    c = ctx('compactnomodel');
    assert.equal(c.ceiling, 1000000, 'a compaction whose model was not seen was used');
    assert.equal(c.percent, 15);

    // A transcript grown by more than the window since its last scan is read again from the window, not all of it,
    // and keeps its point: the 320K boundary in the skipped part is not read.
    appendTo('compactcut', [turn(319000, sonnet), boundary('auto', 320000), filler(), filler(), turn(100000, sonnet)]);
    c = ctx('compactcut');
    assert.equal(scanOf('compactcut').point && scanOf('compactcut').point.pre, 330000, 'the whole backlog was read, not the window, or the point was lost');
    assert.equal(scanOf('compactcut').scannedTo, fs.statSync(fileOf('compactcut').file).size, 'the grown transcript was not read to its end');
    assert.equal(c.ceiling, 330000);
    seen.scanBytes = scanBytes;

    // A compaction point above the assumed window never raises the ceiling.
    agentWith('compacthigh', [turn(1100000), boundary('auto', 1200000), filler(), turn(500000)]);
    c = ctx('compacthigh');
    assert.equal(c.ceiling, 1000000, 'a compaction point raised the ceiling past the assumed window');
    assert.equal(c.percent, 50);
  } finally {
    seen.scanBytes = scanBytes;
    seen.scans.clear();
  }
});

test('kosmos#11874: a compaction point far below the window is not used, and a transcript is read in chunks', () => {
  const status = require('./status');
  const root = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  const boundary = (pre) => JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-26T11:00:00.000Z', compactMetadata: { trigger: 'auto', preTokens: pre, postTokens: 30000 } });
  const turn = (tokens) => JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10 } } });
  const filler = () => JSON.stringify({ type: 'attachment', attachment: { content: 'x'.repeat(300 * 1024) } });
  const fileOf = (name) => {
    const dir = nodePath.join(process.env.AGENT_WORKFORCE_WORKERS, name);
    fs.mkdirSync(dir, { recursive: true });
    const projects = nodePath.join(root, 'projects', dir.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(projects, { recursive: true });
    return { dir, file: nodePath.join(projects, `sess-${name}.jsonl`) };
  };
  const agentWith = (name, lines) => {
    const { dir, file } = fileOf(name);
    fs.writeFileSync(file, [JSON.stringify({ type: 'summary', sessionId: `sess-${name}` }), JSON.stringify({ cwd: dir }), ...lines].join('\n') + '\n', 'utf8');
  };
  const ctx = (name) => {
    setPaneSource(() => `${name}\t0.0\t2.1.227\t0\t${name}\t✳ Claude Code`);
    setPaneCapture(() => 'Worked for 1m\n> \n');
    try {
      const card = snapshot().agents.find((a) => a.sessionName === name);
      assert.ok(card, `the fixture did not produce a card for ${name}`);
      return card.context;
    } finally { setPaneSource(null); setPaneCapture(null); }
  };
  const seen = status.autoCompactSeenForTests();
  const saved = { chunkBytes: seen.chunkBytes, longLineBytes: seen.longLineBytes, scanBytes: seen.scanBytes };
  seen.scans.clear();
  try {
    // A point under 2% of the window is not believed: the 1M assumption stands.
    agentWith('floorlow', [turn(14000), boundary(15000), filler(), turn(16000)]);
    let c = ctx('floorlow');
    assert.equal(c.ceiling, 1000000, 'a compaction point under 2% of the window was used');
    assert.equal(c.percent, 2);
    // At the floor it is used: a window set that small on purpose still counts.
    agentWith('floorok', [turn(19000), boundary(20000), filler(), turn(10000)]);
    c = ctx('floorok');
    assert.equal(c.ceiling, 20000, 'a compaction point at the floor was not used');
    assert.equal(c.percent, 50);
    // A low row after a good point does not replace it.
    agentWith('floorafter', [turn(399000), boundary(400000), filler(), turn(14000), boundary(15000), filler(), turn(200000)]);
    c = ctx('floorafter');
    assert.equal(c.ceiling, 400000, 'a row under the floor replaced the good point before it');
    assert.equal(c.percent, 50);

    // A boundary with no known model (none before it in the first window after a backlog) does not replace a kept
    // point whose model is known.
    seen.scanBytes = 400 * 1024;
    agentWith('keepknown', [turn(399000), boundary(400000), filler(), turn(200000)]);
    assert.equal(ctx('keepknown').ceiling, 400000);
    fs.appendFileSync(fileOf('keepknown').file, [filler(), filler(), boundary(300000), filler(), turn(200000)].join('\n') + '\n', 'utf8');
    c = ctx('keepknown');
    seen.scanBytes = saved.scanBytes;
    assert.equal(c.ceiling, 400000, 'a boundary with no known model replaced the kept point');
    assert.equal(c.percent, 50);

    // A reading past the point is the moment the point is in doubt: it is again measured against an assumed limit,
    // and is not over it (kosmos#12051: it used to read over 100% until 1.25 times the point).
    agentWith('pastpoint', [turn(399000), boundary(400000), filler(), turn(450000)]);
    c = ctx('pastpoint');
    assert.equal(c.ceiling, 1000000, 'a reading past the point was measured against it');
    assert.equal(c.percent, 45);
    assert.notEqual(c.overCeiling, true, 'a reading past the point read Full');
    assert.equal(c.ceilingAssumed, true, 'a reading past the watched point was called watched');

    // Read in chunks smaller than its lines: the boundary is still found and the scan reaches the end.
    seen.chunkBytes = 64 * 1024;
    agentWith('chunked', [filler(), turn(399000), boundary(400000), filler(), filler(), turn(200000)]);
    c = ctx('chunked');
    assert.equal(c.ceiling, 400000, 'a boundary read across chunks was not found');
    assert.equal(c.percent, 50);
    const chunkedFile = fileOf('chunked').file;
    assert.equal(seen.scans.get(chunkedFile).scannedTo, fs.statSync(chunkedFile).size, 'a chunked scan did not reach the end of the file');

    // Chunks smaller than every row: each row spans chunks, so the part of a row after a chunk's last newline must
    // be carried into the next.
    seen.chunkBytes = 64;
    agentWith('tinychunks', [turn(249000), boundary(250000), turn(125000)]);
    c = ctx('tinychunks');
    assert.equal(c.ceiling, 250000, 'a row split across chunks was lost');
    assert.equal(c.percent, 50);

    // An unfinished line longer than longLineBytes is skipped, not read again on every snapshot; the rest of it is
    // skipped when it is finished, and what follows is read.
    seen.chunkBytes = 16 * 1024;
    seen.longLineBytes = 40 * 1024;
    agentWith('longline', [turn(100000)]);
    const longFile = fileOf('longline').file;
    fs.appendFileSync(longFile, '{"type":"attachment","attachment":{"content":"' + 'y'.repeat(41 * 1024), 'utf8');
    ctx('longline');
    assert.equal(seen.scans.get(longFile).scannedTo, fs.statSync(longFile).size, 'an unfinished long line will be read again on every snapshot');
    assert.equal(seen.scans.get(longFile).partial, true, 'the rest of a skipped line will be read as a line');
    // More of that line, still no newline: passed over, not kept and read again.
    fs.appendFileSync(longFile, 'y'.repeat(8 * 1024), 'utf8');
    ctx('longline');
    assert.equal(seen.scans.get(longFile).scannedTo, fs.statSync(longFile).size, 'the rest of a skipped line is read again on every snapshot');
    fs.appendFileSync(longFile, 'y"}}\n' + [turn(299000), boundary(300000), filler(), turn(150000)].join('\n') + '\n', 'utf8');
    c = ctx('longline');
    assert.equal(c.ceiling, 300000, 'what followed a skipped long line was not read');
    assert.equal(c.percent, 50);

    // A finished line longer than longLineBytes is not read either, both when it is dropped while unfinished (a 60 KB
    // row) and when it ends in the chunk that takes it past the limit (a 43 KB row from a chunk start: 32 KB pending
    // after two 16 KB chunks, then its newline).
    for (const [name, kb] of [['longdone', 60], ['longcross', 43]]) {
      agentWith(name, [turn(100000)]);
      ctx(name);
      fs.appendFileSync(fileOf(name).file, JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 150000 }, pad: 'z'.repeat(kb * 1024) }) + '\n' + turn(75000) + '\n', 'utf8');
      c = ctx(name);
      assert.equal(c.ceiling, 1000000, `a ${kb} KB row longer than longLineBytes was read`);
      assert.equal(c.percent, 8);
    }

    // The limit is never below the chunk size, so a row that fits in one chunk is parsed the same way wherever it
    // starts: with 64 KB chunks and a 40 KB limit, a 50 KB row is read.
    seen.chunkBytes = 64 * 1024;
    agentWith('longchunk', [turn(100000)]);
    ctx('longchunk');
    fs.appendFileSync(fileOf('longchunk').file, JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 150000 }, pad: 'z'.repeat(50 * 1024) }) + '\n' + turn(75000) + '\n', 'utf8');
    c = ctx('longchunk');
    assert.equal(c.ceiling, 150000, 'a row that fits in one chunk was dropped as too long');
    assert.equal(c.percent, 50);
  } finally {
    Object.assign(seen, saved);
    seen.scans.clear();
  }
});
