'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10034: on Claude Code's "sensitive file" prompt (a command or edit under .git, .claude, a shell profile) its own
 * safety check asks every time, whatever rule was saved: measured on 2.1.337 (#6172's real look, three prompts in a row
 * after "Yes, and always allow access to <folder>/.git from this project" was chosen). So the agent's page does not
 * offer that choice there: the engine marks it `asksAgain`, the thread leaves it out, and a press of it (an older page)
 * is refused before any key. Allow and Deny stay.
 *
 * Two kinds of screen. The first tests use a BUILT one: the real 2.1.296 Bash capture, with its reason line replaced by
 * the sentence Claude Code 2.1.337's own code writes for this check ("Claude requested permissions to edit <path> which
 * is a sensitive file.") and option 2 by the label the card measured; it carries the variants (a wrapped and framed
 * reason, the other sentence, the unmarked "don't ask again" wording). The last tests use two screens CAPTURED on 2.1.337
 * (test-support/claude-screens), the .git prompt and an outside-folder prompt with the same label.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-sens-10034-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const chat = require('./engine/chat');
const status = require('./engine/status');
const fleet = require('./test-support/fleet');

const BASH = fs.readFileSync(path.join(__dirname, 'test-support', 'claude-screens', 'permission-prompt-bash-2.1.296.txt'), 'utf8');
const ALWAYS = 'Yes, and always allow access to proj/.git/ from this project';
const REASON = 'Claude requested permissions to edit /Users/casey/proj/.git/zz-one which is a sensitive file.';
function screen(reason, two = ALWAYS) {
  const s = BASH.replace(' This command requires approval', reason)
    .replace('Yes, and don’t ask again for: /usr/bin/uuidgen *', two);
  assert.notEqual(s, BASH, 'premise: the capture changed');
  assert.ok(s.includes(two), 'premise: option 2 replaced');
  return s;
}
const SENSITIVE = screen(' ' + REASON);
// The same sentence wrapped by a narrow pane, its words split across two lines, each behind the box's "│" frame as
// 2.1.337 draws it (the real capture's reason line starts " │ ").
const WRAPPED = screen(' │ Claude requested permissions to edit /Users/casey/proj/.git/zz-one which is a\n │ sensitive file.');
const IDLE = '⏺ Done.\n\n────────\n❯ \n────────\n  ⏸ manual mode on';

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const post = async (body) => {
  const res = await fetch(`${base}/api/agent/casey/thread`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const getThread = async () => (await fetch(`${base}/api/agent/casey/thread`, { headers: { 'sec-fetch-site': 'same-origin' } })).json();

async function withPrompt(text, fn) {
  const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: text })]);
  let now = text;
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.337\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: now, err: '' };
    if (args[0] === 'send-keys' && /^(\d|Escape)$/.test(args[args.length - 1])) now = IDLE;
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  calls.keys = () => calls.filter((a) => a[0] === 'send-keys').map((a) => a[a.length - 1]);
  try { return await fn(calls); } finally { chat.resetForTests(); board.restore(); }
}

const marks = (text) => status.claudePermissionPrompt(text).options.map((o) => [o.n, o.lasting === true, o.asksAgain === true]);

test('status: on a sensitive-file prompt the saved-rule option is marked asksAgain (still lasting); Yes, No and a mode switch are not', () => {
  assert.deepEqual(marks(SENSITIVE), [[1, false, false], [2, true, true], [3, true, false], [4, false, false]]);
  assert.deepEqual(marks(WRAPPED), [[1, false, false], [2, true, true], [3, true, false], [4, false, false]], 'a wrapped reason was not read');
  // Claude Code's other sentence for the same check.
  assert.deepEqual(marks(screen(" Path '/Users/casey/proj/.git/x' resolves near a sensitive file under quote-stripping and cannot be statically validated; requires manual approval")),
    [[1, false, false], [2, true, true], [3, true, false], [4, false, false]]);
  // CONTROL: "don't ask again for <command>" on the same prompt is not marked: only the folder rule was measured as
  // ignored, and a command rule may well last, so it keeps its button.
  assert.deepEqual(marks(screen(' ' + REASON, 'Yes, and don’t ask again for: mkdir *')), [[1, false, false], [2, true, false], [3, true, false], [4, false, false]]);
});

test('status: CONTROLS: no sensitive-file reason in the box, no mark', () => {
  assert.deepEqual(marks(BASH), [[1, false, false], [2, true, false], [3, true, false], [4, false, false]], 'the ordinary prompt was marked');
  assert.deepEqual(marks(screen(' This command requires approval')), [[1, false, false], [2, true, false], [3, true, false], [4, false, false]],
    'the always-allow label alone was marked: the reason is what decides');
  // The sentence ABOVE the box (the agent's own transcript) is not the prompt's reason.
  const above = SENSITIVE.replace(' ' + REASON, ' This command requires approval').replace('⏺ Bash(/usr/bin/uuidgen)', '⏺ ' + REASON + '\n\n⏺ Bash(/usr/bin/uuidgen)');
  assert.ok(above.includes(REASON) && !above.includes(' ' + REASON + '\n\n Do you'), 'premise: the sentence only above the box');
  assert.deepEqual(marks(above), [[1, false, false], [2, true, false], [3, true, false], [4, false, false]], 'a sentence above the box was read as its reason');
});

test('chat: the option list carries the mark, and the card keeps Allow and Deny', () => {
  const q = chat.questionIn(SENSITIVE, 'claude');
  const opts = chat.optionsIn(q.text);
  assert.deepEqual(opts.map((o) => [o.n, o.asksAgain === true]), [[1, false], [2, true], [3, false], [4, false]]);
  const card = chat.permissionCard(SENSITIVE);
  assert.ok(card, 'no card for the sensitive prompt');
  assert.deepEqual([card.allow, card.deny], [1, 4]);
  assert.match(card.reason, /which is a sensitive file/);
});

test('thread: the always-allow choice is not served on a sensitive-file prompt; the other three are, pressable', async () => {
  await withPrompt(SENSITIVE, async () => {
    const back = await getThread();
    assert.equal(back.asking, true, 'premise: asking');
    assert.ok(back.asked, 'no asked: the page would draw no buttons at all');
    assert.deepEqual(back.options.map((o) => o.n), [1, 3, 4], JSON.stringify(back.options));
    assert.ok(!back.options.some((o) => o.asksAgain), 'the mark itself was served');
  });
  // CONTROL: the ordinary prompt still serves its always-allow choice.
  await withPrompt(screen(' This command requires approval'), async () => {
    const back = await getThread();
    assert.deepEqual(back.options.map((o) => o.n), [1, 2, 3, 4], JSON.stringify(back.options));
  });
});

test('press: the always-allow choice on a sensitive-file prompt is refused before any key, even confirmed; Allow still goes', async () => {
  await withPrompt(SENSITIVE, async (calls) => {
    const back = await getThread();
    const r = await post({ text: '2', chose: ALWAYS, asked: back.asked, lasting: true });
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.match(JSON.stringify(r.json), /asks again for this kind of request/);
    assert.deepEqual(calls.keys(), [], 'a key went out');
    const ok = await post({ text: '1', chose: 'Yes', asked: back.asked });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual(calls.keys(), ['1']);
  });
  // CONTROL: on the ordinary prompt the same confirmed press goes out.
  await withPrompt(screen(' This command requires approval'), async (calls) => {
    const back = await getThread();
    const r = await post({ text: '2', chose: ALWAYS, asked: back.asked, lasting: true });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), ['2']);
  });
});

/* Raiden, the same day: the two prompts CAPTURED on Claude Code 2.1.337 (a throwaway session in a scratch git repo, its
   own tmux socket; only the scratch folder's path is renamed to /Users/casey). Measured on that seat: on the .git prompt
   option 2 was chosen and the next .git write asked again (manual mode and accept-edits mode alike, no settings file
   written); on the outside-folder prompt (accept-edits mode) option 2 was chosen and the next write there did not ask.
   Same label, opposite outcome: the box's reason is what tells them apart. */
const SCREENS = path.join(__dirname, 'test-support', 'claude-screens');
const REAL_SENSITIVE = fs.readFileSync(path.join(SCREENS, 'permission-prompt-sensitive-git-2.1.337.txt'), 'utf8');
const REAL_OUTSIDE = fs.readFileSync(path.join(SCREENS, 'permission-prompt-outside-folder-2.1.337.txt'), 'utf8');

test('real 2.1.337 screens: the .git prompt marks its always-allow; the outside-folder prompt, same label, does not', () => {
  assert.match(REAL_SENSITIVE, /2\. Yes, and always allow access to \/Users\/casey\/proj\/\.git from this project/, 'premise: the captured label');
  assert.match(REAL_OUTSIDE, /2\. Yes, and always allow access to \/Users\/casey\/outside3 from this project/, 'premise: the same label outside');
  assert.deepEqual(marks(REAL_SENSITIVE), [[1, false, false], [2, true, true], [3, true, false], [4, false, false]]);
  assert.deepEqual(marks(REAL_OUTSIDE), [[1, false, false], [2, true, false], [3, true, false], [4, false, false]],
    'the outside-folder choice, which lasts, was marked');
  // The real box draws its reason behind a bar ("│ Claude requested ..."); the card still reads it, and Deny is the 4.
  const card = chat.permissionCard(REAL_SENSITIVE);
  assert.ok(card, 'no card for the captured prompt');
  assert.deepEqual([card.allow, card.deny], [1, 4]);
});

test('real 2.1.337 screens: the thread serves 1, 3, 4 on the .git prompt and all four outside; a confirmed press of 2 is refused only on .git', async () => {
  await withPrompt(REAL_SENSITIVE, async (calls) => {
    const back = await getThread();
    assert.ok(back.asked, 'the captured prompt got no buttons');
    assert.deepEqual(back.options.map((o) => o.n), [1, 3, 4], JSON.stringify(back.options));
    const r = await post({ text: '2', chose: 'Yes, and always allow access to /Users/casey/proj/.git from this project', asked: back.asked, lasting: true });
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), [], 'a key went out');
  });
  await withPrompt(REAL_OUTSIDE, async (calls) => {
    const back = await getThread();
    assert.deepEqual(back.options.map((o) => o.n), [1, 2, 3, 4], JSON.stringify(back.options));
    const r = await post({ text: '2', chose: 'Yes, and always allow access to /Users/casey/outside3 from this project', asked: back.asked, lasting: true });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), ['2']);
  });
});

test('press: an unconfirmed press of the asks-again choice gets the asks-again refusal, not "press again"', async () => {
  await withPrompt(SENSITIVE, async (calls) => {
    const back = await getThread();
    const r = await post({ text: '2', chose: ALWAYS, asked: back.asked });   // no lasting: true
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.match(JSON.stringify(r.json), /asks again for this kind of request/, 'the second-press refusal came first: ' + JSON.stringify(r.json));
    assert.deepEqual(calls.keys(), [], 'a key went out');
  });
});
