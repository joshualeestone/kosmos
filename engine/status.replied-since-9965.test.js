'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9965: what an account move reads to skip asking a session that has answered nothing (it has nothing to hand
 * over). Review 4: read from Claude Code's own record of the pane's process, `<config>/sessions/<pid>.json`, whose
 * sessionId follows the conversation that process holds (measured 12-04 on 2.1.337: `/clear` gave a new id, `/resume`
 * put the resumed one back). Claude Code writes no transcript before a conversation's first message.
 * - conversationReplied(root, id, { procStartMs }): false only for no transcript (a young process, a folder that keeps
 *   transcripts), true for a real reply, else null (including a transcript with no reply yet).
 * - paneSessionReadAsync(target): real processes (spawned here, carrying a sandbox CLAUDE_CONFIG_DIR) read by the real
 *   ps and pgrep; only tmux is a stub (AGENT_WORKFORCE_TMUX_BIN), answering "<pane_pid> <pane_id>".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-replied-9965-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SB, 'workers');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SB, 'config');
process.env.AGENT_WORKFORCE_HOME = path.join(SB, 'home');

const status = require('./status');
test.after(() => fs.rmSync(SB, { recursive: true, force: true }));

const ROOT = path.join(SB, 'acct');
const ID = '11111111-2222-3333-4444-555555555555';
const YOUNG = { procStartMs: Date.now() - 60000 };
const reply = { type: 'assistant', timestamp: '2026-12-04T18:00:00Z', message: { model: 'claude-opus-5-5' } };
const prompt = { type: 'user', timestamp: '2026-12-04T18:00:00Z', message: { content: 'hi' } };
const apiError = { type: 'assistant', isApiErrorMessage: true, message: { model: '<synthetic>', content: 'Login expired' } };
function transcript(root, folder, id, rows) {
  const dir = path.join(root, 'projects', folder);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, id + '.jsonl');
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return f;
}

test('no transcript for the conversation (nothing was ever sent in it): false', () => {
  const root = path.join(SB, 'r-none');
  transcript(root, '-work-x', 'some-other-id', [prompt, reply]);
  assert.equal(status.conversationReplied(root, ID, YOUNG), false);
  assert.equal(status.conversationReplied(root, ID, { procStartMs: Date.now() - 8 * 24 * 3600 * 1000 }), null,
    'review 5: a process older than a week may have had its transcript cleaned up: cannot be told');
  assert.equal(status.conversationReplied(root, ID), null, 'review 5: no process start: cannot be told');
  const empty = path.join(SB, 'r-keepsnone');
  fs.mkdirSync(path.join(empty, 'projects', '-work-x'), { recursive: true });
  assert.equal(status.conversationReplied(empty, ID, YOUNG), null, 'review 7: a folder holding no transcripts at all cannot be told');
  transcript(root, '-work-x', ID, [prompt, reply]);
  assert.equal(status.conversationReplied(root, ID), true, 'CONTROL: the same id with a reply reads true');
});

test('review 6: a transcript with no reply yet (the person\'s first message, an API error) cannot be told: null', () => {
  const root = path.join(SB, 'r-noreply');
  transcript(root, '-work-x', ID, [prompt, apiError]);
  assert.equal(status.conversationReplied(root, ID, YOUNG), null);
  const r2 = path.join(SB, 'r-spelled');
  const f = transcript(r2, '-work-x', ID, [prompt]);
  fs.appendFileSync(f, '{"type": "assistant", "message": {"model": "claude-opus-5-5"}}\n');
  assert.equal(status.conversationReplied(r2, ID, YOUNG), null, 'a reply in a spelling the reply test does not read is never false');
});

test('a resumed conversation holds its old replies: true, wherever its folder is', () => {
  const root = path.join(SB, 'r-resumed');
  transcript(root, '-Users-a-Work-x', ID, [prompt, reply, prompt]);
  assert.equal(status.conversationReplied(root, ID), true);
});

test('a reply past the first megabyte is still found', () => {
  const root = path.join(SB, 'r-big');
  transcript(root, '-work-x', ID, [{ type: 'user', message: { content: 'z'.repeat(1.5 * 1024 * 1024) } }, reply]);
  assert.equal(status.conversationReplied(root, ID), true);
});

test('cannot be told: null (no root, a bad id, no projects folder, the id in two folders)', () => {
  assert.equal(status.conversationReplied('', ID), null);
  assert.equal(status.conversationReplied(path.join(SB, 'r-none'), '../escape'), null);
  assert.equal(status.conversationReplied(path.join(SB, 'nowhere'), ID), null);
  const root = path.join(SB, 'r-two');
  transcript(root, '-a', ID, [prompt]);
  transcript(root, '-b', ID, [prompt]);
  assert.equal(status.conversationReplied(root, ID), null);
});

test('rootFromPsEnv: the folder, the default only with an environment shown, else null', () => {
  assert.equal(status.rootFromPsEnv('123 claude --model m HOME=/Users/a PATH=/bin CLAUDE_CONFIG_DIR=/Users/a/.claude-account-b'), '/Users/a/.claude-account-b');
  assert.equal(status.rootFromPsEnv('123 claude --model m HOME=/Users/a PATH=/bin'), path.join(os.homedir(), '.claude'), 'unset, with the environment shown');
  assert.equal(status.rootFromPsEnv('123 claude --model m'), null, 'no environment shown: unreadable, never the default');
  assert.equal(status.rootFromPsEnv(''), null);
});

/* paneSessionReadAsync, against real processes. */
/* kosmos#9689: these four read a tmux pane's process (`ps eww`, `pgrep -P`, a shell-script stand-in for tmux, /bin/sh).
   Windows has no tmux pane to read: the account move never calls this read there (server.js, freshAndEmpty). */
const POSIX_PROC = require('../test-support/skip-on-win32').skipOnWin32('it reads a tmux pane\'s process with ps eww and pgrep -P, behind a shell-script stand-in for tmux; Windows has no tmux pane, and the account move never makes this read there');
const children = [];
test.after(() => { for (const c of children) try { c.kill('SIGKILL'); } catch { /* gone */ } });
function proc(cmd, args) {
  const c = spawn(cmd, args, { env: { HOME: os.homedir(), PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: ROOT }, stdio: 'ignore' });
  children.push(c);
  return c;
}
function tmuxAnswers(out) {
  const stub = path.join(SB, 'tmux-' + Math.random().toString(36).slice(2));
  fs.writeFileSync(stub, '#!/bin/sh\nprintf "%s\\n" ' + JSON.stringify(out) + '\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_TMUX_BIN = stub;
}
function record(pid, over = {}) {
  fs.mkdirSync(path.join(ROOT, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'sessions', pid + '.json'), JSON.stringify({ pid: Number(pid), sessionId: ID, tmux: 'mara-discord:@4.%7', startedAt: Date.now(), kind: 'interactive', ...over }));
}
/* Not /bin/sleep: macOS shows no environment for its own system programs in `ps eww` (measured), and claude is not one. */
const IDLE = ['-e', 'setTimeout(() => {}, 30000)'];
function assertMatch(got) {
  assert.ok(got, 'no record read');
  assert.equal(got.root, ROOT); assert.equal(got.sessionId, ID);
  assert.ok(Math.abs(got.procStartMs - Date.now()) < 60000, 'procStartMs is the process start');
  assert.match(got.cmd || '', /node|setTimeout/, 'cmd is the process\'s command line');
}
const settle = () => new Promise((r) => setTimeout(r, 150));
/* Review 6: poll for the child rather than trust one wait on a loaded runner. */
async function childOf(pid) {
  for (let i = 0; i < 50; i++) {
    try { const k = require('node:child_process').execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).trim(); if (/^\d+$/.test(k)) return k; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return '';
}

test('the pane\'s own process: its record, for this pane', { skip: POSIX_PROC }, async () => {
  const c = proc(process.execPath, IDLE);
  await settle();
  record(c.pid);
  tmuxAnswers(c.pid + ' %7');
  assertMatch(await status.paneSessionReadAsync('mara-discord:0.0'));
  tmuxAnswers(c.pid + ' %8');
  assert.equal(await status.paneSessionReadAsync('mara-discord:0.0'), null, 'a record for another pane does not count');
});

test('a child of the pane\'s process (a shell that ran claude --resume): its record', { skip: POSIX_PROC }, async () => {
  const sh = proc('/bin/sh', ['-c', JSON.stringify(process.execPath) + ' -e "setTimeout(() => {}, 30000)"; true']);
  await settle();
  const kid = await childOf(sh.pid);
  assert.match(kid, /^\d+$/, 'the fixture has no child');
  record(kid);
  tmuxAnswers(sh.pid + ' %7');
  assertMatch(await status.paneSessionReadAsync('mara-discord:0.0'));
});

test('cannot be read: null (no record, a record naming another pid, a bad id, tmux failing)', { skip: POSIX_PROC }, async () => {
  const c = proc(process.execPath, IDLE);
  await settle();
  tmuxAnswers(c.pid + ' %7');
  assert.equal(await status.paneSessionReadAsync('x'), null, 'no record');
  record(c.pid, { pid: 1 });
  assert.equal(await status.paneSessionReadAsync('x'), null, 'a record naming another process');
  record(c.pid, { startedAt: Date.now() - 3600000 });
  assert.equal(await status.paneSessionReadAsync('x'), null, 'review 5: a record older than the process (a reused pid)');
  record(c.pid, { startedAt: undefined });
  assert.equal(await status.paneSessionReadAsync('x'), null, 'review 5: a record with no start');
  fs.writeFileSync(path.join(ROOT, 'sessions', c.pid + '.json'), '{"pid": ' + c.pid + ', "sessi');
  assert.equal(await status.paneSessionReadAsync('x'), null, 'review 7: a half-written record');
  record(c.pid, { kind: 'print' });
  assert.equal(await status.paneSessionReadAsync('x'), null, 'review 6: a record that is not an interactive session\'s');
  record(c.pid, { sessionId: '../../etc' });
  assert.equal(await status.paneSessionReadAsync('x'), null, 'an id that is not an id');
  record(c.pid);
  assertMatch(await status.paneSessionReadAsync('x'));
  const stub = path.join(SB, 'tmux-fail');
  fs.writeFileSync(stub, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_TMUX_BIN = stub;
  assert.equal(await status.paneSessionReadAsync('x'), null, 'tmux failed');
});

test('review 6: when the pane\'s own process has a record, a child\'s (a nested claude -p) never stands in for it', { skip: POSIX_PROC }, async () => {
  const parent = proc(process.execPath, ['-e', 'require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" }); setTimeout(() => {}, 30000)']);
  await settle();
  const kid = await childOf(parent.pid);
  assert.match(kid, /^\d+$/, 'the fixture has no child');
  tmuxAnswers(parent.pid + ' %7');
  record(kid);
  record(parent.pid, { startedAt: Date.now() - 3600000 });   // the pane's own record, unusable
  assert.equal(await status.paneSessionReadAsync('x'), null, 'a stale own record let the child stand in');
  record(parent.pid, { tmux: 'other:@9.%9' });   // the pane's own record, for another pane
  assert.equal(await status.paneSessionReadAsync('x'), null, 'a misshapen own record let the child stand in');
  fs.writeFileSync(path.join(ROOT, 'sessions', parent.pid + '.json'), '{"pid": ');   // half-written
  assert.equal(await status.paneSessionReadAsync('x'), null, 'review 7: a half-written own record let the child stand in');
  fs.rmSync(path.join(ROOT, 'sessions', parent.pid + '.json'));
  assertMatch(await status.paneSessionReadAsync('x'));   // CONTROL: with no record of its own, the child is read
});
