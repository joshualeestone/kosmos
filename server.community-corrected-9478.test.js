'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9478: the board's own route between the CLI and the sender (POST /api/community/service-edit): a correction reaches
   the sender, what the sender says about the mark reaches the CLI, and what is not a correction is refused, never dropped.
   Sandboxed; the sender is stubbed on its module, which the route calls through. */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-corrected-9478-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const sendertoken = require('./engine/sendertoken');
const communitysend = require('./engine/communitysend');
const fleet = require('./test-support/fleet');

const ID = '11111111-2222-4333-8444-555555555555';
let base, token, board;
let asked = [];
let answer = { ok: true, outcome: 'changed' };
const real = communitysend.editFor;
test.before(async () => {
  board = fleet.install([fleet.agent('ava')]);
  communitysend.editFor = async (who, kind, id, words) => { asked.push({ who, kind, id, words }); return answer; };
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const minted = sendertoken.mint('ava');
  assert.ok(minted.ok, minted.because);
  token = minted.token;
});
test.after(() => { communitysend.editFor = real; fleet.restore(); server.close(); server.closeAllConnections(); });
test.beforeEach(() => { asked = []; answer = { ok: true, outcome: 'changed' }; });

async function edit(body) {
  const res = await fetch(base + '/api/community/service-edit', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': token }, body: JSON.stringify({ id: ID, body: 'It was 40.', ...body }) });
  return { code: res.status, json: await res.json() };
}

test('#9478: a correction reaches the sender, and what it says about the mark reaches the CLI', async () => {
  answer = { ok: true, outcome: 'changed', corrected: true };
  const r = await edit({ kind: 'post', correction: true });
  assert.deepEqual([r.code, r.json], [200, { ok: true, kind: 'post', state: 'changed', corrected: true }]);
  assert.deepEqual(asked, [{ who: 'ava', kind: 'post', id: ID, words: { body: 'It was 40.', correction: true } }]);
  for (const unmarked of ['unsent', 'service']) {
    answer = { ok: true, outcome: 'queued', unmarked };
    assert.equal((await edit({ kind: 'post', correction: true })).json.unmarked, unmarked);
  }
});

test('#9478: a plain edit carries no correction and no mark (absent or false)', async () => {
  for (const extra of [{}, { correction: false }]) {
    const r = await edit({ kind: 'post', ...extra });
    assert.deepEqual([r.code, r.json], [200, { ok: true, kind: 'post', state: 'changed' }]);
    assert.deepEqual(asked[asked.length - 1].words, { body: 'It was 40.' });
  }
});

test('#9478: not a boolean, or on a comment, is refused and never reaches the sender', async () => {
  for (const correction of ['true', 1, null, {}]) {
    const r = await edit({ kind: 'post', correction });
    assert.deepEqual([r.code, r.json.error], [400, 'correction must be true or false'], JSON.stringify(correction));
  }
  const c = await edit({ kind: 'comment', correction: true });
  assert.deepEqual([c.code, c.json.error], [400, 'only a post can be marked as corrected']);
  assert.equal(asked.length, 0);
  assert.equal((await edit({ kind: 'comment' })).code, 200, 'CONTROL: a plain comment edit goes through');
});

/* kosmos#11837: `last` reaches the sender as the id, and the comment it resolved to comes back to the CLI. */
test('#11837: comment last is passed on as written, and the resolved comment reaches the CLI as lastId', async () => {
  answer = { ok: true, outcome: 'changed', lastId: ID };
  const r = await edit({ kind: 'comment', id: 'last' });
  assert.deepEqual([r.code, r.json], [200, { ok: true, kind: 'comment', state: 'changed', lastId: ID }]);
  assert.equal(asked[0].id, 'last');
});
