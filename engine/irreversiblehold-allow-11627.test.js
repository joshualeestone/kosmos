'use strict';
/**
 * kosmos#11627 slice 2: Allow once. The person allows one held command, for one agent, once
 * (engine/irreversiblehold-grants.js); the hook (engine/kosmos-irreversible-hold.js) uses the grant up.
 * The board route that writes a grant is pinned in server.irreversible-allow-11627.test.js.
 *
 *   node --test engine/irreversiblehold-allow-11627.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11627allow-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const grants = require('./irreversiblehold-grants');
const hold = require('./kosmos-irreversible-hold');
const sendertoken = require('./sendertoken');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const PUSH = 'git push origin main';
const file = () => path.join(SANDBOX, 'g-' + Math.random().toString(36).slice(2) + '.json');

test('#11627 a grant lets exactly that command through for that agent, once', () => {
  const f = file();
  assert.equal(grants.grant('Leo', PUSH, { dir: f, now: 1000 }).ok, true);
  assert.equal(grants.take('Mona', PUSH, { dir: f, now: 2000 }), false, 'another agent used the grant');
  assert.equal(grants.take('Leo', 'git push origin master', { dir: f, now: 2000 }), false, 'another command used the grant');
  assert.equal(grants.take('Leo', 'git push  origin main', { dir: f, now: 2000 }), false, 'a different spacing matched (spaces can be inside quotes)');
  assert.equal(grants.take('Leo', 'git push origin \\\nmain', { dir: f, now: 2000 }), false, 'a backslash-newline was joined (inside quotes it is literal)');
  assert.equal(grants.take('Leo', '  git push origin main\r\n', { dir: f, now: 2000 }), true, 'CONTROL: the same command, padded, matches');
  assert.equal(grants.take('Leo', PUSH, { dir: f, now: 3000 }), false, 'the grant was used twice');
});

test('#11627 a grant runs out after ten minutes', () => {
  const f = file();
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  assert.equal(grants.take('Leo', PUSH, { dir: f, now: grants.TTL_MS + 1 }), false);
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  assert.equal(grants.take('Leo', PUSH, { dir: f, now: grants.TTL_MS - 1 }), true, 'CONTROL: a grant inside its time works');
});

test('#11627 a bad grant is refused, and no grant grants nothing', () => {
  const f = file();
  assert.equal(grants.grant('', PUSH, { dir: f }).ok, false);
  assert.equal(grants.grant('Leo', '   ', { dir: f }).ok, false);
  assert.equal(grants.grant('Leo', 'x'.repeat(9000), { dir: f }).ok, false);
  assert.equal(grants.take('Leo', PUSH, { dir: f }), false, 'no grant at all');
});

test('#11627 the hook asks for the grant only for a held command, and lets it through only when one is used up', () => {
  const asked = [];
  const yes = (c) => { asked.push(c); return true; };
  const no = (c) => { asked.push(c); return false; };
  const input = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: '/tmp' });
  assert.equal(hold.answer(input(PUSH), { allowOnce: yes }), null, 'a used grant did not let the command through');
  const denied = hold.answer(input(PUSH), { allowOnce: no });
  assert.equal(denied.hookSpecificOutput.permissionDecision, 'deny', 'CONTROL: no grant, still held');
  assert.match(denied.hookSpecificOutput.permissionDecisionReason, /needs_you/);
  assert.match(denied.hookSpecificOutput.permissionDecisionReason, /allow it once/);
  asked.length = 0;
  assert.equal(hold.answer(input('git status'), { allowOnce: yes }), null);
  assert.deepEqual(asked, [], 'a grant was spent on a command the hold does not hold');
});

const SCRIPT = path.join(__dirname, 'kosmos-irreversible-hold.js');
function runHook(command, env) {
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: '/tmp' }),
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0);
  return r.stdout;
}

test('#11627 the real hook finds its own agent from its Kosmos token and uses that agent\'s grant only', () => {
  const leo = sendertoken.mint('Leo');
  const mona = sendertoken.mint('Mona');
  assert.ok(leo.ok && mona.ok);
  assert.match(runHook(PUSH, { KOSMOS_AGENT_TOKEN: leo.token }), /"deny"/, 'CONTROL: no grant yet, held');
  assert.equal(grants.grant('Leo', PUSH).ok, true);
  assert.match(runHook(PUSH, { KOSMOS_AGENT_TOKEN: mona.token }), /"deny"/, 'Mona used Leo\'s grant');
  assert.match(runHook(PUSH, { KOSMOS_AGENT_TOKEN: '' }), /"deny"/, 'a hook with no token used a grant');
  assert.equal(runHook(PUSH, { KOSMOS_AGENT_TOKEN: leo.token }), '', 'Leo\'s grant did not let his command through');
  assert.match(runHook(PUSH, { KOSMOS_AGENT_TOKEN: leo.token }), /"deny"/, 'the grant let the command through twice');
});

test('#11627 a held command is remembered for that agent for half an hour, newest only', () => {
  const heldDir = file();
  grants.noteHeld('Leo', 'npm publish', { heldDir, now: 0 });
  grants.noteHeld('Leo', PUSH, { heldDir, now: 1000 });
  assert.deepEqual(grants.heldFor('Leo', { heldDir, now: 2000 }), { command: PUSH, at: 1000, last: 1000 });
  assert.equal(grants.heldFor('Mona', { heldDir, now: 2000 }), null);
  assert.equal(grants.heldFor('Leo', { heldDir, now: 1000 + grants.HELD_TTL_MS + 1 }), null, 'an old hold still showed');
  assert.equal(grants.heldFor('__proto__', { heldDir, now: 2000 }), null);
});

test('#11627 the hook notes a command only when it holds it', () => {
  const noted = [];
  const deps = { allowOnce: () => false, onHeld: (c) => noted.push(c) };
  hold.answer({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: '/tmp' }, deps);
  assert.deepEqual(noted, []);
  hold.answer({ tool_name: 'Bash', tool_input: { command: PUSH }, cwd: '/tmp' }, deps);
  assert.deepEqual(noted, [PUSH]);
  hold.answer({ tool_name: 'Bash', tool_input: { command: PUSH }, cwd: '/tmp' }, { allowOnce: () => true, onHeld: (c) => noted.push(c) });
  assert.deepEqual(noted, [PUSH], 'a command let through by a grant was noted as held');
});

test('#11627 the real hook records what it held for its own agent', () => {
  const kit = sendertoken.mint('Kit');
  assert.ok(kit.ok);
  assert.match(runHook('npm publish', { KOSMOS_AGENT_TOKEN: kit.token }), /"deny"/);
  assert.equal(grants.heldFor('Kit').command, 'npm publish');
});

test('#11627 an answer forgets the held command, but only that command', () => {
  const heldDir = file(); const f = file();
  grants.noteHeld('Leo', PUSH, { heldDir });
  grants.clearHeld('Leo', 'npm publish', { heldDir });
  assert.equal(grants.heldFor('Leo', { heldDir }).command, PUSH, 'another command cleared it');
  grants.grant('Leo', PUSH, { dir: f, heldDir });
  assert.equal(grants.heldFor('Leo', { heldDir }), null, 'a grant left the box up');
});

test('#11627 a newline still separates two commands', () => {
  const f = file();
  grants.grant('Leo', 'echo a\nnpm publish', { dir: f, now: 0 });
  assert.equal(grants.take('Leo', 'echo a npm publish', { dir: f, now: 1 }), false, 'two commands matched one');
  assert.equal(grants.take('Leo', 'echo a\r\nnpm publish', { dir: f, now: 1 }), true, 'CONTROL: the same two lines');
});

test('#11627 two hooks racing for one grant: only one gets it', () => {
  const f = file();
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  const got = [grants.take('Leo', PUSH, { dir: f, now: 1 }), grants.take('Leo', PUSH, { dir: f, now: 1 })];
  assert.deepEqual(got, [true, false]);
});

test('#11627 the hook (token name) and the board (session name) meet on one key', () => {
  const f = file(); const heldDir = file();
  grants.noteHeld('Sam Doe', PUSH, { heldDir });
  assert.equal(grants.heldFor('sam doe', { heldDir }).command, PUSH, 'the board did not see what the hook held');
  grants.grant('sam doe', PUSH, { dir: f, heldDir });
  assert.equal(grants.take('Sam Doe', PUSH, { dir: f }), true, 'the hook did not find the board\'s grant');
  assert.equal(grants.take('Sam Doe', PUSH, { dir: f }), false, 'CONTROL: once only');
  assert.equal(grants.grant('***', PUSH, { dir: f }).ok, false, 'a name with no key was granted');
});

test('#11627 the box goes only beside the question that came from the hold', () => {
  const heldDir = file();
  grants.noteHeld('Leo', PUSH, { heldDir, now: Date.parse('2026-12-21T12:00:00Z') });
  const at = (iso) => grants.heldBeside('Leo', iso, { heldDir, now: Date.parse('2026-12-21T12:15:00Z') });
  assert.equal(at('2026-12-21T12:00:20Z').command, PUSH, 'the question just after the hold got no box');
  assert.equal(at('2026-12-21T12:12:00Z'), null, 'an unrelated question 12 minutes later got the box');
  assert.equal(at('2026-12-21T11:50:00Z'), null, 'an older question got the box');
  assert.equal(at(null), null, 'a question with no start got the box');
});

test('#11627 a held command past its time is removed from disk', () => {
  const heldDir = file();
  grants.noteHeld('Leo', PUSH, { heldDir, now: 0 });
  assert.equal(fs.readdirSync(heldDir).length, 1, 'CONTROL: it was written');
  assert.equal(grants.heldFor('Leo', { heldDir, now: grants.HELD_TTL_MS + 1 }), null);
  assert.equal(fs.readdirSync(heldDir).length, 0, 'an old held command stayed on disk');
});

test('#11627 an answer to an older hold never removes a newer one', () => {
  const heldDir = file();
  grants.noteHeld('Leo', PUSH, { heldDir, now: 1000 });
  grants.noteHeld('Leo', 'npm publish', { heldDir, now: 2000 });
  grants.clearHeld('Leo', PUSH, { heldDir });
  assert.equal(grants.heldFor('Leo', { heldDir, now: 3000 }).command, 'npm publish', 'a no to the old command removed the new one');
  assert.equal(fs.readdirSync(heldDir).length, 1, 'CONTROL: the older hold was replaced, not kept beside it');
});

test('#11627 the same command held again keeps its first time', () => {
  const heldDir = file();
  grants.noteHeld('Leo', PUSH, { heldDir, now: 1000 });
  grants.noteHeld('Leo', PUSH, { heldDir, now: 90000 });
  assert.equal(grants.heldFor('Leo', { heldDir, now: 100000 }).at, 1000, 'a retry moved the hold time');
  assert.equal(grants.heldBeside('Leo', new Date(90000 + 5 * 60 * 1000).toISOString(), { heldDir, now: 100000 }).command, PUSH, 'a question after the retry got no box');
  grants.noteHeld('Leo', 'npm publish', { heldDir, now: 95000 });
  assert.equal(grants.heldFor('Leo', { heldDir, now: 100000 }).at, 95000, 'CONTROL: another command is a new hold');
});

test('#11627 an unreadable grant file is removed, not kept forever', () => {
  const f = file();
  fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'a'.repeat(64) + '.json'), 'not json');
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  assert.ok(!fs.readdirSync(f).includes('a'.repeat(64) + '.json'), 'the unreadable grant file stayed');
  assert.equal(fs.readdirSync(f).length, 1, 'CONTROL: the new grant is there');
});

test('#11627 a throw in the grant or the note still ends in the refusal', () => {
  const input = { tool_name: 'Bash', tool_input: { command: PUSH }, cwd: '/tmp' };
  const boom = () => { throw new Error('store broken'); };
  const r1 = hold.answer(input, { allowOnce: boom, onHeld: () => {} });
  assert.equal(r1 && r1.hookSpecificOutput.permissionDecision, 'deny', 'a throwing grant check let the held command run');
  const r2 = hold.answer(input, { allowOnce: () => false, onHeld: boom });
  assert.equal(r2 && r2.hookSpecificOutput.permissionDecision, 'deny', 'a throwing note let the held command run');
  assert.equal(hold.answer(input, { allowOnce: () => true, onHeld: boom }), null, 'CONTROL: a real grant still lets it through');
});

test('#11627 Don\'t allow takes back a grant already given for the command', () => {
  const f = file();
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  grants.revoke('Leo', PUSH, { dir: f });
  assert.equal(grants.take('Leo', PUSH, { dir: f, now: 1 }), false, 'the grant outlived a no');
  grants.grant('Leo', PUSH, { dir: f, now: 0 });
  grants.revoke('Mona', PUSH, { dir: f });
  assert.equal(grants.take('Leo', PUSH, { dir: f, now: 1 }), true, 'CONTROL: another agent\'s no did not take Leo\'s grant');
});
